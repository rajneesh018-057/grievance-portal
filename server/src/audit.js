const str = (v) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));

export const SYSTEM = { id: null, name: 'System' };

// Every change is recorded: who, what, old value, new value and when.
export async function audit(tx, { grievanceId = null, entity = 'Grievance', entityId = null, actor = SYSTEM, action, field = null, oldValue = null, newValue = null, internal = false, at }) {
  return tx.auditLog.create({
    data: {
      grievanceId,
      entity,
      entityId: entityId ?? grievanceId,
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? 'System',
      action,
      field,
      oldValue: str(oldValue),
      newValue: str(newValue),
      internal,
      at,
    },
  });
}

// Update a grievance and write one audit row per field that actually changed.
export async function updateGrievance(tx, before, data, { actor, action, at }) {
  const after = await tx.grievance.update({ where: { id: before.id }, data });
  for (const key of Object.keys(data)) {
    if (key === 'updatedAt') continue;
    if (str(before[key]) !== str(after[key])) {
      await audit(tx, { grievanceId: before.id, actor, action, field: key, oldValue: before[key], newValue: after[key], at });
    }
  }
  return after;
}
