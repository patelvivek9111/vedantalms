// What a MySl8te admin does with schools: create, invite an admin, edit, suspend and restore, and the Home page.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/contactFormMail', () => ({
  ...jest.requireActual('../../../utils/contactFormMail'),
  sendPlatformMail: jest.fn().mockResolvedValue({ success: true }),
}));
const { sendPlatformMail } = require('../../../utils/contactFormMail');

const PW = 'Password1!';
const DOMAIN = '@platschools.example.com';
const CODES = /^PSCH/;

let app;
let Account;
let AccountDomain;
let ContactLead;
let SupportRequest;
let User;
let root;
let boss;

const call = (method, path, body, { token = boss, code } = {}) => {
  let r = request(app)[method](`/api${path}`).set('Host', 'localhost');
  if (token) r = r.set('Authorization', `Bearer ${token}`);
  if (code) r = r.set('X-Account-Code', code);
  return body ? r.send(body) : r;
};
const login = (name, code) => call('post', '/auth/login', { email: `${name}${DOMAIN}`, password: PW }, { token: null, code });
const create = (over = {}) =>
  call('post', '/platform/accounts', { name: 'Hill School', code: 'PSCH1', institutionMode: 'school', timezone: 'Asia/Kolkata', ...over });

async function clean() {
  const ids = (await Account.find({ code: CODES }).select('_id').lean()).map((a) => a._id);
  const users = (await User.find({ email: /@platschools\.example\.com$/ }).select('_id').lean()).map((u) => u._id);
  await Promise.all([
    Account.deleteMany({ code: CODES }),
    AccountDomain.deleteMany({ host: /platschools/ }),
    ContactLead.deleteMany({ email: /@platschools\.example\.com$/ }),
    SupportRequest.deleteMany({}),
    User.deleteMany({ _id: { $in: users } }),
    require('../../../models/pseudonym.model').deleteMany({ userId: { $in: users } }),
    require('../../../models/accountUser.model').deleteMany({ userId: { $in: users } }),
    require('../../../models/accountInvite.model').deleteMany({ rootAccountId: { $in: ids } }),
  ]);
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  Account = require('../../../models/account.model');
  AccountDomain = require('../../../models/accountDomain.model');
  ContactLead = require('../../../models/contactLead.model');
  SupportRequest = require('../../../models/support/supportRequest.model');
  User = require('../../../models/user.model');
  await SupportRequest.init();
});

beforeEach(async () => {
  await clean();
  clearTenantCache();
  sendPlatformMail.mockClear();
  sendPlatformMail.mockResolvedValue({ success: true });
  root = await ensureDefaultRootAccount();
  await User.create({ firstName: 'Pat', lastName: 'Boss', email: `boss${DOMAIN}`, password: PW, role: 'platform_admin', rootAccountId: root._id, accountId: root._id });
  boss = (await login('boss')).body.token;
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('creating a school', () => {
  it.each([
    ['a weak password', { adminEmail: `a${DOMAIN}`, adminPassword: 'abc' }, 400],
    ['a wrong admin email', { adminEmail: 'nope', adminPassword: PW }, 400],
    ['a password without an email', { adminPassword: PW }, 400],
    ['an address another school has', { host: 'localhost' }, 409],
    ['a code with spaces', { code: 'PSCH 1' }, 400],
    ['a code that is a pattern', { code: { $ne: 1 } }, 400],
    ['an unknown time zone', { timezone: 'Mars/Base' }, 400],
    ['an unknown type', { institutionMode: 'zoo' }, 400],
  ])('refuses %s and leaves nothing behind', async (_, over, status) => {
    const before = await Account.countDocuments();
    expect((await create(over)).status).toBe(status);
    expect(await Account.countDocuments()).toBe(before);
  });

  it('takes everything back when a later step fails, so the code can be used again', async () => {
    const spy = jest.spyOn(User, 'create').mockRejectedValueOnce(new Error('database went away'));
    expect((await create({ adminEmail: `head${DOMAIN}`, adminPassword: PW })).status).toBe(500);
    spy.mockRestore();
    expect(await Account.exists({ code: 'PSCH1' })).toBeNull();
    expect((await create({ adminEmail: `head${DOMAIN}`, adminPassword: PW })).status).toBe(201);
    expect((await login('head', 'PSCH1')).status).toBe(200);
  });

  it('invites the first admin when no password is given, and the invitation signs them in to the right school', async () => {
    const made = await create({ adminEmail: `head${DOMAIN}` });
    expect(made.status).toBe(201);
    const { invite, account } = made.body.data;
    expect(invite.emailed).toBe(true);
    expect(sendPlatformMail).toHaveBeenCalledWith(expect.objectContaining({ to: `head${DOMAIN}` }));

    const token = new URL(invite.inviteUrl).searchParams.get('token');
    const preview = await call('get', `/auth/invites/${token}`, null, { token: null });
    expect(preview.body.data).toMatchObject({ role: 'admin', school: { name: 'Hill School', code: 'PSCH1' } });
    expect((await call('get', `/platform/accounts/${account._id}`)).body.data).toMatchObject({ admins: [], invites: [{ email: `head${DOMAIN}` }] });

    const accepted = await call('post', '/auth/accept-invite', { token, firstName: 'Asha', lastName: 'Rao', password: PW }, { token: null });
    expect(accepted.status).toBe(201);
    expect((await login('head', 'PSCH1')).body.user.role).toBe('admin');
    const after = (await call('get', `/platform/accounts/${account._id}`)).body.data;
    expect(after.admins[0]).toMatchObject({ name: 'Asha Rao' });
    expect(after.invites).toEqual([]);
  });

  it('closes the enquiry it came from', async () => {
    const lead = await ContactLead.create({ name: 'Asha Rao', email: `lead${DOMAIN}`, organization: 'Hill School', jobTitle: 'Head', userCount: '300' });
    expect((await call('get', '/platform/overview')).body.data.enquiries.rows[0]).toMatchObject({ organization: 'Hill School', status: 'new' });
    expect((await call('patch', `/platform/leads/${lead._id}`, { status: 'contacted' })).body.data.status).toBe('contacted');
    await create({ leadId: String(lead._id) });
    expect((await call('get', '/platform/overview')).body.data.enquiries.total).toBe(0);
    expect((await ContactLead.findById(lead._id)).status).toBe('provisioned');
    expect((await call('patch', `/platform/leads/${lead._id}`, { status: 'new' })).status).toBe(400);
  });
});

describe('admin invitations', () => {
  it('still gives a link when no email can be sent, and only the newest link works', async () => {
    const { _id: id } = (await create()).body.data.account;
    sendPlatformMail.mockResolvedValue({ success: false });
    const first = (await call('post', `/platform/accounts/${id}/admin-invites`, { email: `head${DOMAIN}` })).body.data;
    expect(first.emailed).toBe(false);
    const second = (await call('post', `/platform/accounts/${id}/admin-invites`, { email: `head${DOMAIN}` })).body.data;
    const tokenOf = (i) => new URL(i.inviteUrl).searchParams.get('token');
    expect((await call('get', `/auth/invites/${tokenOf(first)}`, null, { token: null })).status).toBe(404);
    expect((await call('get', `/auth/invites/${tokenOf(second)}`, null, { token: null })).status).toBe(200);

    const { invites } = (await call('get', `/platform/accounts/${id}`)).body.data;
    expect((await call('delete', `/platform/accounts/${id}/admin-invites/${invites[0].id}`)).status).toBe(200);
    expect((await call('get', `/auth/invites/${tokenOf(second)}`, null, { token: null })).status).toBe(404);
  });

  it('refuses an email that already has a login there', async () => {
    const { _id: id } = (await create({ adminEmail: `head${DOMAIN}`, adminPassword: PW })).body.data.account;
    expect((await call('post', `/platform/accounts/${id}/admin-invites`, { email: `head${DOMAIN}` })).status).toBe(409);
  });
});

describe('editing and suspending', () => {
  let id;
  let head;
  beforeEach(async () => {
    id = (await create({ adminEmail: `head${DOMAIN}`, adminPassword: PW })).body.data.account._id;
    head = (await login('head', 'PSCH1')).body.token;
  });

  it('answers wrong values with 400 and an unknown school with 404', async () => {
    for (const body of [{ name: ' ' }, { institutionMode: 'zoo' }, { planCode: 'gold' }, { timezone: 'Mars/Base' }]) {
      expect((await call('patch', `/platform/accounts/${id}`, body)).status).toBe(400);
    }
    expect((await call('put', `/platform/accounts/${id}/quota`, { maxSeats: 0 })).status).toBe(400);
    expect((await call('get', '/platform/accounts/abc')).status).toBe(404);
    expect((await call('patch', '/platform/accounts/abc', { name: 'X' })).status).toBe(404);
  });

  it('keeps a raised limit when the same plan is saved again, and takes the new limit with a new plan', async () => {
    await call('put', `/platform/accounts/${id}/quota`, { maxSeats: 900 });
    expect((await call('put', `/platform/accounts/${id}/quota`, { planCode: 'standard' })).body.data.maxSeats).toBe(900);
    expect((await call('put', `/platform/accounts/${id}/quota`, { planCode: 'starter' })).body.data.maxSeats).toBe(200);
    expect((await call('put', `/platform/accounts/${id}/quota`, { planCode: 'enterprise', maxSeats: 3000 })).body.data.maxSeats).toBe(3000);
  });

  it('shuts everyone out while suspended, says why, and lets them back in', async () => {
    const asHead = (code) => call('get', '/courses', null, { token: head, code });
    expect((await asHead('PSCH1')).status).toBe(200);
    expect((await call('patch', `/platform/accounts/${id}`, { workflowState: 'suspended' })).status).toBe(200);

    for (const res of [await asHead('PSCH1'), await asHead(), await login('head', 'PSCH1')]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('INSTITUTION_SUSPENDED');
    }
    expect((await login('boss')).status).toBe(200);

    await call('patch', `/platform/accounts/${id}`, { workflowState: 'active' });
    expect((await asHead('PSCH1')).status).toBe(200);
    const { changes } = (await call('get', `/platform/accounts/${id}`)).body.data;
    expect(changes.map((c) => c.action)).toEqual(['restored', 'suspended', 'created']);
    expect(changes[0].by).toBe('Pat Boss');
  });

  it('never suspends the school that MySl8te admins sign in through', async () => {
    expect((await call('patch', `/platform/accounts/${root._id}`, { workflowState: 'suspended' })).status).toBe(400);
    expect((await call('post', `/platform/accounts/${root._id}/offboard`, {})).status).toBe(400);
    expect((await Account.findById(root._id)).workflowState).toBe('active');
    await create();
    const list = (await call('get', '/platform/accounts')).body.data;
    expect(list.find((a) => a._id === String(root._id)).holdsPlatformAdmins).toBe(true);
    expect(list.find((a) => a.code === 'PSCH1').holdsPlatformAdmins).toBe(false);
  });

  it('is closed to school admins', async () => {
    const as = { token: head, code: 'PSCH1' };
    for (const [m, p] of [
      ['get', '/platform/overview'],
      ['get', `/platform/accounts/${id}`],
      ['post', `/platform/accounts/${id}/admin-invites`],
      ['delete', `/platform/accounts/${id}/admin-invites/${id}`],
      ['patch', `/platform/leads/${id}`],
    ]) {
      expect((await call(m, p, m === 'get' ? null : { email: `x${DOMAIN}` }, as)).status).toBe(403);
    }
  });
});

describe('requests on Home', () => {
  it('puts requests a school passed on first, keeps late ones apart, and says how each arrived', async () => {
    const { _id: id } = (await create({ adminEmail: `head${DOMAIN}`, adminPassword: PW })).body.data.account;
    const past = new Date(Date.now() - 3600e3);
    const base = { rootAccountId: id, topic: 'fees', level: 'platform', messages: [{ from: 'requester', body: 'x' }] };
    await SupportRequest.create([
      { ...base, number: 9001, subject: 'Passed on', escalatedAt: past, escalatedBy: 'school' },
      { ...base, number: 9002, subject: 'School was late', escalatedAt: past, escalatedBy: 'late' },
      { ...base, number: 9003, subject: 'From an admin, late', dueAt: past },
      { ...base, number: 9004, subject: 'From an admin, on time', dueAt: new Date(Date.now() + 3600e3) },
      { ...base, number: 9005, subject: 'Still at the school', level: 'school' },
      { ...base, number: 9006, subject: 'Solved', escalatedAt: past, status: 'solved' },
    ]);
    const { tickets, schools } = (await call('get', '/platform/overview')).body.data;
    expect(tickets.open).toBe(4);
    expect(tickets.passedOn.total).toBe(2);
    expect(Object.fromEntries(tickets.passedOn.rows.map((r) => [r.number, r.escalatedBy]))).toEqual({ 9001: 'school', 9002: 'late' });
    expect(tickets.late.rows.map((r) => r.number)).toEqual([9003]);
    expect(schools.find((s) => s._id === id).stats).toMatchObject({ people: 1, admins: 1, ticketsWithSchool: 1, ticketsWithUs: 4 });

    const desk = (await call('get', '/support/desk?view=escalated')).body.data;
    expect(desk.requests.map((r) => r.number).sort()).toEqual([9001, 9002]);
    expect(desk.counts.escalated).toBe(2);
  });
});
