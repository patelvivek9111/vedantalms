const request = require('supertest');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { resolveJwtSecret } = require('../../../utils/jwtSecret');

const EMAIL = 'sam@logout-revocation.example.com';
const PASSWORD = 'Password1!';

describe('Auth — logout revokes the token on the server', () => {
  let app;
  let User;
  let RevokedToken;
  let LoginActivity;
  let Pseudonym;
  let AccountUser;
  let user;

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    RevokedToken = require('../../../models/revokedToken.model');
    LoginActivity = require('../../../models/loginActivity.model');
    Pseudonym = require('../../../models/pseudonym.model');
    AccountUser = require('../../../models/accountUser.model');
    await RevokedToken.syncIndexes();
  });

  async function cleanup() {
    const ids = (await User.find({ email: /logout-revocation\.example\.com$/ }).select('_id').lean()).map((u) => u._id);
    await RevokedToken.deleteMany({ userId: { $in: ids } });
    await LoginActivity.deleteMany({ userId: { $in: ids } });
    await Pseudonym.deleteMany({ userId: { $in: ids } });
    await AccountUser.deleteMany({ userId: { $in: ids } });
    await User.deleteMany({ email: /logout-revocation\.example\.com$/ });
  }

  beforeEach(async () => {
    clearTenantCache();
    const root = await ensureDefaultRootAccount();
    await cleanup();
    user = await User.create({
      firstName: 'Sam',
      lastName: 'Signout',
      email: EMAIL,
      password: PASSWORD,
      role: 'teacher',
      rootAccountId: root._id,
      accountId: root._id,
    });
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(cleanup);

  const login = async () => {
    const res = await request(app).post('/api/auth/login').send({ email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token;
  };
  const me = (token) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  const logout = (token) => request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);

  test('after logout the same token gets 401', async () => {
    const token = await login();
    expect((await me(token)).status).toBe(200);
    const out = await logout(token);
    expect(out.status).toBe(200);
    const after = await me(token);
    expect(after.status).toBe(401);
    expect(after.body.error).toMatch(/sign in again/i);
  });

  test('a copied token used elsewhere stops working after the owner logs out', async () => {
    const token = await login();
    const copy = `${token}`; // e.g. pasted into another browser or a script
    expect((await me(copy)).status).toBe(200);
    await logout(token);
    expect((await me(copy)).status).toBe(401);
    // Cookie-carried copy is refused too.
    const viaCookie = await request(app).get('/api/auth/me').set('Cookie', `lms_auth=${copy}`);
    expect(viaCookie.status).toBe(401);
  });

  test('two browser sessions: logging out of one leaves the other signed in', async () => {
    const laptop = await login();
    await new Promise((r) => setTimeout(r, 1100)); // distinct iat so the two tokens differ
    const phone = await login();
    expect(laptop).not.toBe(phone);
    await logout(laptop);
    expect((await me(laptop)).status).toBe(401);
    expect((await me(phone)).status).toBe(200);
  });

  test('logging in again after logout gives a working token', async () => {
    const first = await login();
    await logout(first);
    await new Promise((r) => setTimeout(r, 1100));
    const second = await login();
    expect((await me(second)).status).toBe(200);
    expect((await me(first)).status).toBe(401);
  });

  test('only a SHA-256 hash is stored, with an expiry equal to the token expiry', async () => {
    const token = await login();
    await logout(token);
    const docs = await RevokedToken.find({ userId: user._id }).lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(docs[0])).not.toContain(token);
    expect(JSON.stringify(docs[0])).not.toContain(token.split('.')[2]);
    const { exp } = jwt.decode(token);
    expect(new Date(docs[0].expiresAt).getTime()).toBe(exp * 1000);
    const indexes = await RevokedToken.collection.indexes();
    expect(indexes.find((i) => i.key.expiresAt === 1).expireAfterSeconds).toBe(0);
    expect(indexes.find((i) => i.key.tokenHash === 1).unique).toBe(true);
  });

  test('logging out twice records the token once', async () => {
    const token = await login();
    await logout(token);
    await logout(token);
    expect(await RevokedToken.countDocuments({ userId: user._id })).toBe(1);
  });

  test('a forged or expired token is not recorded, and logout still answers 200', async () => {
    // Signed with a random key the server has never seen, so the signature check must fail.
    const wrongKey = crypto.randomBytes(32).toString('hex');
    const forged = jwt.sign({ id: String(user._id), tv: 0 }, wrongKey, { expiresIn: '1h' });
    const expired = jwt.sign({ id: String(user._id), tv: 0, exp: Math.floor(Date.now() / 1000) - 60 }, resolveJwtSecret());
    expect((await logout(forged)).status).toBe(200);
    expect((await logout(expired)).status).toBe(200);
    expect(await RevokedToken.countDocuments({ userId: user._id })).toBe(0);
    // And they are refused anyway.
    expect((await me(forged)).status).toBe(401);
    expect((await me(expired)).status).toBe(401);
  });

  test('logout with no token just clears the cookie', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(200);
    expect(String(res.headers['set-cookie'] || '')).toMatch(/lms_auth=;/);
  });

  test('cookie-only session: logout revokes the cookie token', async () => {
    const token = await login();
    const out = await request(app).post('/api/auth/logout').set('Cookie', `lms_auth=${token}`);
    expect(out.status).toBe(200);
    expect((await me(token)).status).toBe(401);
  });

  test('sign out everywhere ends every session; a fresh login works', async () => {
    const a = await login();
    await new Promise((r) => setTimeout(r, 1100));
    const b = await login();
    const res = await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${a}`);
    expect(res.status).toBe(200);
    expect((await me(a)).status).toBe(401);
    expect((await me(b)).status).toBe(401);
    const fresh = await login();
    expect((await me(fresh)).status).toBe(200);
  });

  test('sign out everywhere needs a valid session', async () => {
    expect((await request(app).post('/api/auth/logout-all')).status).toBe(401);
    const token = await login();
    await logout(token);
    expect((await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  test('database outage during the revocation check: protected requests fail closed (503), never let through', async () => {
    const token = await login();
    jest.spyOn(RevokedToken, 'exists').mockRejectedValue(new Error('connection lost'));
    const res = await me(token);
    expect(res.status).toBe(503);
    expect(res.body.user).toBeUndefined();
  });

  test('database outage during logout: 503 so the client knows, cookie still cleared', async () => {
    const token = await login();
    jest.spyOn(RevokedToken, 'updateOne').mockRejectedValue(new Error('connection lost'));
    const res = await logout(token);
    expect(res.status).toBe(503);
    expect(String(res.headers['set-cookie'] || '')).toMatch(/lms_auth=;/);
  });

  test('password reset style invalidation still ends sessions (tokenVersion)', async () => {
    const token = await login();
    const fresh = await User.findById(user._id);
    await fresh.invalidateSessions();
    expect((await me(token)).status).toBe(401);
  });
});
