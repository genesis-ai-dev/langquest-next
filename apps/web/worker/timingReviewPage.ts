/**
 * `/timings-review`: one sample chapter for each language the batch run of
 * verse timings timed, for a Global Viewer to check by ear
 * (docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md).
 * The chapter plays from Bible Brain's own link, as a phone streams it
 * (`/api/bible/audio`; nothing of FCBH's is kept), its verses light up at our
 * timings, and the person says good, close or off (`/api/timing-review`).
 *
 * It signs in with the ops dashboard's sign-in in the same tab (that tab's
 * session, renewed with its refresh token) or the web app's, as the dashboard
 * borrows it (apps/admin/src/page.ts); it has no sign-in of its own. Plain
 * JavaScript; everything shown is escaped.
 */
export interface ReviewPageConfig {
  supabaseUrl: string;
  anonKey: string;
}

export const TIMINGS_REVIEW_PAGE = '/timings-review';

export function timingReviewPage(cfg: ReviewPageConfig): Response {
  const config = JSON.stringify(cfg).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Verse timings: one chapter for each language</title>
<style>
:root { --primary:#6B48C8; --bg:#F4F2FA; --card:#fff; --ink:#1E1636; --muted:#6E629E; --line:#E3DEF3; --soft:#EEEAF8; --red:#B42318; --redbg:#FDECEA; --green:#1F7A4D; --greenbg:#E6F4EC; --amber:#8A5A00; --amberbg:#FFF4D6; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { --primary:#A48BF0; --bg:#14101F; --card:#1E1830; --ink:#F1EEFA; --muted:#B4A9D8; --line:#332A4D; --soft:#2A2340; --red:#FF8A80; --redbg:#3A1C1C; --green:#7FD6A4; --greenbg:#173326; --amber:#F2C46D; --amberbg:#3A2E12; color-scheme: dark; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
header { padding: 18px 24px 8px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 16px; }
h1 { font-size: 22px; margin: 0; } h2 { font-size: 19px; margin: 0 0 4px; }
.muted { color: var(--muted); } a { color: var(--primary); }
.wrap { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 16px; padding: 8px 24px 32px; align-items: start; }
@media (max-width: 860px) { .wrap { grid-template-columns: 1fr; } .list { max-height: 40vh; } }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px; }
.list { position: sticky; top: 12px; max-height: calc(100vh - 100px); overflow: auto; padding: 6px; }
.filters { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px; }
.filters button[aria-pressed=true] { background: var(--ink); color: var(--card); border-color: var(--ink); }
button { font: inherit; font-weight: 600; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 10px; min-height: 36px; padding: 0 12px; cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
.item { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; width: 100%; text-align: start; border: 0; border-radius: 9px; padding: 8px 10px; font-weight: 500; min-height: 48px; background: transparent; }
.item:hover { background: var(--soft); } .item[aria-current=true] { background: var(--soft); outline: 2px solid var(--primary); }
.item small { grid-column: 1 / -1; color: var(--muted); font-weight: 400; }
.pill { align-self: start; display: inline-block; font-size: 12px; font-weight: 600; border-radius: 999px; padding: 1px 8px; background: var(--line); white-space: nowrap; }
.pill.good { background: var(--greenbg); color: var(--green); } .pill.close { background: var(--amberbg); color: var(--amber); } .pill.off { background: var(--redbg); color: var(--red); }
.pills { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
audio { width: 100%; margin: 6px 0; }
.bar { position: relative; height: 34px; border-radius: 8px; overflow: hidden; background: var(--soft); cursor: pointer; margin: 4px 0 2px; }
.bar span { position: absolute; top: 0; bottom: 0; border-inline-end: 1px solid var(--card); font-size: 11px; color: #fff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.bar span.hi { background: #2E9E63; } .bar span.mid { background: #D69A1B; } .bar span.lo { background: #D1453B; } .bar span.intro { background: var(--muted); }
.bar span.now { outline: 3px solid var(--ink); outline-offset: -3px; z-index: 1; }
.bar i { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--ink); z-index: 2; pointer-events: none; }
.key { font-size: 12px; color: var(--muted); display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.key b { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-inline-end: 4px; vertical-align: -1px; }
.verses { list-style: none; margin: 0; padding: 0; max-height: 46vh; overflow: auto; border: 1px solid var(--line); border-radius: 10px; }
.verses li { display: grid; grid-template-columns: 44px 56px 1fr; gap: 8px; padding: 8px 10px; border-top: 1px solid var(--line); cursor: pointer; }
.verses li:first-child { border-top: 0; } .verses li:hover { background: var(--soft); }
.verses li.now { background: var(--primary); color: #fff; } .verses li.now .muted { color: #fff; }
.verses li .flag { color: var(--red); font-size: 12px; display: block; } .verses li.now .flag { color: #fff; }
.verses .n { font-weight: 700; } .verses .t { font-variant-numeric: tabular-nums; }
.verdict { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; }
.verdict button { min-height: 56px; display: grid; place-content: center; text-align: center; }
.verdict button small { font-weight: 400; color: var(--muted); }
.verdict button[aria-pressed=true].good { background: var(--greenbg); border-color: var(--green); }
.verdict button[aria-pressed=true].close { background: var(--amberbg); border-color: var(--amber); }
.verdict button[aria-pressed=true].off { background: var(--redbg); border-color: var(--red); }
textarea { width: 100%; font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 8px; min-height: 44px; margin-top: 8px; }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 8px; }
.notice { padding: 10px 12px; border-radius: 10px; background: var(--amberbg); color: var(--amber); margin: 8px 0; }
.notice.red { background: var(--redbg); color: var(--red); }
kbd { font: 12px ui-monospace, monospace; border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; }
</style>
</head>
<body>
<header>
  <h1>Verse timings: one chapter for each language</h1>
  <span id="count" class="muted"></span>
  <a href="/ops-dashboard">Ops dashboard</a>
</header>
<div id="out"></div>
<div class="wrap" id="wrap" hidden>
  <nav class="card list" aria-label="Samples">
    <div class="filters" id="filters"></div>
    <div id="items"></div>
  </nav>
  <main class="card" id="detail"></main>
</div>
<script>
const CFG = ${config};
const KEY = 'lq-admin-session';
const APP_KEY = 'sb-' + new URL(CFG.supabaseUrl).hostname.split('.')[0] + '-auth-token';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const BOOKS = { GEN:'Genesis', EXO:'Exodus', LEV:'Leviticus', NUM:'Numbers', DEU:'Deuteronomy', JOS:'Joshua', JDG:'Judges', RUT:'Ruth', '1SA':'1 Samuel', '2SA':'2 Samuel', '1KI':'1 Kings', '2KI':'2 Kings', '1CH':'1 Chronicles', '2CH':'2 Chronicles', EZR:'Ezra', NEH:'Nehemiah', EST:'Esther', JOB:'Job', PSA:'Psalms', PRO:'Proverbs', ECC:'Ecclesiastes', SNG:'Song of Songs', ISA:'Isaiah', JER:'Jeremiah', LAM:'Lamentations', EZK:'Ezekiel', DAN:'Daniel', HOS:'Hosea', JOL:'Joel', AMO:'Amos', OBA:'Obadiah', JON:'Jonah', MIC:'Micah', NAM:'Nahum', HAB:'Habakkuk', ZEP:'Zephaniah', HAG:'Haggai', ZEC:'Zechariah', MAL:'Malachi', MAT:'Matthew', MRK:'Mark', LUK:'Luke', JHN:'John', ACT:'Acts', ROM:'Romans', '1CO':'1 Corinthians', '2CO':'2 Corinthians', GAL:'Galatians', EPH:'Ephesians', PHP:'Philippians', COL:'Colossians', '1TH':'1 Thessalonians', '2TH':'2 Thessalonians', '1TI':'1 Timothy', '2TI':'2 Timothy', TIT:'Titus', PHM:'Philemon', HEB:'Hebrews', JAS:'James', '1PE':'1 Peter', '2PE':'2 Peter', '1JN':'1 John', '2JN':'2 John', '3JN':'3 John', JUD:'Jude', REV:'Revelation' };
const REASONS = { 'low-score': 'the aligner was unsure', 'implausible-duration': 'length not possible', 'too-fast': 'very short for its words', 'too-slow': 'very long for its words', empty: 'no verses', 'no-text': 'no text' };
const VERDICTS = [['good', 'Good', 'each verse starts on time'], ['close', 'Close', 'a little early or late'], ['off', 'Off', 'wrong verses']];
// A stored timing is the aligner's document, checked only for its format, book and chapter (timing_job_save):
// each number of it goes into the markup as a number, never as its text (LAN-541).
const num = (x) => Number(x);
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function say(text, red) { $('out').innerHTML = text ? '<p class="notice' + (red ? ' red' : '') + '" style="margin:8px 24px">' + text + '</p>' : ''; }

// ---- the sign-in: the ops dashboard's in this tab, else the web app's ----
function claims(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } }
let renewing = null;
async function token() {
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch {}
  if (s && s.access_token) {
    if ((s.expires_at || 0) * 1000 > Date.now() + 60000) return s.access_token;
    if (s.refresh_token) {
      renewing = renewing || fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { apikey: CFG.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token })
      }).then((r) => r.json()).then((b) => {
        if (!b.access_token) return null;
        sessionStorage.setItem(KEY, JSON.stringify({ access_token: b.access_token, refresh_token: b.refresh_token, expires_at: b.expires_at }));
        return b.access_token;
      }).catch(() => null).finally(() => { renewing = null; });
      const t = await renewing;
      if (t) return t;
    }
  }
  try {
    const a = JSON.parse(localStorage.getItem(APP_KEY) || 'null');
    if (a && a.access_token && (a.expires_at || 0) * 1000 > Date.now() + 60000 && claims(a.access_token).aal === 'aal2') return a.access_token;
  } catch {}
  return null;
}
const SIGN_IN = 'Sign in on the <a href="/ops-dashboard">ops dashboard</a> first. Then open this page again in the same tab.';
async function api(path, init) {
  const t = await token();
  if (!t) { say(SIGN_IN, true); throw new Error('signed out'); }
  const res = await fetch(path, { ...(init || {}), headers: { ...((init && init.headers) || {}), authorization: 'Bearer ' + t } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) { say(SIGN_IN, true); throw new Error('signed out'); }
  if (!res.ok) throw new Error(body.error || ('Error ' + res.status));
  return body;
}

// ---- the samples ----
let samples = [], filter = 'todo', at = -1, current = null;
const verdictOf = (s) => s.verdict && s.verdict.verdict;
const FILTERS = [['todo', 'Not checked'], ['all', 'All'], ['good', 'Good'], ['close', 'Close'], ['off', 'Off'], ['failed', 'Check failed']];
function shown() {
  return samples.map((s, i) => [s, i]).filter(([s]) => filter === 'all' ? true : filter === 'todo' ? !verdictOf(s) : filter === 'failed' ? !s.ok : verdictOf(s) === filter);
}
function drawList() {
  const n = (f) => samples.filter((s) => f === 'all' ? true : f === 'todo' ? !verdictOf(s) : f === 'failed' ? !s.ok : verdictOf(s) === f).length;
  $('filters').innerHTML = FILTERS.map(([id, label]) => '<button type="button" data-filter="' + id + '" aria-pressed="' + (filter === id) + '">' + esc(label) + ' ' + n(id) + '</button>').join('');
  const list = shown();
  $('items').innerHTML = list.length ? list.map(([s, i]) => {
    const v = verdictOf(s);
    return '<button type="button" class="item" data-at="' + i + '" aria-current="' + (i === at) + '"><span><b>' + esc(s.language) + '</b> ' + esc(s.bibleName || s.bibleId) + '</span>' +
      (v ? '<span class="pill ' + v + '">' + esc(v) + '</span>' : s.ok ? '<span class="pill">check passed</span>' : '<span class="pill off">check failed</span>') +
      '<small>' + esc((BOOKS[s.book] || s.book) + ' ' + s.chapter) + ' · ' + esc(s.audioFileset) + ' · ' + num(s.passed) + ' chapters passed, ' + num(s.failed) + ' failed</small></button>';
  }).join('') : '<p class="muted" style="padding:8px">Nothing here.</p>';
  const done = samples.filter(verdictOf).length;
  $('count').textContent = samples.length + ' languages · ' + done + ' checked';
}
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; drawList(); return; }
  const it = e.target.closest('[data-at]'); if (it) { open(Number(it.dataset.at)); return; }
  const v = e.target.closest('[data-verdict]'); if (v) { send(v.dataset.verdict); return; }
  const seg = e.target.closest('[data-seek]'); if (seg) { const a = $('audio'); if (a) { a.currentTime = Number(seg.dataset.seek) / 1000; a.play().catch(() => {}); } return; }
  const bar = e.target.closest('#bar'); if (bar && current) {
    const r = bar.getBoundingClientRect(); const a = $('audio');
    if (a) { a.currentTime = (e.clientX - r.left) / r.width * current.durationMs / 1000; a.play().catch(() => {}); }
  }
});

async function open(i) {
  at = i; current = samples[i]; drawList();
  const s = current;
  const segs = s.segments || [];
  const flags = {}; for (const f of ((s.check && s.check.flags) || [])) (flags[f.verseStart] = flags[f.verseStart] || []).push(REASONS[f.reason] || f.reason);
  const dur = s.durationMs || (segs.length ? segs[segs.length - 1].endMs : 1);
  const pct = (ms) => (ms / dur * 100).toFixed(3) + '%';
  const tone = (sc) => sc == null ? 'mid' : sc >= 0.5 ? 'hi' : sc >= 0.3 ? 'mid' : 'lo';
  const v = verdictOf(s);
  const c = s.check || {};
  $('detail').innerHTML = '<h2>' + esc(s.bibleName || s.bibleId) + ': ' + esc((BOOKS[s.book] || s.book) + ' ' + s.chapter) + '</h2>' +
    '<div class="pills"><span class="pill">' + esc(s.language) + '</span><span class="pill">' + esc(s.audioFileset) + '</span>' +
    (s.ok ? '<span class="pill good">Check passed</span>' : '<span class="pill off">Check failed</span>') +
    (c.maxDeviation != null ? '<span class="pill">largest drift ' + Math.round(c.maxDeviation * 1000) / 10 + '%</span>' : '') +
    '<span class="pill">' + num(s.bibles) + ' Bible' + (num(s.bibles) === 1 ? '' : 's') + ', ' + num(s.passed) + ' chapters passed, ' + num(s.failed) + ' failed</span></div>' +
    '<audio id="audio" controls preload="auto"></audio>' +
    '<div class="bar" id="bar" title="Each block is one verse. Click to play from there.">' +
      (s.introEndMs ? '<span class="intro" style="left:0;width:' + pct(s.introEndMs) + '">intro</span>' : '') +
      segs.map((g, k) => '<span class="' + tone(g.score) + '" data-k="' + k + '" style="left:' + pct(g.startMs) + ';width:' + pct(Math.max(0, g.endMs - g.startMs)) + '">' + num(g.verseStart) + '</span>').join('') +
      '<i id="head" style="left:0"></i></div>' +
    '<div class="key"><span><b style="background:#2E9E63"></b>sure</span><span><b style="background:#D69A1B"></b>less sure</span><span><b style="background:#D1453B"></b>unsure</span><span>Keys: <kbd>Space</kbd> play or pause, <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> verdict, <kbd>N</kbd> next</span></div>' +
    '<ol class="verses" id="verses">' + segs.map((g, k) => '<li data-seek="' + num(g.startMs) + '" data-k="' + k + '"><span class="n">' + num(g.verseStart) + (num(g.verseEnd) !== num(g.verseStart) ? '–' + num(g.verseEnd) : '') + '</span><span class="t muted">' + clock(g.startMs) + '</span><span><span class="txt" data-v="' + num(g.verseStart) + '"></span>' +
      (flags[g.verseStart] ? '<span class="flag">' + esc(flags[g.verseStart].join(', ')) + '</span>' : '') + '</span></li>').join('') + '</ol>' +
    '<p class="muted" style="margin:10px 0 0">Listen to a few verses. Does each verse light up when it starts?</p>' +
    '<div class="verdict">' + VERDICTS.map(([id, label, what], k) => '<button type="button" class="' + id + '" data-verdict="' + id + '" aria-pressed="' + (v === id) + '">' + label + ' <small>' + (k + 1) + ': ' + what + '</small></button>').join('') + '</div>' +
    '<textarea id="note" placeholder="Note (not necessary)">' + esc((s.verdict && s.verdict.note) || '') + '</textarea>' +
    '<div class="row"><button type="button" id="prev">Back</button><button type="button" id="next">Next not checked</button><span id="saved" class="muted"></span></div>';
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => nextTodo();
  const a = $('audio');
  a.addEventListener('timeupdate', () => follow(a.currentTime * 1000));
  try {
    const audio = await api('/api/bible/audio/' + encodeURIComponent(s.audioFileset) + '/' + s.book + '/' + s.chapter);
    if (current === s) a.src = audio.url;
  } catch (e) { if (current === s) $('saved').textContent = 'The audio did not load: ' + e.message; }
  if (s.textFileset) {
    api('/api/bible/text/' + encodeURIComponent(s.textFileset) + '/' + s.book + '/' + s.chapter).then((t) => {
      if (current !== s) return;
      const by = {}; for (const [vs, , text] of (t.verses || [])) by[vs] = text;
      for (const el of document.querySelectorAll('.txt')) el.textContent = by[el.dataset.v] || '';
    }).catch(() => {});
  }
}
let lastK = -1;
function follow(ms) {
  if (!current) return;
  const segs = current.segments || [];
  let k = -1; for (let i = 0; i < segs.length; i++) if (segs[i].startMs <= ms) k = i;
  const dur = current.durationMs || 1;
  const head = $('head'); if (head) head.style.left = (ms / dur * 100) + '%';
  if (k === lastK) return; lastK = k;
  for (const el of document.querySelectorAll('.verses li.now, .bar span.now')) el.classList.remove('now');
  if (k < 0) return;
  const li = document.querySelector('.verses li[data-k="' + k + '"]');
  if (li) { li.classList.add('now'); li.scrollIntoView({ block: 'nearest' }); }
  const b = document.querySelector('.bar span[data-k="' + k + '"]'); if (b) b.classList.add('now');
}
function step(d) { const list = shown().map(([, i]) => i); const p = list.indexOf(at); const n = list[p + d]; if (n != null) open(n); }
function nextTodo() {
  for (let k = 1; k <= samples.length; k++) { const i = (at + k) % samples.length; if (!verdictOf(samples[i])) { open(i); return; } }
  $('saved').textContent = 'Every language is checked.';
}
async function send(verdict) {
  const s = current; if (!s) return;
  const note = $('note').value;
  $('saved').textContent = 'Saving…';
  try {
    await api('/api/timing-review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileset: s.audioFileset, book: s.book, chapter: s.chapter, verdict, note }) });
    s.verdict = { verdict, note, at: new Date().toISOString() };
    for (const b of document.querySelectorAll('[data-verdict]')) b.setAttribute('aria-pressed', String(b.dataset.verdict === verdict));
    $('saved').textContent = 'Saved.';
    drawList();
  } catch (e) { $('saved').textContent = 'Not saved: ' + e.message; }
}
document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('textarea, input')) return;
  const a = $('audio');
  if (e.key === ' ' && a) { e.preventDefault(); a.paused ? a.play().catch(() => {}) : a.pause(); }
  else if (e.key === '1' || e.key === '2' || e.key === '3') send(VERDICTS[Number(e.key) - 1][0]);
  else if (e.key === 'n' || e.key === 'N') nextTodo();
});

(async () => {
  say('Loading the samples…');
  try {
    samples = (await api('/api/timing-review')).samples || [];
  } catch (e) { if (e.message !== 'signed out') say('The samples did not load: ' + esc(e.message), true); return; }
  say(samples.length ? '' : 'No samples yet. The first chapters appear here when the batch run has timed them.');
  $('wrap').hidden = false;
  drawList();
  const first = samples.findIndex((s) => !verdictOf(s));
  if (samples.length) open(first >= 0 ? first : 0);
})();
</script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // The chapter streams from Bible Brain's own file host, as in the app (webHeaders.mjs allows https: media too).
      'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' ${new URL(cfg.supabaseUrl).origin}; media-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    }
  });
}
