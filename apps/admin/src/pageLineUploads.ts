/**
 * The Uploads page's timeline (pageLine.ts; docs/decisions/2026-12-15-timelines-on-research-videos-and-uploads.md):
 * each language with recordings in the last 5 weeks is one row of days, in the order of the page's list of
 * languages. A day's box says how many recordings arrived on the server that day (or were made on the phone,
 * when the page shows Recorded), and its colour compares the day with the language's usual day, so a Global
 * Viewer sees on which day a language stopped. Days are in UTC, as on the rest of the page. A tap on a row
 * opens the language (its numbers, days and hours) in a window over the page.
 */

/** The colours of a day: none, under half a usual day, up to a usual day, and a usual day or more. */
export const UL_CSS = String.raw`
.ln-box.ln-up { --lnc-ul-none: #E4E2DC; --lnc-ul-low: #CFE0FA; --lnc-ul-mid: #7FA8EC; --lnc-ul-high: #1D5FD6; }
@media (prefers-color-scheme: dark) { .ln-box.ln-up { --lnc-ul-none: #34332F; --lnc-ul-low: #26395C; --lnc-ul-mid: #3C64AD; --lnc-ul-high: #6FA0F2; } }
.lnc-ul-none { background: var(--lnc-ul-none); color: var(--muted); }
.lnc-ul-low { background: var(--lnc-ul-low); color: #1d1f24; }
.lnc-ul-mid { background: var(--lnc-ul-mid); color: #1d1f24; }
.lnc-ul-high { background: var(--lnc-ul-high); color: #fff; }
`;

/** Pure: a language's days as boxes. Tested in apps/admin/test/line.test.ts. */
export const UL_LOGIC = String.raw`
const UL_STATES = { none: 'No recordings', low: 'Under half a usual day', mid: 'Half a usual day or more', high: 'A usual day or more' };
/** A count in a small box: 1.2k from a thousand. */
const ulShort = (n) => n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (Math.round(n / 100) / 10) + 'k' : String(n);
/** A day's state against the usual day; with no usual day, any recording is a usual day. */
function ulState(n, usual) {
  if (!n) return 'none';
  if (!(usual > 0)) return 'high';
  return n >= usual ? 'high' : n >= usual / 2 ? 'mid' : 'low';
}
/**
 * A language's usual day: its usual week over 7 for the days recordings arrived (avg4, the 4 weeks before the
 * last 7 days); for the days they were made, the mean of the days before the last 7, which still arrive.
 */
function ulUsual(l, mode) {
  if (mode !== 'recorded') return (Number(l.avg4) || 0) / 7;
  const v = (l.recorded || []).map((n) => Number(n) || 0), old = v.slice(0, Math.max(0, v.length - 7));
  const pick = old.length ? old : v;
  return pick.length ? pick.reduce((s, n) => s + n, 0) / pick.length : 0;
}
/** A language's days (the oldest first, the last is lastDay, YYYY-MM-DD in UTC) as boxes: [{ s, e, st, text, tip }]. */
function ulCells(counts, lastDay, usual, label) {
  const end = Date.parse(lastDay + 'T00:00:00Z');
  const n = (counts || []).length;
  if (!Number.isFinite(end)) return [];
  return (counts || []).map((x, i) => {
    const v = Number(x) || 0, s = end - (n - 1 - i) * 24 * LN_H;
    const day = new Date(s).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return { s, e: s + 24 * LN_H, st: ulState(v, usual), text: ulShort(v), tip: day + ': ' + v + ' ' + label + (usual > 0 ? '; a usual day is ' + Math.round(usual) : '') };
  });
}
`;

/** Uses pageUploads.ts upState, upKey and upLangHtml, and page.ts's drawSummary. */
export const UL_SCRIPT = String.raw`
// ---- the Uploads page's timeline (pageLineUploads.ts) ----
/** The languages and the answer the Uploads page drew last. */
let upLineLangs = [], upLineData = null;
const ulLang = (id) => { const l = upLineLangs.find((x) => upKey(x) === id); return l && upLineData ? upLangHtml(l, upLineData, true) : null; };
lnSpec({
  key: 'uploads', cls: 'ln-up', list: 'Table', aria: 'Show the languages as',
  states: Object.fromEntries(Object.keys(UL_STATES).map((k) => [k, [UL_STATES[k], 'lnc-ul-' + k]])),
  legend: Object.keys(UL_STATES), ends: {}, gap: null, cells: true,
  get say() {
    const made = upState.mode === 'recorded' || !upLineLangs.some((l) => l.arrivedDays);
    return (made ? 'Each box is a day (UTC): the recordings made on the phones that day. Work from the newest 7 days still arrives.'
      : 'Each box is a day (UTC): the recordings that arrived on the server that day.') + ' The colour compares the day with the language\'s usual day. Tap a language to open it.';
  },
  items() {
    const d = upLineData;
    if (!d) return 'Reading the uploads…';
    const days = d.days || [], last = days.length ? days[days.length - 1].day : null;
    if (!last) return 'No days counted yet.';
    return upLineLangs.map((l, i) => {
      // Before migration 20261215223000_ops_uploads_arrived_days.sql the days they arrived are not counted: the days they were made show.
      const made = upState.mode === 'recorded' || !l.arrivedDays;
      const segs = ulCells(made ? l.recorded : l.arrivedDays, last, ulUsual(l, made ? 'recorded' : 'arrived'), made ? 'recorded' : 'arrived');
      return { id: upKey(l), tag: l.name || l.languageId, title: l.org || l.orgId, row: i, segs, start: segs.length ? segs[0].s : 0, end: segs.length ? segs[segs.length - 1].e : null, endAs: null, now: null };
    });
  },
  open: ulLang, again: ulLang, redraw: () => drawSummary()
});
`;
