import type { KeptOffline, Material } from '../src/sync/offlineText';

/** What `materialOf` (sync/offlineText.ts) counts of passages none of whose files are shared: their own counts, added up. */
export const materialSum = (counted: ReadonlyMap<string, KeptOffline>) => (unitIds: readonly string[]): Material => {
  const none = () => ({ here: 0, total: 0 });
  const sum: Material = { study: { guides: none(), helps: none(), videos: none() }, reference: none(), text: none(), cannot: 0 };
  const add = (to: { here: number; total: number }, here: number, total: number) => { to.here += here; to.total += total; };
  for (const unitId of unitIds) {
    const u = counted.get(unitId);
    if (!u) continue;
    for (const type of ['guides', 'helps', 'videos'] as const) add(sum.study[type], u.studyBy[type].here, u.studyBy[type].total);
    add(sum.reference, u.refHere, u.refTotal);
    add(sum.text, u.textHere, u.textTotal);
    sum.cannot += (u.studyRefused ?? 0) + (u.refFull ?? 0) + (u.refUnavailable ?? 0) + (u.textUnavailable ?? 0);
  }
  return sum;
};
