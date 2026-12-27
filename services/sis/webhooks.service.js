/**
 * Outgoing webhooks: the school admin gives a URL (their accounts software, a WhatsApp
 * tool, a government portal bridge) and picks events. MySl8te then POSTs a small JSON
 * body to that URL each time one happens, signed so the receiver can check it came from us.
 *
 * Safety:
 * - Only the school admin manages webhooks.
 * - HTTPS only, no redirects, 5 second timeout, and never to private, loopback or
 *   link-local addresses (checked on every send, after DNS lookup).
 * - Bodies carry ids, admission numbers, class and amounts, never contact details,
 *   health, counselling or category data.
 * - A URL that fails 20 times in a row is switched off and the admin is told.
 *
 * Signature header: X-MySl8te-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">
 */
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const mongoose = require('mongoose');
const WebhookEndpoint = require('../../models/sis/webhookEndpoint.model');
const WebhookDelivery = require('../../models/sis/webhookDelivery.model');
const User = require('../../models/user.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const EVENTS = {
  'student.created': 'A student is added',
  'student.updated': 'A student’s record changes (class, section, status)',
  'admission.stage_changed': 'An application moves to a new stage',
  'attendance.marked': 'A class register is marked',
  'fee.payment_received': 'A fee payment is recorded',
  'fee.payment_cancelled': 'A receipt is cancelled or a cheque bounces',
  'certificate.issued': 'A certificate is issued',
};
const MAX_ENDPOINTS = 10;
const MAX_ATTEMPTS = 8;
const DISABLE_AFTER = 20;
const TIMEOUT_MS = 5000;
/** Retry after 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h. */
const BACKOFF_MS = [60e3, 300e3, 1800e3, 7200e3, 21600e3, 43200e3, 86400e3];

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
function asAdmin(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  if (permissionRole(ctx.user) !== 'admin') throw httpError(403, 'Only the school admin can manage webhooks');
  return oid(ctx.tenantId, 'institution');
}
const newSecret = () => `whsec_${crypto.randomBytes(24).toString('base64url')}`;

// ═════════ Address checks ═════════

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}

function checkUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw httpError(400, 'Enter a full web address starting with https://');
  }
  if (u.protocol !== 'https:') throw httpError(400, 'The address must start with https://', 'HTTPS_ONLY');
  if (u.username || u.password) throw httpError(400, 'Do not put a user name or password in the address');
  if (u.port && u.port !== '443') throw httpError(400, 'Use the normal HTTPS port');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw httpError(400, 'That address is not on the public internet', 'PRIVATE_ADDRESS');
  if (net.isIP(host) && privateIp(host)) throw httpError(400, 'That address is not on the public internet', 'PRIVATE_ADDRESS');
  return u;
}

async function resolvesPublic(u) {
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return !privateIp(host);
  const found = await dns.lookup(host, { all: true, verbatim: true });
  return found.length > 0 && found.every((a) => !privateIp(a.address));
}

function cleanEvents(list) {
  const events = (Array.isArray(list) ? list : []).map(String).filter((e, i, a) => a.indexOf(e) === i);
  const bad = events.filter((e) => !EVENTS[e]);
  if (bad.length) throw httpError(400, `Unknown events: ${bad.join(', ')}`);
  if (!events.length) throw httpError(400, 'Pick at least one event');
  return events;
}

// ═════════ Admin screens ═════════

function eventList() {
  return Object.entries(EVENTS).map(([key, label]) => ({ key, label }));
}

async function listEndpoints(ctx) {
  const tenantId = asAdmin(ctx);
  return WebhookEndpoint.find({ rootAccountId: tenantId }).sort({ createdAt: 1 }).lean();
}

async function createEndpoint(ctx, body = {}) {
  const tenantId = asAdmin(ctx);
  const u = checkUrl(body.url);
  if ((await WebhookEndpoint.countDocuments({ rootAccountId: tenantId })) >= MAX_ENDPOINTS) throw httpError(409, `A school can have up to ${MAX_ENDPOINTS} webhooks`);
  const secret = newSecret();
  const doc = await WebhookEndpoint.create({ rootAccountId: tenantId, accountId: tenantId, url: u.toString(), description: String(body.description || '').slice(0, 200), events: cleanEvents(body.events), secret, createdBy: ctx.actorId });
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.webhook', entityId: doc._id, action: 'sis.webhook.created', after: { url: doc.url, events: doc.events }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  const out = doc.toObject();
  return { ...out, secret };
}

async function updateEndpoint(ctx, id, body = {}) {
  const tenantId = asAdmin(ctx);
  const doc = await WebhookEndpoint.findOne({ rootAccountId: tenantId, _id: oid(id, 'webhook') });
  if (!doc) throw httpError(404, 'Webhook not found');
  if (body.url !== undefined) doc.url = checkUrl(body.url).toString();
  if (body.events !== undefined) doc.events = cleanEvents(body.events);
  if (body.description !== undefined) doc.description = String(body.description || '').slice(0, 200);
  if (body.active !== undefined) {
    doc.active = Boolean(body.active);
    if (doc.active) {
      doc.consecutiveFailures = 0;
      doc.disabledReason = '';
    }
  }
  await doc.save();
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.webhook', entityId: doc._id, action: 'sis.webhook.updated', after: { url: doc.url, events: doc.events, active: doc.active }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return doc.toObject();
}

async function rotateSecret(ctx, id) {
  const tenantId = asAdmin(ctx);
  const secret = newSecret();
  const doc = await WebhookEndpoint.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'webhook') }, { $set: { secret } }, { returnDocument: 'after' }).lean();
  if (!doc) throw httpError(404, 'Webhook not found');
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.webhook', entityId: doc._id, action: 'sis.webhook.secret_rotated', severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { ...doc, secret };
}

async function deleteEndpoint(ctx, id) {
  const tenantId = asAdmin(ctx);
  const doc = await WebhookEndpoint.findOneAndDelete({ rootAccountId: tenantId, _id: oid(id, 'webhook') }).lean();
  if (!doc) throw httpError(404, 'Webhook not found');
  await WebhookDelivery.deleteMany({ rootAccountId: tenantId, endpointId: doc._id });
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.webhook', entityId: doc._id, action: 'sis.webhook.deleted', after: { url: doc.url }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { deleted: true };
}

async function deliveries(ctx, id) {
  const tenantId = asAdmin(ctx);
  return WebhookDelivery.find({ rootAccountId: tenantId, endpointId: oid(id, 'webhook') }).sort({ createdAt: -1 }).limit(50).lean();
}

/** Sends a "ping" now and waits for the answer, so the admin can check the address works. */
async function testEndpoint(ctx, id) {
  const tenantId = asAdmin(ctx);
  const ep = await WebhookEndpoint.findOne({ rootAccountId: tenantId, _id: oid(id, 'webhook') }).select('+secret').lean();
  if (!ep) throw httpError(404, 'Webhook not found');
  const d = await WebhookDelivery.create({ rootAccountId: tenantId, accountId: tenantId, endpointId: ep._id, event: 'ping', payload: envelope('ping', tenantId, { message: 'Test from MySl8te' }) });
  return attempt(d, ep);
}

// ═════════ Sending ═════════

function envelope(event, tenantId, data) {
  return { id: `evt_${crypto.randomBytes(12).toString('hex')}`, event, school: String(tenantId), createdAt: new Date().toISOString(), data };
}

function sign(secret, body, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}

/** The HTTP call itself; tests replace it. */
let transport = async (url, init) => {
  const res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  await res.arrayBuffer().catch(() => null);
  return { status: res.status };
};
function setTransport(fn) {
  const old = transport;
  transport = fn;
  return old;
}

async function attempt(delivery, endpoint) {
  const body = JSON.stringify(delivery.payload);
  let status = null;
  let error = '';
  try {
    const u = checkUrl(endpoint.url);
    if (!(await resolvesPublic(u))) throw new Error('The address points to a private network');
    const r = await transport(u.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'MySl8te-Webhooks/1', 'X-MySl8te-Event': delivery.event, 'X-MySl8te-Delivery': String(delivery._id), 'X-MySl8te-Signature': sign(endpoint.secret, body) },
      body,
    });
    status = r.status;
    if (status < 200 || status >= 300) error = `The address answered ${status}`;
  } catch (err) {
    error = String(err?.message || err).slice(0, 300);
  }
  const ok = !error;
  const attempts = (delivery.attempts || 0) + 1;
  const set = ok
    ? { status: 'sent', attempts, responseStatus: status, lastError: '', sentAt: new Date() }
    : { status: attempts >= MAX_ATTEMPTS || delivery.event === 'ping' ? 'failed' : 'pending', attempts, responseStatus: status, lastError: error, nextAttemptAt: new Date(Date.now() + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]) };
  await WebhookDelivery.updateOne({ _id: delivery._id, rootAccountId: delivery.rootAccountId }, { $set: set });
  if (delivery.event !== 'ping') {
    const upd = ok ? { $set: { consecutiveFailures: 0, lastDeliveryAt: new Date(), lastStatus: status } } : { $inc: { consecutiveFailures: 1 }, $set: { lastDeliveryAt: new Date(), lastStatus: status } };
    const ep = await WebhookEndpoint.findOneAndUpdate({ _id: endpoint._id, rootAccountId: delivery.rootAccountId }, upd, { returnDocument: 'after' }).lean();
    if (ep && !ok && ep.active && ep.consecutiveFailures >= DISABLE_AFTER) await switchOff(ep);
  }
  return { ok, status, error, attempts };
}

async function switchOff(ep) {
  await WebhookEndpoint.updateOne({ _id: ep._id, rootAccountId: ep.rootAccountId }, { $set: { active: false, disabledReason: `Switched off after ${DISABLE_AFTER} failed sends in a row` } });
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    const admins = await User.find({ rootAccountId: ep.rootAccountId, role: 'admin' }).select('_id').setOptions({ skipTenantScope: true }).lean();
    await Promise.all(admins.map((a) => createNotification(a._id, { type: 'system', title: 'A webhook was switched off', message: `${ep.url} failed ${DISABLE_AFTER} times in a row. Fix the address, then switch it back on.`, link: '/registrar/settings' })));
  } catch (err) {
    console.error('Webhook switch-off notice failed:', err.message);
  }
}

/**
 * Called by the SIS when something happens. Never throws and never slows the request:
 * it records the deliveries and sends them in the background.
 */
function emit(tenantId, event, data) {
  if (!EVENTS[event] || !tenantId) return;
  setImmediate(async () => {
    try {
      const tid = new mongoose.Types.ObjectId(String(tenantId));
      const eps = await WebhookEndpoint.find({ rootAccountId: tid, active: true, events: event }).select('+secret').lean();
      if (!eps.length) return;
      const payload = envelope(event, tid, data);
      for (const ep of eps) {
        const d = await WebhookDelivery.create({ rootAccountId: tid, accountId: tid, endpointId: ep._id, event, payload });
        await attempt(d.toObject(), ep);
      }
    } catch (err) {
      console.error('Webhook emit failed:', event, err.message);
    }
  });
}

/** For the retry worker: send deliveries whose next try is due. */
async function retryDue({ limit = 200 } = {}) {
  const due = await WebhookDelivery.find({ status: 'pending', nextAttemptAt: { $lte: new Date() } }).sort({ nextAttemptAt: 1 }).limit(limit).setOptions({ skipTenantScope: true }).lean();
  const results = [];
  for (const d of due) {
    const ep = await WebhookEndpoint.findOne({ _id: d.endpointId, rootAccountId: d.rootAccountId }).select('+secret').lean();
    if (!ep || !ep.active) {
      await WebhookDelivery.updateOne({ _id: d._id, rootAccountId: d.rootAccountId }, { $set: { status: 'failed', lastError: ep ? 'Webhook is switched off' : 'Webhook was deleted' } });
      continue;
    }
    results.push({ id: String(d._id), ...(await attempt(d, ep)) });
  }
  return { tried: results.length, results };
}

module.exports = { EVENTS, eventList, listEndpoints, createEndpoint, updateEndpoint, rotateSecret, deleteEndpoint, deliveries, testEndpoint, emit, retryDue, sign, checkUrl, privateIp, setTransport };
