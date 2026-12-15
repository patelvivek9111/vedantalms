/**
 * Online fee payment through Razorpay (UPI, cards, net banking).
 * Needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET; without them online payment is off.
 * A payment is recorded only after its signature checks out, and only once (by the gateway's payment id).
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const FeeDemand = require('../../models/sis/feeDemand.model');
const FeeOrder = require('../../models/sis/feeOrder.model');
const FeePayment = require('../../models/sis/feePayment.model');
const fees = require('./fees.service');

const PROVIDER = 'razorpay';

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function enabled() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function checkoutSignatureOk(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '').update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqual(expected, signature);
}

function webhookSignatureOk(rawBody, signature) {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) return false;
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}

async function createGatewayOrder({ amount, receipt, notes }) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount, currency: 'INR', receipt, notes }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id) throw httpError(502, 'The payment gateway did not respond. Please try again.', 'GATEWAY_ERROR');
  return body;
}

/** A parent starts paying the chosen bills (or everything due). Amount includes late fees as of today. */
async function startOrder(ctx, studentId, { demandIds } = {}) {
  if (!enabled()) throw httpError(503, 'Online payment is not set up for this school yet. Please pay at the school office.', 'GATEWAY_NOT_SET_UP');
  const tenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));
  const filter = { rootAccountId: tenantId, studentId, status: { $in: ['open', 'partial'] } };
  if (Array.isArray(demandIds) && demandIds.length) filter._id = { $in: demandIds.filter((x) => mongoose.Types.ObjectId.isValid(String(x))).map((x) => new mongoose.Types.ObjectId(String(x))) };
  const demands = await FeeDemand.find(filter).sort({ dueDate: 1 }).lean();
  if (!demands.length) throw httpError(400, 'Nothing is due');
  const ledger = await fees.ledger(ctx, studentId, { forParent: true });
  const late = new Map(ledger.bills.map((b) => [String(b._id), b.lateFeeDue]));
  const amount = demands.reduce((a, d) => a + (d.total - d.paid - d.waived) + (late.get(String(d._id)) || 0), 0);
  if (amount < 100) throw httpError(400, 'The amount is too small to pay online');
  const ref = `F${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  const order = await createGatewayOrder({ amount, receipt: ref, notes: { rootAccountId: String(tenantId), studentId: String(studentId) } });
  await FeeOrder.create({ provider: PROVIDER, orderId: order.id, studentId, demandIds: demands.map((d) => d._id), amount, startedBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  return { provider: PROVIDER, keyId: process.env.RAZORPAY_KEY_ID, orderId: order.id, amount, currency: 'INR' };
}

/** Record a captured payment once. Used by the checkout callback and by the webhook. */
async function recordPaid(orderId, paymentId, actorCtx) {
  const order = await FeeOrder.findOne({ provider: PROVIDER, orderId }).setOptions({ skipTenantScope: true });
  if (!order) throw httpError(404, 'Payment not found');
  if (order.status === 'paid') return { receiptId: order.feePaymentId, alreadyRecorded: true };
  const tenantId = order.rootAccountId;
  const existing = await FeePayment.findOne({ rootAccountId: tenantId, 'gateway.paymentId': paymentId }).lean();
  if (existing) return { receiptId: existing._id, alreadyRecorded: true };
  const ctx = { tenantId, actorId: actorCtx?.actorId || order.startedBy, user: { role: 'admin' }, ip: actorCtx?.ip, requestId: actorCtx?.requestId };
  let receipt;
  try {
    receipt = await fees.collect(ctx, { studentId: order.studentId, amount: order.amount, mode: 'online', reference: paymentId, demandIds: order.demandIds }, { gateway: { provider: PROVIDER, orderId, paymentId } });
  } catch (err) {
    // Bills changed since the order (paid at the counter meanwhile): put the money on the oldest dues instead.
    if (err.code !== 'OVERPAYMENT' && err.code !== 'CONFLICT') throw err;
    receipt = await fees.collect(ctx, { studentId: order.studentId, amount: order.amount, mode: 'online', reference: paymentId }, { gateway: { provider: PROVIDER, orderId, paymentId } }).catch((e) => {
      if (e.code === 11000) return null;
      throw httpError(409, 'Payment received but it is more than what is due. The school office will adjust it.', 'NEEDS_OFFICE');
    });
  }
  if (receipt) {
    order.status = 'paid';
    order.paymentId = paymentId;
    order.feePaymentId = receipt._id;
    await order.save();
  }
  return { receiptId: receipt?._id || null };
}

async function verifyCheckout(ctx, { orderId, paymentId, signature } = {}) {
  if (!enabled()) throw httpError(503, 'Online payment is not set up', 'GATEWAY_NOT_SET_UP');
  if (!checkoutSignatureOk(orderId, paymentId, signature)) throw httpError(400, 'Payment could not be verified', 'BAD_SIGNATURE');
  const order = await FeeOrder.findOne({ provider: PROVIDER, orderId, rootAccountId: ctx.tenantId, startedBy: ctx.actorId }).lean();
  if (!order) throw httpError(404, 'Payment not found');
  return recordPaid(orderId, paymentId, ctx);
}

/** Razorpay webhook: payment.captured / order.paid. */
async function webhook(rawBody, signature) {
  if (!webhookSignatureOk(rawBody, signature)) throw httpError(400, 'Bad signature');
  const event = JSON.parse(rawBody.toString('utf8'));
  const payment = event?.payload?.payment?.entity;
  if (!['payment.captured', 'order.paid'].includes(event?.event) || !payment?.order_id || !payment?.id) return { ignored: true };
  return recordPaid(payment.order_id, payment.id, null);
}

module.exports = { enabled, startOrder, verifyCheckout, webhook, checkoutSignatureOk, webhookSignatureOk };
