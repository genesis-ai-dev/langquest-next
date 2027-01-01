/**
 * The ops dashboard's frame (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md, which replaced the
 * longer menu of 2026-11-18 and 2026-12-21): a menu on the left with nine pages (pageHomes.ts), and a top line with the
 * page's title, Find, Ask Claude, Claude's replies, the Claude plan, Refresh and the account. The menu has one number:
 * the things that wait for you, on the Overview's line. A page's red dot says that something there is broken. A button
 * beside the name makes the menu a narrow strip of drawings, for more room, and back; the browser remembers it. On a
 * phone the menu opens from one button in the top line. Plain JavaScript run inside page.ts's script, like
 * pageStart.ts; everything shown is escaped.
 */

/** One small line drawing for each menu line and map box: the inside of an svg, 24 by 24. */
export const ICONS: Readonly<Record<string, string>> = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  releases: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  phones: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.6a3.5 3.5 0 010 6.8M18.5 14.8c1.6.8 2.6 2.4 3 5.2"/>',
  uploads: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 15v3.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V15"/>',
  timings: '<path d="M4 18V6M8 18V9M12 18V4M16 18v-7M20 18V8"/><path d="M3 21h18"/>',
  helprecordings: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 010 6M18 6.5a8 8 0 010 11"/>',
  safety: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  userissues: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  issues: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  userreports: '<path d="M4 5h16v11H11l-4 4v-4H4z"/><path d="M12 8v3.5M12 13.5v.01"/>',
  research: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  roadmap: '<path d="M4 6h9M4 12h13M4 18h6"/><circle cx="17" cy="6" r="2"/><circle cx="20" cy="18" r="2"/>',
  support: '<path d="M4 5h16v11H9l-5 4z"/>',
  teamemails: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/>',
  tutorials: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>',
  nightly: '<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>',
  agentsessions: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 13v2M15 13v2"/><circle cx="12" cy="3.5" r="1"/>',
  jobs: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  database: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  traffic: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  storage: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/>',
  access: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  all: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  systems: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
  stages: '<rect x="3" y="4" width="7" height="5" rx="1.2"/><rect x="14" y="4" width="7" height="5" rx="1.2"/><rect x="14" y="15" width="7" height="5" rx="1.2"/><path d="M10 6.5h4M17.5 9v6M14 17.5H8.5a2 2 0 01-2-2V9"/>',
  map: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M6 7.7l5 8.6M18 7.7l-5 8.6"/>',
  questions: '<path d="M4 5h16v11H11l-4 4v-4H4z"/><path d="M8.5 10.5l2.5 2.5 4.5-5"/>',
  ask: '<path d="M4 5h16v11H11l-4 4v-4H4z"/><path d="M9.5 9a2.5 2.5 0 114 2c-.9.6-1.5 1-1.5 2M12 15v.01"/>',
  web: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
  go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  alert: '<path d="M12 3l10 17H2z"/><path d="M12 10v4M12 17v.01"/>',
  look: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  refresh: '<path d="M20 12a8 8 0 11-2.6-5.9M20 4v4h-4"/>',
  gauge: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-5"/><path d="M4 20h16"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 004 0"/>',
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>',
  bars: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  menu: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9.5 4v16M16.5 9.5L14 12l2.5 2.5"/>',
  merge: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 8.5v7M18 11.5c0 3-6 2-9 4.5"/>'
};

/** The frame's look, inside page.ts's style element. */
export const SHELL_CSS = String.raw`
.shell { display: grid; grid-template-columns: 264px minmax(0, 1fr); min-height: 100vh; }
.shell:has(#board[hidden]) { grid-template-columns: minmax(0, 1fr); }
.shell:has(#board[hidden]) .menu, .shell:has(#board[hidden]) :is(#start-look, #menu-open, #home-tabs, #home-back) { display: none; }
.menu { position: sticky; top: 0; height: 100vh; overflow-y: auto; padding: 18px 12px 14px; background: var(--card); border-inline-end: 1px solid var(--line); display: flex; flex-direction: column; gap: 12px; }
.menutop { display: flex; align-items: center; gap: 4px; } .menutop .brand { flex: 1; min-width: 0; }
#menu-size { flex: none; width: 40px; padding: 0; border-color: transparent; background: none; color: var(--muted); display: grid; place-items: center; }
#menu-size:hover, #menu-size:focus-visible { background: var(--soft); color: var(--ink); } #menu-size svg.i { width: 18px; height: 18px; }
.brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; text-decoration: none; color: var(--ink); }
.brand .mark { width: 30px; height: 30px; border-radius: 8px; flex: none; background: var(--primary); color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 13px; }
.brand b { font-size: 16px; display: block; line-height: 1.15; } .brand small { display: block; font-size: 12px; }
.nav { display: grid; gap: 2px; }
.menufoot { display: none; margin-top: auto; border-top: 1px solid var(--line); padding-top: 8px; } .menufoot button { min-height: 48px; border: 0; background: none; text-align: start; color: var(--ink2); }
.nav .group { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .09em; color: var(--muted); padding: 12px 10px 4px; }
.nav a { display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 5px 10px; border-radius: 9px; text-decoration: none; color: var(--ink2); font-weight: 500; font-size: 13.5px; line-height: 1.25; }
.nav a:hover, .nav a:focus-visible { background: var(--soft); color: var(--ink); }
.nav a[aria-current="page"] { background: var(--ink); color: var(--card); }
.nav a > span:first-of-type { flex: 1; min-width: 0; }
.nav a .count { font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; padding: 1px 7px; border-radius: 999px; background: var(--line); color: var(--ink); }
.nav a .count.urgent, .nav a .count.problem { background: var(--redbg); color: var(--red); } .nav a .count.watch { background: var(--amberbg); color: var(--amber); }
.nav a[aria-current="page"] .count { background: rgb(255 255 255 / .2); color: var(--card); }
.nav a.sub { padding-inline-start: 26px; min-height: 32px; font-size: 13px; }
.nav .group.sep { padding: 0; margin: 8px 10px 6px; border-top: 1px solid var(--line); }
.nav a .dot { margin-top: 0; width: 8px; height: 8px; }
.nav a .dot.off { background: transparent; border: 1.5px solid var(--grey); }
svg.i { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.mainw { min-width: 0; }
.top { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; max-width: 1280px; margin: 0 auto; padding: 24px clamp(16px, 3vw, 40px) 0; }
.top h1 { font-size: 26px; line-height: 1.15; margin: 0; letter-spacing: -.01em; flex: 1; min-width: 160px; }
.top form.look { position: relative; margin: 0; flex: 0 1 250px; min-width: 150px; } .top form.look input { min-height: 40px; padding-inline-start: 38px; background: var(--card); }
.top form.look svg.i { position: absolute; top: 12px; inset-inline-start: 13px; color: var(--muted); pointer-events: none; }
.top #refresh { display: inline-flex; align-items: center; gap: 8px; padding: 0 12px; } .top #refresh small { font-weight: 500; white-space: nowrap; }
.top #menu-open, .top #find-open { display: none; width: 44px; min-height: 44px; padding: 0; place-items: center; } .top #menu-open svg.i, .top #find-open svg.i { width: 20px; height: 20px; }
.top .acct { position: relative; } .top .acct[hidden] { display: none; }
.top #account { width: 40px; padding: 0; border-radius: 50%; background: var(--soft); border-color: transparent; color: var(--ink2); display: grid; place-items: center; } .top #account svg.i { width: 20px; height: 20px; }
#account-menu { position: absolute; top: calc(100% + 6px); inset-inline-end: 0; z-index: 40; padding: 6px; background: var(--raised); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 10px 32px rgb(0 0 0 / .18); }
#account-menu[hidden] { display: none; } #account-menu button { min-height: 48px; border: 0; background: none; white-space: nowrap; }
main { padding: 20px clamp(16px, 3vw, 40px) 72px; }
/* A section's own page: the top line has its title, so the card keeps only its source line and its state. */
.view-group .card > .head h2 { display: none; } .view-group .card > .head { cursor: default; }
/* The menu made small: a strip of drawings, each with its number or dot at its corner. A phone's menu is a row at the top, so it has no small form. */
@media (min-width: 901px) {
  .menu-small .shell { grid-template-columns: 64px minmax(0, 1fr); }
  .menu-small .menu { padding-inline: 10px; }
  .menu-small .menutop { flex-direction: column; gap: 8px; } .menu-small .menutop .brand { flex: none; padding: 0; }
  .menu-small .brand > span:not(.mark) { display: none; }
  .menu-small #menu-size svg.i { transform: scaleX(-1); }
  .menu-small .nav .group { height: 0; padding: 0; margin: 6px 8px; overflow: hidden; border-top: 1px solid var(--line); }
  .menu-small .nav a { position: relative; justify-content: center; padding: 5px 0; } .menu-small .nav a svg.i { width: 18px; height: 18px; }
  .menu-small .nav a.sub svg.i { width: 15px; height: 15px; }
  /* The page's name stays for a screen reader; a pointer or the keyboard shows it beside the drawing (menuName). */
  .menu-small .nav a > span:first-of-type { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .menu-small .nav a .count { position: absolute; top: 1px; inset-inline-end: 0; padding: 0 4px; font-size: 10px; line-height: 15px; box-shadow: 0 0 0 2px var(--card); }
  .menu-small .nav a[aria-current="page"] .count { background: var(--card); color: var(--ink); box-shadow: 0 0 0 1px var(--ink); }
  .menu-small .nav a .dot { position: absolute; top: 5px; inset-inline-end: 7px; } .menu-small .nav a .count + .dot { display: none; }
}
@media (max-width: 900px) {
  #menu-size { display: none; }
  .shell { grid-template-columns: minmax(0, 1fr); }
  /* The menu opens over the page from the button in the top line, and closes with a tap on a line or beside it. */
  .menu { position: fixed; inset-block: 0; inset-inline-start: 0; z-index: 70; width: min(300px, 86vw); height: auto; display: none; box-shadow: 0 0 0 100vmax rgb(0 0 0 / .4); }
  .menu-open .menu { display: flex; }
  .nav a { min-height: 48px; font-size: 15px; } .menufoot { display: grid; }
  .top { padding: 14px 16px 0; gap: 8px; } .top h1 { font-size: 20px; min-width: 0; white-space: nowrap; } #home-back { order: 1; margin: -6px 0; } #view-say, #home-tabs { order: 2; }
  .top #menu-open, .top #find-open { display: grid; } .top #mine, .top #ask-top { min-width: 44px; min-height: 44px; justify-content: center; padding: 0; }
  .top form.look { display: none; order: 5; flex: 1 1 100%; } .finding .top form.look { display: block; } .top form.look input { min-height: 48px; } .top form.look svg.i { top: 16px; }
  .top #plan, .top #refresh, .top .acct { display: none !important; }
  main { padding: 12px 16px 48px; }
}
`;

/** The menu, inside page.ts's .shell before the main column. */
export const SHELL_HTML = String.raw`
<aside class="menu" id="menu">
  <div class="menutop"><a class="brand" href="#" aria-label="LangQuest Next operations, overview"><span class="mark" aria-hidden="true">LQ</span><span><b>LangQuest Next</b><small>Operations</small></span></a>
  <button id="menu-size" type="button" aria-controls="nav" aria-expanded="true" aria-label="Collapse the menu"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.menu}</svg></button></div>
  <nav class="nav" id="nav" aria-label="Pages"></nav>
  <div class="menufoot"><button type="button" data-press="plan">Claude plan</button><button type="button" data-press="refresh">Refresh</button><button type="button" data-press="signout">Sign out</button></div>
</aside>`;

/** The top line: one row, then the page's sentence and its tabs on rows of their own. The panels open under it. */
export const TOP_HTML = (tools: string) => String.raw`<header class="top">
  <button id="menu-open" type="button" aria-controls="menu" aria-expanded="false" aria-label="Open the menu"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.bars}</svg></button>
  <p id="home-back" hidden></p>
  <h1 id="view-title">LangQuest operations</h1>
  <button id="find-open" type="button" aria-controls="start-look" aria-expanded="false" aria-label="Find"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.research}</svg></button>
  <form class="look" id="start-look" role="search"><label for="start-q" hidden>Find</label><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.research}</svg>
    <input id="start-q" type="search" placeholder="Find anything" title="An issue (LAN-378), an error code (E-7K2Q01), an install id, an email, or the name of an organization or a language. Press Enter." required></form>
  <span class="tools"><button id="expand-all" type="button" hidden>Expand all</button><button id="collapse-all" type="button" hidden>Collapse all</button></span>
  ${tools}
  <button id="refresh" type="button" hidden aria-label="Refresh" title="Read every number again. The time is when the page last read them."><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.refresh}</svg><small id="checked"></small></button>
  <span class="acct" id="acct" hidden><button id="account" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="account-menu" aria-label="Your account"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.person}</svg></button>
    <span id="account-menu" hidden><button id="signout" type="button">Sign out</button></span></span>
  <p class="verdict" id="view-say" role="status"></p>
  <nav id="home-tabs" aria-label="Views of this page" hidden></nav>
</header>`;

/** Pure: apps/admin/test/shell.test.ts runs it with new Function. */
export const SHELL_LOGIC = String.raw`
/**
 * The state of each section. 'count' is how many of its lines are at Act now or Fix soon, each line one row whatever
 * number its words name. 'dot' is its most urgent level, else 'off' when no part is connected, 'wait' while a part has
 * not answered, or 'ok'. A part that could not be read is the dashboard's own fault: it turns the dot to Watch and
 * adds no row.
 */
function navState(sections, results, levels) {
  const out = {};
  const needs = (a) => a.level === 'urgent' || a.level === 'problem';
  for (const g of sections) {
    if (!g.parts.length) continue;
    const got = g.parts.filter((p) => results[p]);
    const lines = got.flatMap((p) => (results[p].alerts || []).map((a) => [a, p]));
    const unread = got.filter((p) => results[p].state === 'error').length;
    const top = levels.find((l) => lines.some(([a]) => (levels.includes(a.level) ? a.level : 'watch') === l)) || (unread ? 'watch' : null);
    out[g.id] = { count: lines.filter(([a]) => needs(a)).length, dot: top || (got.length < g.parts.length ? 'wait' : got.every((p) => results[p].state === 'off') ? 'off' : 'ok') };
  }
  return out;
}
`;

/** The menu and the top line's title, drawn again whenever a part answers or the view changes. */
export const SHELL_SCRIPT = String.raw`
const svgIcon = (name) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (SHAPES[name] || '') + '</svg>';

/** One line of the menu. waits: the number of things that wait for you, on the Overview's line only; broken: a red dot. */
function navLine(href, icon, title, here, waits, broken) {
  const count = waits ? '<span class="count watch" aria-label="' + waits + (waits === 1 ? ' thing waits for you' : ' things wait for you') + '">' + num(waits) + '</span>' : '';
  const dot = broken ? '<span class="dot problem" role="img" aria-label="Something here is broken"></span>' : '';
  return '<a href="' + href + '"' + (here ? ' aria-current="page"' : '') + '>' + svgIcon(icon) + '<span>' + esc(title) + '</span>' + count + dot + '</a>';
}

function drawNav() {
  const v = view(), at = homeOf(v, HOMES, titleOf), st = navState(SECTIONS, results, LEVELS);
  let group = '';
  $('nav').innerHTML = HOMES.map((h) => {
    const head = h.group === group ? '' : '<div class="group">' + esc(h.group) + '</div>';
    group = h.group;
    return head + navLine(h.href, h.icon, h.title, at.home === h, h.id === 'overview' ? waitsCount() : 0, homeBroken(h, st));
  }).join('');
  $('view-title').textContent = at.title;
  document.title = at.said + at.title + ' · LangQuest operations';
  drawHomeTabs(at);
  document.body.classList.toggle('view-group', v.name === 'group');
  document.body.classList.toggle('view-joined', v.name === 'group' && pageIds(v.id).length > 1);
  document.body.classList.toggle('view-stages', v.name === 'stages');
  // Ask Claude about the page in view, from the top line (pageAsk.ts).
  drawAskTop();
}

/** The menu and the Find box of a phone, and the account: each opens from its button. */
function topOpen(cls, button, on) {
  document.body.classList.toggle(cls, on);
  $(button).setAttribute('aria-expanded', String(on));
}
const accountOpen = (on) => { $('account-menu').hidden = !on; $('account').setAttribute('aria-expanded', String(on)); };
document.addEventListener('click', (e) => {
  const on = (sel) => e.target.closest && e.target.closest(sel), menu = document.body.classList.contains('menu-open');
  if (on('#menu-open')) return topOpen('menu-open', 'menu-open', !menu);
  if (on('#find-open')) { const open = !document.body.classList.contains('finding'); topOpen('finding', 'find-open', open); if (open) $('start-q').focus(); return; }
  if (on('#account')) return accountOpen($('account-menu').hidden);
  if (!$('account-menu').hidden) accountOpen(false);
  const press = on('[data-press]');
  if (press) $(press.dataset.press).click();
  // A tap on a line of the menu, or beside the menu, closes it.
  if (menu && (press || on('#menu a') || !on('#menu'))) { topOpen('menu-open', 'menu-open', false); if (!on('#menu')) e.preventDefault(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.body.classList.contains('menu-open')) { topOpen('menu-open', 'menu-open', false); $('menu-open').focus(); }
  if (!$('account-menu').hidden) { accountOpen(false); $('account').focus(); }
});
`;

/** The button that makes the menu a strip of drawings and back. It runs after pageHover.ts, whose box says each drawing's name. */
export const MENU_SCRIPT = String.raw`
/** The menu whole or as a strip of drawings. The browser keeps the choice for the next visit. */
const MENU_KEY = 'lq-ops-menu';
const menuSmall = () => document.body.classList.contains('menu-small');
function menuSize(small) {
  document.body.classList.toggle('menu-small', small);
  const b = $('menu-size');
  b.setAttribute('aria-expanded', String(!small));
  b.setAttribute('aria-label', small ? 'Expand the menu' : 'Collapse the menu');
}
try { menuSize(localStorage.getItem(MENU_KEY) === 'small'); } catch { /* the menu opens whole */ }
$('menu-size').addEventListener('click', () => {
  menuSize(!menuSmall());
  hvHide();
  try { localStorage.setItem(MENU_KEY, menuSmall() ? 'small' : 'whole'); } catch { /* only this visit */ }
  // The timelines measure their room when the window changes size, and their room just changed.
  window.dispatchEvent(new Event('resize'));
});
/** What a drawing of the small menu, or the button, is: its words beside it, in the box charts use (pageHover.ts). */
function menuName(el) {
  const button = el.id === 'menu-size';
  if (hvNow && hvNow.node === el) return;
  if ((!button && !menuSmall()) || !matchMedia('(min-width: 901px)').matches) { hvHide(); return; }
  hvClear();
  const r = el.getBoundingClientRect(), said = button ? el.getAttribute('aria-label') : el.querySelector('span').textContent;
  hvKeep({ node: el, i: -1 });
  hvPut('<div class="r"><span>' + esc(said) + '</span></div>', r.right, r.top, r.bottom);
  const box = hvBox();
  box.style.left = (r.right + 8) + 'px'; box.style.top = (r.top + (r.height - box.offsetHeight) / 2) + 'px';
}
hvOn('#menu-size, #nav a', menuName);
$('menu').addEventListener('focusin', (e) => { const el = e.target.closest('.nav a, #menu-size'); if (el && el.matches(':focus-visible')) menuName(el); });
`;
