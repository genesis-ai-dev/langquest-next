/**
 * The page: one HTML document, no build step, like the app Worker's
 * /connect (apps/web/worker/agent/connectPage.ts). It signs in with
 * Supabase from the browser, keeps the session in this tab only
 * (sessionStorage), and loads each section from /ops/api/* on its own, so a slow
 * or unconfigured source never holds up the rest. Everything it shows comes
 * from the API as data and is escaped before it reaches the page.
 */
import { GROUP_HELP, HELP, HELP_PREFIXES, SECTION_HELP } from './pageHelp';
import { GROUPS, OPS_IDS, OPS_SECTIONS, OWN_CALL_IDS, PART_TITLES, SLOW_IDS, SLOW_MS } from './pageOps';
import { QUEUE_SOURCE } from './pageLists';
import { START_HTML } from './pageStart';
import { ICONS, SHELL_HTML } from './pageShell';
import { OVERVIEW_HTML } from './pageOverview';
import { HOLD_LOGIC, HOLD_SCRIPT } from './pageHold';
import { MINE_HTML } from './pageMine';
import { ASK_HTML } from './pageAsk';
import { SYSMAP_HTML } from './pageSysMap';
import { PLAN_HTML } from './pagePlanLine';
import { SESSION_LOGIC } from './pageSession';
import { RLINE_HTML } from './pageReleaseLine';
import { CSS_PARTS, SCRIPT_PARTS } from './pageParts';
import { RENDER_SCRIPT } from './pageRender';
import { PICTURES_SCRIPT } from './pagePictures';
import { SQLSTATE } from './sources/supabase';

export function page(cfg: { supabaseUrl: string; anonKey: string }, nonce: string): Response {
  const config = JSON.stringify(cfg).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>LangQuest operations</title>
<style nonce="${nonce}">
${CSS_PARTS.join('\n')}
</style>
</head>
<body>
<div class="shell">
${SHELL_HTML}
<div class="mainw">
<header class="top">
  <div class="tt"><h1 id="view-title">LangQuest operations</h1><p class="verdict" id="view-say" role="status"></p></div>
  <form class="look" id="start-look" role="search"><label for="start-q" hidden>Look up</label>
    <input id="start-q" type="search" placeholder="Look up E-7K2Q01, an install id, an email or a name" required><button type="submit">Look up</button></form>
  <span class="tools"><button id="expand-all" type="button" hidden>Expand all</button><button id="collapse-all" type="button" hidden>Collapse all</button></span>
  ${ASK_HTML}
  ${MINE_HTML}
  ${PLAN_HTML}
  <button id="refresh" type="button" hidden><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.refresh}</svg>Refresh <small id="checked"></small></button>
  <button id="signout" type="button" hidden>Sign out</button>
</header>
<main>
  <div id="out" role="status" aria-live="polite"></div>
  <div id="claude-limit" role="status" hidden></div>
  <form id="signin" class="signin" hidden>
    <h2>Sign in</h2>
    <p class="muted">With your Global Viewer account. Only LangQuest Global Viewers, on a session verified with their authenticator, can see this page.</p>
    <label for="email">Email</label><input id="email" type="email" autocomplete="username" required>
    <label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required>
    <p><button class="primary" type="submit">Sign in</button></p>
  </form>
  <form id="mfa" class="signin" hidden>
    <h2>Enter your code</h2>
    <p class="muted">The 6-digit code from your authenticator app.</p>
    <label for="code">Code</label><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
    <p><button class="primary" type="submit">Continue</button></p>
  </form>
  <div id="board" hidden>
${OVERVIEW_HTML}
${START_HTML}
    <section class="card" id="attention">
      <div class="head"><h2>Needs attention</h2><span class="pill wait" id="attention-pill">Checking…</span></div>
      <ul id="attention-list"></ul>
    </section>
    <section class="card wide" id="org" hidden></section>
    <div id="fold" hidden></div>
    <div id="mapv" hidden>
      ${SYSMAP_HTML}
    </div>
    <div id="sum"></div>
${RLINE_HTML}
    <div class="grid" id="grid"></div>
  </div>
</main>
</div>
</div>
<div id="tip" role="tooltip" hidden></div>
<script nonce="${nonce}">
const CFG = ${config};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const KEY = 'lq-admin-session';
// The web app's own session on this host (apps/mobile/src/server/sessionKey.ts), used while it is
// already verified with an authenticator and still fresh. Only read: renewing it here would spend the
// app's refresh token and sign the app out.
const APP_KEY = 'sb-' + new URL(CFG.supabaseUrl).hostname.split('.')[0] + '-auth-token';

// ---- formatting ----------------------------------------------------------------
const num = (n) => (n === null || n === undefined || n === '') ? '–' : Number(n).toLocaleString('en');
const pct = (x) => (x === null || x === undefined) ? '–' : (x * 100).toFixed(x < 0.01 ? 2 : 1) + '%';
const ms = (n) => n === null || n === undefined ? '–' : n >= 60000 ? (Math.round(n / 60000) >= 60 ? longTime(n) : (n / 60000).toFixed(1) + ' min') : n >= 1000 ? (n / 1000).toFixed(1) + ' s' : Math.round(n) + ' ms';
const bytes = (b) => { if (b === null || b === undefined) return '–'; const u = ['B','KB','MB','GB','TB']; let i = 0; let v = Number(b); while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; } return v.toFixed(v >= 10 || i === 0 ? 0 : 1) + ' ' + u[i]; };
function ago(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 0) return 'just now';
  if (s < 90) return Math.round(s) + ' s ago';
  if (s < 5400) return Math.round(s / 60) + ' min ago';
  if (s < 172800) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}
const when = (iso) => iso ? '<span title="' + esc(new Date(iso).toLocaleString()) + '">' + esc(ago(iso)) + '</span>' : 'never';
/**
 * One figure. 'span' is the time it covers, under its label (help is found by
 * the label alone): 'last 24 h', 'since 3 Oct', 'now'. Every count says one
 * unless its label already does.
 */
const stat = (value, label, tone, span) => '<div class="stat ' + (tone || '') + '"><b>' + value + '</b><span>' + esc(label) + '</span>' +
  (span ? '<small>' + esc(span) + '</small>' : '') + '</div>';
const LAST_DAY = 'last 24 h', LAST_WEEK = 'last 7 days', NOW = 'now', ALL_TIME = 'all time';
const day = (iso) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
/** A count since a known start, such as a counter's last reset; 'span unknown' when the start is not known. */
const since = (iso) => iso ? 'since ' + day(iso) : 'span unknown';
/** A queue's span: how long its oldest item has waited. */
const oldest = (iso, none) => iso ? 'oldest ' + ago(iso) : (none || 'none waiting');
const reviewSpan = (r) => r && r.count ? num(r.count) + ' reviews ' + since(r.since) : '';
/**
 * A table shows its first TABLE_ROWS rows; the rest wait behind one button, so a long list does not push the
 * page's other parts off the screen. A table a person opened stays open over a refresh (by its headings).
 */
const TABLE_ROWS = 20;
const tablesOpen = new Set();
function table(cols, rows) {
  if (!rows.length) return '<p class="muted">Nothing here.</p>';
  const sig = cols.map((c) => c.h).join('|');
  const all = rows.length <= TABLE_ROWS + 5 || tablesOpen.has(sig);
  return '<div class="scroll"><table><thead><tr>' + cols.map((c) => '<th' + (c.n ? ' class="n"' : '') + '>' + esc(c.h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r, i) => '<tr' + (!all && i >= TABLE_ROWS ? ' hidden' : '') + '>' + cols.map((c) => '<td' + (c.n ? ' class="n"' : '') + (c.h ? ' data-h="' + esc(c.h) + '"' : '') + '>' + c.v(r) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' +
    (all ? '' : '<button type="button" class="morerows" data-more-rows="' + esc(sig) + '">Show all ' + num(rows.length) + ' rows</button>');
}
const short = (id) => id ? '<code title="' + esc(id) + '">' + esc(String(id).slice(0, 8)) + '</code>' : '–';

// ---- the session ----------------------------------------------------------------
function session() { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } }
function keep(s) { sessionStorage.setItem(KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at })); }
/** The page's answer at the top: it stays in view while the page scrolls, until the next answer or its Close. */
function say(text, tone) { $('out').innerHTML = text ? '<p class="notice ' + (tone || '') + '"' + (tone === 'red' ? ' role="alert"' : '') + '><span>' + esc(text) + '</span><button type="button" data-close-out aria-label="Close">×</button></p>' : ''; }
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-close-out]')) say(''); });

async function auth(grant, body) {
  const res = await fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=' + grant, {
    method: 'POST', headers: { apikey: CFG.anonKey, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const s = await res.json().catch(() => ({}));
  if (!res.ok || !s.access_token) throw new Error(s.error_description || s.msg || 'Sign-in failed (' + res.status + ')');
  keep(s);
  return s;
}

function claims(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } }
function borrowed() {
  try {
    const s = JSON.parse(localStorage.getItem(APP_KEY) || 'null');
    if (!s || !s.access_token || (s.expires_at || 0) * 1000 <= Date.now() + 60000) return null;
    return claims(s.access_token).aal === 'aal2' ? s.access_token : null;
  } catch { return null; }
}

// ---- one renewal of the sign-in at a time (pageSession.ts) ----
${SESSION_LOGIC}
/**
 * A live access token: this tab's own, renewed with its refresh token when it is about to run out
 * (once, however many reads ask at the same time), else the app's while it lasts.
 */
const token = sessionTokens({
  read: session, borrowed, keep, now: () => Date.now(),
  drop: () => sessionStorage.removeItem(KEY),
  post: async (refreshToken) => {
    const res = await fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { apikey: CFG.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken })
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
});

async function api(path) {
  const t = await token();
  if (!t) { showSignIn(); throw new Error('Signed out'); }
  // A part with no answer says so after a minute, rather than stay at Loading… for good.
  let res;
  try { res = await fetch(path, { headers: { authorization: 'Bearer ' + t }, signal: AbortSignal.timeout(60000) }); }
  catch (err) { throw new Error(err && err.name === 'TimeoutError' ? 'No answer within 60 s.' : 'Could not reach the dashboard API: ' + (err && err.message)); }
  if (res.status === 401) { sessionStorage.removeItem(KEY); showSignIn('Your sign-in ended. Sign in again.'); throw new Error('Signed out'); }
  const body = await res.json().catch(() => ({}));
  if (res.status === 403 && body.need === 'code' && session()) { askCode(); throw new Error('Not an admin'); }
  if (res.status === 403) { denied(body); throw new Error('Not an admin'); }
  if (!res.ok) throw new Error(body.error || ('HTTP ' + res.status));
  return body;
}

function showSignIn(message) {
  $('board').hidden = true; $('refresh').hidden = true; $('signout').hidden = true; $('mfa').hidden = true; $('mine').hidden = true; $('mine-panel').hidden = true; $('ask-top').hidden = true; $('ask-panel').hidden = true; $('plan').hidden = true;
  $('signin').hidden = false; say(message || '', message ? 'red' : '');
}

function askCode(message) {
  $('board').hidden = true; $('signin').hidden = true; $('refresh').hidden = true; $('signout').hidden = false;
  $('mfa').hidden = false; $('code').value = ''; say(message || '', message ? 'red' : '');
  $('code').focus();
}

function denied(body) {
  $('board').hidden = true; $('signin').hidden = true; $('mfa').hidden = true; $('refresh').hidden = true; $('signout').hidden = !session();
  say(body.error || 'This account cannot open this page.', 'red');
  // Someone the app signed in, who is not a Global Viewer here, may sign in with the account that is.
  if (!session()) $('signin').hidden = false;
}

/** Steps this tab's session up to aal2 with the person's verified authenticator (Supabase Auth's factors API). */
async function verifyCode(code) {
  const t = await token();
  const headers = { apikey: CFG.anonKey, authorization: 'Bearer ' + t, 'content-type': 'application/json' };
  const user = await (await fetch(CFG.supabaseUrl + '/auth/v1/user', { headers })).json();
  const factor = (user.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
  if (!factor) throw new Error('This account has no authenticator yet. Set one up in the app: Me, then Global Viewer.');
  const challenge = await (await fetch(CFG.supabaseUrl + '/auth/v1/factors/' + factor.id + '/challenge', { method: 'POST', headers, body: '{}' })).json();
  if (!challenge.id) throw new Error(challenge.msg || 'Could not ask for a code.');
  const res = await fetch(CFG.supabaseUrl + '/auth/v1/factors/' + factor.id + '/verify', { method: 'POST', headers, body: JSON.stringify({ challenge_id: challenge.id, code }) });
  const s = await res.json().catch(() => ({}));
  if (!res.ok || !s.access_token) throw new Error(s.msg || s.error_description || 'That code did not work. Try the newest one.');
  keep(s);
}

$('signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('Signing in…');
  try {
    await auth('password', { email: $('email').value.trim(), password: $('password').value });
    $('password').value = '';
    await start();
  } catch (err) { say(err.message, 'red'); }
});
$('mfa').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('Checking…');
  try { await verifyCode($('code').value.trim()); $('mfa').hidden = true; await start(); }
  catch (err) { askCode(err.message); }
});
$('signout').addEventListener('click', async () => {
  const t = (session() || {}).access_token;
  sessionStorage.removeItem(KEY);
  if (t) fetch(CFG.supabaseUrl + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: CFG.anonKey, authorization: 'Bearer ' + t } }).catch(() => {});
  showSignIn();
});
$('refresh').addEventListener('click', () => load(true));

// ---- the sections ----------------------------------------------------------------
const BASE_SECTIONS = [
  { id: 'jobs', title: 'Server jobs', src: 'diag.jobs: projections, push delivery, v2 import, the web Worker\\'s cron, webhooks, invite email' },
  { id: 'code', title: 'The web app and automatic jobs', src: 'GitHub main, its Actions runs, and what app.langquest.org serves' },
  { id: 'clients', title: 'Phones and browsers', src: 'Field diagnostics every install sends (docs/diagnostics.md)', wide: true },
  { id: 'cloudflare', title: 'Cloudflare', src: 'Workers requests, errors, deploys and builds, last 24 h' },
  { id: 'supabase', title: 'Supabase', src: 'Project health, Edge Functions and log counts, last 24 h' },
  { id: 'database', title: 'Database', src: 'Size, connections and RPC timings (pg_stat_statements)' },
  { id: 'expo', title: 'Phone app builds and updates (Expo)', src: 'EAS builds, store submissions and over-the-air updates' },
  { id: 'googleplay', title: 'Google Play', src: 'Android vitals (crashes and ANRs) and reviews' },
  { id: 'appstore', title: 'App Store', src: 'App Store Connect: versions in review, builds and reviews' },
  { id: 'v2', title: 'v2 import', src: 'diag.v2_import_status: the latest transfer of each v2 project' },
  { id: 'feedback', title: 'Feedback', src: 'What people sent from the help button, last 30 days', wide: true },
  { id: 'lookup', title: 'Look up', src: 'An error code someone read out (E-…), an email or profile id, an install id, or an organization or language name' }
];
// The page's sections, each gathering the parts about one subject (pageOps.ts GROUPS); a part is what one source answers.
const SECTIONS = ${JSON.stringify(GROUPS)};
/** SQLSTATE names for the Supabase errors table (sources/supabase.ts). */
const SQLSTATE = ${JSON.stringify(SQLSTATE)};
const PART_TITLE = Object.assign(Object.fromEntries(BASE_SECTIONS.concat(${JSON.stringify(OPS_SECTIONS)}).map((s) => [s.id, s.title])), ${JSON.stringify(PART_TITLES)});
const groupOf = (part) => SECTIONS.find((g) => g.parts.includes(part));
const PARTS = SECTIONS.flatMap((g) => g.parts);
const results = {};

function layout() {
  $('grid').innerHTML = SECTIONS.map((s) => '<section class="card' + (s.wide ? ' wide' : '') + '" id="card-' + s.id + '"><div class="head" data-toggle="' + s.id + '"><div><h2>' +
    '<button type="button" class="toggle" id="toggle-' + s.id + '" aria-expanded="true" aria-controls="body-' + s.id + '"><span class="chev" aria-hidden="true">▾</span><span class="gt" data-help-key="group:' + s.id + '">' + esc(s.title) + '</span><span class="dt">All the details</span></button>' +
    '</h2><div class="src">' + esc(s.src) + '</div></div><span class="pill wait" id="pill-' + s.id + '">' + (s.id === 'lookup' ? '' : 'Loading…') + '</span></div>' +
    '<div class="body" id="body-' + s.id + '"></div><div class="hist" id="hist-' + s.id + '" hidden></div></section>').join('');
  for (const s of SECTIONS) applyOpen(s.id);
  annotate($('grid'));
  $('pill-lookup').hidden = true;
  $('body-lookup').innerHTML = '<form id="lookup-form"><label for="q" hidden>Look up</label><input id="q" type="search" placeholder="E-7K2Q01, an email, an install id, or a name" required>' +
    '<p><button type="submit">Look up</button></p></form><div id="lookup-out"></div>';
  $('lookup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('lookup-out').innerHTML = '<p class="muted">Looking…</p>';
    try { renderLookup(await api('/ops/api/lookup?q=' + encodeURIComponent($('q').value.trim()))); }
    catch (err) { $('lookup-out').innerHTML = '<p class="bad">' + esc(err.message) + '</p>'; }
  });
}

/**
 * How much each alert matters (section.ts Level), most first. An unreadable
 * part is something to watch: the page cannot tell how bad it is.
 */
const LEVEL = {
  urgent: { title: 'Act now', note: 'people are blocked or their work is at risk', count: (n) => n + ' urgent' },
  problem: { title: 'Fix soon', note: 'broken, but nobody loses work while it waits', count: (n) => n + (n === 1 ? ' problem' : ' problems') },
  watch: { title: 'Watch', note: 'worth a look; it may be nothing', count: (n) => n + ' to watch' }
};
const LEVELS = Object.keys(LEVEL);
function counts(got) {
  const c = { urgent: 0, problem: 0, watch: 0 };
  for (const s of got) {
    for (const a of s.alerts || []) c[a.level in c ? a.level : 'watch'] += 1;
    if (s.state === 'error') c.watch += 1;
  }
  return c;
}

/** One status for a section from its parts': its most urgent level and how many at it; OK only when every part answered. */
function pill(g) {
  const got = g.parts.map((p) => results[p]).filter(Boolean);
  const c = counts(got);
  const top = LEVELS.find((l) => c[l] > 0);
  if (top) return [top, LEVEL[top].count(c[top])];
  if (got.length < g.parts.length) return ['wait', 'Loading…'];
  if (got.every((s) => s.state === 'off')) return ['off', 'Not connected'];
  return ['ok', 'OK'];
}

/** A part as it reads inside its section: its sub-heading when the section has others (not under its own tab: the tab names it), then its body, or why there is none. */
function partHtml(g, id, tabbed) {
  const s = results[id];
  const head = g.parts.length > 1 && !tabbed ? '<h3 class="part"><span data-help-key="section:' + id + '">' + esc(PART_TITLE[id] || id) + '</span></h3>' : '';
  if (!s) return head + skel('lines');
  if (s.state === 'off') return head + '<p class="setup muted">Not connected. ' + esc(s.setup) + '</p>';
  // Each line is a card (pageCards.ts); the container's answer has no part of its own (show), so its lines read with the jobs'.
  // On a section's own page the cards lead its summary (pageSummary.ts), so All the details leaves them out: each shows once.
  const lines = cardsUp() ? '' : lineCards(id === 'jobs' && results.container ? (s.alerts || []).map((a) => Object.assign({ part: 'jobs' }, a)).concat((results.container.alerts || []).map((a) => Object.assign({ part: 'container' }, a))) : s.alerts, g.id, id);
  if (s.state === 'error') return head + lines + (cardsUp() ? failed('Could not read: ' + (s.error || 'unknown') + '.', retryPart(id)) : lineCards([{ level: 'watch', key: 'unreadable', subject: id, text: 'Could not read: ' + (s.error || 'unknown') + '.' }], g.id, id) + '<p><button type="button" ' + retryPart(id) + '>Try again</button></p>');
  try {
    if (id === 'jobs') return head + lines + numbers(id, renderJobs(s.data, results.container));
    // A picture leads its part (pageLists.ts, pageMeters.ts); its numbers and tables wait behind one tap.
    const pic = listPicture(id, s.data);
    const html = (RENDER[id] || ((d) => '<pre>' + esc(JSON.stringify(d, null, 2)) + '</pre>'))(s.data);
    // A part that nothing draws (no picture, no line over time) keeps its table open, and so does one that holds a queue for a person.
    return head + lines + counted(s.data) + (pic ? '<div class="part-pic">' + pic + '</div>' : '') + ((pic || METRIC[id]) && !QUEUE.test(html) ? numbers(id, html) : html);
  } catch (err) { return head + lines + '<p class="bad">Could not show this: ' + esc(err.message) + '</p>'; }
}

/**
 * A part's numbers and tables, closed until a tap opens them, so a section
 * shows its pictures first (plan 5c); a part stays open through a refresh
 * once opened.
 */
const openNumbers = new Set();
// Grant, Accept, Send to Claude, Add a note, Connect, Publish, Seen or Done (pageLists.ts QUEUE_CONTROLS).
const QUEUE = /${QUEUE_SOURCE}/;
function numbers(id, html) {
  return '<details class="numbers" data-part="' + esc(id) + '"' + (openNumbers.has(id) ? ' open' : '') + '><summary><span class="sn">Show the numbers</span><span class="hn">Hide the numbers</span></summary>' + html + '</details>';
}
// toggle does not bubble, so it is caught on its way down.
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d.matches || !d.matches('details.numbers')) return;
  if (d.open) openNumbers.add(d.dataset.part); else openNumbers.delete(d.dataset.part);
}, true);
// The rest of a long table (table): one tap shows every row, and the table stays open over a refresh.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-more-rows]');
  if (!b) return;
  tablesOpen.add(b.dataset.moreRows);
  const box = b.previousElementSibling;
  if (box) for (const tr of box.querySelectorAll('tr[hidden]')) tr.hidden = false;
  b.remove();
});

/** A part the database counts every 10 minutes (docs/decisions/2026-11-17-ops-phone-counts-every-10-minutes.md): when, and late past 25 minutes. */
function counted(d) {
  if (!d || !d.countedAt) return '';
  const at = new Date(d.countedAt);
  const late = Date.now() - at.getTime() > 25 * 60000;
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
  return '<p class="counted ' + (late ? 'bad' : 'muted') + '" title="' + esc(ago(d.countedAt)) + '">Counted at ' + esc(time) + ' UTC'
    + (late ? ', late: the count runs every 10 minutes (ops_counts in Server jobs).' : ', every 10 minutes.') + '</p>';
}

/** The jobs as diag records them, with whether each runs now (the job container's answer) in the same row. */
function renderJobs(d, container) {
  const now = container && container.state === 'ok' ? Object.fromEntries(container.data.jobs.map((j) => [j.job, j])) : {};
  const note = !container ? '' : container.state === 'off' ? '<p class="setup muted">Running now: not connected. ' + esc(container.setup) + '</p>'
    : container.state === 'error' ? '<p class="bad">Running now: could not read: ' + esc(container.error) + '</p>' : '';
  return RENDER.jobs(d, now) + note + (Object.keys(now).length ? '<p class="muted">Run now starts a job its schedule would start anyway; a job already running is left alone. Each is recorded (Support).</p>' : '');
}

/**
 * New HTML into a box, as a refresh must put it: nothing moves that the
 * person did not move. The same HTML leaves the box as it is. New HTML keeps
 * what the person opened, typed, ticked and focused in the box, and where
 * they scrolled a box sideways; the pictures already fetched show at once
 * (wireFixPictures, wireScreenshots). False when the box did not change.
 */
const drawnHtml = new WeakMap();
function fieldKey(el) {
  return el.tagName + el.getAttributeNames().filter((a) => !/^(checked|value|style|class|tabindex|aria-|data-help|data-wired)/.test(a)).sort().map((a) => a + '=' + el.getAttribute(a)).join(' ');
}
function keyed(els, keyOf) {
  const seen = {};
  return els.map((el) => { const k = keyOf(el); seen[k] = (seen[k] || 0) + 1; return [k + '#' + seen[k], el]; });
}
function redraw(el, html) {
  if (!el || drawnHtml.get(el) === html) return false;
  const summary = (d) => { const s = d.querySelector('summary'); return s ? s.textContent.trim() : ''; };
  const opened = new Map(keyed([...el.querySelectorAll('details')], summary).map(([k, d]) => [k, d.open]));
  const fields = new Map(keyed([...el.querySelectorAll('textarea, input, select')], fieldKey).map(([k, f]) => [k, f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.value]));
  const sideways = [...el.querySelectorAll('*')].filter((x) => x.scrollLeft > 0).map((x) => [fieldKey(x), x.scrollLeft]);
  const a = document.activeElement, focus = a && a !== el && el.contains(a) ? keyed([...el.querySelectorAll(a.tagName)], fieldKey).find(([, x]) => x === a) : null;
  const sel = focus && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  // The card the person reads keeps its list's order and its place on the screen (pageHold.ts).
  const seen = holdBefore(el);
  el.innerHTML = html;
  holdAfter(el, seen);
  drawnHtml.set(el, html);
  for (const [k, d] of keyed([...el.querySelectorAll('details')], summary)) if (opened.has(k)) d.open = opened.get(k);
  for (const [k, f] of keyed([...el.querySelectorAll('textarea, input, select')], fieldKey)) {
    if (!fields.has(k)) continue;
    if (f.type === 'checkbox' || f.type === 'radio') f.checked = fields.get(k); else f.value = fields.get(k);
  }
  for (const [k, left] of sideways) { const x = [...el.querySelectorAll('*')].find((y) => fieldKey(y) === k); if (x) x.scrollLeft = left; }
  if (focus) {
    const x = keyed([...el.querySelectorAll(a.tagName)], fieldKey).find(([k]) => k === focus[0]);
    if (x) { x[1].focus({ preventScroll: true }); if (sel) try { x[1].setSelectionRange(sel[0], sel[1]); } catch {} }
  }
  return true;
}
${HOLD_LOGIC}
${HOLD_SCRIPT}

function show(id, s) {
  // A part drawn again from what the page holds keeps its own answer; the page draws it without its resolved lines (pageResolve.ts).
  if (s !== results[id] || !(id in RAW)) RAW[id] = s;
  results[id] = withoutResolved(RAW[id]);
  s = results[id];
  if (id === 'videos' && s && s.state === 'ok') VIDEOS = s.data;
  // The top line's Claude plan button says how much of the week is used (pagePlanLine.ts).
  if (id === 'claudeplan') planNow(s);
  if (SENDS.size) pruneSends();
  // The Claude plan at its limit: one line on every page, and the buttons Claude would lose are off (pageLimit.ts).
  if (id === 'claudeplan') drawLimit();
  const g = groupOf(id);
  if (!g) return;
  const [cls, text] = pill(g);
  const el = $('pill-' + g.id); el.className = 'pill ' + cls; el.textContent = text;
  drawBody(g);
  if (id === 'userissues') redrawLineCards();
  // A line that came in shows a closed issue's problem again, or no more: User issues says so too (pageFixes.ts liveIssues).
  else if (backChanged()) drawBody(groupOf('userissues'));
  // The open issues' states in Linear, at most each 2 minutes (pageMine.ts syncIssueStates).
  if (id === 'userissues' && s && s.state === 'ok') syncIssueStates();
  // A report's card shows its issue's step from the User issues part's answer (pageReports.ts).
  if (id === 'userissues' && results.userreports) drawBody(groupOf('userreports'));
  drawSummary();
  focusCard();
  if (view().name === 'all') applyOpen(g.id);
  attention();
  renderStart();
}

/**
 * A section with tabs (pageOps.ts GROUPS tabs) shows one part at a time on its own page: the part chosen
 * here, its first until a tap. On All sections every part shows, as before.
 */
const partTab = {};
const tabbed = (g) => Boolean(g.tabs) && view().name === 'group';
const partShown = (g) => (g.parts.includes(partTab[g.id]) ? partTab[g.id] : g.parts[0]);
function partTabs(g) {
  const on = partShown(g);
  return '<div class="ptabs" role="tablist" aria-label="Parts of this page">' + g.parts.map((p) => {
    const n = ((results[p] && results[p].alerts) || []).length;
    return '<button type="button" role="tab" aria-selected="' + (p === on) + '" data-ptab="' + esc(g.id + ':' + p) + '">' + esc(PART_TITLE[p] || p) + (n ? '<span class="cnt">' + num(n) + '</span>' : '') + '</button>';
  }).join('') + '</div>';
}
/** Shows a section's part: a tap on its tab, or a link that needs what the part holds (pageBlocks.ts, pageCards.ts). */
function showPart(id, part) {
  const g = SECTIONS.find((s) => s.id === id);
  if (!g || !g.tabs || partShown(g) === part) return;
  partTab[id] = part;
  drawBody(g);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-ptab]');
  if (!b) return;
  const [id, part] = b.dataset.ptab.split(':');
  showPart(id, part);
});

/** A section's card from its parts' answers, drawn over the old one in place. */
function drawBody(g) {
  // The container's answer lives in the Jobs table, not as a part of its own.
  const html = tabbed(g) ? partTabs(g) + partHtml(g, partShown(g), true) : g.parts.filter((p) => p !== 'container').map((p) => partHtml(g, p)).join('');
  if (redraw($('body-' + g.id), html)) {
    wirePictures();
    if (g.parts.includes('tutorials')) layoutTimelines();
    // The User issues page's timeline, and a card open over it (pageIssueLine.ts).
    if (g.parts.includes('userissues')) ilAfterDraw();
    annotate($('body-' + g.id));
  }
}
/** On a section's own page its lines' cards lead the summary above (pageSummary.ts), not its parts. */
const cardsUp = () => view().name === 'group';

function attention() {
  const items = [];
  for (const g of SECTIONS) for (const part of g.parts) {
    const s = results[part];
    if (!s) continue;
    for (const a of s.alerts || []) items.push({ level: a.level, text: a.text, link: a.link, where: g.title, id: g.id, alert: a });
    if (s.state === 'error') items.push({ level: 'watch', text: 'Could not read: ' + s.error, where: g.title, id: g.id });
  }
  const loading = PARTS.filter((p) => !results[p]).length;
  const c = counts(SECTIONS.flatMap((g) => g.parts.map((p) => results[p]).filter(Boolean)));
  const top = LEVELS.find((l) => c[l] > 0);
  const el = $('attention-pill');
  el.className = 'pill ' + (top || (loading ? 'wait' : 'ok'));
  el.textContent = top ? LEVELS.filter((l) => c[l] > 0).map((l) => LEVEL[l].count(c[l])).join(', ') : loading ? 'Checking…' : 'All clear';
  // A link only to https pages: an alert's link comes from what a workflow wrote (apps/admin/src/sources/github.ts).
  const fix = (i) => String(i.link || '').startsWith('https://') ? ' <a href="' + esc(i.link) + '" target="_blank" rel="noopener">Open</a>' : '';
  const item = (i) => '<li><span class="dot ' + i.level + '"></span><span>' + esc(tidy(i.text)) + fix(i) + ' <button type="button" class="link where" data-goto="' + esc(i.id) + '">' + esc(i.where) + '</button>' + fixHtml(i.alert, true) + '</span></li>';
  redraw($('attention-list'), items.length
    ? LEVELS.map((l) => {
      const at = items.filter((i) => (i.level in LEVEL ? i.level : 'watch') === l);
      return at.length ? '<li class="level">' + LEVEL[l].title + ' <small>' + LEVEL[l].note + '</small></li>' + at.map(item).join('') : '';
    }).join('')
    : (loading ? '' : '<li><span class="dot ok"></span><span>Nothing needs attention right now.</span></li>'));
}

/** The CLI's alert wording names times as ISO and schedules as 00:10:00; this page says them as people do. */
function tidy(text) {
  return String(text)
    .replace(/\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})/g, (iso) => ago(iso))
    .replace(/every (\\d\\d):(\\d\\d):(\\d\\d)/g, (m, h, mi) => 'every ' + (Number(h) ? Number(h) + ' h' : Number(mi) + ' min'));
}

${RENDER_SCRIPT}

function renderLookup(r) {
  let h = '';
  if (r.kind === 'error') {
    const list = r.result || [];
    if (!list.length) h = '<p class="muted">No error with that code.</p>';
    for (const e of list) {
      h += '<p><b>' + esc((e.t && e.t.name) || 'Error') + '</b> ' + esc((e.t && e.t.where) || '') + (e.t && e.t.code ? ' <code>' + esc(e.t.code) + '</code>' : '') + ' · ' + when(e.at) + ' · install ' +
        '<button class="link" data-q="' + esc(e.installId) + '">' + esc(String(e.installId).slice(0, 8)) + '</button></p>' +
        '<p class="muted">' + esc(e.context ? [e.context.os, e.context.osVersion, e.context.model, e.context.appVersion, e.context.channel, e.context.runtimeVersion].filter(Boolean).join(' · ') : '') + '</p>' +
        (e.stack ? '<pre>' + esc(e.stack) + '</pre>' : '') +
        (e.before && e.before.length ? '<h3>Just before</h3><pre>' + esc(e.before.map((b) => b.at + '  ' + b.kind + '  ' + JSON.stringify(b.t) + '  ' + JSON.stringify(b.n)).join('\\n')) + '</pre>' : '');
    }
  } else if (r.kind === 'person') {
    h = renderPerson(r.result);
  } else if (r.kind === 'install') {
    h = installView(r.result);
  } else {
    const list = r.result || [];
    h = list.length ? table([
      { h: 'Kind', v: (f) => esc(f.kind) }, { h: 'Name', v: (f) => esc(f.name) }, { h: 'Organization', v: (f) => short(f.org_id) }, { h: 'Language', v: (f) => short(f.language_id) }
    ], list) + '<p class="muted">npm run diag -- report &lt;org&gt; &lt;language&gt; gives the full report.</p>' : '<p class="muted">Nothing matches.</p>';
  }
  $('lookup-out').innerHTML = h;
  annotate($('lookup-out'));
}

document.addEventListener('click', (e) => {
  const q = e.target.closest && e.target.closest('[data-q]');
  if (q) { setOpen('lookup', true); $('q').value = q.dataset.q; $('lookup-form').requestSubmit(); $('card-lookup').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
});

${PICTURES_SCRIPT}

// ---- loading ----------------------------------------------------------------------
// ---- sections open and closed ---------------------------------------------------
// A section starts closed when it is fine or not connected, and open when something
// needs a look; the viewer's own choice, once made, is kept in this browser.
const OPEN_KEY = 'lq-ops-open';
function savedOpen() { try { return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch { return {}; } }
function saveOpen(id, open) { try { const s = savedOpen(); s[id] = open; localStorage.setItem(OPEN_KEY, JSON.stringify(s)); } catch {} }
function setOpen(id, open) {
  const card = $('card-' + id); if (!card) return;
  card.classList.toggle('collapsed', !open);
  const b = $('toggle-' + id); if (b) b.setAttribute('aria-expanded', String(open));
}
function autoOpen(id) {
  if (id === 'lookup') return true;
  const g = SECTIONS.find((x) => x.id === id);
  return !!g && g.parts.some((p) => { const s = results[p]; return !!s && (s.state === 'error' || (s.alerts || []).length > 0); });
}
function applyOpen(id) { const saved = savedOpen()[id]; setOpen(id, typeof saved === 'boolean' ? saved : autoOpen(id)); }
document.addEventListener('click', (e) => {
  const go = e.target.closest && e.target.closest('[data-goto]');
  if (go) { setOpen(go.dataset.goto, true); saveOpen(go.dataset.goto, true); $('card-' + go.dataset.goto).scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const head = e.target.closest && e.target.closest('[data-toggle]');
  if (!head || e.target.closest('.body')) return;
  const id = head.dataset.toggle;
  const open = $('card-' + id).classList.contains('collapsed');
  // A section's own page keeps its own choice for All the details (pageSummary.ts); All sections keeps its own.
  setOpen(id, open);
  if (view().name === 'group') saveDetails(id, open); else saveOpen(id, open);
});
$('expand-all').addEventListener('click', () => { for (const s of SECTIONS) { setOpen(s.id, true); saveOpen(s.id, true); } });
$('collapse-all').addEventListener('click', () => { for (const s of SECTIONS) { setOpen(s.id, s.id === 'lookup'); saveOpen(s.id, s.id === 'lookup'); } });

// ---- what each indicator means (pageHelp.ts), on hover or keyboard focus -----------------
const SECTION_HELP = ${JSON.stringify(SECTION_HELP).replace(/</g, '\\u003c')};
const GROUP_HELP = ${JSON.stringify(GROUP_HELP).replace(/</g, '\\u003c')};
const HELP = ${JSON.stringify(HELP).replace(/</g, '\\u003c')};
const HELP_PREFIXES = ${JSON.stringify(HELP_PREFIXES).replace(/</g, '\\u003c')};
function helpFor(key) {
  if (key.startsWith('section:')) return SECTION_HELP[key.slice(8)] || null;
  if (key.startsWith('group:')) return GROUP_HELP[key.slice(6)] || null;
  if (HELP[key]) return HELP[key];
  const p = HELP_PREFIXES.find(([start]) => key.startsWith(start));
  return p ? p[1] : null;
}
/** Marks every label under root that has a description; the tooltip below shows it. */
function annotate(root) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-help-key], h3, th, .stat span')) {
    const text = el.dataset.helpKey || el.textContent.trim();
    const help = text && helpFor(text);
    if (!help) continue;
    el.setAttribute('data-help', help);
    el.setAttribute('aria-description', help);
    if (!el.closest('button')) el.tabIndex = 0;
  }
}
function showTip(el) {
  const tip = $('tip');
  tip.textContent = el.dataset.help; tip.hidden = false;
  const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
  const left = Math.min(Math.max(8, r.left), window.innerWidth - t.width - 8);
  const below = r.bottom + 6 + t.height <= window.innerHeight;
  tip.style.left = left + 'px';
  tip.style.top = (below ? r.bottom + 6 : r.top - t.height - 6) + 'px';
}
const hideTip = () => { $('tip').hidden = true; };
document.addEventListener('mouseover', (e) => { const el = e.target.closest && e.target.closest('[data-help]'); if (el) showTip(el); });
document.addEventListener('mouseout', (e) => { const el = e.target.closest && e.target.closest('[data-help]'); if (el && !el.contains(e.relatedTarget)) hideTip(); });
document.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('[data-help]'); if (el) showTip(el); else hideTip(); });
document.addEventListener('focusout', hideTip);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
window.addEventListener('scroll', hideTip, { passive: true });

${SCRIPT_PARTS.join('\n')}

let loading = false, loadAgain = false;
/**
 * After a tap: the parts it changed, read again from their source, not from the minute's copy a provider
 * keeps (index.ts memo), so the card shows the tap's result. A part that fails keeps what it showed.
 */
async function reread(parts) {
  await Promise.all(parts.map((p) => (p === 'questions' ? loadQuestions() : p === 'resolves' ? loadResolves() : p === 'ops'
    ? api('/ops/api/ops?fresh=1').then((d) => { for (const id of ${JSON.stringify(OPS_IDS)}) show(id, d[id]); })
    : p === 'diag' ? api('/ops/api/diag?fresh=1').then((d) => { for (const id of ['jobs', 'clients', 'database', 'v2', 'feedback']) show(id, d[id]); })
    : api('/ops/api/' + p + '?fresh=1').then((d) => show(p, d))).catch(() => {})));
}
/**
 * A part whose source changes by the hour or the day, and whose answer is still young (pageOps.ts SLOW_IDS): the
 * five-minute refresh leaves it. By the size of the difference, so a computer whose clock is wrong reads it again.
 */
const SLOW = ${JSON.stringify(SLOW_IDS)};
const stands = (id) => SLOW.includes(id) && !!results[id] && results[id].state !== 'error' && Math.abs(Date.now() - Date.parse(results[id].checkedAt)) < ${SLOW_MS};
/** The small reads beside the parts, in one call (index.ts SMALL_READS). Without one the page keeps what it shows there. */
async function loadSmall() {
  const d = await api('/ops/api/start').catch(() => ({}));
  if (d.glance) glanceData = d.glance;
  takeResolves(d.resolves);
  // Draws the Overview, with the pictures and the resolves too.
  takeQuestions(d.questions);
  takeMine(d.mine);
}
async function load(fresh) {
  // A load asked for while one runs goes after it, so the page never keeps an answer older than the ask.
  if (loading) { loadAgain = true; return; }
  loading = true;
  $('refresh').disabled = true;
  // A refresh keeps every number, chart and status on the page until its new answer comes,
  // and then changes it in place: nothing empties, so nothing moves (redraw, refreshCharts).
  refreshCharts();
  const q = fresh ? '?fresh=1' : '';
  const fail = (ids) => (err) => { if (err.message !== 'Signed out' && err.message !== 'Not an admin') for (const id of ids) show(id, { state: 'error', alerts: [], error: err.message }); };
  const jobs = [
    api('/ops/api/diag' + q).then((d) => { for (const id of ['jobs', 'clients', 'database', 'v2', 'feedback']) show(id, d[id]); }).catch(fail(['jobs', 'clients', 'database', 'v2', 'feedback'])),
    api('/ops/api/ops' + q).then((d) => { for (const id of ${JSON.stringify(OPS_IDS)}) show(id, d[id]); }).catch(fail(${JSON.stringify(OPS_IDS)})),
    ...['code', 'cloudflare', 'supabase', 'expo', 'googleplay', 'appstore', ...${JSON.stringify(OWN_CALL_IDS)}].filter((id) => fresh || !stands(id)).map((id) => api('/ops/api/' + id + q).then((d) => show(id, d)).catch(fail([id]))),
    loadSmall(),
    // The line of merges, only while the Releases page shows (pageReleaseLineDraw.ts).
    rlineLoad(fresh),
    // Every step of each user issue, only while the User issues page shows its timeline (pageIssueLine.ts).
    ilLoad(fresh),
    // The pull requests that name a line's Linear issue: without them each line still shows its issue.
    // The User issues page says each issue's pull request, so it is drawn again with them.
    api('/ops/api/fixes' + q).then((d) => { fixData = d; if (results.userissues) show('userissues', results.userissues); else { renderStart(); attention(); } })
      .catch((err) => { fixData = { state: 'error', error: err.message }; if (results.userissues) show('userissues', results.userissues); else renderStart(); })
  ];
  await Promise.all(jobs);
  rlineRedraw();
  $('checked').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('refresh').disabled = false;
  loading = false;
  if (loadAgain) { loadAgain = false; load(false); }
}

async function start() {
  // The page shows at once, each box shimmering until its answer comes (pageLoading.ts), while the
  // server checks the sign-in. Every call checks it again, so the reads start now too: a refused
  // sign-in hides the page and asks for it (api), and nothing waits for one answer before the rest.
  $('signin').hidden = true; $('mfa').hidden = true; say('');
  $('board').hidden = false; $('refresh').hidden = false; $('signout').hidden = false; $('mine').hidden = false; $('ask-top').hidden = false; $('plan').hidden = false; $('expand-all').hidden = false; $('collapse-all').hidden = false;
  if (!$('grid').children.length) layout();
  route();
  const me = api('/ops/api/me').catch(() => null);
  await finishYouTube();
  const deep = /^\\/ops-dashboard\\/org\\/([^/]+)$/.exec(location.pathname);
  if (deep) openOrg(decodeURIComponent(deep[1]), false);
  await Promise.all([me, load(false)]);
}

// Every five minutes while the tab is in front.
setInterval(() => { if (document.visibilityState === 'visible' && !$('board').hidden) load(false); }, 300000);
// While Claude owes an answer to an instruction on a user issue, the issues are read again each minute,
// so its state (works on it now, answered) shows without a reload.
setInterval(() => {
  if (document.visibilityState !== 'visible' || $('board').hidden || loading || !issueWaits()) return;
  api('/ops/api/userissues').then((d) => show('userissues', d)).catch(() => {});
}, 60000);
if (session() || borrowed()) start(); else showSignIn();
</script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': csp(cfg.supabaseUrl, nonce),
      ...SECURITY_HEADERS
    }
  });
}

export const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()'
} as const;

/** Only this page's own script and style, its own API and Supabase Auth; nothing else loads or frames it. */
export function csp(supabaseUrl: string, nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "img-src 'self' blob:",
    // The tutorial films play here, from the app Worker's /api/tutorials/ on this host (decisions.md 180).
    "media-src 'self' blob:",
    `connect-src 'self' ${new URL(supabaseUrl).origin}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'"
  ].join('; ');
}
