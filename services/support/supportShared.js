const mongoose = require('mongoose');
const SupportRequest = require('../../models/support/supportRequest.model');
const User = require('../../models/user.model');
const { permissionRole } = require('../../utils/roles');

const DESK_ROLES = new Set(['admin', 'registrar']);

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function needText(value, max, message) {
  if (typeof value !== 'string' || !value.trim()) throw fail(400, message);
  if (value.trim().length > max) throw fail(400, `That is too long. The limit is ${max} characters.`);
  return value.trim();
}

const EMAIL = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;
const escapeRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const same = (a, b) => Boolean(a && b) && String(a) === String(b);
const isPlatform = (user) => permissionRole(user) === 'platform_admin';
const isDesk = (user) => DESK_ROLES.has(permissionRole(user)) && Boolean(user.rootAccountId);
/** Runs a desk: may change how it works and see how each person is doing. */
const isDeskLead = (user) => isPlatform(user) || (permissionRole(user) === 'admin' && Boolean(user.rootAccountId));
const fullName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();

/** What a school's desk may see. Requests from its admins stay with its admins. */
function schoolFilter(user) {
  const filter = { rootAccountId: user.rootAccountId };
  if (permissionRole(user) !== 'admin') filter.requesterRole = { $ne: 'admin' };
  return filter;
}

function needDesk(user) {
  if (!isPlatform(user) && !isDesk(user)) throw fail(403, 'Only school admins and office staff can open the help desk.');
}

function deskFilter(user) {
  needDesk(user);
  return isPlatform(user) ? { level: 'platform' } : schoolFilter(user);
}

/** Which desk's settings and saved replies this person works with. MySl8te's desk has no school. */
function deskIdOf(user) {
  needDesk(user);
  return isPlatform(user) ? null : user.rootAccountId;
}

/**
 * How this person may act on a request: as staff, as the person who asked, or not at all (null).
 * Staff who raised the request themselves act as the person who asked.
 */
function viewerOf(user, request) {
  if (same(request.requester, user._id)) return 'requester';
  if (isPlatform(user)) return request.level === 'platform' ? 'platform' : null;
  if (!isDesk(user) || !same(request.rootAccountId, user.rootAccountId)) return null;
  if (request.requesterRole === 'admin' && permissionRole(user) !== 'admin') return null;
  return 'school';
}

/** `slim` reads the request without its messages, for checks that run often. */
async function load(user, id, { slim = false } = {}) {
  let request = null;
  if (mongoose.isValidObjectId(id)) {
    request = await (slim ? SupportRequest.findById(id).select('-messages -history').lean() : SupportRequest.findById(id));
  }
  const viewer = request && viewerOf(user, request);
  // The same answer for "not yours" and "not there", so ids cannot be probed.
  if (!viewer) throw fail(404, 'We could not find that request.');
  return { request, viewer };
}

function staffOnly(viewer) {
  if (viewer === 'requester') throw fail(403, 'Only the people answering this request can do that.');
}

/** People who can answer at a desk. `adminsOnly` is for requests that office staff may not read. */
function staffAt(deskId, { adminsOnly = false } = {}) {
  const filter = deskId
    ? { rootAccountId: deskId, role: { $in: adminsOnly ? ['admin'] : [...DESK_ROLES] }, branchAccountId: null }
    : { role: 'platform_admin' };
  return User.find({ ...filter, accountStatus: { $ne: 'suspended' } }).select('firstName lastName').sort({ firstName: 1, _id: 1 }).limit(200).lean();
}

const deskOf = (request) => (request.level === 'platform' ? null : request.rootAccountId);

module.exports = {
  DESK_ROLES, EMAIL, fail, text, needText, escapeRegex, same, isPlatform, isDesk, isDeskLead, fullName, schoolFilter, deskFilter, deskIdOf, viewerOf, load, staffOnly, staffAt, deskOf,
};
