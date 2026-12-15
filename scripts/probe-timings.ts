// Research probe (thread "Find our verse alignment process for audio"); never merge.
// Counts Bible Brain Bibles the app offers with text + audio, and how many have FCBH timestamps.
import { chooseFilesets } from '../apps/web/worker/bible';
const key = process.env.BIBLE_BRAIN_ACCESS_KEY!;
const get = async (path: string, q: Record<string, string> = {}) => {
  const u = new URL('https://4.dbt.io/api' + path);
  for (const [k, v] of Object.entries({ ...q, v: '4', key })) u.searchParams.set(k, v);
  for (let i = 0; i < 4; i++) {
    const r = await fetch(u);
    if (r.ok) return r.json() as Promise<any>;
    console.error(path, r.status);
    await new Promise((s) => setTimeout(s, 3000));
  }
  throw new Error(path);
};
const ts = await get('/timestamps');
const list = Array.isArray(ts) ? ts : ts.data ?? [];
const stamped = new Set<string>(list.map((x: any) => (typeof x === 'string' ? x : x?.fileset_id)).filter(Boolean));
console.log('filesets with FCBH timestamps:', stamped.size);
const rows: any[] = [];
for (let page = 1; page <= 200; page++) {
  const b = await get('/bibles', { limit: '100', page: String(page) });
  for (const x of b.data ?? []) {
    const fs = x.filesets && typeof x.filesets === 'object' ? Object.values(x.filesets).flat().filter((f: any) => f && typeof f.id === 'string') : [];
    const { text, audio } = chooseFilesets(fs as any);
    rows.push({ id: x.abbr, iso: x.iso, text, audio, tsOT: !!audio.OT && stamped.has(audio.OT), tsNT: !!audio.NT && stamped.has(audio.NT) });
  }
  const last = Number(b.meta?.pagination?.last_page ?? b.meta?.pagination?.total_pages ?? 1);
  if (page >= last) break;
  await new Promise((s) => setTimeout(s, 300));
}
const has = (t: any) => !!(t.OT || t.NT);
const both = rows.filter((r) => has(r.text) && has(r.audio));
const full = both.filter((r) => [...(['OT', 'NT'] as const)].every((t) => !r.audio[t] || (t === 'OT' ? r.tsOT : r.tsNT)));
const some = both.filter((r) => (r.tsOT || r.tsNT) && !full.includes(r));
const none = both.filter((r) => !r.tsOT && !r.tsNT);
const sum = {
  bibles: rows.length, textOnly: rows.filter((r) => has(r.text) && !has(r.audio)).length, audioOnly: rows.filter((r) => !has(r.text) && has(r.audio)).length,
  textAndAudio: both.length, textAndAudioLanguages: new Set(both.map((r) => r.iso)).size,
  allAudioTimed: full.length, someTimed: some.length, noTimings: none.length, noTimingsLanguages: new Set(none.map((r) => r.iso)).size,
  audioTestaments: both.reduce((n, r) => n + (r.audio.OT ? 1 : 0) + (r.audio.NT ? 1 : 0), 0),
  timedTestaments: both.reduce((n, r) => n + (r.tsOT ? 1 : 0) + (r.tsNT ? 1 : 0), 0)
};
console.log(JSON.stringify(sum, null, 2));
const fs = await import('node:fs');
fs.mkdirSync('probe', { recursive: true });
fs.writeFileSync('probe/summary.json', JSON.stringify(sum, null, 2));
fs.writeFileSync('probe/bibles.json', JSON.stringify(rows));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY ?? '/dev/null', '```\n' + JSON.stringify(sum, null, 2) + '\n```\n');
