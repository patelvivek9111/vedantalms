const http2 = require('http2');
const jwt = require('jsonwebtoken');

/**
 * Sends to iPhones through Apple's push service. Off until APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID are set.
 * https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
 */
const HOSTS = { live: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };
// Apple accepts a signing token for an hour and refuses ones renewed more often than every 20 minutes.
const SIGNATURE_MS = 50 * 60 * 1000;
const REQUEST_MS = 10 * 1000;
/** Apple's answers that mean this phone no longer has the app. */
const GONE = new Set(['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic']);

const sessions = new Map();
let signature = null;

function config() {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID } = process.env;
  if (!APNS_KEY || !APNS_KEY_ID || !APNS_TEAM_ID) return null;
  return {
    // Hosting dashboards often store the key's line breaks as "\n".
    key: APNS_KEY.replace(/\\n/g, '\n'),
    keyId: APNS_KEY_ID,
    teamId: APNS_TEAM_ID,
    topic: process.env.APNS_TOPIC || 'com.mysl8te.app',
  };
}

const isConfigured = () => Boolean(config());

function signatureFor({ key, keyId, teamId }, now = Date.now()) {
  if (!signature || signature.keyId !== keyId || now - signature.at > SIGNATURE_MS) {
    signature = {
      keyId,
      at: now,
      value: jwt.sign({ iss: teamId, iat: Math.floor(now / 1000) }, key, { algorithm: 'ES256', header: { kid: keyId } }),
    };
  }
  return signature.value;
}

function sessionFor(host) {
  const open = sessions.get(host);
  if (open && !open.closed && !open.destroyed) return open;
  const session = http2.connect(host);
  const forget = () => {
    if (sessions.get(host) === session) sessions.delete(host);
  };
  session.on('error', forget);
  session.on('goaway', forget);
  session.on('close', forget);
  // An idle connection must not keep the server alive when it is shutting down.
  session.unref();
  sessions.set(host, session);
  return session;
}

/** Resolves to { ok, gone, reason }. Never rejects: a push is a courtesy, not part of the work that caused it. */
function send({ token, sandbox }, payload, { collapseId } = {}) {
  const settings = config();
  if (!settings) return Promise.resolve({ ok: false, gone: false, reason: 'NotConfigured' });
  return new Promise((resolve) => {
    let status = 0;
    let body = '';
    const done = (reason) =>
      resolve({ ok: status === 200, gone: status === 410 || GONE.has(reason), reason: status === 200 ? '' : reason });
    try {
      const request = sessionFor(process.env.APNS_HOST || (sandbox ? HOSTS.sandbox : HOSTS.live)).request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${signatureFor(settings)}`,
        'apns-topic': settings.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        // Worth showing for a day if the phone is off.
        'apns-expiration': String(Math.floor(Date.now() / 1000) + 24 * 60 * 60),
        ...(collapseId ? { 'apns-collapse-id': String(collapseId).slice(0, 64) } : {}),
      });
      request.setEncoding('utf8');
      request.setTimeout(REQUEST_MS, () => request.close(http2.constants.NGHTTP2_CANCEL));
      request.on('response', (headers) => {
        status = headers[':status'];
      });
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('error', (error) => done(error.code || 'ConnectionError'));
      request.on('close', () => {
        let reason = 'NoAnswer';
        try {
          reason = JSON.parse(body).reason || reason;
        } catch {
          /* Apple sends no body when it accepts a push */
        }
        done(reason);
      });
      request.end(JSON.stringify(payload));
    } catch (error) {
      done(error.code || error.message);
    }
  });
}

module.exports = { isConfigured, send };
