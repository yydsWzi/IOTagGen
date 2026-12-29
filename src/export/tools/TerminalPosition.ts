/** I 列为站槽，H 列或起点接线还包含模块内的点位和接线端。 */
export function parseTerminalPosition(value: string) {
  const match = /^T(\d+)S(\d+)([XYAB].*)?$/.exec(value.normalize('NFKC').trim().toUpperCase());
  if (!match) return undefined;
  const station = Number(match[1]);
  const slot = Number(match[2]);
  if (!Number.isSafeInteger(station) || !Number.isSafeInteger(slot) || station < 1 || slot < 1) return undefined;
  return { station, slot, point: match[3] ?? '' };
}
