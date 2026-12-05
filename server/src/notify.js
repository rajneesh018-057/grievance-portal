// Outbox. Every status change and escalation writes an EMAIL row and an IN_APP row per recipient.
// Real email is not sent: the worker marks EMAIL rows as sent. Never put internal notes in here.
export async function notify(tx, { grievanceId, recipientIds, subject, body, at }) {
  const ids = [...new Set(recipientIds.filter(Boolean))];
  if (!ids.length) return;
  const data = [];
  for (const recipientId of ids) {
    data.push({ grievanceId, recipientId, channel: 'IN_APP', subject, body, createdAt: at, sentAt: at });
    data.push({ grievanceId, recipientId, channel: 'EMAIL', subject, body, createdAt: at, sentAt: null });
  }
  await tx.notification.createMany({ data });
}

export async function companyUserIds(tx, companyId) {
  const users = await tx.user.findMany({ where: { companyId, role: 'CONTRACTOR', active: true }, select: { id: true } });
  return users.map((u) => u.id);
}
