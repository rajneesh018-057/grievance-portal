import { prisma } from '../db.js';
import { now } from '../clock.js';
import { SLA, AUTO_CLOSE_WORKING_DAYS, DUPLICATE_WINDOW_DAYS, DUPLICATE_THRESHOLD } from '../config.js';
import { loadHolidays } from '../holidays.js';
import { HttpError } from '../errors.js';
import { audit, updateGrievance } from '../audit.js';
import { notify, companyUserIds } from '../notify.js';
import { similarity } from '../similarity.js';
import { addWorkingDays, deadlineFrom, effectiveStartDate, extendDeadline, istDateStr, istEndOfDay, pausedWorkingDays } from '../calendar.js';

const CHAIN = (g) => [g.l1OfficerId, g.l2OfficerId, g.l3OfficerId];

export function assertAccess(g, user) {
  if (!g) throw new HttpError(404, 'Grievance not found');
  if (user.role === 'CONTRACTOR') {
    if (g.companyId !== user.companyId) throw new HttpError(404, 'Grievance not found'); // 404, not 403: do not reveal it exists
  } else if (user.role !== 'ADMIN') {
    if (!CHAIN(g).includes(user.id)) throw new HttpError(404, 'Grievance not found');
  }
}
const assertCurrentOfficer = (g, user) => {
  if (!['L1', 'L2', 'L3'].includes(user.role) || g.currentOfficerId !== user.id) {
    throw new HttpError(403, 'This grievance is not with you at the moment');
  }
};
const assertContractor = (g, user) => {
  if (user.role !== 'CONTRACTOR' || g.companyId !== user.companyId) throw new HttpError(403, 'Only the contractor can do this');
};
const need = (cond, msg) => {
  if (!cond) throw new HttpError(409, msg);
};

export async function lockGrievance(tx, id) {
  await tx.$queryRaw`SELECT id FROM "Grievance" WHERE id = ${id} FOR UPDATE`;
}

// Run an action on a grievance inside a transaction, serialised against the escalation sweep.
async function mutate(user, id, fn) {
  const at = await now();
  const holidays = await loadHolidays();
  return prisma.$transaction(async (tx) => {
    await lockGrievance(tx, id);
    const g = await tx.grievance.findUnique({ where: { id } });
    assertAccess(g, user);
    return fn({ tx, g, at, holidays });
  });
}

const makeNumber = (at, seq) => `GRV-${istDateStr(at).slice(0, 4)}-${String(seq).padStart(5, '0')}`;

export async function createGrievance(user, input, files = []) {
  if (user.role !== 'CONTRACTOR' || !user.companyId) throw new HttpError(403, 'Only contractors can raise grievances');
  const at = await now();
  const holidays = await loadHolidays();
  const pkg = await prisma.package.findUnique({ where: { id: input.packageId } });
  if (!pkg) throw new HttpError(422, 'Unknown package');
  const rule = await prisma.routingRule.findUnique({ where: { category_packageId: { category: input.category, packageId: input.packageId } } });
  if (!rule) throw new HttpError(422, 'No routing rule exists for this package and category. Ask the admin to add one.');
  if (input.linkedGrievanceId) {
    const linked = await prisma.grievance.findFirst({ where: { id: input.linkedGrievanceId, companyId: user.companyId } });
    if (!linked) throw new HttpError(404, 'The grievance you want to link was not found');
  }
  const { startDate, deadline } = deadlineFrom(at, SLA[1].resolve, holidays);
  const ackDueAt = istEndOfDay(addWorkingDays(startDate, SLA[1].ack, holidays));

  return prisma.$transaction(async (tx) => {
    const created = await tx.grievance.create({
      data: {
        companyId: user.companyId,
        raisedById: user.id,
        packageId: input.packageId,
        category: input.category,
        subject: input.subject,
        description: input.description,
        amount: input.amount ?? null,
        refNumber: input.refNumber || null,
        linkedGrievanceId: input.linkedGrievanceId || null,
        status: 'SUBMITTED',
        level: 1,
        l1OfficerId: rule.l1OfficerId,
        l2OfficerId: rule.l2OfficerId,
        l3OfficerId: rule.l3OfficerId,
        currentOfficerId: rule.l1OfficerId,
        raisedAt: at,
        slaStartDate: startDate,
        levelStartedAt: at,
        ackDueAt,
        originalDeadline: deadline,
        currentDeadline: deadline,
      },
    });
    const g = await tx.grievance.update({ where: { id: created.id }, data: { number: makeNumber(at, created.seq) } });
    if (files.length) {
      await tx.attachment.createMany({
        data: files.map((f) => ({ grievanceId: g.id, fileName: f.originalname, storedName: f.filename, mimeType: f.mimetype, size: f.size, uploadedById: user.id })),
      });
    }
    await audit(tx, { grievanceId: g.id, actor: user, action: 'created', field: 'status', newValue: 'SUBMITTED', at });
    await audit(tx, { grievanceId: g.id, actor: user, action: 'routed', field: 'currentOfficerId', newValue: rule.l1OfficerId, at });
    const recipients = [...(await companyUserIds(tx, g.companyId)), rule.l1OfficerId];
    await notify(tx, { grievanceId: g.id, recipientIds: recipients, at, subject: `Grievance ${g.number} submitted`, body: `Grievance ${g.number} ("${g.subject}") was submitted. Level 1 must acknowledge by ${istDateStr(ackDueAt)} and resolve by ${istDateStr(deadline)}.` });
    return g;
  });
}

export async function findDuplicates(user, { packageId, category, subject }) {
  const at = await now();
  const since = new Date(at.getTime() - DUPLICATE_WINDOW_DAYS * 86400000);
  const rows = await prisma.grievance.findMany({
    where: { companyId: user.companyId, packageId, category, raisedAt: { gte: since } },
    select: { id: true, number: true, subject: true, status: true, raisedAt: true },
    orderBy: { raisedAt: 'desc' },
  });
  return rows
    .map((r) => ({ ...r, similarity: Number(similarity(subject, r.subject).toFixed(2)) }))
    .filter((r) => r.similarity >= DUPLICATE_THRESHOLD)
    .sort((a, b) => b.similarity - a.similarity);
}

// ---- officer actions ----

export function acknowledge(user, id) {
  return mutate(user, id, async ({ tx, g, at }) => {
    assertCurrentOfficer(g, user);
    need(['SUBMITTED', 'REOPENED'].includes(g.status), 'Only a submitted or reopened grievance can be acknowledged');
    const u = await updateGrievance(tx, g, { status: 'ACKNOWLEDGED', acknowledgedAt: at }, { actor: user, action: 'acknowledged', at });
    await notify(tx, { grievanceId: g.id, recipientIds: await companyUserIds(tx, g.companyId), at, subject: `Grievance ${g.number} acknowledged`, body: `${user.name} acknowledged your grievance ${g.number}.` });
    return u;
  });
}

export function startReview(user, id) {
  return mutate(user, id, async ({ tx, g, at }) => {
    assertCurrentOfficer(g, user);
    need(['ACKNOWLEDGED', 'SUBMITTED', 'REOPENED'].includes(g.status), 'This grievance cannot be moved to review now');
    const u = await updateGrievance(tx, g, { status: 'UNDER_REVIEW', acknowledgedAt: g.acknowledgedAt ?? at }, { actor: user, action: 'under_review', at });
    await notify(tx, { grievanceId: g.id, recipientIds: await companyUserIds(tx, g.companyId), at, subject: `Grievance ${g.number} under review`, body: `Your grievance ${g.number} is now under review.` });
    return u;
  });
}

export function requestInfo(user, id, message, files = []) {
  return mutate(user, id, async ({ tx, g, at }) => {
    assertCurrentOfficer(g, user);
    need(['ACKNOWLEDGED', 'UNDER_REVIEW'].includes(g.status), 'Acknowledge the grievance before asking for information');
    const u = await updateGrievance(tx, g, { status: 'AWAITING_CONTRACTOR', pausedAt: at }, { actor: user, action: 'awaiting_contractor', at });
    const reply = await tx.reply.create({ data: { grievanceId: g.id, authorId: user.id, authorName: user.name, authorRole: user.role, kind: 'INFO_REQUEST', body: message, createdAt: at } });
    await saveAttachments(tx, g.id, reply.id, user.id, files);
    await notify(tx, { grievanceId: g.id, recipientIds: await companyUserIds(tx, g.companyId), at, subject: `Information needed for ${g.number}`, body: `${user.name} needs more information on ${g.number}. The deadline clock is paused until you reply. "${message}"` });
    return u;
  });
}

export function resolve(user, id, message, files = []) {
  return mutate(user, id, async ({ tx, g, at, holidays }) => {
    assertCurrentOfficer(g, user);
    need(['SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'REOPENED'].includes(g.status), 'This grievance cannot be resolved in its current status');
    const autoCloseAt = istEndOfDay(addWorkingDays(istDateStr(at), AUTO_CLOSE_WORKING_DAYS, holidays));
    const u = await updateGrievance(tx, g, { status: 'RESOLVED', resolvedAt: at, autoCloseAt, acknowledgedAt: g.acknowledgedAt ?? at }, { actor: user, action: 'resolved', at });
    const reply = await tx.reply.create({ data: { grievanceId: g.id, authorId: user.id, authorName: user.name, authorRole: user.role, kind: 'RESOLUTION', body: message, createdAt: at } });
    await saveAttachments(tx, g.id, reply.id, user.id, files);
    await notify(tx, { grievanceId: g.id, recipientIds: await companyUserIds(tx, g.companyId), at, subject: `Grievance ${g.number} resolved`, body: `${user.name} resolved ${g.number}. Accept or dispute by ${istDateStr(autoCloseAt)}, or it will close on its own.` });
    return u;
  });
}

// Public reply by either side. A contractor reply to an info request resumes the clock.
export function postReply(user, id, message, files = []) {
  return mutate(user, id, async ({ tx, g, at, holidays }) => {
    need(g.status !== 'CLOSED', 'This grievance is closed');
    if (user.role === 'CONTRACTOR') assertContractor(g, user);
    else assertCurrentOfficer(g, user);
    const reply = await tx.reply.create({ data: { grievanceId: g.id, authorId: user.id, authorName: user.name, authorRole: user.role, kind: 'REPLY', body: message, createdAt: at } });
    await saveAttachments(tx, g.id, reply.id, user.id, files);
    let updated = g;
    if (user.role === 'CONTRACTOR' && g.status === 'AWAITING_CONTRACTOR') {
      const days = pausedWorkingDays(g.pausedAt, at, holidays);
      const total = g.pausedWorkingDays + days;
      updated = await updateGrievance(
        tx,
        g,
        { status: 'UNDER_REVIEW', pausedAt: null, pausedWorkingDays: total, currentDeadline: extendDeadline(g.currentDeadline, days, holidays) },
        { actor: user, action: 'contractor_replied_clock_resumed', at },
      );
      await notify(tx, { grievanceId: g.id, recipientIds: [g.currentOfficerId], at, subject: `Contractor replied on ${g.number}`, body: `The contractor replied on ${g.number}. The clock resumed; the deadline moved by ${days} working day(s).` });
    } else {
      const recipients = user.role === 'CONTRACTOR' ? [g.currentOfficerId] : await companyUserIds(tx, g.companyId);
      await notify(tx, { grievanceId: g.id, recipientIds: recipients, at, subject: `New reply on ${g.number}`, body: `${user.name} posted a reply on ${g.number}.` });
    }
    return updated;
  });
}

// ---- contractor actions ----

export function accept(user, id, { rating, comment } = {}) {
  return mutate(user, id, async ({ tx, g, at }) => {
    assertContractor(g, user);
    need(g.status === 'RESOLVED', 'Only a resolved grievance can be accepted');
    const data = { status: 'CLOSED', closedAt: at };
    if (rating) data.rating = rating;
    if (comment) data.ratingComment = comment;
    const u = await updateGrievance(tx, g, data, { actor: user, action: 'accepted', at });
    await notify(tx, { grievanceId: g.id, recipientIds: [g.currentOfficerId], at, subject: `Grievance ${g.number} closed`, body: `The contractor accepted the resolution of ${g.number}.` });
    return u;
  });
}

export function dispute(user, id, reason) {
  return mutate(user, id, async ({ tx, g, at, holidays }) => {
    assertContractor(g, user);
    need(g.status === 'RESOLVED', 'Only a resolved grievance can be disputed');
    need(!g.autoCloseAt || at <= g.autoCloseAt, 'The 10 day window to dispute has passed');
    // Restart the SLA at the current level.
    const days = SLA[g.level].resolve;
    const { startDate, deadline } = deadlineFrom(at, days, holidays);
    const u = await updateGrievance(
      tx,
      g,
      { status: 'REOPENED', reopenCount: g.reopenCount + 1, levelStartedAt: at, slaStartDate: startDate, originalDeadline: deadline, currentDeadline: deadline, pausedAt: null, pausedWorkingDays: 0, resolvedAt: null, autoCloseAt: null },
      { actor: user, action: 'reopened', at },
    );
    await tx.reply.create({ data: { grievanceId: g.id, authorId: user.id, authorName: user.name, authorRole: user.role, kind: 'DISPUTE', body: reason, createdAt: at } });
    await notify(tx, { grievanceId: g.id, recipientIds: [g.currentOfficerId], at, subject: `Grievance ${g.number} reopened`, body: `The contractor disputed the resolution of ${g.number}. New deadline: ${istDateStr(deadline)}.` });
    return u;
  });
}

// ---- internal notes (officers only) ----

export function addInternalNote(user, id, body, files = []) {
  return mutate(user, id, async ({ tx, g, at }) => {
    if (!['L1', 'L2', 'L3', 'ADMIN'].includes(user.role)) throw new HttpError(403, 'Not allowed');
    const note = await tx.internalNote.create({ data: { grievanceId: g.id, authorId: user.id, authorName: user.name, body, createdAt: at } });
    if (files.length) {
      await tx.internalAttachment.createMany({
        data: files.map((f) => ({ grievanceId: g.id, noteId: note.id, fileName: f.originalname, storedName: f.filename, mimeType: f.mimetype, size: f.size, uploadedById: user.id })),
      });
    }
    // Internal audit row: flagged internal so contractors never see it. No notification is written.
    await audit(tx, { grievanceId: g.id, entity: 'InternalNote', entityId: note.id, actor: user, action: 'internal_note_added', internal: true, at });
    return note;
  });
}

async function saveAttachments(tx, grievanceId, replyId, uploadedById, files) {
  if (!files?.length) return;
  await tx.attachment.createMany({
    data: files.map((f) => ({ grievanceId, replyId, fileName: f.originalname, storedName: f.filename, mimeType: f.mimetype, size: f.size, uploadedById })),
  });
}

// What the screen may show for this user right now.
export function availableActions(g, user, at) {
  const out = [];
  if (user.role === 'CONTRACTOR') {
    if (g.status === 'RESOLVED' && (!g.autoCloseAt || at <= g.autoCloseAt)) out.push('accept', 'dispute');
    if (g.status !== 'CLOSED') out.push('reply');
    return out;
  }
  if (['L1', 'L2', 'L3', 'ADMIN'].includes(user.role)) out.push('note');
  if (['L1', 'L2', 'L3'].includes(user.role) && g.currentOfficerId === user.id) {
    if (['SUBMITTED', 'REOPENED'].includes(g.status)) out.push('acknowledge', 'start_review', 'resolve', 'reply');
    if (g.status === 'ACKNOWLEDGED') out.push('start_review', 'request_info', 'resolve', 'reply');
    if (g.status === 'UNDER_REVIEW') out.push('request_info', 'resolve', 'reply');
    if (g.status === 'AWAITING_CONTRACTOR') out.push('reply');
  }
  return out;
}

export { effectiveStartDate };
