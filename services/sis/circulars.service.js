/**
 * Communication hub: circulars to the whole school, some classes, or staff, sent in the app and by
 * email (SMS and WhatsApp once the school's DLT and Meta accounts are connected), with read receipts,
 * templates and a delivery log.
 */
const mongoose = require('mongoose');
const Circular = require('../../models/sis/circular.model');
const CircularDelivery = require('../../models/sis/circularDelivery.model');
const MessageTemplate = require('../../models/sis/messageTemplate.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const { AUDIENCE_GROUPS, CHANNELS } = Circular;
const STAFF_ROLES = ['admin', 'registrar', 'accountant', 'teacher', 'teaching_assistant', 'department_admin'];
const MAX_RECIPIENTS = 20000;
const BATCH = 25;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function oid(value, label = 'id') {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw httpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}

function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return oid(ctx.tenantId, 'institution');
}

const isOffice = (user) => ['admin', 'registrar'].includes(permissionRole(user));
const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(' ');

/** SMS and WhatsApp need the school's own DLT / Meta accounts; until then those channels are skipped and logged. */
function providerReady(channel) {
  if (channel === 'sms') return Boolean(process.env.SMS_PROVIDER_KEY && process.env.SMS_DLT_ENTITY_ID);
  if (channel === 'whatsapp') return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
  return true;
}

function clean(body = {}) {
  const out = {};
  if (body.title !== undefined) out.title = String(body.title);
  if (body.body !== undefined) out.body = String(body.body);
  if (body.category !== undefined) out.category = body.category;
  if (body.scope !== undefined) out.scope = body.scope === 'classes' ? 'classes' : 'school';
  if (body.classGroupIds !== undefined) out.classGroupIds = (Array.isArray(body.classGroupIds) ? body.classGroupIds : []).map((id) => oid(id, 'class'));
  if (body.groups !== undefined) {
    out.groups = [...new Set((Array.isArray(body.groups) ? body.groups : []).filter((g) => AUDIENCE_GROUPS.includes(g)))];
    if (!out.groups.length) throw httpError(400, 'Choose who gets it: parents, students or staff');
  }
  if (body.channels !== undefined) {
    out.channels = [...new Set((Array.isArray(body.channels) ? body.channels : []).filter((c) => CHANNELS.includes(c)))];
    if (!out.channels.length) throw httpError(400, 'Choose at least one way to send it');
  }
  if (body.templateId) out.templateId = oid(body.templateId, 'template');
  return out;
}

/** Teachers may write to the parents and students of classes they are class teacher of. */
async function assertMayAddress(ctx, tenantId, doc) {
  if (doc.scope === 'classes') {
    if (!doc.classGroupIds?.length) throw httpError(400, 'Choose at least one class');
    const found = await ClassGroup.countDocuments({ rootAccountId: tenantId, _id: { $in: doc.classGroupIds } });
    if (found !== doc.classGroupIds.length) throw httpError(404, 'Class not found');
  }
  if (isOffice(ctx.user)) return;
  if (doc.scope !== 'classes') throw httpError(403, 'Only the Office can write to the whole school', 'OFFICE_ONLY');
  if ((doc.groups || []).includes('staff')) throw httpError(403, 'Only the Office can write to staff', 'OFFICE_ONLY');
  const mine = await ClassGroup.countDocuments({ rootAccountId: tenantId, _id: { $in: doc.classGroupIds }, classTeacherId: ctx.actorId });
  if (mine !== doc.classGroupIds.length) throw httpError(403, 'You can write only to classes you are class teacher of', 'NOT_YOUR_CLASS');
}

async function findOwnOr404(ctx, id) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId, _id: oid(id, 'circular') };
  if (!isOffice(ctx.user)) filter.createdBy = ctx.actorId;
  const doc = await Circular.findOne(filter);
  if (!doc) throw httpError(404, 'Circular not found');
  return doc;
}

async function list(ctx, { status } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (status) filter.status = String(status);
  if (!isOffice(ctx.user)) filter.createdBy = ctx.actorId;
  const rows = await Circular.find(filter).sort({ sentAt: -1, updatedAt: -1 }).limit(200).lean();
  const counts = await CircularDelivery.aggregate([
    { $match: { rootAccountId: tenantId, circularId: { $in: rows.map((r) => r._id) } } },
    { $group: { _id: '$circularId', total: { $sum: 1 }, read: { $sum: { $cond: [{ $ifNull: ['$readAt', false] }, 1, 0] } } } },
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c]));
  const classes = await ClassGroup.find({ rootAccountId: tenantId, _id: { $in: rows.flatMap((r) => r.classGroupIds || []) } }).lean();
  const label = new Map(classes.map((c) => [String(c._id), c.section ? `${c.classLevel}-${c.section}` : c.classLevel]));
  return rows.map((r) => ({
    ...r,
    classLabels: (r.classGroupIds || []).map((id) => label.get(String(id))).filter(Boolean),
    readCount: byId.get(String(r._id))?.read || 0,
    deliveredCount: byId.get(String(r._id))?.total || 0,
  }));
}

async function create(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const data = clean(body);
  const doc = new Circular({ groups: ['parents'], channels: ['in_app'], ...data, createdBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  await assertMayAddress(ctx, tenantId, doc);
  await doc.save();
  return doc.toObject();
}

async function update(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const doc = await findOwnOr404(ctx, id);
  if (doc.status !== 'draft') throw httpError(409, 'A sent circular cannot be changed. Send a correction instead.');
  doc.set(clean(body));
  await assertMayAddress(ctx, tenantId, doc);
  await doc.save();
  return doc.toObject();
}

async function remove(ctx, id) {
  const doc = await findOwnOr404(ctx, id);
  if (doc.status !== 'draft') throw httpError(409, 'A sent circular cannot be deleted');
  await Circular.deleteOne({ _id: doc._id, rootAccountId: doc.rootAccountId });
  return { ok: true };
}

/** Who a circular reaches, before it is sent. */
async function resolveRecipients(tenantId, doc) {
  let studentFilter = { rootAccountId: tenantId, status: 'enrolled' };
  let classes = [];
  if (doc.scope === 'classes') {
    classes = await ClassGroup.find({ rootAccountId: tenantId, _id: { $in: doc.classGroupIds } }).lean();
    if (!classes.length) return [];
    studentFilter = { ...studentFilter, $or: classes.map((c) => ({ classLevel: c.classLevel, section: c.section })) };
  }
  const out = [];
  const needStudents = doc.groups.includes('parents') || doc.groups.includes('students');
  const students = needStudents ? await StudentRecord.find(studentFilter).select('firstName lastName userId').lean() : [];
  const User = require('../../models/user.model');

  if (doc.groups.includes('parents') && students.length) {
    const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: students.map((s) => s._id) }, receivesCommunication: true }).lean();
    const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) } }).lean();
    const kids = new Map();
    for (const l of links) {
      const k = String(l.guardianId);
      if (!kids.has(k)) kids.set(k, []);
      kids.get(k).push(l.studentId);
    }
    for (const g of guardians) {
      out.push({ group: 'parents', userId: g.userId || null, guardianId: g._id, studentIds: kids.get(String(g._id)) || [], name: fullName(g), email: g.email || '', phone: g.phone || '' });
    }
  }
  if (doc.groups.includes('students') && students.length) {
    const ids = students.map((s) => s.userId).filter(Boolean);
    const users = await User.find({ _id: { $in: ids }, rootAccountId: tenantId }).select('email firstName lastName').setOptions({ skipTenantScope: true }).lean();
    const email = new Map(users.map((u) => [String(u._id), u.email]));
    for (const s of students) {
      out.push({ group: 'students', userId: s.userId || null, studentIds: [s._id], name: fullName(s), email: s.userId ? email.get(String(s.userId)) || '' : '', phone: '' });
    }
  }
  if (doc.groups.includes('staff')) {
    const filter = { rootAccountId: tenantId, role: { $in: STAFF_ROLES }, accountStatus: { $ne: 'suspended' } };
    if (doc.scope === 'classes') {
      const subjectTeachers = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: { $in: classes.map((c) => c._id) } }).distinct('teacherId');
      filter._id = { $in: [...classes.map((c) => c.classTeacherId).filter(Boolean), ...subjectTeachers.filter(Boolean)] };
    }
    const staff = await User.find(filter).select('firstName lastName email').setOptions({ skipTenantScope: true }).lean();
    for (const u of staff) out.push({ group: 'staff', userId: u._id, studentIds: [], name: fullName(u), email: u.email || '', phone: '' });
  }
  return out;
}

async function preview(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const doc = { groups: ['parents'], channels: ['in_app'], scope: 'school', classGroupIds: [], ...clean(body) };
  await assertMayAddress(ctx, tenantId, doc);
  const r = await resolveRecipients(tenantId, doc);
  return {
    total: r.length,
    byGroup: Object.fromEntries(AUDIENCE_GROUPS.map((g) => [g, r.filter((x) => x.group === g).length])),
    withAppLogin: r.filter((x) => x.userId).length,
    withEmail: r.filter((x) => x.email).length,
    withPhone: r.filter((x) => x.phone).length,
    smsReady: providerReady('sms'),
    whatsappReady: providerReady('whatsapp'),
  };
}

async function deliverOne(tenantId, circular, d, schoolName) {
  const results = [];
  for (const channel of circular.channels) {
    try {
      if (channel === 'in_app') {
        if (!d.userId) {
          results.push({ channel, status: 'skipped', reason: 'No app login' });
          continue;
        }
        const { createNotification } = require('../notification/notificationCreate.service');
        await createNotification(d.userId, {
          type: 'system',
          title: circular.title,
          message: circular.body.slice(0, 280),
          priority: circular.category === 'urgent' ? 'high' : 'medium',
          link: d.group === 'parents' ? '/parent' : `/inbox?folder=notices&n=${circular._id}`,
          metadata: { kind: 'sis_circular', circularId: String(circular._id) },
          dedupeKey: `sis-circular:${circular._id}:${d.userId}`,
        });
        results.push({ channel, status: 'sent' });
      } else if (channel === 'email') {
        if (!d.email) {
          results.push({ channel, status: 'skipped', reason: 'No email address' });
          continue;
        }
        const { sendEmail } = require('../../utils/emailService');
        const { escapeHtml } = require('../../utils/inviteEmailTemplate');
        const html = `<p><strong>${escapeHtml(schoolName)}</strong></p><h2>${escapeHtml(circular.title)}</h2><div style="white-space:pre-wrap">${escapeHtml(circular.body)}</div>`;
        const r = await sendEmail(d.email, `${schoolName}: ${circular.title}`, html, `${circular.title}\n\n${circular.body}`, { rootAccountId: tenantId });
        results.push(r?.success === false ? { channel, status: 'failed', reason: String(r.error || 'Email not sent').slice(0, 300) } : { channel, status: 'sent' });
      } else {
        // SMS / WhatsApp: provider adapters arrive with the school's DLT and Meta accounts.
        results.push({ channel, status: 'skipped', reason: providerReady(channel) ? 'Provider not connected yet' : `${channel === 'sms' ? 'SMS' : 'WhatsApp'} is not set up yet` });
      }
    } catch (err) {
      results.push({ channel, status: 'failed', reason: String(err.message || 'Error').slice(0, 300) });
    }
  }
  return results;
}

async function send(ctx, id) {
  const tenantId = tenantOf(ctx);
  const draft = await findOwnOr404(ctx, id);
  await assertMayAddress(ctx, tenantId, draft);
  const recipients = await resolveRecipients(tenantId, draft);
  if (!recipients.length) throw httpError(400, 'Nobody would get this circular. Check the classes and who it is for.', 'NO_RECIPIENTS');
  if (recipients.length > MAX_RECIPIENTS) throw httpError(400, `A circular can go to at most ${MAX_RECIPIENTS} people`);
  // Claim the draft so a double click cannot send it twice.
  const circular = await Circular.findOneAndUpdate(
    { _id: draft._id, rootAccountId: tenantId, status: 'draft' },
    { $set: { status: 'sent', sentBy: ctx.actorId, sentAt: new Date(), recipientCount: recipients.length } },
    { returnDocument: 'after' }
  ).lean();
  if (!circular) throw httpError(409, 'This circular was already sent');

  const docs = await CircularDelivery.insertMany(
    recipients.map((r) => ({ ...r, circularId: circular._id, rootAccountId: tenantId, accountId: tenantId })),
    { ordered: false }
  );
  const Account = require('../../models/account.model');
  const schoolName = (await Account.findById(tenantId).select('name').lean())?.name || 'School';
  const ops = [];
  for (let i = 0; i < docs.length; i += BATCH) {
    const chunk = docs.slice(i, i + BATCH);
    const results = await Promise.all(chunk.map((d) => deliverOne(tenantId, circular, d, schoolName)));
    chunk.forEach((d, j) => ops.push({ updateOne: { filter: { _id: d._id, rootAccountId: tenantId }, update: { $set: { channels: results[j] } } } }));
  }
  if (ops.length) await CircularDelivery.bulkWrite(ops, { ordered: false });
  await recordAuditEvent({
    actorId: ctx.actorId,
    entityType: 'sis.circular',
    entityId: circular._id,
    action: 'sis.circular.sent',
    after: { recipients: recipients.length, groups: circular.groups, channels: circular.channels, scope: circular.scope },
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: tenantId,
  });
  return report(ctx, circular._id);
}

/** Delivery log: totals per channel, read count, and each recipient. */
async function report(ctx, id, { page = 1, filter } = {}) {
  const tenantId = tenantOf(ctx);
  const circular = await findOwnOr404(ctx, id);
  const base = { rootAccountId: tenantId, circularId: circular._id };
  const all = await CircularDelivery.find(base).select('channels readAt group').lean();
  const channels = {};
  for (const c of circular.channels) channels[c] = { sent: 0, failed: 0, skipped: 0 };
  for (const d of all) for (const c of d.channels) if (channels[c.channel]) channels[c.channel][c.status] += 1;
  const q = { ...base };
  if (filter === 'unread') q.readAt = null;
  if (filter === 'failed') q['channels.status'] = 'failed';
  if (filter === 'no_login') q.userId = null;
  const p = Math.max(1, Number(page) || 1);
  const rows = await CircularDelivery.find(q).sort({ group: 1, name: 1 }).skip((p - 1) * 100).limit(100).lean();
  return {
    circular: circular.toObject(),
    total: all.length,
    read: all.filter((d) => d.readAt).length,
    channels,
    rows,
    page: p,
    pages: Math.max(1, Math.ceil((await CircularDelivery.countDocuments(q)) / 100)),
  };
}

// ——— Inbox (parents through the parent app; staff and students here) ———

async function inbox(ctx, { limit = 50 } = {}) {
  const tenantId = tenantOf(ctx);
  const deliveries = await CircularDelivery.find({ rootAccountId: tenantId, userId: ctx.actorId }).sort({ createdAt: -1 }).limit(Math.min(100, Number(limit) || 50)).lean();
  const circulars = await Circular.find({ rootAccountId: tenantId, _id: { $in: deliveries.map((d) => d.circularId) }, status: 'sent' }).select('title body category sentAt').lean();
  const byId = new Map(circulars.map((c) => [String(c._id), c]));
  return deliveries
    .filter((d) => byId.has(String(d.circularId)))
    .map((d) => ({ _id: d.circularId, deliveryId: d._id, studentIds: d.studentIds, readAt: d.readAt, ...byId.get(String(d.circularId)) }));
}

async function markRead(ctx, circularId) {
  const tenantId = tenantOf(ctx);
  const r = await CircularDelivery.updateMany(
    { rootAccountId: tenantId, userId: ctx.actorId, circularId: oid(circularId, 'circular'), readAt: null },
    { $set: { readAt: new Date() } }
  );
  return { updated: r.modifiedCount || 0 };
}

// ——— Templates ———

async function listTemplates(ctx) {
  return MessageTemplate.find({ rootAccountId: tenantOf(ctx) }).sort({ name: 1 }).lean();
}

async function saveTemplate(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const data = {};
  for (const k of ['name', 'title', 'body', 'category', 'dltTemplateId']) if (body[k] !== undefined) data[k] = body[k];
  if (id) {
    const doc = await MessageTemplate.findOne({ rootAccountId: tenantId, _id: oid(id, 'template') });
    if (!doc) throw httpError(404, 'Template not found');
    doc.set(data);
    await doc.save();
    return doc.toObject();
  }
  const doc = await MessageTemplate.create({ ...data, createdBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  return doc.toObject();
}

async function deleteTemplate(ctx, id) {
  const tenantId = tenantOf(ctx);
  const r = await MessageTemplate.deleteOne({ rootAccountId: tenantId, _id: oid(id, 'template') });
  if (!r.deletedCount) throw httpError(404, 'Template not found');
  return { ok: true };
}

module.exports = {
  list,
  create,
  update,
  remove,
  preview,
  send,
  report,
  inbox,
  markRead,
  listTemplates,
  saveTemplate,
  deleteTemplate,
  resolveRecipients,
};
