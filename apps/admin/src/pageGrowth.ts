/**
 * New people and who stays, first on the People and organizations page
 * (docs/admin.md, New people and who stays;
 * docs/decisions/2026-12-26-new-people-and-retention-by-week.md): how many
 * people start each week, apart for those who are new to LangQuest and those
 * who come from old LangQuest (v2); how many of them still use the app in the
 * weeks after; who used it each week; and how far they got. Counted by the
 * week, never named, with LangQuest's own accounts left out. Plain JavaScript
 * run inside page.ts's script after pageUploads.ts, whose upDay and upButton
 * it uses; everything shown is escaped.
 */
import { GROWTH_FEW } from './sources/growth';

/** The look, inside page.ts's style element. The two groups have the colours the Uploads page gives the app and v2. */
export const GROWTH_CSS = String.raw`
svg.grchart { display: block; width: 100%; height: auto; overflow: visible; }
svg.grchart .grid { stroke: var(--line); } svg.grchart .zero { stroke: var(--grey); }
svg.grchart text { fill: var(--muted); font-size: 12px; } svg.grchart text.tot { fill: var(--ink); font-weight: 600; font-size: 13px; }
svg.grchart .gr-new { fill: var(--orange); } svg.grchart .gr-v2 { fill: var(--blue); }
svg.grchart .gr-kept { fill: var(--primary); } svg.grchart .gr-fresh { fill: var(--green); } svg.grchart .gr-back { fill: var(--yellow); } svg.grchart .gr-stop { fill: var(--grey); opacity: .55; }
svg.grchart polyline { fill: none; stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
svg.grchart polyline.gr-new { fill: none; stroke: var(--orange); } svg.grchart polyline.gr-v2 { fill: none; stroke: var(--blue); }
svg.grchart circle { stroke: var(--card); stroke-width: 2; }
.grkey { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; color: var(--ink2); margin: 0 0 8px; }
.grkey i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; margin-inline-end: 6px; vertical-align: -1px; }
.grdot { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-inline-end: 6px; }
.grkey i.gr-new, #hv i.gr-new, .grbar i.gr-new, .fact i.gr-new { background: var(--orange); } .grkey i.gr-v2, #hv i.gr-v2, .grbar i.gr-v2, .fact i.gr-v2 { background: var(--blue); }
.grkey i.gr-kept, #hv i.gr-kept { background: var(--primary); } .grkey i.gr-fresh, #hv i.gr-fresh { background: var(--green); }
.grkey i.gr-back, #hv i.gr-back { background: var(--yellow); } .grkey i.gr-stop, #hv i.gr-stop { background: var(--grey); opacity: .7; }
.grbar { display: block; height: 10px; border-radius: 5px; background: var(--soft); overflow: hidden; } .grbar i { display: block; height: 100%; border-radius: 5px; }
.grover { margin: 14px 0 18px; } .grover p { margin: 0 0 6px; font-size: 13.5px; }
.grsteps { display: grid; gap: 14px; margin: 4px 0 0; }
.grstep { display: grid; grid-template-columns: minmax(150px, 240px) 1fr; gap: 4px 16px; align-items: center; } .grstep > b { font-size: 13.5px; font-weight: 600; }
.grstep .pair { display: grid; gap: 6px; } .grstep .one { display: grid; grid-template-columns: 1fr 112px; gap: 10px; align-items: center; font-size: 12.5px; color: var(--ink2); }
.grwrap { overflow-x: auto; margin-top: 6px; } .grheatctl { margin-top: 18px; }
table.grheat { border-collapse: separate; border-spacing: 3px; width: auto; min-width: 100%; }
table.grheat th { font-size: 12px; font-weight: 600; color: var(--muted); text-align: center; padding: 2px 4px; border: 0; white-space: nowrap; }
table.grheat th.st { text-align: start; vertical-align: middle; color: var(--ink2); } table.grheat td.ppl { text-align: center; vertical-align: middle; font-weight: 600; border: 0; }
table.grheat td.c { vertical-align: middle; min-width: 54px; height: 40px; padding: 3px 4px; border: 0; border-radius: 6px; text-align: center; font-size: 13px; line-height: 1.2; font-weight: 600; }
table.grheat td.c small { display: block; font-size: 11px; font-weight: 400; color: inherit; } table.grheat td.no { background: none; }
table.grheat td.h0 { background: var(--soft); color: var(--muted); } table.grheat td.h1 { background: color-mix(in srgb, var(--primary) 16%, var(--card)); color: var(--ink); }
table.grheat td.h2 { background: color-mix(in srgb, var(--primary) 32%, var(--card)); color: var(--ink); } table.grheat td.h3 { background: color-mix(in srgb, var(--primary) 78%, var(--card)); color: var(--card); }
table.grheat td.h4 { background: var(--primary); color: var(--card); } table.grheat td.sofar { outline: 1.5px dashed var(--grey); outline-offset: -1.5px; }
table.grheat tr.all td, table.grheat tr.all th { padding-bottom: 6px; }
@media (max-width: 640px) { .grstep { grid-template-columns: 1fr; } }
`;

/** Pure functions the tests run too. */
export const GROWTH_LOGIC = String.raw`
const GROWTH_FEW = ${GROWTH_FEW};
const grAdd = (iso, days) => new Date(Date.parse(iso + 'T12:00:00Z') + days * 864e5).toISOString().slice(0, 10);
const grGap = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / (7 * 864e5));
/** Everyone ('all'), the people new to LangQuest ('new'), or those from old LangQuest ('v2'). */
const grOf = (rows, who) => (rows || []).filter((r) => who === 'all' || r.v2 === (who === 'v2'));
const grSum = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
/** A share as a whole percent, never over 100; null of nobody. */
const grPct = (n, of) => of > 0 ? Math.min(100, Math.round(100 * n / of)) : null;
/** Every week from the first anyone started to this one, the oldest first. */
function grWeeks(d) {
  const all = (d.starts || []).map((r) => r.week).concat((d.weeks || []).map((r) => r.week)).sort();
  const out = [];
  for (let w = all[0]; w && w <= d.thisWeek; w = grAdd(w, 7)) out.push(w);
  return out;
}
/** The people who started each week, from each place. */
const grStarts = (d) => grWeeks(d).map((week) => {
  const at = (d.starts || []).filter((r) => r.week === week);
  return { week, fresh: grSum(grOf(at, 'new'), 'people'), v2: grSum(grOf(at, 'v2'), 'people') };
});
/**
 * Who used the app each week: those who started that week (fresh), those who used it the week before too (kept),
 * those back after a week or more without it (back); and those of the week before who did not use it (stopped).
 * This week is not over, so nobody has stopped in it yet.
 */
const grUse = (d, who) => grWeeks(d).map((week) => {
  const at = grOf((d.weeks || []).filter((r) => r.week === week), who);
  const active = grSum(at, 'active'), kept = grSum(at, 'kept'), fresh = grSum(at.filter((r) => r.start === week), 'active');
  return { week, active, fresh, kept, back: Math.max(0, active - kept - fresh), stopped: week === d.thisWeek ? 0 : grSum(at, 'stopped') };
});
/**
 * Retention: a row for each week people started, with how many of them used the app 1, 2, 3... weeks later (null: not
 * yet; sofar: that week is this one), and all of them together, from the weeks that are over only.
 */
function grKeep(d, who) {
  const starts = grOf(d.starts, who), uses = grOf(d.weeks, who), rows = [], all = [];
  for (const week of grWeeks(d)) {
    const people = grSum(starts.filter((r) => r.week === week), 'people');
    if (!people) continue;
    const cells = [];
    for (let k = 1; k <= grGap(week, d.thisWeek); k++) {
      const at = grAdd(week, 7 * k), n = Math.min(people, grSum(uses.filter((r) => r.start === week && r.week === at), 'active'));
      const sofar = at === d.thisWeek;
      cells.push({ n, of: people, pct: grPct(n, people), sofar });
      if (!sofar) { const t = all[k - 1] || (all[k - 1] = { n: 0, of: 0 }); t.n += n; t.of += people; }
    }
    rows.push({ week, people, cells });
  }
  return { rows, all: all.map((t) => ({ n: t.n, of: t.of, pct: grPct(t.n, t.of), sofar: false })), people: rows.reduce((s, r) => s + r.people, 0) };
}
/** How dark a share is drawn, 0 to 4. */
const grShade = (pct) => !pct ? 0 : pct < 20 ? 1 : pct < 45 ? 2 : pct < 70 ? 3 : 4;
/** The first steps, of the people who have had a whole week after the one they started in. */
const GR_STEPS = [['people', 'Made an account'], ['joined', 'Joined or made an organization'], ['opened', 'Opened a language'], ['worked', 'Recorded or changed something'], ['again', 'Used the app again in a later week']];
function grSteps(d) {
  const before = grAdd(d.thisWeek, -7);
  const old = (d.starts || []).filter((r) => r.week < before);
  const side = (who) => { const rows = grOf(old, who), of = grSum(rows, 'people'); return (k) => { const n = grSum(rows, k); return { n, of, pct: grPct(n, of) }; }; };
  const fresh = side('new'), v2 = side('v2');
  return { before, steps: GR_STEPS.map(([k, label]) => ({ k, label, fresh: fresh(k), v2: v2(k) })) };
}
/** The numbers above the charts, each with what it is. */
function grFacts(d) {
  const last = grAdd(d.thisWeek, -7), v2 = Number(d.v2Here) || 0, people = Number(d.people) || 0;
  const at = (rows) => rows.find((r) => r.week === last);
  const s = at(grStarts(d)), u = at(grUse(d, 'all')), k = grKeep(d, 'all').all[0];
  return [
    { v: people, label: 'people have started with LangQuest Next' },
    { v: people - v2, label: 'of them are new to LangQuest', cls: 'gr-new' },
    { v: v2, label: 'of them come from old LangQuest', cls: 'gr-v2' },
    { v: s ? s.fresh + s.v2 : 0, label: 'started last week' },
    { v: u ? u.active : 0, label: 'used the app last week' },
    { v: k && k.pct !== null ? k.pct + '%' : '–', label: k ? 'used it again the week after they started (' + k.n + ' of ' + k.of + ')' : 'used it again the week after they started' }
  ];
}
`;

/** The blocks, the details, and what the buttons do. */
export const GROWTH_SCRIPT = String.raw`
/** Whose retention and use the page shows. */
const grState = { who: 'all' };
const GR_NEW = 'New to LangQuest', GR_V2 = 'From old LangQuest';
const grKey = (items) => '<div class="grkey">' + items.map(([cls, name]) => '<span><i class="' + cls + '"></i>' + esc(name) + '</span>').join('') + '</div>';
const grWhen = (d, week) => week === d.thisWeek ? 'This week' : upDay(week);
/** A chart's width in its own units: narrower on a phone, so its words stay as big as the page's. */
const grWide = () => window.innerWidth <= 640 ? 380 : 960;
/** Every how many of n labels show, so they do not touch. */
const grEvery = (n, W) => Math.ceil(n * 72 / W);
/** The next round number for the top of a scale. */
const grTop = (max) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, max)))); return [1, 2, 4, 5, 10].map((s) => s * p).find((v) => v >= max && v >= 4) || 4; };

/**
 * A column for each week, its parts one on another from the bottom, with its total above; under the line, those
 * who stopped. parts: [key, class, name]; below: the same for the part under the line.
 */
function grCols(d, rows, parts, below, aria) {
  const W = grWide(), H = below ? 300 : 230, L = 40, T = 20, B = 26;
  const sum = (r) => parts.reduce((s, p) => s + r[p[0]], 0);
  const up = grTop(Math.max(1, ...rows.map(sum))), down = below ? Math.max(0, ...rows.map((r) => r[below[0]])) : 0;
  const unit = (H - T - B - (down ? 16 : 0)) / (up + down), zero = T + up * unit, step = (W - L) / rows.length, w = Math.min(36, step * 0.6);
  let g = '';
  for (const v of [up / 2, up]) g += '<line class="grid" x1="' + L + '" x2="' + W + '" y1="' + (zero - v * unit) + '" y2="' + (zero - v * unit) + '"/><text x="' + (L - 8) + '" y="' + (zero - v * unit + 4) + '" text-anchor="end">' + esc(num(v)) + '</text>';
  const bar = (cls, x, y, h) => '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(1.5, h).toFixed(1) + '" rx="3"/>';
  const tick = grEvery(rows.length, W - L);
  rows.forEach((r, i) => {
    const x = L + i * step + (step - w) / 2, mid = L + (i + 0.5) * step;
    let at = zero;
    for (const [k, cls] of parts) if (r[k]) { g += bar(cls, x, at - r[k] * unit, r[k] * unit - 2); at -= r[k] * unit; }
    if (sum(r)) g += '<text class="tot" x="' + mid + '" y="' + (at - 6) + '" text-anchor="middle">' + esc(num(sum(r))) + '</text>';
    if (below && r[below[0]]) g += bar(below[1], x, zero + 2, r[below[0]] * unit - 2) + '<text x="' + mid + '" y="' + (zero + r[below[0]] * unit + 13) + '" text-anchor="middle">' + esc(num(r[below[0]])) + '</text>';
    if ((rows.length - 1 - i) % tick === 0) g += '<text x="' + mid + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(grWhen(d, r.week)) + '</text>';
  });
  const lines = parts.concat(below ? [below] : []).map((p) => [p[1], p[2], rows.map((r) => num(r[p[0]]))]);
  return '<svg class="grchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(aria) + '"' +
    hvAttr(L, step, rows.map((r) => r.week === d.thisWeek ? 'This week, so far' : 'Week from ' + upDay(r.week)), lines, T, H - B) + '>' + g + '<line class="zero" x1="' + L + '" x2="' + W + '" y1="' + zero + '" y2="' + zero + '"/></svg>';
}

/** The share still using the app, by weeks after they started: a line for each group, as far as GROWTH_FEW people tell it. */
function grCurve(d) {
  const sides = [['new', 'gr-new', GR_NEW], ['v2', 'gr-v2', GR_V2]].map(([who, cls, name]) => {
    const k = grKeep(d, who);
    return { cls, name, pts: [{ n: k.people, of: k.people, pct: k.people ? 100 : null }].concat(k.all).filter((p) => p.of >= GROWTH_FEW) };
  });
  const n = Math.max(...sides.map((s) => s.pts.length));
  if (n < 2) return '';
  const W = grWide(), H = 250, L = 48, T = 14, B = 26, step = (W - L) / n;
  const x = (i) => L + (i + 0.5) * step, y = (p) => T + (H - T - B) * (1 - p / 100);
  let g = '';
  for (const v of [0, 50, 100]) g += '<line class="grid" x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '%</text>';
  const heads = Array.from({ length: n }, (_, i) => i === 0 ? 'The week they started' : i + (i === 1 ? ' week' : ' weeks') + ' later');
  heads.forEach((h, i) => { if (i % grEvery(n, W - L) === 0) g += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(i === 0 ? 'Start' : i === 1 ? '1 week' : i + ' weeks') + '</text>'; });
  for (const s of sides) if (s.pts.length) {
    g += '<polyline class="' + s.cls + '" points="' + s.pts.map((p, i) => x(i).toFixed(1) + ',' + y(p.pct).toFixed(1)).join(' ') + '"/>' +
      s.pts.map((p, i) => '<circle class="' + s.cls + '" cx="' + x(i).toFixed(1) + '" cy="' + y(p.pct).toFixed(1) + '" r="5"/>').join('');
  }
  const lines = sides.map((s) => [s.cls, s.name, heads.map((_, i) => s.pts[i] ? s.pts[i].pct + '% (' + s.pts[i].n + ' of ' + s.pts[i].of + ')' : '–')]);
  return grKey([['gr-new', GR_NEW], ['gr-v2', GR_V2]]) +
    '<svg class="grchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Share of people who still use the app, by weeks after they started"' + hvAttr(L, step, heads, lines, T, H - B) + '>' + g + '</svg>';
}

/** The grid: a row for each week people started, a column for each week after; darker is more. */
function grHeat(d, who) {
  const k = grKeep(d, who), n = Math.max(0, ...k.rows.map((r) => r.cells.length));
  if (!n) return '<p class="muted">Nobody has had a week after the one they started in yet.</p>';
  const cell = (c) => c ? '<td class="c h' + grShade(c.pct) + (c.sofar ? ' sofar' : '') + '">' + c.pct + '%<small>' + num(c.n) + ' of ' + num(c.of) + '</small></td>' : '<td class="c no"></td>';
  const row = (cls, name, people, cells) => '<tr' + cls + '><th class="st" scope="row">' + esc(name) + '</th><td class="ppl">' + num(people) + '</td>' + Array.from({ length: n }, (_, i) => cell(cells[i])).join('') + '</tr>';
  return '<div class="grwrap"><table class="grheat"><thead><tr><th class="st" scope="col">Started in the week from</th><th scope="col">People</th>' +
    Array.from({ length: n }, (_, i) => '<th scope="col">' + (i === 0 ? '1 week later' : (i + 1) + ' weeks') + '</th>').join('') + '</tr></thead><tbody>' +
    row(' class="all"', 'All together', k.people, k.all) + k.rows.slice().reverse().map((r) => row('', grWhen(d, r.week), r.people, r.cells)).join('') + '</tbody></table></div>';
}

const grWho = () => '<div class="upctl"><div class="upseg" role="group" aria-label="Which people">' + upButton('data-grwho', 'all', grState.who === 'all', 'Everyone') +
  upButton('data-grwho', 'new', grState.who === 'new', GR_NEW) + upButton('data-grwho', 'v2', grState.who === 'v2', GR_V2) + '</div></div>';

/** The page's blocks about new people, before its other ones (pageBlocks.ts PAGE_BLOCKS.people). */
function growthBlocks() {
  const d = okData(results, 'growth');
  if (!d) return '';
  if (!d.countedAt || !(d.starts || []).length) return block('New people', 0, '', '<p class="muted">Not counted yet: the count runs once an hour.</p>');
  const here = Number(d.v2Here) || 0, all = here + (Number(d.v2Waiting) || 0), share = all ? here / all : 0;
  let h = block('New people each week', 0, '',
    '<div class="facts">' + grFacts(d).map((f) => '<div class="fact"><b>' + esc(typeof f.v === 'number' ? num(f.v) : f.v) + '</b><span>' + (f.cls ? '<i class="grdot ' + f.cls + '"></i>' : '') + esc(f.label) + '</span></div>').join('') + '</div>' +
    '<div class="grover"><p><b>' + esc(num(here)) + ' of ' + esc(num(all)) + '</b> people whose old LangQuest work is here have signed in to LangQuest Next (' + esc(String(grPct(here, all) || 0)) + '%).</p><span class="grbar"><i class="gr-v2 ' + wcls(share) + '"></i></span></div>' +
    grKey([['gr-new', GR_NEW], ['gr-v2', GR_V2]]) +
    grCols(d, grStarts(d), [['fresh', 'gr-new', GR_NEW], ['v2', 'gr-v2', GR_V2]], null, 'People who started each week') +
    '<p class="muted">The week someone made their account. Two accounts with the same name, made within 7 days, count as one person. ' + esc(num(d.ours)) + ' accounts of the LangQuest team and its tests are left out here; the numbers of the blocks below about accounts and organizations count every account. Weeks start on Monday (UTC). Counted ' + esc(ago(d.countedAt)) + '.</p>');
  h += block('Who still uses the app after they start', 0, '', grCurve(d) + '<div class="grheatctl">' + grWho() + '</div>' + grHeat(d, grState.who) +
    '<p class="muted">Each row is the people who started in one week. Each box is how many of them used the app that many weeks later. A dashed box is this week, which is not over; All together leaves it out. The lines stop where under ' + GROWTH_FEW + ' people tell them.</p>');
  h += block('Who uses the app each week', 0, '', grWho() +
    grKey([['gr-kept', 'Used it the week before too'], ['gr-fresh', 'Started this week'], ['gr-back', 'Came back after a week or more away'], ['gr-stop', 'Used it the week before, not this week']]) +
    grCols(d, grUse(d, grState.who), [['kept', 'gr-kept', 'Used it the week before too'], ['fresh', 'gr-fresh', 'Started in this week'], ['back', 'gr-back', 'Came back after a week or more away']], ['stopped', 'gr-stop', 'Used it the week before, not this week'], 'People who used the app each week') +
    '<p class="muted">Someone used the app in a week when they opened it or a language, recorded, listened, or sent work. A phone that was offline reports later, so a week can still gain people. Someone who turned diagnostics off counts only when a recording of theirs arrives.</p>');
  const st = grSteps(d);
  if (st.steps[0].fresh.of + st.steps[0].v2.of) h += block('How far new people get', 0, '', grKey([['gr-new', GR_NEW], ['gr-v2', GR_V2]]) +
    '<div class="grsteps">' + st.steps.map((s) => '<div class="grstep"><b>' + esc(s.label) + '</b><div class="pair">' +
      [['gr-new', s.fresh], ['gr-v2', s.v2]].map(([cls, x]) => x.of ? '<div class="one"><span class="grbar"><i class="' + cls + ' ' + wcls(x.n / x.of) + '"></i></span><span>' + x.pct + '% · ' + num(x.n) + ' of ' + num(x.of) + '</span></div>' : '').join('') + '</div></div>').join('') + '</div>' +
    '<p class="muted">People who started before ' + esc(upDay(st.before)) + ', so each has had at least one whole week after the one they started in.</p>');
  return h;
}

// All the details: the same numbers as tables.
Object.assign(RENDER, {
  growth(d) {
    const use = new Map(grUse(d, 'all').map((r) => [r.week, r]));
    return '<h3>Each week, the newest first</h3>' + table([
      { h: 'Week from', v: (r) => esc(r.week) }, { h: GR_NEW, n: true, v: (r) => num(r.fresh) }, { h: GR_V2, n: true, v: (r) => num(r.v2) },
      { h: 'Used the app', n: true, v: (r) => num(use.get(r.week).active) }, { h: 'The week before too', n: true, v: (r) => num(use.get(r.week).kept) },
      { h: 'Came back', n: true, v: (r) => num(use.get(r.week).back) }, { h: 'Stopped', n: true, v: (r) => r.week === d.thisWeek ? '–' : num(use.get(r.week).stopped) }
    ], grStarts(d).reverse()) +
    '<p class="muted">' + num(d.people) + ' people with ' + num(d.accounts) + ' accounts; ' + num(d.ours) + ' accounts of our own left out. Counted ' + (d.countedAt ? esc(ago(d.countedAt)) : 'never') + '.</p>';
  }
});

document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('#sum [data-grwho]');
  if (!t) return;
  grState.who = t.getAttribute('data-grwho');
  drawSummary();
});
`;
