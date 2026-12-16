/**
 * The Uploads page (docs/admin.md, Uploads;
 * docs/decisions/2026-12-11-ops-dashboard-uploads-page.md): recordings and
 * files from every organization and language, for Global Viewers. Its summary
 * holds the week's numbers, recordings by day, every language against its
 * usual week, and one language opened from that list; All the details holds
 * the days as a table. Arrived is the server's time, Recorded the phone's or
 * v2's: phones send work days late, so the newest days of Recorded are still
 * arriving. People are only a count. Plain JavaScript run inside page.ts's
 * script after pageBlocks.ts; everything shown is escaped.
 */
import { UPLOADS_BEHIND, UPLOADS_USUAL_WEEK } from './sources/ops';

/** The look, inside page.ts's style element. */
export const UPLOADS_CSS = String.raw`
.upctl { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 10px; }
.upseg { display: inline-flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.upseg button { border: 0; border-radius: 0; min-height: 40px; padding: 0 12px; font-size: 13px; background: var(--card); color: var(--ink); }
.upseg button[aria-pressed="true"] { background: var(--ink); color: var(--card); }
svg.upchart { display: block; width: 100%; height: auto; overflow: visible; }
svg.upchart .bar { fill: var(--blue); } svg.upchart .app { fill: var(--orange); }
svg.upchart .grid { stroke: var(--line); } svg.upchart text { fill: var(--muted); font-size: 11px; }
svg.upchart .late { fill: var(--soft); } svg.upchart .late-t { fill: var(--ink2); font-weight: 600; font-size: 12px; }
.upkey { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12.5px; color: var(--muted); margin-top: 6px; }
.upkey i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-inline-end: 5px; vertical-align: -1px; background: var(--blue); }
.upkey i.app { background: var(--orange); } .upkey i.late { background: var(--soft); border: 1px solid var(--line); }
table.uplangs tbody tr { cursor: pointer; } table.uplangs tbody tr:hover td, table.uplangs tr.on td { background: var(--soft); }
table.uplangs td { vertical-align: middle; }
table.uplangs button.link { font-weight: 600; text-align: start; }
svg.upweeks { display: block; width: 96px; height: 22px; } svg.upweeks rect { fill: var(--blue); }
.uppair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; margin-top: 12px; }
.uppair h3 { margin: 0 0 6px; }
`;

/** Pure functions the tests run too. */
export const UPLOADS_LOGIC = String.raw`
const UPLOADS_BEHIND = ${UPLOADS_BEHIND};
const UPLOADS_USUAL_WEEK = ${UPLOADS_USUAL_WEEK};
/** The change of a week against its usual week, as a whole percent; null with no usual week. */
function uploadChange(w0, avg) {
  const a = Number(avg) || 0;
  return a > 0 ? Math.round(100 * ((Number(w0) || 0) - a) / a) : null;
}
/** Days or weeks of recordings, the oldest first: by the day they arrived (with the app's share) or were made. Weeks end on the newest day. */
function uploadSeries(days, mode, size) {
  const rows = (days || []).map((d) => ({ day: d.day, n: Number(mode === 'recorded' ? d.recorded : d.arrived) || 0, app: mode === 'recorded' ? 0 : Number(d.app) || 0 }));
  if (size !== 'week') return rows;
  const out = [];
  for (let end = rows.length; end > 0; end -= 7) {
    const part = rows.slice(Math.max(0, end - 7), end);
    out.unshift({ day: part[0].day, n: part.reduce((s, r) => s + r.n, 0), app: part.reduce((s, r) => s + r.app, 0), days: part.length });
  }
  return out;
}
/** How late the recordings of the last 4 weeks arrived, in words; null with none. */
function uploadLagWords(lag) {
  const n = (k) => Number((lag || {})[k]) || 0;
  const all = n('0') + n('1') + n('3') + n('7') + n('14');
  if (!all) return null;
  const share = (x) => Math.round(100 * x / all) + '%';
  return 'Of the recordings that arrived in the last 4 weeks, ' + share(n('0')) + ' arrived on the day they were recorded, ' +
    share(n('3') + n('7') + n('14')) + ' 3 or more days later, and ' + share(n('7') + n('14')) + ' 7 or more days later.';
}
/** The week's numbers, each with what it is. */
function uploadFacts(d) {
  const w = (d && d.week) || {};
  const avg = Math.round((Number(w.prior4) || 0) / 4);
  const c = uploadChange(w.arrived, avg);
  return [
    { n: w.arrived, label: 'recordings arrived' + (c === null ? '' : ', ' + (c >= 0 ? c + '% more' : -c + '% fewer') + ' than a usual week (' + avg.toLocaleString('en') + ')'), warn: c !== null && c <= -50 },
    { n: w.files, label: 'files arrived, ' + bytes(Number(w.bytes) || 0) },
    { n: w.people, label: 'people recorded, ' + (Number(w.peopleApp) || 0).toLocaleString('en') + ' of them in the LangQuest Next app' },
    { n: w.languages, label: 'languages sent recordings, of ' + (Number(w.languagesAll) || 0).toLocaleString('en') },
    { n: w.orgs, label: 'organizations sent recordings, of ' + (Number(w.orgsAll) || 0).toLocaleString('en') },
    { n: w.app, label: 'recordings from the LangQuest Next app; the others came from v2' }
  ];
}
/** Whether a language's last 7 days fell under half its usual week (it is then a line on the page). */
const uploadDropped = (l) => (Number(l.avg4) || 0) >= UPLOADS_USUAL_WEEK && (Number(l.w0) || 0) < (Number(l.avg4) || 0) / 2;
/** Where a language's recordings came from. */
const uploadFrom = (l) => l.app && l.v2 ? 'LangQuest Next and v2' : l.app ? 'LangQuest Next' : 'v2';
`;

/** The page's blocks and its details, and what the buttons do. */
export const UPLOADS_SCRIPT = String.raw`
/** What the Uploads page shows: by which day, days or weeks, and the language opened (organization and language id). */
const upState = { mode: 'arrived', size: 'day', lang: null };
const upDay = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const upKey = (l) => l.orgId + '/' + l.languageId;

/** Bars on one scale, the oldest first: the app's share at the foot of each bar when there is one; the newest 7 days shaded where still arriving. */
function upBars(rows, opts) {
  const W = 960, H = opts.h || 220, L = 46, B = 22, T = 10;
  const max = Math.max(1, ...rows.map((r) => r.n));
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const top = [1, 2, 2.5, 5, 10].map((s) => s * p).find((v) => v >= max);
  const bw = (W - L) / Math.max(1, rows.length), y = (v) => T + (H - T - B) * (1 - v / top);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = top * i / 4;
    g += '<line class="grid" x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + esc(v >= 1000 ? (v / 1000) + 'k' : String(v)) + '</text>';
  }
  if (opts.late) {
    const x0 = L + Math.max(0, rows.length - opts.late) * bw;
    g += '<rect class="late" x="' + x0 + '" y="' + T + '" width="' + (W - x0) + '" height="' + (H - T - B) + '"/><text class="late-t" x="' + (W - 4) + '" y="' + (T + 14) + '" text-anchor="end">Still arriving</text>';
  }
  rows.forEach((r, i) => {
    const x = L + i * bw + Math.min(2, bw * 0.15), w = Math.max(1, bw - Math.min(4, bw * 0.3)), rx = Math.min(3, w / 2);
    const tip = esc(opts.label(r) + ': ' + num(r.n) + (r.app ? ', ' + num(r.app) + ' from the LangQuest Next app' : ''));
    if (r.n) g += '<rect class="bar" x="' + x + '" y="' + y(r.n) + '" width="' + w + '" height="' + (y(0) - y(r.n)) + '" rx="' + rx + '"><title>' + tip + '</title></rect>';
    if (r.app) g += '<rect class="app" x="' + x + '" y="' + y(r.app) + '" width="' + w + '" height="' + Math.max(1, y(0) - y(r.app)) + '"><title>' + tip + '</title></rect>';
  });
  const step = Math.ceil(rows.length / 12);
  rows.forEach((r, i) => { if ((rows.length - 1 - i) % step === 0) g += '<text x="' + (L + i * bw + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(opts.tick(r, i)) + '</text>'; });
  return '<svg class="upchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opts.aria) + '">' + g + '</svg>';
}

/** A language's 8 weeks, small, on its own scale. */
function upWeeks(v) {
  const m = Math.max(1, ...(v || []));
  return '<svg class="upweeks" viewBox="0 0 96 22" aria-hidden="true">' + (v || []).map((x, i) => { const h = x ? Math.max(2, 22 * x / m) : 0; return '<rect x="' + (i * 12 + 1) + '" y="' + (22 - h) + '" width="9" height="' + h + '" rx="2"/>'; }).join('') + '</svg>';
}

const upButton = (attr, value, on, label) => '<button type="button" ' + attr + '="' + esc(value) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';

/** One language: its numbers, its days and its hours. In the timeline's window it has no Close: the window has its own. */
function upLangHtml(l, d, inWindow) {
  const made = (l.recorded || []).reduce((s, n) => s + (Number(n) || 0), 0);
  const end = (d.days || []).length ? d.days[d.days.length - 1].day : null;
  const dayOf = (i, n) => end ? upDay(new Date(Date.parse(end + 'T12:00:00Z') - (n - 1 - i) * 864e5).toISOString().slice(0, 10)) : String(i);
  return block(String(l.name || l.languageId) + ' · ' + String(l.org || l.orgId), 0, '',
    '<div class="facts">' + [
      { n: made, label: 'recorded in the last 6 weeks' }, { n: l.people, label: 'people recorded in the last 7 days' },
      { n: l.w0, label: 'arrived in the last 7 days; the usual week is ' + num(l.avg4) }
    ].map((f) => '<div class="fact"><b>' + esc(num(f.n)) + '</b><span>' + esc(f.label) + '</span></div>').join('') + '</div>' +
    '<p class="muted">Last recording made ' + (l.lastMadeAt ? esc(ago(l.lastMadeAt)) : 'never') + ', last arrived ' + (l.lastArrivedAt ? esc(ago(l.lastArrivedAt)) : 'never') + '. ' +
    orgLink(l.orgId, 'Open ' + (l.org || 'the organization')) + (inWindow ? '' : ' · <button type="button" class="link" data-uplang="">Close</button>') + '</p>' +
    '<div class="uppair"><div><h3>Recorded each day, last 6 weeks</h3>' +
    upBars((l.recorded || []).map((n, i, a) => ({ n: Number(n) || 0, i, len: a.length })), { h: 160, late: 7, aria: 'Recordings recorded each day', label: (r) => dayOf(r.i, r.len), tick: (r) => dayOf(r.i, r.len) }) +
    '</div><div><h3>Hour of the day they record (UTC)</h3>' +
    upBars((l.hours || []).map((n, i) => ({ n: Number(n) || 0, i })), { h: 160, aria: 'Recordings by hour of the day', label: (r) => r.i + ':00', tick: (r) => r.i + ':00' }) +
    '</div></div>');
}

PAGE_BLOCKS.uploads = () => {
  const d = okData(results, 'uploads');
  if (!d) return '';
  const fact = (f) => '<div class="fact' + (f.warn ? ' warn' : '') + '"><b>' + esc(num(f.n)) + '</b><span>' + esc(f.label) + '</span></div>';
  const counting = Number(d.behind) > UPLOADS_BEHIND
    ? '<p class="notice">Still counting older uploads: ' + esc(num(d.behind)) + ' events are not counted yet, so these numbers are not whole. The count reads more every 10 minutes.</p>' : '';
  let h = block('Last 7 days', 0, '', counting + '<div class="facts">' + uploadFacts(d).map(fact).join('') + '</div>' +
    '<p class="muted">Counted ' + (d.countedAt ? esc(ago(d.countedAt)) : 'never') + '. Days are in UTC.</p>');

  // Recordings by day or week, by the day they arrived or were made.
  const rows = uploadSeries(d.days, upState.mode, upState.size);
  const late = upState.mode === 'recorded' ? (upState.size === 'week' ? 1 : 7) : 0;
  const chart = upBars(rows, {
    late, aria: 'Recordings ' + (upState.mode === 'recorded' ? 'recorded' : 'arrived') + ' each ' + upState.size,
    label: (r) => (upState.size === 'week' ? 'Week from ' : '') + upDay(r.day), tick: (r) => upDay(r.day)
  });
  const lag = uploadLagWords(d.lag);
  h += block('Recordings', 0, '',
    '<div class="upctl"><div class="upseg" role="group" aria-label="Which day">' + upButton('data-upmode', 'arrived', upState.mode === 'arrived', 'Arrived on the server') + upButton('data-upmode', 'recorded', upState.mode === 'recorded', 'Recorded on the phone') + '</div>' +
    '<div class="upseg" role="group" aria-label="Bar size">' + upButton('data-upsize', 'day', upState.size === 'day', 'Days') + upButton('data-upsize', 'week', upState.size === 'week', 'Weeks') + '</div></div>' +
    chart + '<div class="upkey">' + (upState.mode === 'arrived' ? '<span><i></i>From v2</span><span><i class="app"></i>From the LangQuest Next app</span>' : '<span><i></i>Recorded</span><span><i class="late"></i>Still arriving: work recorded on these days still comes in</span>') + '</div>' +
    (lag ? '<p class="muted">' + esc(lag) + '</p>' : ''));

  // Every language with recordings in the last 5 weeks.
  const langs = d.langs || [];
  // The timeline (pageLineUploads.ts): each language as a row of days; a tap opens the language in a window.
  upLineLangs = langs; upLineData = d;
  let line = '';
  if (langs.length) line = '<div class="ln-top"><span></span>' + lnSwitch('uploads') + '</div>';
  if (langs.length && lnOn('uploads')) { lnLater('uploads'); line += lnFrame('uploads'); }
  h += block('Every language with recordings in the last 5 weeks', langs.length, '', line + (lnOn('uploads') && langs.length ? '' : langs.length ? '<div class="scroll"><table class="uplangs"><thead><tr>' +
    '<th>Language</th><th>Organization</th><th>From</th><th class="n">Last 7 days</th><th class="n">Usual week</th><th class="n">Change</th><th>Last arrived</th><th>8 weeks</th></tr></thead><tbody>' +
    langs.map((l) => {
      const c = uploadChange(l.w0, l.avg4), drop = uploadDropped(l);
      return '<tr data-uplang="' + esc(upKey(l)) + '"' + (upState.lang === upKey(l) ? ' class="on"' : '') + '>' +
        '<td><button type="button" class="link" data-uplang="' + esc(upKey(l)) + '">' + esc(l.name || l.languageId) + '</button></td>' +
        '<td>' + esc(l.org || l.orgId) + '</td><td>' + esc(uploadFrom(l)) + '</td>' +
        '<td class="n">' + num(l.w0) + '</td><td class="n">' + num(l.avg4) + '</td>' +
        '<td class="n' + (drop ? ' bad' : c !== null && c > 0 ? ' good' : '') + '">' + (c === null ? 'new' : (c > 0 ? '+' : '') + c + '%') + '</td>' +
        '<td>' + when(l.lastArrivedAt) + '</td><td>' + upWeeks(l.weeks) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">No language sent a recording in the last 5 weeks.</p>'));

  // The language opened from the list.
  const l = langs.find((x) => upKey(x) === upState.lang);
  if (l) h += upLangHtml(l, d, false);
  return h;
};

PAGE_SAY.uploads = () => {
  const d = okData(results, 'uploads');
  if (!d || !d.week) return null;
  if (Number(d.behind) > UPLOADS_BEHIND) return 'The count still reads older uploads.';
  const avg = Math.round((Number(d.week.prior4) || 0) / 4), c = uploadChange(d.week.arrived, avg);
  return num(d.week.arrived) + ' recordings arrived in the last 7 days' + (c === null ? '.' : ', ' + (c >= 0 ? c + '% more' : -c + '% fewer') + ' than a usual week.');
};

// All the details: each day as a row.
Object.assign(RENDER, {
  uploads(d) {
    const rows = (d.days || []).slice().reverse();
    return '<h3>Each day, the newest first (UTC)</h3>' + table([
      { h: 'Day', v: (r) => esc(r.day) }, { h: 'Arrived', n: true, v: (r) => num(r.arrived) }, { h: 'From the app', n: true, v: (r) => num(r.app) },
      { h: 'Recorded', n: true, v: (r) => num(r.recorded) }, { h: 'Files', n: true, v: (r) => num(r.files) }, { h: 'Size', n: true, v: (r) => bytes(Number(r.bytes) || 0) }
    ], rows) + '<p class="muted">Events not counted yet: ' + num(d.behind) + '. Counted ' + (d.countedAt ? esc(ago(d.countedAt)) : 'never') + '.</p>';
  }
});

document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-upmode], [data-upsize], [data-uplang]');
  if (!t || !t.closest('#sum')) return;
  if (t.hasAttribute('data-upmode')) upState.mode = t.getAttribute('data-upmode');
  else if (t.hasAttribute('data-upsize')) upState.size = t.getAttribute('data-upsize');
  else { const k = t.getAttribute('data-uplang'); upState.lang = k && k !== upState.lang ? k : null; }
  drawSummary();
});
`;
