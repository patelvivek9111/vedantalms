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

/** The receipt for this gateway payment, if one was already made (by the checkout callback or the webhook). */
async function existingReceipt(tenantId, paymentId) {
  return FeePayment.findOne({ rootAccountId: tenantId, 'gateway.paymentId': paymentId }).select('_id').lean();
}

async function markPaid(order, paymentId, receiptId) {
  await FeeOrder.updateOne({ _id: order._id }, { $set: { status: 'paid', paymentId, feePaymentId: receiptId, paidAt: order.paidAt || new Date() } }).setOptions({ skipTenantScope: true });
}

/**
 * Record a captured payment once. Used by the checkout callback, the webhook and the Office.
 * It never loses money: if the payment cannot go on any bill, the order is kept as
 * "needs_office" so the fees desk lists it, and the parent is told the office will confirm it.
 */
async function recordPaid(orderId, paymentId, actorCtx) {
  const order = await FeeOrder.findOne({ provider: PROVIDER, orderId }).setOptions({ skipTenantScope: true });
  if (!order) throw httpError(404, 'Payment not found');
  if (order.status === 'paid') return { receiptId: order.feePaymentId, alreadyRecorded: true };
  if (order.status === 'refunded') return { receiptId: null, refunded: true };
  const tenantId = order.rootAccountId;
  const existing = await existingReceipt(tenantId, paymentId);
  if (existing) {
    await markPaid(order, paymentId, existing._id);
    return { receiptId: existing._id, alreadyRecorded: true };
  }
  const ctx = { tenantId, actorId: actorCtx?.actorId || order.startedBy, user: { role: 'admin' }, ip: actorCtx?.ip, requestId: actorCtx?.requestId };
  const base = { studentId: order.studentId, amount: order.amount, mode: 'online', reference: paymentId, paidOn: order.paidAt ? new Date(order.paidAt).toISOString() : undefined };
  const opts = { gateway: { provider: PROVIDER, orderId, paymentId } };
  const attempts = order.demandIds?.length ? [{ ...base, demandIds: order.demandIds }, base] : [base];
  let receipt = null;
  let lastErr = null;
  for (const body of attempts) {
    try {
      receipt = await fees.collect(ctx, body, opts);
      break;
    } catch (err) {
      // The other path (callback or webhook) recorded it at the same moment.
      if (err.code === 11000) {
        const other = await existingReceipt(tenantId, paymentId);
        if (other) {
          await markPaid(order, paymentId, other._id);
          return { receiptId: other._id, alreadyRecorded: true };
        }
      }
      // Bills changed since the order (paid at the counter meanwhile): try the oldest dues instead.
      if (!['OVERPAYMENT', 'CONFLICT'].includes(err.code) && err.code !== 11000) throw err;
      lastErr = err;
    }
  }
  if (receipt) {
    await markPaid(order, paymentId, receipt._id);
    return { receiptId: receipt._id };
  }
  const again = await existingReceipt(tenantId, paymentId);
  if (again) {
    await markPaid(order, paymentId, again._id);
    return { receiptId: again._id, alreadyRecorded: true };
  }
  await FeeOrder.updateOne(
    { _id: order._id, status: { $in: ['created', 'failed', 'needs_office'] } },
    {
      $set: {
        status: 'needs_office',
        paymentId,
        paidAt: order.paidAt || new Date(),
        officeNote: lastErr?.code === 'OVERPAYMENT' ? 'Paid online after the bills were already paid. Record it on another bill or refund it.' : 'The bills changed while this was being paid. Please check.',
      },
    }
  ).setOptions({ skipTenantScope: true });
  return {
    receiptId: null,
    needsOffice: true,
    message: 'We have received your payment. The school office will confirm it and the receipt will appear here soon.',
  };
}

// ——— Office: online payments that need a person ———

function tenantOid(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return new mongoose.Types.ObjectId(String(ctx.tenantId));
}

/** Online payments the gateway took that are not on any receipt yet. */
async function needsOffice(ctx) {
  const tenantId = tenantOid(ctx);
  const StudentRecord = require('../../models/sis/studentRecord.model');
  const orders = await FeeOrder.find({ rootAccountId: tenantId, status: 'needs_office' }).sort({ paidAt: 1 }).limit(200).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: orders.map((o) => o.studentId) } })
    .select('firstName lastName admissionNumber classLevel section')
    .lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  return orders.map((o) => {
    const s = byId.get(String(o.studentId));
    return {
      _id: o._id,
      orderId: o.orderId,
      paymentId: o.paymentId,
      amount: o.amount,
      paidAt: o.paidAt || o.updatedAt,
      note: o.officeNote,
      student: s
        ? { _id: s._id, name: [s.firstName, s.lastName].filter(Boolean).join(' '), admissionNumber: s.admissionNumber, classLabel: s.section ? `${s.classLevel}-${s.section}` : s.classLevel }
        : { _id: o.studentId, name: 'Student not found' },
    };
  });
}

async function needsOfficeOrder(ctx, id) {
  const tenantId = tenantOid(ctx);
  if (!mongoose.Types.ObjectId.isValid(String(id || ''))) throw httpError(400, 'Invalid payment');
  const order = await FeeOrder.findOne({ _id: id, rootAccountId: tenantId });
  if (!order) throw httpError(404, 'Payment not found');
  if (order.status !== 'needs_office') throw httpError(409, 'This payment has already been sorted out');
  return { tenantId, order };
}

/** Try again to put the money on the student's dues (for example after a new bill was raised). */
async function retryNeedsOffice(ctx, id) {
  const { order } = await needsOfficeOrder(ctx, id);
  const out = await recordPaid(order.orderId, order.paymentId, ctx);
  if (out.needsOffice) throw httpError(409, 'There is still nothing due for this student to put it on. Add the bill first, or mark it refunded.', 'NOTHING_DUE');
  await FeeOrder.updateOne({ _id: order._id }, { $set: { resolvedBy: ctx.actorId, resolvedAt: new Date() } }).setOptions({ skipTenantScope: true });
  return out;
}

/** The Office refunded the money from the gateway dashboard. */
async function markRefunded(ctx, id, { note } = {}) {
  const { tenantId, order } = await needsOfficeOrder(ctx, id);
  const text = String(note || '').trim();
  if (!text) throw httpError(400, 'Write a short note, for example the refund reference');
  order.status = 'refunded';
  order.officeNote = text.slice(0, 500);
  order.resolvedBy = ctx.actorId;
  order.resolvedAt = new Date();
  await order.save();
  const { recordAuditEvent } = require('../academicAudit.service');
  await recordAuditEvent({
    actorId: ctx.actorId,
    rootAccountId: tenantId,
    entityType: 'sis.fee_order',
    entityId: order._id,
    action: 'sis.fees.online_refunded',
    after: { orderId: order.orderId, paymentId: order.paymentId, amount: order.amount, note: order.officeNote },
    severity: 'warning',
    ip: ctx.ip,
    requestId: ctx.requestId,
  }).catch(() => {});
  return { _id: order._id, status: order.status };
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

module.exports = { enabled, startOrder, verifyCheckout, webhook, checkoutSignatureOk, webhookSignatureOk, recordPaid, needsOffice, retryNeedsOffice, markRefunded };
