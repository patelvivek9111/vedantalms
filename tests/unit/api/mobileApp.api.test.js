/** What the phone app needs from the server: push, staying signed in, school sign-in and blocking. */
const crypto = require('crypto');
const http2 = require('http2');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../../server');
const User = require('../../../models/user.model');
const PushDevice = require('../../../models/pushDevice.model');
const UserBlock = require('../../../models/userBlock.model');
const Conversation = require('../../../models/Conversation');
const ConversationParticipant = require('../../../models/ConversationParticipant');
const Message = require('../../../models/Message');
const Notification = require('../../../models/notification.model');
const { createNotification } = require('../../../services/notification');
const { appLink } = require('../../../services/app/push.service');
const { returnWithCode } = require('../../../services/app/appSignIn.service');
const { isOriginAllowed } = require('../../../config/cors');
const { waitForMongoConnection } = require('../../helpers');

const PHONE_A = 'a'.repeat(64);
const PHONE_B = 'b'.repeat(64);
const people = {};
const as = (person, call) => call.set('Authorization', `Bearer ${people[person].getSignedJwtToken()}`);
const until = async (check) => {
  for (let i = 0; i < 50; i += 1) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
};

describe('Phone app API', () => {
  beforeAll(async () => {
    await waitForMongoConnection(process.env.MONGODB_URI);
    await Promise.all([PushDevice.createIndexes(), UserBlock.createIndexes()]);
    await User.deleteMany({ email: /@mobileapp\.com$/ });
    const make = (name, role) =>
      User.create({ firstName: name, lastName: 'App', email: `${name}@mobileapp.com`, password: 'password123', role });
    people.asha = await make('asha', 'student');
    people.ben = await make('ben', 'student');
    people.teacher = await make('teacher', 'teacher');
    people.parent = await make('parent', 'parent');
  });

  afterEach(async () => {
    await Promise.all([PushDevice.deleteMany({}), UserBlock.deleteMany({})]);
  });

  afterAll(async () => {
    const ids = Object.values(people).map((p) => p._id);
    const conversations = await ConversationParticipant.distinct('conversationId', { userId: { $in: ids } });
    await Promise.all([
      Message.deleteMany({ conversationId: { $in: conversations } }),
      Conversation.deleteMany({ _id: { $in: conversations } }),
      ConversationParticipant.deleteMany({ userId: { $in: ids } }),
      Notification.deleteMany({ user: { $in: ids } }),
      User.deleteMany({ _id: { $in: ids } }),
    ]);
  });

  describe('phones', () => {
    const add = (person, token) => as(person, request(app).post('/api/app/devices')).send({ token, platform: 'ios' });

    test('a phone belongs to whoever signed in on it last, and only they can remove it', async () => {
      expect((await add('asha', PHONE_A)).status).toBe(200);
      expect((await add('parent', PHONE_A)).status).toBe(200);
      expect(String((await PushDevice.findOne({ token: PHONE_A })).user)).toBe(String(people.parent._id));

      await as('asha', request(app).post('/api/app/devices/remove')).send({ token: PHONE_A });
      expect(await PushDevice.countDocuments()).toBe(1);
      await as('parent', request(app).post('/api/app/devices/remove')).send({ token: PHONE_A });
      expect(await PushDevice.countDocuments()).toBe(0);
    });

    test('a bad token or a signed-out caller is refused', async () => {
      expect((await add('asha', 'nonsense')).status).toBe(400);
      expect((await add('asha', { $ne: '' })).status).toBe(400);
      expect((await request(app).post('/api/app/devices').send({ token: PHONE_A, platform: 'ios' })).status).toBe(401);
    });
  });

  describe('push', () => {
    let apple;
    let sent;
    const saved = {};

    beforeAll(async () => {
      sent = [];
      apple = http2.createServer();
      apple.on('stream', (stream, headers) => {
        let body = '';
        stream.on('data', (chunk) => (body += chunk));
        stream.on('end', () => {
          const gone = headers[':path'].endsWith(PHONE_B);
          sent.push({ path: headers[':path'], topic: headers['apns-topic'], auth: headers.authorization, body: JSON.parse(body) });
          stream.respond({ ':status': gone ? 410 : 200 });
          stream.end(gone ? JSON.stringify({ reason: 'Unregistered' }) : '');
        });
      });
      await new Promise((r) => apple.listen(0, '127.0.0.1', r));
      const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
      const settings = {
        APNS_HOST: `http://127.0.0.1:${apple.address().port}`,
        APNS_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n'),
        APNS_KEY_ID: 'KEY1234567',
        APNS_TEAM_ID: 'TEAM123456',
      };
      for (const [name, value] of Object.entries(settings)) {
        saved[name] = process.env[name];
        process.env[name] = value;
      }
    });

    afterAll(() => {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      apple.close();
    });

    test('a notification reaches the phone, and a phone without the app is forgotten', async () => {
      await PushDevice.create([
        { token: PHONE_A, user: people.asha._id, platform: 'ios' },
        { token: PHONE_B, user: people.asha._id, platform: 'ios' },
      ]);
      await createNotification(people.asha._id, { type: 'grade', title: 'Essay graded', message: 'Your essay has a grade.', link: '/courses/1' });
      expect(await until(async () => (await PushDevice.countDocuments()) === 1)).toBe(true);
      expect(sent).toHaveLength(2);
      const push = sent.find((s) => s.path.endsWith(PHONE_A));
      expect(push.topic).toBe('com.mysl8te.app');
      expect(push.auth).toMatch(/^bearer ey/);
      expect(push.body).toMatchObject({ link: '/courses/1', aps: { badge: 1, alert: { title: 'Essay graded' } } });
    });

    test('a first message is pushed once and opens that conversation', async () => {
      sent.length = 0;
      await PushDevice.create({ token: PHONE_A, user: people.ben._id, platform: 'ios' });
      const made = await as('teacher', request(app).post('/api/inbox/conversations')).send({
        subject: 'Trip', body: '<p>Bring a coat</p>', participantIds: [String(people.ben._id)],
      });
      expect(made.status).toBe(201);
      expect(await until(() => sent.length > 0)).toBe(true);
      expect(sent).toHaveLength(1);
      expect(sent[0].body).toMatchObject({
        link: `/inbox?c=${made.body.conversation._id}`,
        aps: { alert: { title: 'teacher App', body: 'Bring a coat' } },
      });
    });

    test('links stay inside the app', () => {
      expect(appLink('/inbox?conversation=5')).toBe('/inbox?c=5');
      expect(appLink('https://evil.test')).toBe('/');
      expect(appLink('//evil.test')).toBe('/');
      expect(appLink(null)).toBe('/');
    });
  });

  describe('blocking', () => {
    const write = (from, to) =>
      as(from, request(app).post('/api/inbox/conversations')).send({ subject: 'Hi', body: 'Hello', participantIds: to.map((p) => String(people[p]._id)) });
    const reply = (from, id) => as(from, request(app).post(`/api/inbox/conversations/${id}/messages`)).send({ body: 'More' });

    test('a blocked student cannot start or continue a conversation until unblocked', async () => {
      const id = (await write('ben', ['asha'])).body.conversation._id;
      expect((await as('asha', request(app).put(`/api/inbox/blocks/${people.ben._id}`))).status).toBe(200);

      expect((await write('ben', ['asha'])).body.code).toBe('BLOCKED');
      expect((await reply('ben', id)).status).toBe(403);
      expect((await as('asha', request(app).get('/api/inbox/blocks'))).body.data).toHaveLength(1);

      await as('asha', request(app).delete(`/api/inbox/blocks/${people.ben._id}`));
      expect((await reply('ben', id)).status).toBe(201);
    });

    test('in a group, others still hear from them and the blocker does not', async () => {
      await as('asha', request(app).put(`/api/inbox/blocks/${people.ben._id}`));
      const id = (await write('teacher', ['asha', 'ben'])).body.conversation._id;
      expect((await reply('ben', id)).status).toBe(201);
      const seenBy = async (person) =>
        (await as(person, request(app).get(`/api/inbox/conversations/${id}/messages`))).body.data.length;
      expect(await seenBy('teacher')).toBe(2);
      expect(await seenBy('asha')).toBe(1);
      expect(await Notification.countDocuments({ user: people.asha._id, type: 'message', link: new RegExp(id) })).toBe(0);
    });

    test('staff and yourself cannot be blocked', async () => {
      const put = (id) => as('asha', request(app).put(`/api/inbox/blocks/${id}`));
      expect((await put(people.teacher._id)).body.code).toBe('STAFF_NOT_BLOCKABLE');
      expect((await put(people.asha._id)).status).toBe(400);
      expect((await put(new mongoose.Types.ObjectId())).status).toBe(404);
    });
  });

  describe('signing in', () => {
    test('signing out everywhere also stops notifications on every phone', async () => {
      const user = await User.findById(people.ben._id);
      await PushDevice.create({ token: PHONE_A, user: user._id, platform: 'ios' });
      await user.invalidateSessions();
      people.ben = user;
      expect(await PushDevice.countDocuments({ user: user._id })).toBe(0);
    });

    test('a signed-in app gets a fresh session, and a parent can too', async () => {
      const fresh = await as('parent', request(app).post('/api/app/session'));
      const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${fresh.body.token}`);
      expect(me.body.user.email).toBe('parent@mobileapp.com');
      expect((await request(app).post('/api/app/session')).status).toBe(401);

      // It outlasts the school's browser session, and can be renewed when it is old.
      const days = ({ exp, iat }) => (exp - iat) / 86400;
      expect(days(jwt.decode(fresh.body.token))).toBe(30);
      const aged = (claims) => jwt.sign({ ...claims, iat: claims.iat - 3600, exp: claims.iat + 3600 }, process.env.JWT_SECRET);
      const renew = (token) => request(app).post('/api/app/session').set('Authorization', `Bearer ${token}`);
      expect((await renew(aged(jwt.decode(fresh.body.token)))).status).toBe(200);
      // A browser's sign-in from an hour ago can't be turned into a long one.
      expect((await renew(aged(jwt.decode(people.parent.getSignedJwtToken())))).status).toBe(403);
    });

    test("a school sign-in code works only with the app's own secret, and is not a session", async () => {
      const secret = 'the-app-keeps-this';
      const challenge = crypto.createHash('sha256').update(secret).digest('base64url');
      const code = new URL(returnWithCode(people.asha, challenge)).searchParams.get('code');
      const exchange = (body) => request(app).post('/api/app/sso/exchange').send(body);

      expect((await exchange({ code, secret: 'guess' })).status).toBe(400);
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${code}`)).status).toBe(401);
      // A session token is not a sign-in code either.
      expect((await exchange({ code: people.asha.getSignedJwtToken(), secret })).status).toBe(400);
      const { token } = (await exchange({ code, secret })).body;
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).body.user.email).toBe('asha@mobileapp.com');
    });

    test('the live server accepts calls from the app, and the version check is public', async () => {
      expect(isOriginAllowed('capacitor://localhost', { nodeEnv: 'production', env: {} })).toBe(true);
      expect(isOriginAllowed('capacitor://localhost', { nodeEnv: 'development', env: {} })).toBe(true);
      expect(isOriginAllowed('capacitor://evil', { nodeEnv: 'production', env: {} })).toBe(false);
      expect((await request(app).get('/api/app/version')).body).toMatchObject({ success: true, minimum: '0' });
    });
  });
});
