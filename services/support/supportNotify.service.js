const crypto = require('crypto');
const User = require('../../models/user.model');
const { createNotification } = require('../notification/notificationCreate.service');
const { configFor } = require('./deskConfig.service');
const { sendPlatformMail, DEFAULT_RECIPIENT } = require('../../utils/contactFormMail');

/** These roles have no notification bell in their app, and school admins may not be signed in. */
const EMAILED_ROLES = new Set(['parent', 'accountant', 'admin', 'registrar', 'department_admin']);

function frontendBase() {
  return (process.env.FRONTEND_URL || process.env.PUBLIC_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function guestTokenFor(id) {
  const mac = crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update(`support-guest:${id}`).digest('base64url');
  return `${id}.${mac}`;
}

/** The request id inside a guest's private link, or null when the link was altered. */
function readGuestToken(token) {
  const [id] = String(token || '').split('.');
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  const given = Buffer.from(String(token));
  const expected = Buffer.from(guestTokenFor(id));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? id : null;
}

/** The token sits after the #, which browsers do not send to servers or other sites. */
const guestLink = (id) => `${frontendBase()}/help/track#${guestTokenFor(id)}`;
const requestLink = (id) => `${frontendBase()}/help/requests/${id}`;

/**
 * Mail carries the request number and a link, never what anyone wrote: the address on a signed-out
 * request is unchecked, and requests can mention students.
 */
async function mail(to, subject, line, link, linkText) {
  const html = `<p>${line}</p><p><a href="${link}">${linkText}</a></p><p>MySl8te Help</p>`;
  const result = await sendPlatformMail({ to, subject, text: `${line}\n\n${linkText}: ${link}\n\nMySl8te Help`, html });
  return Boolean(result?.success);
}

async function notifyUsers(ids, { title, message, link, eventKey }) {
  await Promise.all(
    ids.map((id) =>
      createNotification(id, { type: 'system', title, message, link }, { source: 'support', dedupeKey: `support:${eventKey}` })
    )
  );
}

async function deskUserIds(request) {
  if (request.assignee) {
    // Someone who left or was suspended since cannot answer, so the whole desk hears instead.
    const active = await User.exists({ _id: request.assignee, accountStatus: { $ne: 'suspended' } });
    if (active) return [request.assignee];
  }
  if (request.level === 'platform') {
    return (await User.find({ role: 'platform_admin' }).select('_id').limit(20).lean()).map((u) => u._id);
  }
  const roles = request.requesterRole === 'admin' ? ['admin'] : ['admin', 'registrar'];
  const staff = await User.find({
    rootAccountId: request.rootAccountId,
    role: { $in: roles },
    accountStatus: { $ne: 'suspended' },
    branchAccountId: null,
  }).select('_id').limit(30).lean();
  return staff.map((u) => u._id);
}

/** Tells named staff about a request. */
async function tellPeople(ids, request, { title, eventKey }) {
  await notifyUsers(ids, { title, message: `Request ${request.number}: ${request.subject}`, link: `/help/desk/${request._id}`, eventKey });
}

/** Tells the desk about a new request or a new message from the person who asked. */
async function tellDesk(request, { title, eventKey, actorId = null }) {
  const ids = (await deskUserIds(request)).filter((id) => String(id) !== String(actorId || ''));
  await tellPeople(ids, request, { title, eventKey });
  const config = await configFor(request.level === 'platform' ? null : request.rootAccountId);
  const inbox =
    config.alertEmail ||
    (request.level === 'platform' ? (process.env.SUPPORT_RECIPIENT || process.env.CONTACT_INQUIRY_RECIPIENT || DEFAULT_RECIPIENT).trim() : '');
  if (inbox) {
    await mail(
      inbox,
      `${title} (${request.number})`,
      `${title}. Request number ${request.number}.`,
      `${frontendBase()}/help/desk/${request._id}`,
      'Open the request'
    );
  }
}

async function tellRequester(request, { title, eventKey }) {
  if (!request.requester) {
    if (!request.guest?.email) return;
    await mail(request.guest.email, `${title} (${request.number})`, `${title}. Your request number is ${request.number}.`, guestLink(request._id), 'See your request');
    return;
  }
  await notifyUsers([request.requester], {
    title,
    message: `Request ${request.number}: ${request.subject}`,
    link: `/help/requests/${request._id}`,
    eventKey,
  });
  if (!EMAILED_ROLES.has(request.requesterRole)) return;
  const user = await User.findById(request.requester).select('email').lean();
  if (user?.email) {
    await mail(user.email, `${title} (${request.number})`, `${title}. Your request number is ${request.number}.`, requestLink(request._id), 'See your request');
  }
}

/** Notices go out after the reply is saved; a mail problem must not make it look lost. */
function inBackground(work) {
  Promise.resolve()
    .then(work)
    .catch((err) => console.error('Support notice failed:', err.message));
}

module.exports = { guestTokenFor, readGuestToken, guestLink, notifyUsers, tellPeople, tellDesk, tellRequester, inBackground };
