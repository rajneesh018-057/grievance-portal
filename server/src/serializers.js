// Explicit allow-lists. Nothing is ever returned with `SELECT *` style spreading, and the contractor
// view has no officer-only fields. Internal notes live in their own tables and never pass through here.
const dec = (v) => (v === null || v === undefined ? null : String(v));

export function grievanceView(g, { names = {}, staff = false, now } = {}) {
  const officer = (id) => (id ? { id, name: names[id]?.name ?? null, designation: names[id]?.designation ?? null } : null);
  const view = {
    id: g.id,
    number: g.number,
    subject: g.subject,
    description: g.description,
    category: g.category,
    status: g.status,
    level: g.level,
    amount: dec(g.amount),
    refNumber: g.refNumber,
    company: g.company ? { id: g.company.id, name: g.company.name } : { id: g.companyId },
    package: g.package ? { id: g.package.id, name: g.package.name } : { id: g.packageId },
    currentOfficer: officer(g.currentOfficerId),
    raisedAt: g.raisedAt,
    ackDueAt: g.ackDueAt,
    acknowledgedAt: g.acknowledgedAt,
    originalDeadline: g.originalDeadline,
    currentDeadline: g.currentDeadline,
    paused: g.status === 'AWAITING_CONTRACTOR',
    pausedAt: g.pausedAt,
    pausedWorkingDays: g.pausedWorkingDays,
    breached: g.breached,
    breachedAt: g.breachedAt,
    resolvedAt: g.resolvedAt,
    autoCloseAt: g.autoCloseAt,
    closedAt: g.closedAt,
    reopenCount: g.reopenCount,
    rating: g.rating,
    ratingComment: g.ratingComment,
    linkedGrievanceId: g.linkedGrievanceId,
    overdue: !!now && !['RESOLVED', 'CLOSED', 'AWAITING_CONTRACTOR'].includes(g.status) && g.currentDeadline < now,
    ackOverdue: !!now && g.level === 1 && !g.acknowledgedAt && g.ackDueAt && g.ackDueAt < now && g.status === 'SUBMITTED',
  };
  if (staff) {
    view.officers = { l1: officer(g.l1OfficerId), l2: officer(g.l2OfficerId), l3: officer(g.l3OfficerId) };
  }
  return view;
}

export const replyView = (r) => ({
  id: r.id,
  kind: r.kind,
  body: r.body,
  authorName: r.authorName,
  authorRole: r.authorRole,
  createdAt: r.createdAt,
  attachments: (r.attachments || []).map(attachmentView),
});
export const attachmentView = (a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, size: a.size, createdAt: a.createdAt });
export const noteView = (n) => ({
  id: n.id,
  body: n.body,
  authorName: n.authorName,
  createdAt: n.createdAt,
  attachments: (n.attachments || []).map(attachmentView),
});
export const auditView = (a) => ({ id: a.id, actorName: a.actorName, action: a.action, field: a.field, oldValue: a.oldValue, newValue: a.newValue, at: a.at });
export const userView = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, designation: u.designation, companyId: u.companyId, company: u.company ? { id: u.company.id, name: u.company.name } : undefined, active: u.active });
