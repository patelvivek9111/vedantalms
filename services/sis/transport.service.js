/**
 * Transport: routes and stops, student seats, and live tracking.
 *
 * The Office runs routes and seats. The bus is tracked from the attendant's phone (or a GPS
 * box) through a secret tracking link per route: no staff login is needed on the bus. The
 * link can start and end a trip, send positions, and mark who boarded or got off. Parents get
 * an in-app alert when the bus nears their stop and when their child boards or gets off.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const TransportRoute = require('../../models/sis/transportRoute.model');
const TransportAllocation = require('../../models/sis/transportAllocation.model');
const BusTrip = require('../../models/sis/busTrip.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const TRAIL_MAX = 500;
const LIVE_MINUTES = 10;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}
function oid(value, label = 'id') {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw httpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}
function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return oid(ctx.tenantId, 'institution');
}
const isOffice = (ctx) => ['admin', 'registrar'].includes(permissionRole(ctx.user));
const name = (s) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
const newToken = () => crypto.randomBytes(24).toString('base64url');

function audit(ctx, tenantId, entityId, action, after = {}) {
  return recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.transport', entityId, action, after, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}

/** Distance in metres between two points (haversine). */
function metres(a, b) {
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function cleanStops(stops) {
  if (!Array.isArray(stops)) throw httpError(400, 'Stops must be a list');
  if (stops.length > 100) throw httpError(400, 'At most 100 stops on a route');
  return stops.map((s, i) => ({
    ...(s._id && mongoose.Types.ObjectId.isValid(String(s._id)) ? { _id: new mongoose.Types.ObjectId(String(s._id)) } : {}),
    name: s.name,
    order: s.order ?? i,
    pickupTime: s.pickupTime || '',
    dropTime: s.dropTime || '',
    lat: s.lat === '' || s.lat === undefined ? null : s.lat,
    lng: s.lng === '' || s.lng === undefined ? null : s.lng,
    fee: Math.max(0, Math.round(Number(s.fee) || 0)),
  }));
}

const ROUTE_FIELDS = ['name', 'code', 'vehicle', 'active', 'alertRadiusMeters'];

function officeRouteView(r, seats = 0) {
  const live = r.lastPosition?.at && Date.now() - new Date(r.lastPosition.at).getTime() < LIVE_MINUTES * 60000;
  return { ...r, seats, live: Boolean(live) };
}

// ——— Office: routes and seats ———

async function listRoutes(ctx) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const routes = await TransportRoute.find({ rootAccountId: tenantId }).sort({ active: -1, name: 1 }).lean();
  const counts = await TransportAllocation.aggregate([{ $match: { rootAccountId: tenantId, active: true } }, { $group: { _id: '$routeId', n: { $sum: 1 } } }]);
  const n = new Map(counts.map((c) => [String(c._id), c.n]));
  const open = await BusTrip.find({ rootAccountId: tenantId, endedAt: null }).select('routeId direction startedAt').lean();
  const trip = new Map(open.map((t) => [String(t.routeId), t]));
  return routes.map((r) => ({ ...officeRouteView(r, n.get(String(r._id)) || 0), trip: trip.get(String(r._id)) || null }));
}

async function saveRoute(ctx, id, body = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ROUTE_FIELDS) if (body[k] !== undefined) set[k] = body[k];
  if (body.stops !== undefined) set.stops = cleanStops(body.stops);
  let route;
  if (id) {
    route = await TransportRoute.findOne({ rootAccountId: tenantId, _id: oid(id, 'route') });
    if (!route) throw httpError(404, 'Route not found');
    if (set.stops) {
      const keep = new Set(set.stops.filter((s) => s._id).map((s) => String(s._id)));
      const dropped = route.stops.filter((s) => !keep.has(String(s._id))).map((s) => s._id);
      if (dropped.length && (await TransportAllocation.exists({ rootAccountId: tenantId, routeId: route._id, stopId: { $in: dropped }, active: true }))) {
        throw httpError(409, 'Some students are still seated at a stop you removed. Move them first.', 'STOP_IN_USE');
      }
    }
    if (set.vehicle) set.vehicle = { ...route.vehicle.toObject(), ...set.vehicle };
    route.set(set);
    if (set.vehicle?.capacity !== undefined) {
      const seats = await TransportAllocation.countDocuments({ rootAccountId: tenantId, routeId: route._id, active: true });
      if (seats > route.vehicle.capacity) throw httpError(409, `${seats} students are already seated on this route`, 'OVER_CAPACITY');
    }
    await route.save();
  } else {
    route = await TransportRoute.create({ rootAccountId: tenantId, accountId: tenantId, ...set, trackingToken: newToken() });
  }
  await audit(ctx, tenantId, route._id, id ? 'sis.transport.route_changed' : 'sis.transport.route_created', { name: route.name, stops: route.stops.length });
  return officeRouteView(route.toObject());
}

async function rotateToken(ctx, id) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const route = await TransportRoute.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'route') }, { $set: { trackingToken: newToken() } }, { returnDocument: 'after' }).lean();
  if (!route) throw httpError(404, 'Route not found');
  await audit(ctx, tenantId, route._id, 'sis.transport.tracking_link_changed', {});
  return { trackingToken: route.trackingToken };
}

async function roster(ctx, routeId) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const route = await TransportRoute.findOne({ rootAccountId: tenantId, _id: oid(routeId, 'route') }).lean();
  if (!route) throw httpError(404, 'Route not found');
  const seats = await TransportAllocation.find({ rootAccountId: tenantId, routeId: route._id, active: true }).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: seats.map((s) => s.studentId) } }).select('firstName lastName admissionNumber classLevel section').lean();
  const sMap = new Map(students.map((s) => [String(s._id), s]));
  const stops = [...route.stops].sort((a, b) => a.order - b.order);
  return {
    route: officeRouteView(route, seats.length),
    stops: stops.map((st) => ({
      ...st,
      students: seats
        .filter((a) => String(a.stopId) === String(st._id))
        .map((a) => ({ allocationId: a._id, direction: a.direction, student: sMap.get(String(a.studentId)) }))
        .filter((x) => x.student)
        .sort((x, y) => name(x.student).localeCompare(name(y.student))),
    })),
  };
}

async function allocate(ctx, body = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const studentId = oid(body.studentId, 'student');
  const route = await TransportRoute.findOne({ rootAccountId: tenantId, _id: oid(body.routeId, 'route') }).lean();
  if (!route) throw httpError(404, 'Route not found');
  if (!route.active) throw httpError(409, 'This route is not running', 'ROUTE_INACTIVE');
  const stop = route.stops.find((s) => String(s._id) === String(body.stopId));
  if (!stop) throw httpError(400, 'Choose a stop on this route', 'NO_STOP');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: studentId }).select('firstName lastName status').lean();
  if (!student) throw httpError(404, 'Student not found');
  const current = await TransportAllocation.findOne({ rootAccountId: tenantId, studentId, active: true });
  const sameRoute = current && String(current.routeId) === String(route._id);
  if (!sameRoute) {
    const seats = await TransportAllocation.countDocuments({ rootAccountId: tenantId, routeId: route._id, active: true });
    if (seats >= route.vehicle.capacity) throw httpError(409, `The bus is full (${route.vehicle.capacity} seats)`, 'BUS_FULL');
  }
  if (current) {
    current.active = false;
    current.to = new Date();
    await current.save();
  }
  const a = await TransportAllocation.create({ rootAccountId: tenantId, accountId: tenantId, studentId, routeId: route._id, stopId: stop._id, direction: ['both', 'pickup', 'drop'].includes(body.direction) ? body.direction : 'both', createdBy: ctx.actorId });
  await audit(ctx, tenantId, a._id, 'sis.transport.seat_given', { studentId, route: route.name, stop: stop.name, movedFrom: current ? current.routeId : null });
  return a.toObject();
}

async function unallocate(ctx, allocationId) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const a = await TransportAllocation.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(allocationId, 'seat'), active: true }, { $set: { active: false, to: new Date() } }, { returnDocument: 'after' }).lean();
  if (!a) throw httpError(404, 'Seat not found');
  await audit(ctx, tenantId, a._id, 'sis.transport.seat_removed', { studentId: a.studentId });
  return a;
}

/** Students not on any bus, for the seat picker. */
async function unseated(ctx, { q } = {}) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const seated = await TransportAllocation.find({ rootAccountId: tenantId, active: true }).distinct('studentId');
  const filter = { rootAccountId: tenantId, status: 'enrolled', _id: { $nin: seated } };
  const text = String(q || '').trim();
  if (text) {
    const rx = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ firstName: rx }, { lastName: rx }, { admissionNumber: rx }];
    const classMatch = text.match(/^([A-Za-z0-9]+)\s*[-/]\s*([A-Za-z0-9]+)$/);
    if (classMatch) {
      const level = classMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const section = classMatch[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or.push({ classLevel: new RegExp(`^${level}$`, 'i'), section: new RegExp(`^${section}$`, 'i') });
    }
  }
  return StudentRecord.find(filter).select('firstName lastName admissionNumber classLevel section').sort({ classLevel: 1, firstName: 1 }).limit(50).lean();
}

// ——— Tracking link (no login) ———

async function routeByToken(token) {
  const t = String(token || '');
  if (t.length < 20 || t.length > 64) throw httpError(404, 'Tracking link not found');
  const route = await TransportRoute.findOne({ trackingToken: t, active: true }).setOptions({ skipTenantScope: true });
  if (!route) throw httpError(404, 'Tracking link not found');
  return route;
}

async function openTrip(route) {
  return BusTrip.findOne({ rootAccountId: route.rootAccountId, routeId: route._id, endedAt: null }).sort({ startedAt: -1 });
}

async function seatedOn(route) {
  const seats = await TransportAllocation.find({ rootAccountId: route.rootAccountId, routeId: route._id, active: true }).lean();
  const students = await StudentRecord.find({ rootAccountId: route.rootAccountId, _id: { $in: seats.map((s) => s.studentId) } }).select('firstName lastName classLevel section').lean();
  const sMap = new Map(students.map((s) => [String(s._id), s]));
  return seats.map((a) => ({ ...a, student: sMap.get(String(a.studentId)) })).filter((a) => a.student);
}

/** What the attendant's phone shows: stops in order, and the students at each (first names and class only). */
async function trackerView(token) {
  const route = await routeByToken(token);
  const trip = await openTrip(route);
  const seats = await seatedOn(route);
  const done = new Map((trip?.events || []).map((e) => [String(e.studentId), e.kind]));
  const stops = [...route.stops].sort((a, b) => a.order - b.order);
  return {
    route: { name: route.name, code: route.code, vehicle: { number: route.vehicle.number } },
    trip: trip ? { _id: trip._id, direction: trip.direction, startedAt: trip.startedAt } : null,
    stops: stops.map((st) => ({
      _id: st._id,
      name: st.name,
      pickupTime: st.pickupTime,
      dropTime: st.dropTime,
      students: seats
        .filter((a) => String(a.stopId) === String(st._id) && (!trip || a.direction === 'both' || a.direction === trip.direction))
        .map((a) => ({ _id: a.student._id, name: `${a.student.firstName} ${a.student.lastName ? `${a.student.lastName[0]}.` : ''}`.trim(), classLabel: [a.student.classLevel, a.student.section].filter(Boolean).join('-'), status: done.get(String(a.student._id)) || null })),
    })),
  };
}

async function guardiansOf(tenantId, studentIds) {
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: studentIds }, receivesCommunication: { $ne: false } }).lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) }, userId: { $ne: null } }).select('userId').lean();
  const gUser = new Map(guardians.map((g) => [String(g._id), g.userId]));
  const out = new Map();
  for (const l of links) {
    const u = gUser.get(String(l.guardianId));
    if (!u) continue;
    const k = String(l.studentId);
    out.set(k, [...(out.get(k) || []), u]);
  }
  return out;
}

async function tell(userIds, payload) {
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    for (const u of userIds) await createNotification(u, { type: 'system', ...payload });
  } catch (err) {
    console.warn('Transport notification not sent:', err.message);
  }
}

async function startTrip(token, { direction } = {}) {
  const route = await routeByToken(token);
  if (!['pickup', 'drop'].includes(direction)) throw httpError(400, 'Choose morning pick-up or afternoon drop');
  const open = await openTrip(route);
  if (open) {
    open.endedAt = new Date();
    await open.save();
  }
  const trip = await BusTrip.create({ rootAccountId: route.rootAccountId, accountId: route.rootAccountId, routeId: route._id, direction });
  return { _id: trip._id, direction: trip.direction, startedAt: trip.startedAt };
}

async function endTrip(token) {
  const route = await routeByToken(token);
  const trip = await openTrip(route);
  if (!trip) throw httpError(409, 'No trip is running', 'NO_TRIP');
  trip.endedAt = new Date();
  await trip.save();
  return { ended: true };
}

/**
 * A position from the bus. During a trip, parents whose stop the bus is now near (and not
 * already alerted this trip) get one alert. On a drop trip, a stop counts only once the bus
 * has left school, which is the case from the first position.
 */
async function postPosition(token, { lat, lng, speedKmh } = {}) {
  const route = await routeByToken(token);
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw httpError(400, 'Invalid position');
  const at = new Date();
  route.lastPosition = { lat: la, lng: ln, speedKmh: Number.isFinite(Number(speedKmh)) ? Number(speedKmh) : null, at };
  await route.save();
  const trip = await openTrip(route);
  if (!trip) return { tracked: true, trip: false, alerted: 0 };
  trip.trail.push({ lat: la, lng: ln, at });
  if (trip.trail.length > TRAIL_MAX) trip.trail = trip.trail.slice(-TRAIL_MAX);
  const alerted = new Set(trip.alertedStops.map(String));
  const near = route.stops.filter((s) => s.lat !== null && s.lng !== null && !alerted.has(String(s._id)) && metres({ lat: la, lng: ln }, { lat: s.lat, lng: s.lng }) <= route.alertRadiusMeters);
  let sent = 0;
  if (near.length) {
    const seats = await TransportAllocation.find({ rootAccountId: route.rootAccountId, routeId: route._id, active: true, stopId: { $in: near.map((s) => s._id) }, direction: { $in: ['both', trip.direction] } }).lean();
    const parents = await guardiansOf(route.rootAccountId, seats.map((s) => s.studentId));
    for (const stop of near) {
      trip.alertedStops.push(stop._id);
      const here = seats.filter((s) => String(s.stopId) === String(stop._id));
      const users = [...new Set(here.flatMap((s) => (parents.get(String(s.studentId)) || []).map(String)))];
      await tell(users, { title: `Bus ${route.vehicle.number || route.name} is nearly at ${stop.name}`, message: trip.direction === 'pickup' ? 'Please be at the stop in the next few minutes.' : 'Please be at the stop to collect your child.', link: '/parent' });
      sent += users.length;
    }
  }
  await trip.save();
  return { tracked: true, trip: true, alerted: sent };
}

async function markStudent(token, { studentId, kind } = {}) {
  const route = await routeByToken(token);
  if (!['boarded', 'dropped', 'absent'].includes(kind)) throw httpError(400, 'Invalid mark');
  const trip = await openTrip(route);
  if (!trip) throw httpError(409, 'Start the trip first', 'NO_TRIP');
  const sid = oid(studentId, 'student');
  const seat = await TransportAllocation.findOne({ rootAccountId: route.rootAccountId, routeId: route._id, studentId: sid, active: true }).lean();
  if (!seat) throw httpError(404, 'This student is not on this bus');
  trip.events = trip.events.filter((e) => String(e.studentId) !== String(sid));
  trip.events.push({ studentId: sid, kind, at: new Date() });
  await trip.save();
  if (kind !== 'absent') {
    const s = await StudentRecord.findOne({ rootAccountId: route.rootAccountId, _id: sid }).select('firstName').lean();
    const stop = route.stops.find((x) => String(x._id) === String(seat.stopId));
    const parents = (await guardiansOf(route.rootAccountId, [sid])).get(String(sid)) || [];
    const time = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    await tell(parents, {
      title: kind === 'boarded' ? `${s.firstName} boarded the bus` : `${s.firstName} got off the bus`,
      message: `${kind === 'boarded' ? 'Boarded' : 'Got off'} at ${time}${kind === 'dropped' && stop ? `, ${stop.name}` : ''} (bus ${route.vehicle.number || route.name}).`,
      link: '/parent',
    });
  }
  return { studentId: sid, kind };
}

// ——— Parent ———

async function parentTransport(ctx, studentId) {
  const { myChild } = require('./parentApp.service');
  const { tenantId, student } = await myChild(ctx, studentId);
  const seat = await TransportAllocation.findOne({ rootAccountId: tenantId, studentId: student._id, active: true }).lean();
  if (!seat) return { seat: null };
  const route = await TransportRoute.findOne({ rootAccountId: tenantId, _id: seat.routeId }).lean();
  if (!route) return { seat: null };
  const stop = route.stops.find((s) => String(s._id) === String(seat.stopId)) || null;
  const trip = await BusTrip.findOne({ rootAccountId: tenantId, routeId: route._id, endedAt: null }).sort({ startedAt: -1 }).lean();
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const trips = await BusTrip.find({ rootAccountId: tenantId, routeId: route._id, startedAt: { $gte: today } }).lean();
  const events = trips.flatMap((t) => t.events.filter((e) => String(e.studentId) === String(student._id)).map((e) => ({ kind: e.kind, at: e.at, direction: t.direction })));
  const live = trip && route.lastPosition?.at && Date.now() - new Date(route.lastPosition.at).getTime() < LIVE_MINUTES * 60000;
  let distanceMeters = null;
  if (live && stop?.lat !== null && stop?.lng !== null && stop) distanceMeters = Math.round(metres(route.lastPosition, stop));
  return {
    seat: { direction: seat.direction },
    route: { name: route.name, code: route.code, vehicle: route.vehicle },
    stop: stop ? { name: stop.name, pickupTime: stop.pickupTime, dropTime: stop.dropTime, lat: stop.lat, lng: stop.lng } : null,
    trip: trip ? { direction: trip.direction, startedAt: trip.startedAt } : null,
    position: live ? route.lastPosition : null,
    distanceMeters,
    today: events.sort((a, b) => new Date(a.at) - new Date(b.at)),
  };
}

module.exports = {
  metres,
  listRoutes,
  saveRoute,
  rotateToken,
  roster,
  allocate,
  unallocate,
  unseated,
  trackerView,
  startTrip,
  endTrip,
  postPosition,
  markStudent,
  parentTransport,
};
