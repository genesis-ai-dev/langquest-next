/**
 * The Frontier Claude plan over time, from a button in the top line of every page, beside Refresh
 * (docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md). Caleb Koster, 2026-12-21: "show me
 * a plot over time of how long it takes to use up each 5 hour segment. Think like a sawtooth waveform with clipping",
 * and "this plot of claude usage over the last x amount of time should be accessible on every page of the dashboard,
 * like the refresh button".
 *
 * The button says how much of the week is used now (the Overview's reading, sources/claudePlan.ts). It opens a
 * window with three drawings over 1 day, 1 week or 4 weeks, from the hourly readings kept in
 * ops.claude_plan_readings (sources/claudePlanLine.ts, /ops/api/planline):
 * - each 5-hour window's share used: a line that climbs while the agents work and drops to 0 when the window starts
 *   again (a sawtooth); where the window was full, the line is held at the limit and the time is red (clipped);
 * - the week's share used, the same way;
 * - how many hours each 5-hour window takes to fill at its own pace: a bar under the 5-hour line was full before it
 *   started again.
 * A run with no reading is a full plan: Claude Code stops so (scripts/claude-plan.mjs). It is the week when the last
 * reading had the week at 97% or more, and the 5-hour window when not.
 *
 * PL_LOGIC is pure, and apps/admin/test/planLine.test.ts runs it with new Function. The drawing is one SVG string,
 * placed by its own attributes (the page allows no style attribute).
 */
import { ICONS } from './pageShell';

/** The button and the window, inside page.ts's style element. Every class starts with pl-. */
export const PLAN_CSS = String.raw`
.top #plan { display: inline-flex; align-items: center; gap: 8px; }
.top #plan small { font-weight: 600; font-variant-numeric: tabular-nums; color: var(--muted); }
.top #plan.pl-high small { color: var(--amber); }
.top #plan.pl-full { border-color: var(--red); }
.top #plan.pl-full small { color: var(--red); }
#pl-dlg { width: min(1120px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 0; border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 20px 60px rgb(0 0 0 / .3); }
#pl-dlg::backdrop { background: rgb(15 15 20 / .5); }
.pl-in { padding: 14px 18px 18px; display: grid; gap: 12px; }
.pl-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; position: sticky; top: 0; z-index: 2; background: var(--bg); padding-bottom: 6px; }
.pl-head h2 { margin: 0; font-size: 18px; flex: 1 1 auto; }
.pl-range { display: inline-flex; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.pl-range button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 0; background: var(--card); color: var(--ink); font-weight: 600; }
.pl-range button + button { border-inline-start: 1px solid var(--line); }
.pl-range button[aria-pressed="true"] { background: var(--primary); color: #fff; }
.pl-close { min-height: 44px; min-width: 44px; font-size: 22px; line-height: 1; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); }
.pl-say { margin: 0; font-size: 14.5px; line-height: 1.5; color: var(--ink2); }
.pl-say b { color: var(--ink); }
.pl-say .pl-red { color: var(--red); font-weight: 700; }
.pl-scroll { overflow-x: auto; overscroll-behavior-x: contain; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
.pl-svg { display: block; width: 100%; min-width: 720px; height: auto; font-family: inherit; }
.pl-svg .pl-title { font-size: 14px; font-weight: 700; fill: var(--ink); }
.pl-svg .pl-sub { font-size: 11.5px; fill: var(--muted); }
.pl-svg .pl-axis { font-size: 11px; fill: var(--muted); font-variant-numeric: tabular-nums; }
.pl-svg .pl-axis.pl-strong { fill: var(--ink2); font-weight: 600; }
.pl-svg .pl-grid { stroke: var(--line); stroke-width: 1; }
.pl-svg .pl-base { stroke: var(--grey); stroke-width: 1; }
.pl-svg .pl-limit { stroke: var(--red); stroke-width: 1.5; stroke-dasharray: 6 4; }
.pl-svg .pl-limittext { font-size: 11px; fill: var(--red); font-weight: 600; }
.pl-svg .pl-line { fill: none; stroke: var(--blue); stroke-width: 2; stroke-linejoin: round; }
.pl-svg .pl-clip { fill: none; stroke: var(--red); stroke-width: 3; }
.pl-svg .pl-stop { fill: var(--redbg); }
.pl-svg .pl-stoptext { font-size: 12px; font-weight: 700; fill: var(--red); }
.pl-svg .pl-bar { fill: var(--blue); }
.pl-svg .pl-bar.pl-full { fill: var(--red); }
.pl-svg .pl-now { stroke: var(--ink2); stroke-width: 1; stroke-dasharray: 2 3; }
.pl-svg .pl-nowtext { font-size: 11px; fill: var(--ink2); font-weight: 600; }
.pl-note { margin: 0; font-size: 12.5px; color: var(--muted); }
`;

/** The button, in page.ts's top line before Refresh. */
export const PLAN_HTML = String.raw`<button id="plan" type="button" hidden aria-haspopup="dialog" title="The Frontier Claude plan over time: each 5-hour window and the week"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.gauge}</svg>Claude plan <small id="plan-now"></small></button>`;

/** The pure parts: the windows, the times the plan was full, the drawing and its words. Uses the page's esc. */
export const PL_LOGIC = String.raw`
const PL_HOUR = 3600000;
const PL_FIVE = 5 * PL_HOUR, PL_WEEK = 7 * 24 * PL_HOUR;
/** A run with no reading after the week was at least this full is the week; before, the 5-hour window. */
const PL_WEEK_FULL = 0.97;
/** Runs with no reading less than this far apart are one time the plan was full. */
const PL_JOIN = 2.5 * PL_HOUR;
/** A window under this share used gets no bar: its pace says nothing. */
const PL_MIN_BAR = 0.05;
const plNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const plTime = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };

/**
 * The readings (diag.ops_claude_plan) as windows and stops. A window: { start, reset, pts: [[ms, share]], stop }. A
 * stop (a time the plan was full): { kind: 'five' | 'week', first, last (the runs with no reading), lastOk (the
 * reading before), full (when it was full, at the pace before), until (when it started again) }.
 */
function plModel(readings, now) {
  const rs = (Array.isArray(readings) ? readings : []).map((r) => ({
    at: plTime(r && r.at), five: plNum(r && r.five), fiveResets: plTime(r && r.fiveResets), week: plNum(r && r.week),
    weekResets: plTime(r && r.weekResets), status: r && r.status, none: !!(r && r.none)
  })).filter((r) => r.at !== null).sort((a, b) => a.at - b.at);
  const wins = new Map(), weeks = new Map(), events = [];
  const add = (map, reset, span, at, used) => {
    if (!map.has(reset)) map.set(reset, { start: reset - span, reset, pts: [], stop: null });
    map.get(reset).pts.push([at, used]);
  };
  let lastWeek = null;
  for (const r of rs) {
    if (r.none) { events.push({ at: r.at, kind: lastWeek !== null && lastWeek >= PL_WEEK_FULL ? 'week' : 'five' }); continue; }
    if (r.week !== null) lastWeek = r.week;
    if (r.five !== null && r.fiveResets !== null) add(wins, r.fiveResets, PL_FIVE, r.at, r.five);
    if (r.week !== null && r.weekResets !== null) add(weeks, r.weekResets, PL_WEEK, r.at, r.week);
  }
  const stops = [];
  for (const e of events) {
    const s = stops[stops.length - 1];
    if (s && s.kind === e.kind && e.at - s.last < PL_JOIN) s.last = e.at;
    else stops.push({ kind: e.kind, first: e.at, last: e.at, lastOk: null, full: e.at, until: e.at });
  }
  const good = rs.filter((r) => !r.none);
  for (const s of stops) {
    let prev = null;
    for (const r of good) { if (r.at < s.first) prev = r; else break; }
    if (!prev) continue;
    const week = s.kind === 'week';
    const used = week ? prev.week : prev.five, resets = week ? prev.weekResets : prev.fiveResets;
    s.lastOk = prev.at;
    if (used === null || resets === null || resets < s.first) { s.full = s.first; s.until = Math.max(s.last, s.first); continue; }
    const start = resets - (week ? PL_WEEK : PL_FIVE);
    const est = used > 0 ? start + (prev.at - start) / used : s.first;
    s.full = Math.min(Math.max(est, prev.at), s.first);
    s.until = Math.max(resets, s.last);
    const w = (week ? weeks : wins).get(resets);
    if (w) w.stop = s;
  }
  const byStart = (a, b) => a.start - b.start;
  const last = rs[rs.length - 1] || null;
  return { wins: [...wins.values()].sort(byStart), weeks: [...weeks.values()].sort(byStart), stops, now,
    latest: good[good.length - 1] || null, fullNow: !!(last && last.none) && stops.length > 0 && stops[stops.length - 1].until > now ? stops[stops.length - 1] : null };
}

/** Hours a window takes to fill at its own pace: to the time it was full, or from its fullest reading; null when it used too little. */
function plFillHours(w) {
  if (w.stop) return (w.stop.full - w.start) / PL_HOUR;
  let best = null;
  for (const p of w.pts) if (!best || p[1] > best[1]) best = p;
  if (!best || best[1] < PL_MIN_BAR) return null;
  return (best[0] - w.start) / PL_HOUR / best[1];
}

/** The times on the axis between from and to: each hour step for a day or less, else each local midnight. */
function plTicks(from, to) {
  const out = [];
  if (to - from <= 2 * 24 * PL_HOUR) {
    const d = new Date(from); d.setMinutes(0, 0, 0);
    let t = d.getTime() + PL_HOUR;
    for (; t < to; t += PL_HOUR) if (new Date(t).getHours() % 3 === 0) out.push({ at: t, day: new Date(t).getHours() === 0 });
  } else {
    const d = new Date(from); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1);
    for (; d.getTime() < to; d.setDate(d.getDate() + 1)) out.push({ at: d.getTime(), day: true, monday: d.getDay() === 1 });
  }
  return out;
}

const PL_W = 1000, PL_L = 52, PL_R = 18, PL_H = 150, PL_GAP = 78;

/** The three drawings from from to to, as one SVG. fmt: { tick(ms), day(ms) } in the person's own time. */
function plSvg(m, from, to, fmt) {
  const pw = PL_W - PL_L - PL_R;
  const X = (t) => PL_L + (Math.min(Math.max(t, from), to) - from) / (to - from) * pw;
  const r = (n) => Math.round(n * 10) / 10;
  const o = [];
  const ticks = plTicks(from, to);
  const span = to - from;
  const axis = (top) => {
    for (const k of ticks) {
      const x = r(X(k.at));
      o.push('<line class="pl-grid" x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + (top + PL_H) + '"/>');
      const label = span <= 2 * 24 * PL_HOUR ? (k.day ? fmt.day(k.at) : fmt.tick(k.at)) : (span > 10 * 24 * PL_HOUR && !k.monday ? fmt.date(k.at) : fmt.day(k.at));
      o.push('<text class="pl-axis' + (k.day && (k.monday || span <= 10 * 24 * PL_HOUR) ? ' pl-strong' : '') + '" x="' + x + '" y="' + (top + PL_H + 15) + '" text-anchor="middle">' + esc(label) + '</text>');
    }
  };
  const nowLine = (top) => {
    if (m.now < from || m.now > to) return;
    const x = r(X(m.now));
    o.push('<line class="pl-now" x1="' + x + '" x2="' + x + '" y1="' + (top - 4) + '" y2="' + (top + PL_H) + '"/>');
  };
  const shares = (top, title, sub) => {
    o.push('<text class="pl-title" x="' + PL_L + '" y="' + (top - 30) + '">' + esc(title) + '</text>');
    o.push('<text class="pl-sub" x="' + PL_L + '" y="' + (top - 14) + '">' + esc(sub) + '</text>');
    for (const p of [0, 0.5, 1]) {
      const y = r(top + PL_H - PL_H * p);
      o.push('<line class="' + (p === 0 ? 'pl-base' : p === 1 ? 'pl-limit' : 'pl-grid') + '" x1="' + PL_L + '" x2="' + (PL_W - PL_R) + '" y1="' + y + '" y2="' + y + '"/>');
      o.push('<text class="pl-axis" x="' + (PL_L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + (p * 100) + '%</text>');
    }
    o.push('<text class="pl-limittext" x="' + (PL_W - PL_R) + '" y="' + (top - 4) + '" text-anchor="end">Limit</text>');
    axis(top);
  };
  const band = (top, a, b) => {
    if (b < from || a > to) return;
    const xa = X(a), xb = X(b);
    o.push('<rect class="pl-stop" x="' + r(xa) + '" y="' + top + '" width="' + r(Math.max(2, xb - xa)) + '" height="' + PL_H + '"/>');
  };
  const saw = (top, list) => {
    const Y = (u) => r(top + PL_H - PL_H * Math.min(u, 1));
    for (const w of list) {
      if (Math.max(w.reset, w.stop ? w.stop.until : 0) < from || w.start > to) continue;
      const end = Math.min(w.reset, m.now);
      const pts = [[w.start, 0]].concat(w.pts);
      if (w.stop) pts.push([w.stop.full, 1], [Math.min(w.stop.until, m.now), 1]);
      else pts.push([end, pts[pts.length - 1][1]]);
      if (w.reset <= m.now) pts.push([w.reset, 0]);
      if (pts.length < 2) continue;
      o.push('<path class="pl-line" d="M' + pts.map((p) => r(X(p[0])) + ',' + Y(p[1])).join(' L') + '"/>');
      if (w.stop && w.stop.full <= to) o.push('<path class="pl-clip" d="M' + r(X(w.stop.full)) + ',' + Y(1) + ' L' + r(X(Math.min(w.stop.until, m.now))) + ',' + Y(1) + '"/>');
    }
  };
  const label = (top, s, first, second) => {
    const a = X(s.full), b = X(Math.min(s.until, m.now));
    if (b - a < 70) return;
    o.push('<text class="pl-stoptext" x="' + r((a + b) / 2) + '" y="' + (top + PL_H / 2) + '" text-anchor="middle">' + esc(first) + '</text>');
    o.push('<text class="pl-stoptext" x="' + r((a + b) / 2) + '" y="' + (top + PL_H / 2 + 15) + '" text-anchor="middle">' + esc(second) + '</text>');
  };
  const hrs = (ms) => { const h = ms / PL_HOUR; return h < 10 ? (Math.round(h * 10) / 10) + ' h' : Math.round(h) + ' h'; };

  // 1. Each 5-hour window.
  let top = 52;
  shares(top, 'Each 5-hour window: share used', 'The line climbs while the agents work and drops to 0 when the window starts again. Red: the plan was full, and the agents stopped.');
  for (const s of m.stops) band(top, s.full, Math.min(s.until, m.now));
  saw(top, m.wins);
  for (const s of m.stops) if (s.kind === 'week') label(top, s, 'No readings:', 'the week was full');
  nowLine(top);

  // 2. The week.
  top += PL_H + PL_GAP;
  shares(top, 'The week: share used', 'The week starts again on the same day and hour each week. Red: the week was full, and the agents stopped until it started again.');
  for (const s of m.stops) if (s.kind === 'week') band(top, s.full, Math.min(s.until, m.now));
  saw(top, m.weeks);
  for (const s of m.stops) if (s.kind === 'week') label(top, s, 'Agents stopped', hrs(Math.min(s.until, m.now) - s.full) + (s.until > m.now ? ' so far' : ''));
  nowLine(top);

  // 3. Hours to fill each 5-hour window.
  top += PL_H + PL_GAP;
  const MAX = 40;
  const YH = (h) => r(top + PL_H - PL_H * Math.min(h, MAX) / MAX);
  o.push('<text class="pl-title" x="' + PL_L + '" y="' + (top - 30) + '">Hours to fill each 5-hour window, at the pace of that window</text>');
  o.push('<text class="pl-sub" x="' + PL_L + '" y="' + (top - 14) + '">A bar under the 5-hour line: the window was full before it started again. No bar: the window used less than 5%. The top is 40 hours or more.</text>');
  for (const h of [0, 10, 20, 30, 40]) {
    const y = YH(h);
    o.push('<line class="' + (h ? 'pl-grid' : 'pl-base') + '" x1="' + PL_L + '" x2="' + (PL_W - PL_R) + '" y1="' + y + '" y2="' + y + '"/>');
    o.push('<text class="pl-axis" x="' + (PL_L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + h + ' h</text>');
  }
  o.push('<line class="pl-limit" x1="' + PL_L + '" x2="' + (PL_W - PL_R) + '" y1="' + YH(5) + '" y2="' + YH(5) + '"/>');
  o.push('<text class="pl-limittext" x="' + (PL_W - PL_R) + '" y="' + (YH(5) - 4) + '" text-anchor="end">5 hours</text>');
  axis(top);
  for (const w of m.wins) {
    if (w.start < from || w.start > to) continue;
    const h = plFillHours(w);
    if (h === null) continue;
    const xa = X(w.start) + 1, xb = X(w.reset) - 1;
    if (xb - xa < 1) continue;
    o.push('<rect class="pl-bar' + (w.stop ? ' pl-full' : '') + '" x="' + r(xa) + '" y="' + YH(h) + '" width="' + r(xb - xa) + '" height="' + r(top + PL_H - YH(h)) + '" rx="1.5"><title>' +
      esc(fmt.when(w.start) + ': ' + (w.stop ? 'full after ' + hrs(w.stop.full - w.start) : hrs(h * PL_HOUR) + ' to fill at this pace')) + '</title></rect>');
  }
  nowLine(top);
  const height = top + PL_H + 26;
  return '<svg class="pl-svg" viewBox="0 0 ' + PL_W + ' ' + height + '" role="img" aria-label="The Frontier Claude plan over time: each 5-hour window, the week, and the hours to fill each window">' + o.join('') + '</svg>';
}

/** What the drawing says, in words: now, and the times the plan was full from from to to. HTML, every value escaped. */
function plSaid(m, from, to, fmt) {
  const pct = (u) => Math.round(u * 100) + '%';
  let now;
  if (m.fullNow) {
    const s = m.fullNow;
    now = '<span class="pl-red">The plan is full now.</span> The agents stopped at about ' + esc(fmt.when(s.full)) + '. The ' + (s.kind === 'week' ? 'week' : '5-hour window') + ' starts again ' + esc(fmt.when(s.until)) + '.';
  } else if (m.latest) {
    const l = m.latest;
    now = '<b>Now:</b> ' + (l.week !== null ? 'the week is ' + pct(l.week) + ' used' + (l.weekResets ? ' (it starts again ' + esc(fmt.when(l.weekResets)) + ')' : '') : 'no number for the week') +
      ', and the 5-hour window is ' + (l.five !== null ? pct(l.five) + ' used' : 'not read') + '. Read ' + esc(fmt.when(l.at)) + '.';
  } else {
    now = 'No reading of the plan is kept for this time yet.';
  }
  const seen = m.stops.filter((s) => s.until >= from && s.full <= to);
  const fives = seen.filter((s) => s.kind === 'five').length;
  const weekHours = seen.filter((s) => s.kind === 'week').reduce((n, s) => n + (Math.min(s.until, m.now) - s.full) / PL_HOUR, 0);
  const said = 'In this time, the 5-hour window was ' + (fives === 0 ? 'never full' : 'full ' + (fives === 1 ? 'once' : fives + ' times')) +
    (weekHours > 0 ? ', and the week was full for ' + Math.round(weekHours) + ' hours' : ', and the week was never full') + '.';
  return now + ' ' + said;
}

/** The button's words from the Overview's reading (sources/claudePlan.ts): { text, cls }. */
function plNow(s) {
  const d = s && s.state === 'ok' ? s.data : null;
  if (!d) return { text: '', cls: '' };
  if (!d.week && !d.fiveHour) return { text: 'full', cls: 'pl-full' };
  const week = d.week ? d.week.used : 0, five = d.fiveHour ? d.fiveHour.used : 0;
  return { text: 'week ' + Math.round(week * 100) + '%', cls: week >= 0.9 || five >= 0.9 ? 'pl-high' : '' };
}
`;

/** The button, the window and its reads. */
export const PL_SCRIPT = String.raw`
const PL_RANGES = [[1, '1 day'], [7, '1 week'], [28, '4 weeks']];
const PL = { days: 7, data: null, error: null, loading: false };
const PL_FMT = {
  tick: (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric' }),
  day: (ms) => new Date(ms).toLocaleDateString([], { weekday: 'short', day: 'numeric' }),
  date: (ms) => String(new Date(ms).getDate()),
  when: (ms) => new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
};
function plDialog() {
  let d = $('pl-dlg');
  if (d) return d;
  d = document.createElement('dialog'); d.id = 'pl-dlg';
  d.setAttribute('aria-label', 'Frontier Claude plan over time');
  d.innerHTML = '<div class="pl-in"><div class="pl-head"><h2>Frontier Claude plan over time</h2><span class="pl-range" role="group" aria-label="How far back">' +
    PL_RANGES.map((r) => '<button type="button" data-pldays="' + r[0] + '" aria-pressed="' + (r[0] === PL.days) + '">' + r[1] + '</button>').join('') +
    '</span><button type="button" class="pl-close" data-plclose aria-label="Close">×</button></div><div id="pl-body"></div>' +
    '<p class="pl-note">From the plan reading each hour (claude-plan.yml), with the agent team\'s token. Times are on this computer\'s clock.</p></div>';
  document.body.appendChild(d);
  d.addEventListener('click', (e) => {
    if (e.target === d || (e.target.closest && e.target.closest('[data-plclose]'))) { d.close(); return; }
    const b = e.target.closest && e.target.closest('[data-pldays]');
    if (!b) return;
    PL.days = Number(b.dataset.pldays);
    for (const x of d.querySelectorAll('[data-pldays]')) x.setAttribute('aria-pressed', String(x === b));
    plLoad();
  });
  return d;
}
function plDraw() {
  const box = $('pl-body');
  if (!box) return;
  if (PL.error && !PL.data) { box.innerHTML = '<p class="pl-say">Could not read the plan: ' + esc(PL.error) + '</p>'; return; }
  if (!PL.data) { box.innerHTML = '<p class="pl-say">Reading the plan…</p>'; return; }
  const now = Date.now(), from = now - PL.days * 24 * PL_HOUR, to = now + Math.max(PL_HOUR, PL.days * PL_HOUR);
  const m = plModel(PL.data.readings, now);
  box.innerHTML = '<p class="pl-say">' + plSaid(m, from, to, PL_FMT) + '</p><div class="pl-scroll">' + plSvg(m, from, to, PL_FMT) + '</div>';
}
async function plLoad() {
  const days = PL.days;
  plDraw();
  try {
    const s = await api('/ops/api/planline?days=' + days);
    if (days !== PL.days) return;
    if (s && s.state === 'ok' && s.data) { PL.data = s.data; PL.error = null; }
    else PL.error = s && s.state === 'off' ? s.setup : (s && s.error) || 'No answer.';
  } catch (err) {
    PL.error = err.message;
  }
  plDraw();
}
/** The button's words, from the Overview's reading each time it comes (page.ts show). */
function planNow(s) {
  const n = plNow(s), b = $('plan');
  $('plan-now').textContent = n.text;
  b.classList.toggle('pl-high', n.cls === 'pl-high');
  b.classList.toggle('pl-full', n.cls === 'pl-full');
}
$('plan').addEventListener('click', () => {
  const d = plDialog();
  if (!d.open) d.showModal();
  plLoad();
});
`;
