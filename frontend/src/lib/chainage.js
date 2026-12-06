export function formatChainage(meters) {
  if (meters === undefined || meters === null || Number.isNaN(Number(meters))) return '-';
  const m = Math.round(Number(meters));
  const km = Math.floor(m / 1000);
  const rem = m % 1000;
  return `${km}+${String(rem).padStart(3, '0')}`;
}

export function formatRfiRange(rfi) {
  if (!rfi) return '-';
  const s = formatChainage(rfi.startChainageM);
  const e = formatChainage(rfi.endChainageM);
  const hasZones = (rfi.startZone && rfi.startZone > 0) || (rfi.endZone && rfi.endZone > 0);
  if (hasZones) {
    return `${s} (Z${(rfi.startZone ?? 0) + 1}) to ${e} (Z${(rfi.endZone ?? 0) + 1})`;
  }
  return `${s} to ${e}`;
}

export function formatLengthKm(physStartM, physEndM) {
  const m = (physEndM ?? 0) - (physStartM ?? 0);
  return `${(m / 1000).toFixed(3)} km (${m} m)`;
}
