/**
 * Opening fee balances when a school moves to MySl8te part-way through a year.
 *
 * The accountant exports "dues pending" from the old system (Fedena, Entab or a
 * spreadsheet) and uploads it: one row per student (or per student and fee), with
 * the amount still owed. Each row becomes one bill under the fee head "Previous dues",
 * so the dues list, reminders, receipts and the parent app pick it up like any other bill.
 * A preview checks every row first. Rows that match a bill already imported from the
 * same reference are skipped, so the same file can be uploaded twice safely.
 */
const FeeDemand = require('../../models/sis/feeDemand.model');
const FeeHead = require('../../models/sis/feeHead.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const { parseCsv, parseDate } = require('./peopleImport.service');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const MAX_ROWS = 10000;
const HEAD_NAME = 'Previous dues';

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}
const cell = (raw, keys) => {
  for (const k of keys) if (raw[k] != null && String(raw[k]).trim() !== '') return String(raw[k]).trim();
  return '';
};
function financialYear(d) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
/** "₹12,500.50", "12500.5" and "12,500" are all rupees; returns paise or null. */
function rupeesToPaise(v) {
  const t = String(v || '').replace(/[₹,\s]|rs\.?|inr/gi, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

async function importOpeningDues(ctx, { csvText, dryRun = true } = {}) {
  const r = permissionRole(ctx.user);
  if (!['admin', 'accountant'].includes(r)) throw httpError(403, 'Only the accountant or the school admin can import dues');
  const tenantId = ctx.tenantId;
  if (!tenantId) throw httpError(400, 'Institution context required');
  const rows = parseCsv(csvText);
  if (!rows.length) throw httpError(400, 'The file has no rows. Keep the header row and add one bill per row.');
  if (rows.length > MAX_ROWS) throw httpError(400, `Import up to ${MAX_ROWS} rows at a time; this file has ${rows.length}.`);

  const adms = [...new Set(rows.map((x) => cell(x, ['admission_number', 'admission_no', 'adm_no', 'admno'])).filter(Boolean))];
  const students = await StudentRecord.find({ rootAccountId: tenantId, admissionNumber: { $in: adms } }).select('_id admissionNumber firstName lastName').lean();
  const byAdm = new Map(students.map((s) => [s.admissionNumber, s]));
  const now = new Date();
  const built = rows.map((raw, i) => {
    const errors = [];
    const adm = cell(raw, ['admission_number', 'admission_no', 'adm_no', 'admno']);
    const s = byAdm.get(adm);
    if (!adm) errors.push('Admission number is missing');
    else if (!s) errors.push(`No student with admission number ${adm}. Import students first.`);
    const amount = rupeesToPaise(cell(raw, ['amount_due', 'balance', 'pending', 'pending_amount', 'due_amount', 'amount', 'outstanding']));
    if (amount === null) errors.push('Amount should be rupees, like 12500 or 12,500.50');
    else if (amount === 0) errors.push('Amount is zero');
    const dueRaw = cell(raw, ['due_date', 'last_date', 'date']);
    const parsed = parseDate(dueRaw);
    if (parsed.error) errors.push(parsed.error);
    const label = (cell(raw, ['label', 'fee', 'fee_name', 'particulars', 'fee_head', 'description']) || 'Previous dues').slice(0, 120);
    return {
      line: i + 2,
      admissionNumber: adm,
      name: s ? [s.firstName, s.lastName].filter(Boolean).join(' ') : '',
      studentId: s?._id,
      amount: amount || 0,
      label,
      dueDate: parsed.value || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
      ref: `opening:${adm}:${label.toLowerCase()}`,
      errors,
    };
  });
  const refs = built.filter((b) => !b.errors.length).map((b) => b.ref);
  const already = new Set((await FeeDemand.find({ rootAccountId: tenantId, note: { $in: refs } }).select('note').lean()).map((d) => d.note));
  const seen = new Set();
  for (const b of built) {
    if (b.errors.length) b.action = 'error';
    else if (already.has(b.ref)) b.action = 'skip';
    else if (seen.has(b.ref)) {
      b.errors.push('Same student and fee appear twice in this file');
      b.action = 'error';
    } else b.action = 'create';
    seen.add(b.ref);
  }
  const summary = {
    rows: built.length,
    create: built.filter((b) => b.action === 'create').length,
    skip: built.filter((b) => b.action === 'skip').length,
    errors: built.filter((b) => b.action === 'error').length,
    total: built.filter((b) => b.action === 'create').reduce((a, b) => a + b.amount, 0),
  };
  const report = built.map(({ line, admissionNumber, name, amount, label, action, errors }) => ({ line, admissionNumber, name, amount, label, action, errors }));
  if (dryRun) return { dryRun: true, summary, rows: report };

  let head = await FeeHead.findOne({ rootAccountId: tenantId, name: HEAD_NAME }).lean();
  if (!head) head = (await FeeHead.create({ rootAccountId: tenantId, accountId: tenantId, name: HEAD_NAME, code: 'PREV', ledgerName: 'Previous year dues' })).toObject();
  const docs = built
    .filter((b) => b.action === 'create')
    .map((b) => ({
      rootAccountId: tenantId,
      accountId: tenantId,
      studentId: b.studentId,
      academicYear: financialYear(b.dueDate),
      label: b.label,
      dueDate: b.dueDate,
      lines: [{ feeHeadId: head._id, name: HEAD_NAME, amount: b.amount, concession: 0, gstRate: 0, gst: 0, total: b.amount }],
      total: b.amount,
      note: b.ref,
    }));
  if (docs.length) await FeeDemand.insertMany(docs, { ordered: true });
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.fee_import', entityId: `${Date.now()}`, action: 'sis.fees.opening_dues_imported', after: summary, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { dryRun: false, summary, rows: report };
}

function templateCsv() {
  return 'admission_number,label,amount_due,due_date\nADM-2026-001,Term 1 tuition (old system),12500,30/06/2026\n';
}

module.exports = { importOpeningDues, templateCsv, rupeesToPaise };
