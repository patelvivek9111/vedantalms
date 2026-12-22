// Fees: structures, concessions, receipts, late fees, dues, ledger, hold, Tally, online payment.
const crypto = require('crypto');
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sisfees.example.com';
const YEAR = '2027-28';
const iso = (d) => d.toISOString().slice(0, 10);
const daysFromNow = (n) => iso(new Date(Date.now() + n * 86400000));

let app;
let User;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put') };
};

async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
  return { user, token: res.body.token };
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  models = {};
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'feeSettings', 'feeHead', 'feeStructure', 'feeConcession', 'feeDemand', 'feePayment', 'feeOrder', 'feeHold', 'sisCounter']) {
    models[m] = require(`../../../models/sis/${m}.model`);
  }
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  await Promise.all([User.deleteMany({ email: /@sisfees\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  u.admin = await makeUser('admin', 'admin');
  u.acct = await makeUser('acct', 'accountant');
  u.office = await makeUser('office', 'registrar');
  u.teacher = await makeUser('teacher', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisfees\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

/** Class 4: Asha and her younger brother Ravi (class 2 is not billed); tuition ₹10,000 + transport ₹2,000 (18% GST). */
async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const asha = await models.studentRecord.create({ ...t, admissionNumber: 'F-1', firstName: 'Asha', classLevel: '4', section: 'A' });
  const ravi = await models.studentRecord.create({ ...t, admissionNumber: 'F-2', firstName: 'Ravi', classLevel: '4', section: 'B' });
  const mom = await models.guardian.create({ ...t, firstName: 'Mom', email: `mom${DOMAIN}`, userId: u.parent.user._id });
  for (const s of [asha, ravi]) await models.guardianLink.create({ ...t, studentId: s._id, guardianId: mom._id, relationship: 'mother', isFeePayer: true });
  const a = as(u.acct.token);
  const tuition = (await a.post('/api/fees/heads').send({ name: 'Tuition' })).body.data;
  const transport = (await a.post('/api/fees/heads').send({ name: 'Transport', gstRate: 18 })).body.data;
  const structure = await a.post('/api/fees/structures').send({
    name: 'Class 4', academicYear: YEAR, classLevels: ['4'],
    instalments: [
      { label: 'Term 1', dueDate: daysFromNow(-10), lines: [{ feeHeadId: tuition._id, amount: 600000 }, { feeHeadId: transport._id, amount: 100000 }] },
      { label: 'Term 2', dueDate: daysFromNow(60), lines: [{ feeHeadId: tuition._id, amount: 400000 }, { feeHeadId: transport._id, amount: 100000 }] },
    ],
    lateFee: { mode: 'per_day', amount: 1000, graceDays: 5, cap: 20000 },
  });
  expect(structure.status).toBe(201);
  return { asha, ravi, tuition, transport, structure: structure.body.data };
}

describe('Fees', () => {
  it('bills a class, applies concessions and sibling discounts', async () => {
    const { asha, ravi, tuition, structure } = await setup();
    const a = as(u.acct.token);
    const applied = (await a.post(`/api/fees/structures/${structure._id}/apply`)).body.data;
    expect(applied).toEqual({ students: 2, bills: 4 });
    // Applying again adds nothing.
    expect((await a.post(`/api/fees/structures/${structure._id}/apply`)).body.data.bills).toBe(0);

    let ledger = (await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data;
    // Term 1: 6000 + 1000 + 18% GST on 1000 = 7180.
    expect(ledger.bills[0].total).toBe(718000);
    expect(ledger.summary.billed).toBe(718000 + 518000);

    // 50% scholarship on tuition.
    const c = await a.post('/api/fees/concessions').send({ studentId: asha._id, academicYear: YEAR, type: 'scholarship', mode: 'percent', value: 50, feeHeadIds: [tuition._id], reason: 'Merit' });
    expect(c.status).toBe(201);
    ledger = (await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data;
    expect(ledger.bills[0].total).toBe(418000);

    const sib = await a.get('/api/fees/siblings');
    expect(sib.body.data).toHaveLength(1);
    const res = (await a.post('/api/fees/siblings/apply').send({ academicYear: YEAR, percent: 10 })).body.data;
    expect(res).toEqual({ families: 1, added: 1 });
    expect((await a.post('/api/fees/siblings/apply').send({ academicYear: YEAR, percent: 10 })).body.data.added).toBe(0);
    const discounted = (await models.feeConcession.find({ type: 'sibling' }).lean()).map((x) => String(x.studentId));
    expect(discounted).toHaveLength(1);
    expect([String(asha._id), String(ravi._id)]).toContain(discounted[0]);
  });

  it('takes counter payments with late fee first, numbers receipts, and reverses a bounced cheque', async () => {
    const { asha, structure } = await setup();
    const a = as(u.acct.token);
    await a.post(`/api/fees/structures/${structure._id}/apply`);
    // Term 1 is 10 days late with 5 grace days: ₹10 x 5 = ₹50 late fee.
    let ledger = (await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data;
    expect(ledger.summary.lateFeeDue).toBe(5000);

    expect((await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 100000, mode: 'cheque' })).status).toBe(400);
    const pay = await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 205000, mode: 'cash', payerName: 'Mom' });
    expect(pay.status).toBe(201);
    const r = pay.body.data;
    expect(r.receiptNumber).toMatch(/^RCPT\/\d{4}\/00001$/);
    expect(r.allocations[0]).toMatchObject({ lateFee: 5000, amount: 200000 });
    expect(r.gst.lines.find((l) => l.name === 'Transport').gst).toBeGreaterThan(0);

    // Pay the rest of term 1 by cheque, then it bounces.
    ledger = (await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data;
    expect(ledger.bills[0].balance).toBe(518000);
    expect(ledger.summary.lateFeeDue).toBe(0);
    const cheque = (await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 518000, mode: 'cheque', reference: '000123', demandIds: [ledger.bills[0]._id] })).body.data;
    expect(cheque.receiptNumber).toMatch(/00002$/);
    expect((await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data.bills[0].status).toBe('paid');
    expect((await a.post(`/api/fees/payments/${cheque._id}/void`).send({ status: 'bounced', reason: 'Insufficient funds' })).status).toBe(200);
    ledger = (await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data;
    expect(ledger.bills[0]).toMatchObject({ status: 'partial', balance: 518000 });
    expect((await a.post(`/api/fees/payments/${cheque._id}/void`).send({ status: 'cancelled', reason: 'x' })).status).toBe(409);

    // More than is due is refused.
    expect((await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 99999999, mode: 'cash' })).body.code).toBe('OVERPAYMENT');

    // Running balance in the ledger ends at what is still owed.
    const entries = ledger.entries;
    expect(entries[entries.length - 1].balance).toBe(ledger.summary.balance);
  });

  it('keeps each role to its part of the fees desk', async () => {
    const { asha, structure } = await setup();
    await as(u.acct.token).post(`/api/fees/structures/${structure._id}/apply`);
    expect((await as(u.office.token).get('/api/fees/dues')).status).toBe(200);
    expect((await as(u.office.token).post('/api/fees/payments').send({ studentId: asha._id, amount: 100, mode: 'cash' })).status).toBe(403);
    expect((await as(u.teacher.token).get('/api/fees/dues')).status).toBe(403);
    expect((await as(u.parent.token).get('/api/fees/dues')).status).toBe(403);
    // Accountants reach the fees desk but nothing else.
    for (const p of ['/api/sis/students', '/api/courses', '/api/parent/children']) expect((await as(u.acct.token).get(p)).status).toBe(403);
    expect((await as(u.acct.token).get('/api/fees/students?search=Ash')).body.data.map((s) => s.firstName)).toEqual(['Asha']);
    // Waivers, bill cancels and holds are the school admin's.
    const bill = (await as(u.acct.token).get(`/api/fees/students/${asha._id}/ledger`)).body.data.bills[0];
    expect((await as(u.acct.token).post(`/api/fees/bills/${bill._id}/waive`).send({ reason: 'x' })).status).toBe(403);
    expect((await as(u.acct.token).post(`/api/fees/students/${asha._id}/hold`).send({ action: 'hold' })).status).toBe(403);
    expect((await as(u.admin.token).post(`/api/fees/bills/${bill._id}/waive`).send({ lateFeeOnly: true, reason: 'Hospital stay' })).status).toBe(200);
    expect((await as(u.acct.token).get(`/api/fees/students/${asha._id}/ledger`)).body.data.summary.lateFeeDue).toBe(0);
  });

  it('never touches another school’s students, bills or receipts', async () => {
    const { asha } = await setup();
    const otherRoot = new mongoose.Types.ObjectId();
    const t = { rootAccountId: otherRoot, accountId: otherRoot };
    const fs = await models.studentRecord.create({ ...t, admissionNumber: 'X', firstName: 'Foreign', classLevel: '4' });
    const fd = await models.feeDemand.create({ ...t, studentId: fs._id, academicYear: YEAR, label: 'X', dueDate: new Date(), lines: [], total: 100000 });
    const fp = await models.feePayment.create({ ...t, receiptNumber: 'X/1', studentId: fs._id, paidOn: new Date(), mode: 'cash', amount: 100 });
    const a = as(u.acct.token);
    expect((await a.get(`/api/fees/students/${fs._id}/ledger`)).status).toBe(404);
    expect((await a.post('/api/fees/payments').send({ studentId: fs._id, amount: 100, mode: 'cash' })).status).toBe(404);
    expect((await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 100, mode: 'cash', demandIds: [fd._id] })).body.code).toBe('OVERPAYMENT');
    expect((await a.get(`/api/fees/payments/${fp._id}`)).status).toBe(404);
    expect((await a.post(`/api/fees/payments/${fp._id}/void`).send({ status: 'cancelled', reason: 'x' })).status).toBe(404);
    expect((await as(u.admin.token).post(`/api/fees/bills/${fd._id}/waive`).send({ reason: 'x' })).status).toBe(404);
    expect((await a.get('/api/fees/dues')).body.data.rows.find((r) => r.student.firstName === 'Foreign')).toBeUndefined();
    expect((await a.get('/api/fees/students?search=Foreign')).body.data).toHaveLength(0);
  });

  it('lists dues, sends reminders once a day, puts a hold, and exports to Tally', async () => {
    const { asha, structure } = await setup();
    const a = as(u.acct.token);
    await a.post(`/api/fees/structures/${structure._id}/apply`);
    const dues = (await a.get('/api/fees/dues')).body.data;
    expect(dues.students).toBe(2);
    expect(dues.rows[0].contact.firstName).toBe('Mom');
    const rem = (await a.post('/api/fees/reminders').send({})).body.data;
    expect(rem).toMatchObject({ students: 2, inApp: 2, emails: 2 });
    expect((await a.post('/api/fees/reminders').send({})).body.data.students).toBe(0);

    await a.put('/api/fees/settings').send({ holdThreshold: 100000, gstin: '29ABCDE1234F1Z5' });
    expect((await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data.hold.onHold).toBe(true);
    await as(u.admin.token).post(`/api/fees/students/${asha._id}/hold`).send({ action: 'release', reason: 'Promised to pay' });
    expect((await a.get(`/api/fees/students/${asha._id}/ledger`)).body.data.hold.onHold).toBe(false);

    await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 300000, mode: 'upi', reference: 'UTR1' });
    const tally = await a.get(`/api/fees/export/tally?from=${daysFromNow(-1)}&to=${daysFromNow(0)}`);
    expect(tally.status).toBe(200);
    expect(tally.text).toContain('<VOUCHER VCHTYPE="Receipt"');
    expect(tally.text).toContain('<LEDGERNAME>Tuition</LEDGERNAME>');
    expect(tally.text).toContain('<LEDGERNAME>Output CGST</LEDGERNAME>');
    expect(tally.text).toContain('<LEDGERNAME>Bank</LEDGERNAME>');
    const csv = await a.get(`/api/fees/export/tally?from=${daysFromNow(-1)}&to=${daysFromNow(0)}&format=csv`);
    expect(csv.text.split('\r\n')[0]).toBe('"Date","Voucher No","Ledger","Debit","Credit","Narration"');
    const sum = (await a.get('/api/fees/summary')).body.data;
    expect(sum.collected).toBe(300000);
  });

  it('shows parents their own child’s fees and takes verified online payments once', async () => {
    const { asha, structure } = await setup();
    await as(u.acct.token).post(`/api/fees/structures/${structure._id}/apply`);
    const otherKid = await models.studentRecord.create({ rootAccountId: rootA._id, accountId: rootA._id, admissionNumber: 'F-9', firstName: 'NotMine', classLevel: '4' });
    const p = as(u.parent.token);
    const mine = (await p.get(`/api/parent/children/${asha._id}/fees`)).body.data;
    expect(mine.bills).toHaveLength(2);
    expect(mine.concessions).toEqual([]);
    expect(mine.online).toBe(false);
    expect((await p.get(`/api/parent/children/${otherKid._id}/fees`)).status).toBe(404);
    expect((await p.post(`/api/parent/children/${asha._id}/fees/orders`).send({})).body.code).toBe('GATEWAY_NOT_SET_UP');

    process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
    process.env.RAZORPAY_KEY_SECRET = 'secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'hook';
    const realFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'order_1' }) });
    try {
      const order = await p.post(`/api/parent/children/${asha._id}/fees/orders`).send({ demandIds: [mine.bills[0]._id] });
      expect(order.status).toBe(201);
      expect(order.body.data.amount).toBe(718000 + 5000);
      const sig = (o, pid) => crypto.createHmac('sha256', 'secret').update(`${o}|${pid}`).digest('hex');
      expect((await p.post('/api/parent/fees/verify').send({ orderId: 'order_1', paymentId: 'pay_1', signature: 'bad' })).status).toBe(400);
      const ok = await p.post('/api/parent/fees/verify').send({ orderId: 'order_1', paymentId: 'pay_1', signature: sig('order_1', 'pay_1') });
      expect(ok.status).toBe(200);
      // The webhook for the same payment does not record it twice.
      const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1' } } } });
      const hookSig = crypto.createHmac('sha256', 'hook').update(raw).digest('hex');
      expect((await request(app).post('/api/public/payments/razorpay/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', 'nope').send(raw)).status).toBe(400);
      const hook = await request(app).post('/api/public/payments/razorpay/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', hookSig).send(raw);
      expect(hook.status).toBe(200);
      expect(await models.feePayment.countDocuments({ 'gateway.paymentId': 'pay_1' })).toBe(1);
      const after = (await p.get(`/api/parent/children/${asha._id}/fees`)).body.data;
      expect(after.bills[0].status).toBe('paid');
      const receipt = await p.get(`/api/parent/children/${asha._id}/fees/receipts/${after.payments[0]._id}`);
      expect(receipt.status).toBe(200);
      expect((await p.get(`/api/parent/children/${otherKid._id}/fees/receipts/${after.payments[0]._id}`)).status).toBe(404);
    } finally {
      global.fetch = realFetch;
    }
  });
  it('never loses an online payment that arrives after the bills were paid at the counter', async () => {
    const { asha, structure, tuition } = await setup();
    const a = as(u.acct.token);
    await a.post(`/api/fees/structures/${structure._id}/apply`);
    const p = as(u.parent.token);
    const bills = (await p.get(`/api/parent/children/${asha._id}/fees`)).body.data.bills;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
    process.env.RAZORPAY_KEY_SECRET = 'secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'hook';
    const realFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'order_late' }) });
    try {
      const order = await p.post(`/api/parent/children/${asha._id}/fees/orders`).send({ demandIds: [bills[0]._id] });
      expect(order.status).toBe(201);
      // Meanwhile the same bill is paid in cash at the counter.
      const cash = await a.post('/api/fees/payments').send({ studentId: asha._id, amount: order.body.data.amount, mode: 'cash', demandIds: [bills[0]._id] });
      expect(cash.status).toBe(201);

      const sig = crypto.createHmac('sha256', 'secret').update('order_late|pay_late').digest('hex');
      const verify = await p.post('/api/parent/fees/verify').send({ orderId: 'order_late', paymentId: 'pay_late', signature: sig });
      expect(verify.status).toBe(200);
      expect(verify.body.data.needsOffice).toBe(true);
      expect(verify.body.data.message).toMatch(/school office will confirm/);
      // The webhook for the same payment is answered with 200 so the gateway stops retrying.
      const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_late', order_id: 'order_late' } } } });
      const hookSig = crypto.createHmac('sha256', 'hook').update(raw).digest('hex');
      const hook = await request(app).post('/api/public/payments/razorpay/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', hookSig).send(raw);
      expect(hook.status).toBe(200);
      expect(await models.feePayment.countDocuments({ 'gateway.paymentId': 'pay_late' })).toBe(0);

      // The fees desk lists it.
      const list = (await as(u.office.token).get('/api/fees/online-to-check')).body.data;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ paymentId: 'pay_late', amount: order.body.data.amount });
      expect(list[0].student.name).toBe('Asha');
      // Office staff can look but not act; parents cannot see it at all.
      expect((await as(u.office.token).post(`/api/fees/online-to-check/${list[0]._id}/record`)).status).toBe(403);
      expect((await p.get('/api/fees/online-to-check')).status).toBe(403);

      // Nothing big enough is due yet, and "refunded" needs a note.
      expect((await a.post(`/api/fees/online-to-check/${list[0]._id}/record`)).body.code).toBe('NOTHING_DUE');
      expect((await a.post(`/api/fees/online-to-check/${list[0]._id}/refunded`).send({ note: ' ' })).status).toBe(400);

      // After the next bill is raised the money goes on it, with one receipt.
      expect((await a.post('/api/fees/charges').send({ studentId: asha._id, feeHeadId: tuition._id, amount: 300000, label: 'Books' })).status).toBe(201);
      const recorded = await a.post(`/api/fees/online-to-check/${list[0]._id}/record`);
      expect(recorded.status).toBe(200);
      expect(recorded.body.data.receiptId).toBeTruthy();
      expect(await models.feePayment.countDocuments({ 'gateway.paymentId': 'pay_late' })).toBe(1);
      expect((await a.get('/api/fees/online-to-check')).body.data).toHaveLength(0);
      expect((await models.feeOrder.findOne({ orderId: 'order_late' }).lean()).status).toBe('paid');
    } finally {
      global.fetch = realFetch;
    }
  });

  it('marks an online payment refunded with a note', async () => {
    const { asha, structure } = await setup();
    const a = as(u.acct.token);
    await a.post(`/api/fees/structures/${structure._id}/apply`);
    const order = await models.feeOrder.create({
      provider: 'razorpay', orderId: 'order_r', studentId: asha._id, amount: 5000, startedBy: u.parent.user._id,
      status: 'needs_office', paymentId: 'pay_r', paidAt: new Date(), rootAccountId: rootA._id, accountId: rootA._id,
    });
    const done = await a.post(`/api/fees/online-to-check/${order._id}/refunded`).send({ note: 'Refund rfnd_123' });
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('refunded');
    expect((await a.post(`/api/fees/online-to-check/${order._id}/refunded`).send({ note: 'again' })).status).toBe(409);
    expect((await a.get('/api/fees/online-to-check')).body.data).toHaveLength(0);
  });
});
