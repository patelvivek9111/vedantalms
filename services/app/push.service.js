const PushDevice = require('../../models/pushDevice.model');
const Notification = require('../../models/notification.model');
const apns = require('./apns.service');

const MAX_PHONES = 10;
const IOS_TOKEN = /^[0-9a-f]{64,200}$/i;

const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
const cut = (text, max) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

function readToken(token) {
  if (typeof token !== 'string' || !IOS_TOKEN.test(token)) throw fail('Invalid device token');
  return token.toLowerCase();
}

/** Called each time the app opens. The phone belongs to whoever signed in on it last. */
async function registerDevice(userId, { token, platform, sandbox } = {}) {
  if (platform !== 'ios') throw fail('Unsupported platform');
  const clean = readToken(token);
  const row = { user: userId, platform, sandbox: sandbox === true, lastSeenAt: new Date() };
  const save = () => PushDevice.updateOne({ token: clean }, { $set: row }, { upsert: true });
  try {
    await save();
  } catch (error) {
    // Two registrations of one phone at the same moment: the second finds the first one's row.
    if (error?.code !== 11000) throw error;
    await save();
  }
  const extra = await PushDevice.find({ user: userId }).sort({ lastSeenAt: -1 }).skip(MAX_PHONES).select('_id').lean();
  if (extra.length) await PushDevice.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
}

async function removeDevice(userId, token) {
  await PushDevice.deleteOne({ token: readToken(token), user: userId });
}

/** The page to open when the notification is tapped. Only our own pages, written as the app's pages are. */
function appLink(link) {
  const path = String(link || '');
  if (!path.startsWith('/') || path.startsWith('//')) return '/';
  // The inbox reads the open conversation from `c`.
  return path.replace(/^\/inbox\?conversation=/, '/inbox?c=');
}

/** Sends to every phone this person is signed in on. Never throws, and does nothing until push is set up. */
async function pushToUser(userId, { title, body, link, collapseId } = {}) {
  if (!apns.isConfigured()) return 0;
  try {
    const devices = await PushDevice.find({ user: userId }).lean();
    if (!devices.length) return 0;
    const badge = await Notification.countDocuments({ user: userId, read: false });
    const payload = {
      aps: { alert: { title: cut(title, 120), body: cut(body, 300) }, sound: 'default', badge },
      link: appLink(link),
    };
    const results = await Promise.all(devices.map((device) => apns.send(device, payload, { collapseId })));
    const gone = devices.filter((_, i) => results[i].gone).map((device) => device._id);
    if (gone.length) await PushDevice.deleteMany({ _id: { $in: gone } });
    const failed = results.find((r) => !r.ok && !r.gone);
    if (failed) console.warn('push_failed', { userId: String(userId), reason: failed.reason });
    return results.filter((r) => r.ok).length;
  } catch (error) {
    console.error('push_error', { userId: String(userId), error: error.message });
    return 0;
  }
}

/** The phone's copy of a notification that was just saved. */
const pushNotification = (notification) =>
  pushToUser(notification.user, {
    title: notification.title,
    body: notification.message,
    link: notification.link,
    collapseId: notification._id,
  });

module.exports = { registerDevice, removeDevice, pushToUser, pushNotification, appLink };
