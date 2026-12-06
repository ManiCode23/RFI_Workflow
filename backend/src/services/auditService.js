export async function writeAuditLog(tx, {
  entityType,
  entityId,
  packageId = null,
  rfiId = null,
  action,
  field = null,
  oldValue = null,
  newValue = null,
  reason = null,
  actor,
}) {
  const serialize = (val) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string') return val;
    return JSON.stringify(val);
  };

  return tx.auditLog.create({
    data: {
      entityType,
      entityId,
      packageId,
      rfiId,
      action,
      field,
      oldValue: serialize(oldValue),
      newValue: serialize(newValue),
      reason,
      actorId: actor.id,
      actorRole: actor.role,
    },
  });
}
