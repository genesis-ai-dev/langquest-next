/**
 * The ops dashboard's frame (docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md):
 * a menu on the left with one line for each section, in three groups, and a
 * top line with the page's title, Look up and Refresh. Each menu line says
 * how many lines its page lists, with a small line of the last 7 days, and
 * shows a dot for its most urgent level, so the state of every section is on
 * every page. Plain
 * JavaScript run inside page.ts's script, like pageStart.ts; everything shown
 * is escaped.
 */
import { GROUPS } from './pageOps';

type GroupId = (typeof GROUPS)[number]['id'];

/** The menu's groups, in order. Every section but Look up (the top line has it) is in exactly one (test/shell.test.ts). */
export const NAV: readonly { title: string; ids: readonly GroupId[] }[] = [
  { title: 'The product', ids: ['releases', 'phones', 'people', 'uploads', 'timings', 'safety', 'stores', 'roadmap'] },
  { title: 'Care', ids: ['userreports', 'userissues', 'research', 'support', 'tutorials', 'nightly'] },
  { title: 'Behind the scenes', ids: ['jobs', 'database', 'traffic', 'storage', 'access'] }
];

/** One small line drawing for each menu line and map box: the inside of an svg, 24 by 24. */
export const ICONS: Readonly<Record<string, string>> = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  releases: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  phones: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.6a3.5 3.5 0 010 6.8M18.5 14.8c1.6.8 2.6 2.4 3 5.2"/>',
  uploads: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 15v3.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V15"/>',
  timings: '<path d="M4 18V6M8 18V9M12 18V4M16 18v-7M20 18V8"/><path d="M3 21h18"/>',
  safety: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  stores: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 016 0v2"/>',
  userissues: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  userreports: '<path d="M4 5h16v11H11l-4 4v-4H4z"/><path d="M12 8v3.5M12 13.5v.01"/>',
  research: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  roadmap: '<path d="M4 6h9M4 12h13M4 18h6"/><circle cx="17" cy="6" r="2"/><circle cx="20" cy="18" r="2"/>',
  support: '<path d="M4 5h16v11H9l-5 4z"/>',
  tutorials: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>',
  nightly: '<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>',
  jobs: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  database: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  traffic: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  storage: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/>',
  access: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  all: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  web: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
  go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  alert: '<path d="M12 3l10 17H2z"/><path d="M12 10v4M12 17v.01"/>',
  look: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  refresh: '<path d="M20 12a8 8 0 11-2.6-5.9M20 4v4h-4"/>',
  gauge: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-5"/><path d="M4 20h16"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 004 0"/>',
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>',
  merge: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 8.5v7M18 11.5c0 3-6 2-9 4.5"/>'
};

/** The frame's look, inside page.ts's style element. */
export const SHELL_CSS = String.raw`
.shell { display: grid; grid-template-columns: 264px minmax(0, 1fr); min-height: 100vh; }
.shell:has(#board[hidden]) { grid-template-columns: minmax(0, 1fr); }
.shell:has(#board[hidden]) .menu, .shell:has(#board[hidden]) #start-look { display: none; }
.menu { position: sticky; top: 0; height: 100vh; overflow-y: auto; padding: 18px 12px 14px; background: var(--card); border-inline-end: 1px solid var(--line); display: flex; flex-direction: column; gap: 12px; }
.brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; text-decoration: none; color: var(--ink); }
.brand .mark { width: 30px; height: 30px; border-radius: 8px; flex: none; background: var(--primary); color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 13px; }
.brand b { font-size: 16px; display: block; line-height: 1.15; } .brand small { display: block; font-size: 12px; }
.nav { display: grid; gap: 2px; }
.nav .group { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .09em; color: var(--muted); padding: 12px 10px 4px; }
.nav a { display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 5px 10px; border-radius: 9px; text-decoration: none; color: var(--ink2); font-weight: 500; font-size: 13.5px; line-height: 1.25; }
.nav a:hover, .nav a:focus-visible { background: var(--soft); color: var(--ink); }
.nav a[aria-current="page"] { background: var(--ink); color: var(--card); }
.nav a > span:first-of-type { flex: 1; min-width: 0; }
.nav a .count { font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; padding: 1px 7px; border-radius: 999px; background: var(--line); color: var(--ink); }
.nav a .count.urgent, .nav a .count.problem { background: var(--redbg); color: var(--red); } .nav a .count.watch { background: var(--amberbg); color: var(--amber); }
.nav a[aria-current="page"] .count { background: rgb(255 255 255 / .2); color: var(--card); }
.nav a svg.nspk { flex: none; width: 30px; margin-inline-end: -4px; height: 14px; overflow: visible; fill: none; stroke: var(--muted); stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.nav a svg.nspk circle { fill: var(--muted); stroke: none; } .nav a svg.nspk .tipz { fill: transparent; stroke: none; }
.nav a[aria-current="page"] svg.nspk { stroke: var(--card); } .nav a[aria-current="page"] svg.nspk circle { fill: var(--card); }
.nav a .dot { margin-top: 0; width: 8px; height: 8px; }
.nav a .dot.off { background: transparent; border: 1.5px solid var(--grey); }
svg.i { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.mainw { min-width: 0; }
.top { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; max-width: 1280px; margin: 0 auto; padding: 24px clamp(16px, 3vw, 40px) 0; }
.top h1 { font-size: 26px; line-height: 1.15; margin: 0; letter-spacing: -.01em; flex: 1; min-width: 160px; }
.top form.look { margin: 0; flex: 0 1 340px; } .top form.look input { min-height: 40px; background: var(--raised); }
.top #refresh { display: inline-flex; align-items: center; gap: 8px; } .top #refresh small { font-weight: 400; }
main { padding: 20px clamp(16px, 3vw, 40px) 72px; }
/* A section's own page: the top line has its title, so the card keeps only its source line and its state. */
.view-group .card > .head h2 { display: none; } .view-group .card > .head { cursor: default; }
@media (max-width: 900px) {
  .shell { grid-template-columns: minmax(0, 1fr); }
  .menu { position: static; height: auto; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px 6px; border-inline-end: 0; border-bottom: 1px solid var(--line); }
  .brand small { display: none; }
  .nav { grid-auto-flow: column; grid-auto-columns: max-content; overflow-x: auto; width: 100%; padding-bottom: 4px; scrollbar-width: none; }
  .nav .group { display: none; }
  .nav a { min-height: 48px; padding: 6px 12px; }
  .top { padding-top: 16px; } .top h1 { flex-basis: 100%; font-size: 22px; }
  .top form.look { flex: 1 1 100%; }
  main { padding: 12px 8px 48px; }
}
`;

/** The menu, inside page.ts's .shell before the main column. */
export const SHELL_HTML = String.raw`
<aside class="menu" id="menu">
  <a class="brand" href="#" aria-label="LangQuest Next operations, overview"><span class="mark" aria-hidden="true">LQ</span><span><b>LangQuest Next</b><small>Operations</small></span></a>
  <nav class="nav" id="nav" aria-label="Pages"></nav>
</aside>`;

/** Pure: apps/admin/test/shell.test.ts runs it with new Function. */
export const SHELL_LOGIC = String.raw`
/**
 * How many issues a line counts for: its 'count' when it names several that an admin looks at one by one
 * (section.ts Alert count: "20 user issues open in Linear" is 20), else 1. navCounts.ts lineCount is the same.
 */
function lineCount(a) {
  const n = a && a.count;
  return typeof n === 'number' && Number.isFinite(n) && n > 1 ? Math.floor(n) : 1;
}

/**
 * What each section's menu line says: 'count' is how many issues its page
 * lists (Needs you, On its way and Watching: pageSummary.ts groupLines), each
 * line as its lineCount, so "20 user issues open" counts 20; a part that
 * could not be read counts one. 'dot' is its most urgent
 * level, else 'off' when no part is connected, 'wait' while a part has not
 * answered, or 'ok'. A part that could not be read is a line to watch, as on
 * the Overview. The watch for user issues keeps the same count each day
 * (navCounts.ts), for the line of the last 7 days.
 */
function navState(sections, results, levels) {
  const out = {};
  for (const g of sections) {
    if (!g.parts.length) continue;
    const got = g.parts.map((p) => results[p]).filter(Boolean);
    const alerts = got.flatMap((s) => s.alerts || []);
    const unread = got.filter((s) => s.state === 'error').length;
    const top = levels.find((l) => alerts.some((a) => (levels.includes(a.level) ? a.level : 'watch') === l)) || (unread ? 'watch' : null);
    out[g.id] = { count: alerts.reduce((n, a) => n + lineCount(a), 0) + unread, dot: top || (got.length < g.parts.length ? 'wait' : got.every((s) => s.state === 'off') ? 'off' : 'ok') };
  }
  return out;
}

/** The days of the menu's line: the 7 UTC days before today, and today. */
const NAV_DAYS = 8;
/**
 * The first day the watch kept issues, not lines (2026-12-02): a day before it kept "20 user issues open"
 * as 1, so the line leaves it out rather than draw a rise that did not happen.
 */
const NAV_ISSUES_FROM = '2026-12-02';
/**
 * A page's counts for the menu's line, oldest first: each of the 7 days before today as the watch kept it
 * (diag.ops_nav_counts: [[day, count], ...]), null for a day it kept none, and today's count as the page
 * shows it now, so the line ends at the menu's number.
 */
function navTrend(days, now, today) {
  const kept = {};
  for (const d of days || []) if (Array.isArray(d) && typeof d[1] === 'number' && String(d[0]).slice(0, 10) >= NAV_ISSUES_FROM) kept[String(d[0]).slice(0, 10)] = d[1];
  const out = [];
  for (let i = NAV_DAYS - 1; i > 0; i--) out.push(kept[new Date(today - i * 86400000).toISOString().slice(0, 10)] ?? null);
  out.push(now);
  return out;
}

/**
 * The small line of a page's counts: up when the count grew, down when it fell. Nothing while fewer than two
 * days have a count, or while every count is zero.
 */
function navSpark(values) {
  const pts = values.map((v, i) => (v === null || v === undefined ? null : [i, v])).filter(Boolean);
  if (pts.length < 2 || pts.every((p) => p[1] === 0)) return '';
  const w = 30, h = 14, hi = Math.max(1, ...pts.map((p) => p[1]));
  const x = (i) => 1.5 + (i * (w - 3)) / (values.length - 1), y = (v) => h - 1.5 - (v / hi) * (h - 3);
  const line = pts.map((p) => x(p[0]).toFixed(1) + ',' + y(p[1]).toFixed(1)).join(' ');
  const end = pts[pts.length - 1];
  const tip = 'Last 7 days: ' + values.map((v) => (v === null || v === undefined ? '–' : String(v))).join(' · ');
  return '<svg class="nspk" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + tip + '">' +
    '<polyline points="' + line + '"/><circle cx="' + x(end[0]).toFixed(1) + '" cy="' + y(end[1]).toFixed(1) + '" r="1.8"/>' +
    '<rect class="tipz" width="' + w + '" height="' + h + '" data-tip="' + tip + '"/></svg>';
}
`;

/** The menu and the top line's title, drawn again whenever a part answers or the view changes. */
export const SHELL_SCRIPT = String.raw`
const svgIcon = (name) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (SHAPES[name] || '') + '</svg>';
const DOT_SAID = { urgent: 'Act now', problem: 'Fix soon', watch: 'Watch', off: 'Not connected' };

/** Each page's counts of the last 8 days (diag.ops_nav_counts), or null before the page read them. */
let navHist = null;
function takeNavHist(read) {
  navHist = read === undefined ? navHist || {} : read || {};
  drawNav();
}

function navLine(href, icon, title, here, st, days) {
  const n = st ? st.count : 0;
  const count = n ? '<span class="count ' + esc(st.dot) + '" aria-label="' + n + (st.open ? (n === 1 ? ' open problem a person sent' : ' open problems people sent') : (n === 1 ? ' issue' : ' issues')) + '">' + num(n) + '</span>' : '';
  const spark = n && days ? navSpark(navTrend(days, n, Date.now())) : '';
  const dot = st && DOT_SAID[st.dot] ? '<span class="dot ' + st.dot + '" role="img" aria-label="' + DOT_SAID[st.dot] + '"></span>' : '';
  return '<a href="' + href + '"' + (here ? ' aria-current="page"' : '') + '>' + svgIcon(icon) + '<span>' + esc(title) + '</span>' + spark + count + dot + '</a>';
}

function drawNav() {
  const v = view();
  const st = navState(SECTIONS, results, LEVELS);
  // User reports raise no line of their own (each is a user issue): the menu counts its open problems and says Fix soon.
  const rp = results.userreports && results.userreports.state === 'ok' ? reportsOpen(results.userreports.data.reports) : 0;
  if (rp && st.userreports) st.userreports = { count: rp, open: true, dot: st.userreports.dot === 'urgent' ? 'urgent' : 'problem' };
  $('nav').innerHTML = navLine('#', 'overview', 'Overview', v.name === 'start') +
    NAV.map((grp) => '<div class="group">' + esc(grp.title) + '</div>' +
      grp.ids.map((id) => navLine('#g/' + id, id, titleOf(id), v.name === 'group' && v.id === id, st[id], navHist && navHist[id])).join('')).join('') +
    '<div class="group">Everything</div>' + navLine('#all', 'all', 'All sections', v.name === 'all');
  const title = v.name === 'start' ? 'Overview' : v.name === 'all' ? 'All sections' : titleOf(v.id);
  $('view-title').textContent = title;
  document.title = title + ' · LangQuest operations';
  document.body.classList.toggle('view-group', v.name === 'group');
}
`;
