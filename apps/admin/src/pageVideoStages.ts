/**
 * When each stage of the tutorial videos works next, as a calendar at the top of the Tutorial videos page
 * (docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md): how many videos wait at each stage, and when
 * its line ends. The stages themselves, with what waits there and what an admin can start or change, are on the
 * Videos and issues map (pageStageVideos.ts), and each row here leads there. Also a video in a window over the page
 * (vsWindow), which both pages open, and the pure rules of the stages (VS_LOGIC). The data is sources/videoStages.ts's,
 * in VIDEOS.stages. Plain JavaScript inside page.ts's script; everything shown is escaped.
 */
import flow from '../../../scripts/flow.json';
import { SETTING_LIMITS } from '../../../server/tutorialStages';
import { MAP_STAGE } from './sources/videoStages';

/** The calendar: the top of its first row, and a row's height. */
const CAL_T = 34, CAL_ROW = 82;
/** The stages with their names on the map, which has the only list of them (scripts/flow.json). done, bad: what the last 14 days count. */
const SAID: Record<keyof typeof MAP_STAGE, { done: string; bad?: string }> = {
  film: { done: 'new films' }, look: { done: 'changes suggested' }, person: { done: 'answers' }, change: { done: 'changes written', bad: 'not made' },
  test: { done: 'passed', bad: 'failed' }, tube: { done: 'videos put up' }, up: { done: 'videos put up' }
};
const STAGE = Object.fromEntries(Object.entries(SAID).map(([key, said]) => {
  const id = MAP_STAGE[key as keyof typeof MAP_STAGE];
  return [key, { id, name: flow.stages.find((x) => x.id === id)?.name ?? key, ...said }];
}));

/** The look. A stage has one color on the calendar, in a video's window and on the grid of squares (pageLists.ts). */
export const VS_CSS = String.raw`
.vs { --st-film: var(--ink2); --st-look: var(--red); --st-person: var(--amber); --st-change: var(--primary); --st-test: var(--primary); --st-tube: var(--blue); }
.vs-top { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: space-between; margin: 0 0 8px; }
.vs-top a { display: inline-flex; gap: 8px; align-items: center; min-height: 48px; padding: 0 16px; font-size: 14px; font-weight: 600; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--primary); text-decoration: none; } .vs-top a:hover { background: var(--soft); } .vs-top a.vs-new { color: var(--ink); font-weight: 500; }
.vs svg.vsdraw { width: 100%; height: auto; display: block; }
.vs svg.vsdraw text { font-size: 14px; fill: var(--ink2); }
.vs svg.vsdraw text.b { font-size: 16px; font-weight: 700; fill: var(--ink); } .vs svg.vsdraw text.m { font-size: 13px; fill: var(--muted); }
.vs svg.vsdraw text.on { fill: var(--card); font-weight: 700; }
.vs .box { fill: var(--soft); stroke: var(--line); }
.vs svg a:hover .box, .vs svg a:focus-visible .box { stroke: var(--ink); stroke-width: 2; }
.vs svg a:focus-visible { outline: none; }
.vs .c-film { fill: var(--st-film); background: var(--st-film); } .vs .c-look { fill: var(--st-look); background: var(--st-look); }
.vs .c-person { fill: var(--st-person); background: var(--st-person); } .vs .c-change, .vs .c-test { fill: var(--st-change); background: var(--st-change); }
.vs .c-tube { fill: var(--st-tube); background: var(--st-tube); } .vs .c-now { fill: var(--green); background: var(--green); } .vs .c-old { fill: var(--grey); background: var(--grey); }
.vs .c-none, #ln-dlgcard .c-none { fill: var(--new); background: var(--new); }
.vs-new i { width: 14px; height: 14px; border-radius: 3px; }
.vs .dayon { fill: var(--soft); } .vs .rule { stroke: var(--line); } .vs .nowline { stroke: var(--ink); stroke-width: 2; }
.vs .open { fill-opacity: .35; }
.vs-foot { font-size: 13px; color: var(--muted); margin: 8px 0 0; }
.vs-do { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 8px 0 0; } .vs-do button { min-height: 48px; }
/* A video in the window over the page. */
.vs-video h4 { margin: 12px 0 4px; } .vs-video .ihead h4 { margin: 0; }
#ln-dlgcard { --st-film: var(--ink2); --st-look: var(--red); --st-person: var(--amber); --st-change: var(--primary); --st-test: var(--primary); --st-tube: var(--blue); display: grid; gap: 12px; }
.vs-steps { list-style: none; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin: 8px 0; padding: 0; font-size: 13px; }
.vs-steps li { border-top: 4px solid var(--line); padding: 8px 4px 0; color: var(--muted); display: grid; align-content: start; gap: 2px; } .vs-steps li b { font-weight: 500; } .vs-steps li small { font-size: 12px; }
.vs-steps li i { display: none; } .vs-steps li.on { color: var(--ink); } .vs-steps li.on b { font-weight: 700; }
.vs-steps li.on:has(.c-film) { border-color: var(--st-film); } .vs-steps li.on:has(.c-look) { border-color: var(--st-look); } .vs-steps li.on:has(.c-person) { border-color: var(--st-person); }
.vs-steps li.on:has(.c-change), .vs-steps li.on:has(.c-test) { border-color: var(--st-change); } .vs-steps li.on:has(.c-tube) { border-color: var(--st-tube); } .vs-steps li.on:has(.c-now) { border-color: var(--green); }
.vs-past { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; } .vs-past li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; align-items: start; font-size: 14px; }
.vs-past .mk { position: static; } .vs-past small { margin-inline-start: 8px; color: var(--muted); } .vs-past p { margin: 2px 0 0; color: var(--ink2); } .vs-links { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.vs-links a { min-height: 32px; display: inline-flex; align-items: center; }
@media (max-width: 760px) { .vs-steps { grid-template-columns: minmax(0, 1fr); } .vs-steps li { border-top: 0; border-inline-start: 4px solid var(--line); padding: 4px 10px; grid-template-columns: auto auto; justify-content: start; gap: 8px; } }
/* A still of the video's own film, where a card has no picture (cardPicture). */
.vstill { margin: 0; } .vstill video { display: block; width: min(340px, 100%); aspect-ratio: 16 / 9; background: #000; border: 1px solid var(--line); border-radius: 8px; }
.vstill figcaption { font-size: 12px; color: var(--ink2); margin: 4px 0 0; }
/* On a phone the calendar scrolls sideways. */
@media (max-width: 760px) { .vs-cal { overflow-x: auto; } .vs-cal svg { min-width: 900px; } }
`;

/** Pure: apps/admin/test/videoStages.test.ts runs these with new Function. */
export const VS_LOGIC = String.raw`
const ST_LIMITS = ${JSON.stringify(SETTING_LIMITS)};
/** The stages in the order of the path, then the videos on YouTube; id: the stage on the map. */
const STAGE = ${JSON.stringify(STAGE)};
/** A stage of the map as its line of the videos, or undefined. */
const stageKey = (id) => STAGE_KEYS.find((key) => STAGE[key].id === id);
/** Whether a card asks a person about this very film; a question about every language asks on its English square. */
const vsAsks = (a, v) => a.who === 'you' && (a.language === v.language || !!(a.problem && a.problem.languages.includes(v.language)));
const STAGE_KEYS = ['film', 'look', 'person', 'change', 'test', 'tube', 'up'];
/** What a stage does on a day it works: the middle of its last 7 days, so one very full day does not count for all. */
function stPerDay(st, key) {
  const x = st.done[key].ok.slice(-7).sort((a, b) => a - b);
  return x.length ? x[Math.floor(x.length / 2)] : 0;
}
/** The next time a clock in UTC shows hour:minute. */
function stNextUtc(now, hour, minute) {
  const t = new Date(now); t.setUTCHours(hour, minute, 0, 0);
  return t.getTime() > now ? t.getTime() : t.getTime() + 86400000;
}
/** When a stage works next: the filming 20:10 UTC, Claude's look 10:00 UTC, a change at the quarter of an hour at the latest, YouTube's day at midnight in California. Null: at any time. */
function stNext(key, now) {
  if (key === 'film') return stNextUtc(now, 20, 10);
  if (key === 'look') return stNextUtc(now, 10, 0);
  if (key === 'change') { const t = new Date(now); t.setUTCSeconds(0, 0); do t.setUTCMinutes(t.getUTCMinutes() + 1); while (t.getUTCMinutes() % 15 !== 0); return t.getTime(); }
  if (key === 'tube') {
    const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' });
    const t = new Date(now); t.setUTCMinutes(0, 0, 0);
    do t.setTime(t.getTime() + 3600000); while (Number(hour.format(t)) !== 0);
    return t.getTime();
  }
  return null;
}
/** The next runs of a stage that takes some each day: when, how many it takes, and how many then still wait. */
function stRuns(st, key, now, days) {
  const each = key === 'look' ? st.settings.lookFilms : stPerDay(st, key);
  let left = st.lines[key].length, at = stNext(key, now);
  const out = [];
  for (let i = 0; i < days && each > 0; i += 1, at += 86400000) { const takes = Math.min(each, left); left -= takes; out.push({ at, takes, left }); }
  return out;
}
/** How many runs until a stage's line is empty, or null when it has no speed. */
function stTurns(st, key) {
  const each = key === 'look' ? st.settings.lookFilms : key === 'change' ? st.settings.fixChanges : stPerDay(st, key);
  return each > 0 ? Math.ceil(st.lines[key].length / each) : null;
}
/** The next number of a setting when it goes up (1) or down (-1), or null at its limit. */
function stStep(key, value, way) {
  const by = key === 'lookFilms' ? 10 : 1, lim = ST_LIMITS[key];
  const next = Math.max(lim[0], Math.min(lim[1], way > 0 ? Math.floor(value / by) * by + by : Math.ceil(value / by) * by - by));
  return next === value ? null : next;
}
/**
 * Whether a stage can start early, for its button Run now: { can, words, why }. can: a tap starts it, or opens the
 * cards of the stage where a person answers. words: what the button says, or the few words in its place. why: the
 * sentence with them. more: { plan: when Claude's plan starts again, or '', tubeFull: YouTube takes no more today,
 * clock: a time as the page writes it, cards: the cards to answer, sent: when Run now was pressed here, or 0 }.
 */
function stRun(st, key, now, more) {
  const off = (words, why) => ({ can: false, words, why }), on = (why) => ({ can: true, words: key === 'person' ? 'Answer now' : 'Run now', why });
  // The test films are read by the run that makes the changes.
  const run = key === 'look' ? st.lookRun : key === 'change' || key === 'test' ? st.changeRun : null, n = (st.lines[key] || []).length;
  if (key === 'up') return null;
  if (key === 'person') return more.cards ? on('Open the cards that wait for an answer.') : off('Nothing waits', 'No card waits for an answer.');
  if (key === 'film' ? st.filming.on : run && run.status === 'in_progress') return off('Runs now', key === 'film' ? 'A filming runs now.' : key === 'look' ? 'Claude looks now.' : 'Claude works on the changes and the test films now.');
  // GitHub needs a moment before it shows a run that a tap here started.
  const seen = run && Date.parse(run.at) > more.sent - 5000;
  if ((run && run.status !== 'completed') || (more.sent && now - more.sent < 120000 && !seen)) return off('Starts soon', 'It is started. It begins in a moment.');
  if (key === 'film') return on('Film each video that changed, in each language that is on.');
  if (key !== 'look' && !n) return off('Nothing waits', 'No video waits here.');
  if (key === 'tube') return more.tubeFull ? off('Full until ' + more.clock(stNext('tube', now)), 'YouTube takes no more videos today. Its next day starts at ' + more.clock(stNext('tube', now)) + '.') : on('Put up the films that wait, until YouTube takes no more.');
  // A test film that passed goes live without Claude.
  if (key === 'test') return on('Read the test films that are ready. A change that passed goes live.');
  if (more.plan) return off('Claude\'s plan is full', 'Claude\'s plan is used up. It starts again ' + more.plan + '.');
  return on(key === 'look' ? 'Claude looks at the films that failed or were held, up to ' + st.settings.lookFilms + '.' : 'Claude makes the changes that wait, up to ' + st.settings.fixChanges + '.');
}
/** Whether YouTube took all it takes today, from the days of the tab YouTube use. */
function stTubeFull(youtube, now) {
  const day = youtube && youtube.days && youtube.days[0];
  return !!day && day.stop === 'units' && day.day === new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}
/** The picture of a video's problem: the card's own, one from a change to the video, or a still of the film the card is about. Null: none. */
function cardPicture(a) {
  if ((a.pictures || []).length) return { picture: a.pictures[0] };
  for (const w of a.watch || []) for (const l of w.links || []) if (/^\/api\/tutorials\/[\w-]+\/[\w-]+\/[0-9a-f]{64}\.mp4(#t=\d+)?$/.test(String(l.href))) return { film: /#t=/.test(l.href) ? l.href : l.href + '#t=3', label: w.label };
  return null;
}
`;

/** Drawing; uses page.ts's esc, num, when and languageName, pageOpsVideos.ts's VIDEOS and pictures, and pageVideos.ts's cards. */
export const VS_SCRIPT = String.raw`
// ---- when each stage of the videos works next, and a video in a window (pageVideoStages.ts) ----
const vsClock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const vsCount = (n) => num(n) + (n === 1 ? ' video waits' : ' videos wait');
/** The videos of a line that have no film on YouTube: they stand first in it (sources/videoStages.ts). */
const vsNew = (st, key) => { const none = new Set(st.up.none); return st.lines[key].filter((x) => none.has(x[0])).length; };
/** A line's count in words, with how many of it have no film on YouTube. */
const vsSaid = (st, key) => { const n = vsNew(st, key); return vsCount(vsN(st, key)) + (n ? ', ' + num(n) + ' not on YouTube yet' : ''); };
const vsN = (st, key) => key === 'up' ? st.up.now.length + st.up.old.length + st.up.none.length : st.lines[key].length;
/** The languages that a filming films now, in words. */
const vsFilms = (f) => num(f.now) + (f.now === 1 ? ' language now' : ' languages now') + (f.wait ? ', ' + num(f.wait) + ' wait' : '');
/** A look that waits or runs now. */
const vsLooks = (st) => !!st.lookRun && st.lookRun.status !== 'completed';
/** The calendar: a row for each stage, when it works in the next days, and how many videos then still wait. */
function vsCalendar(d) {
  const st = d.stages, now = Date.now(), DAYS = 6, X0 = 270, X1 = 1120, W = (X1 - X0) / DAYS, H = ${CAL_ROW}, T = ${CAL_T};
  const first = new Date(now); first.setHours(0, 0, 0, 0);
  const x = (at) => X0 + W * (at - first.getTime()) / 86400000, end = first.getTime() + DAYS * 86400000;
  const t = (px, y, s, c, a) => '<text x="' + px.toFixed(1) + '" y="' + y + '"' + (c ? ' class="' + c + '"' : '') + (a ? ' text-anchor="' + a + '"' : '') + '>' + esc(s) + '</text>';
  const keys = STAGE_KEYS.slice(0, 6), bottom = T + keys.length * H;
  let s = '<svg class="vsdraw" viewBox="0 0 1130 ' + (bottom + 22) + '" role="group" aria-label="When each stage works next">';
  for (let i = 0; i < DAYS; i += 1) s += (i % 2 ? '' : '<rect class="dayon" x="' + (X0 + W * i).toFixed(1) + '" y="' + (T - 28) + '" width="' + W.toFixed(1) + '" height="' + (bottom - T + 28) + '"/>') +
    t(X0 + W * i + W / 2, T - 10, i ? new Date(first.getTime() + i * 86400000 + 43200000).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : 'Today', '', 'middle');
  keys.forEach((key, r) => {
    const y = T + r * H, n = st.lines[key].length;
    const bar = (px, w, words, cls) => '<rect class="c-' + key + (cls ? ' ' + cls : '') + '" x="' + px.toFixed(1) + '" y="' + (y + 14) + '" width="' + Math.max(4, w).toFixed(1) + '" height="30" rx="5"/>' + (words ? t(px + w / 2, y + 34, words, cls ? '' : 'on', 'middle') : '');
    s += '<a href="#stages/' + STAGE[key].id + '" aria-label="' + esc(STAGE[key].name + ': ' + vsSaid(st, key) + '. Open it on the map.') + '"><rect class="box" x="4" y="' + (y + 6) + '" width="252" height="' + (H - 14) + '" rx="10"/><rect class="c-' + key + '" x="4" y="' + (y + 6) + '" width="6" height="' + (H - 14) + '" rx="3"/>' +
      t(20, y + 32, STAGE[key].name, 'b') + t(20, y + 53, vsCount(n), '') + (vsNew(st, key) ? '<rect class="c-none" x="140" y="' + (y + 42) + '" width="12" height="12" rx="3"/>' + t(158, y + 53, num(vsNew(st, key)) + ' not up yet', '') : '') + '</a>';
    if (key === 'film') {
      for (let at = stNext('film', now), i = 0; at < end; at += 86400000, i += 1) s += bar(x(at), W / 4, i || !n ? '' : num(n)) + (i ? '' : t(x(at) + W / 4 + 6, y + 34, vsClock(at), 'm'));
      if (st.filming.now) s += bar(x(now), 10, '') + t(x(now) + 4, y + 62, vsFilms(st.filming), 'm');
    }
    if (key === 'look' || key === 'tube') for (const run of stRuns(st, key, now, DAYS)) if (run.at < end && run.takes) s += bar(x(run.at), 46, num(run.takes)) + t(x(run.at) + 23, y + 62, run.left ? num(run.left) + ' left' : 'empty', 'm', 'middle');
    if (key === 'look' && n) s += vsLooks(st) ? bar(x(now), 10, '') + t(x(now) + 16, y + 34, 'now', 'm') : '';
    if (key === 'person' && n) s += bar(x(now), X1 - x(now), 'no end time: a person must answer', 'open');
    if (key === 'change' && n) { const till = stNext('change', now) + (stTurns(st, 'change') - 1) * 1800000; s += bar(x(now), Math.max(26, x(till) - x(now)), num(n)) + t(Math.max(x(now) + 26, x(till)) + 8, y + 34, 'the last one starts at ' + vsClock(till), 'm'); }
    if (key === 'test' && n) s += bar(x(now), 34, num(n)) + t(x(now) + 42, y + 34, 'filmed as tests now', 'm');
    if (key !== 'person' && !n && key !== 'film') s += t(x(now) + 10, y + 34, 'no video waits', 'm');
    s += '<path class="rule" d="M0 ' + (y + H) + 'H' + X1 + '"/>';
  });
  s += '<path class="nowline" d="M' + x(now).toFixed(1) + ' ' + (T - 4) + 'V' + bottom + '"/>' + t(x(now), bottom + 16, 'now, ' + vsClock(now), '', x(now) > X1 - 60 ? 'end' : 'middle');
  return s + '</svg>';
}

/** A still of a film as a picture: the film loads its first part when it comes on the screen (vsStills). */
const filmStill = (href) => '<video muted playsinline preload="none" tabindex="-1" data-still="' + esc(href) + '"></video>';
/** The most pictures on a card's face; a card with more has them all under Details. */
const FACE_PICS = 2;
/** A card's picture on its face: its own first pictures, else a still of the film it is about. */
function cardPics(a) {
  const own = pictureStrip((a.pictures || []).slice(0, a.problem ? FACE_PICS : undefined));
  if (own) return own;
  const p = cardPicture(a);
  return p && p.film ? '<figure class="vstill"><a href="' + esc(p.film) + '" target="_blank" rel="noopener noreferrer" aria-label="Open the film">' + filmStill(p.film) + '</a><figcaption>' + esc(p.label === 'The same film, on LangQuest' ? 'The newest film' : p.label) + '</figcaption></figure>' : '';
}
/** The mark of a video with no film on YouTube, the same in every place; in one of more languages, which. */
const vsNewTag = (none, of) => '<span class="tag new">Not on YouTube yet' + (of > 1 ? ': ' + esc(none.length > 3 ? num(none.length) + ' languages' : none.map(languageName).join(', ')) : '') + '</span>';
/** What happened to a video, the newest first: films, uploads, changes, answers and comments of the last 60 days, then the rest under a tap. */
function vsPast(v) {
  const xs = [...(v.marks || [])].reverse();
  if (!xs.length) return '';
  const line = (m) => {
    const links = [...((m.detail && m.detail.films) || []).map((f) => ['/api/tutorials/', f.href, f.label]), ...((m.detail && m.detail.links) || []).map((l) => ['https://', l.href, l.text])].filter((l) => String(l[1]).startsWith(l[0]));
    const more = m.text && m.text.toLowerCase() !== markName(m).toLowerCase() && m.kind !== 'up' ? m.text : '';
    return '<li><i class="mk ' + markClass(m) + '" aria-hidden="true">' + vicon(markKind(m)) + '</i><div><b>' + esc(markName(m)) + '</b><small>' + esc(recordStamp(m.at)) + '</small>' + (more ? '<p>' + esc(more.length > 220 ? more.slice(0, 219) + '…' : more) + '</p>' : '') +
      (links.length ? '<p class="vs-links">' + links.slice(0, 4).map((l) => outLink(l[1], esc(l[2]))).join('') + '</p>' : '') + '</div></li>';
  };
  return '<h4>What happened</h4><ul class="vs-past">' + xs.slice(0, 5).map(line).join('') + '</ul>' + (xs.length > 5 ? '<details><summary>Show ' + num(xs.length - 5) + ' earlier</summary>' + openList('<ul class="vs-past">' + xs.slice(5).map(line).join('') + '</ul>') + '</details>' : '');
}
/** A wait's start: the time today, else the day. */
const vsSince = (at) => { const d = new Date(at), today = d.toDateString() === new Date().toDateString(); return esc(today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' })); };
/** The stages of a video as a row of steps, the ones it waits for lit, each with since when. */
function vsSteps(st, i) {
  const at = {};
  for (const k of STAGE_KEYS.slice(0, 6)) { const x = st.lines[k].find((y) => y[0] === i); if (x) at[k] = x[1] || ''; }
  const up = st.up.now.includes(i) ? 'Up to date' : st.up.old.includes(i) ? 'Older film' : 'Not on YouTube yet';
  return '<ol class="vs-steps" aria-label="Where the video is">' + STAGE_KEYS.slice(0, 6).map((k) => '<li' + (k in at ? ' class="on" aria-current="step"' : '') + '><i class="c-' + k + '"></i><b>' + esc(STAGE[k].name) + '</b>' + (k in at ? '<small>waits' + (at[k] ? ' since ' + vsSince(at[k]) : ' here') + '</small>' : '') + '</li>').join('') +
    '<li class="' + (st.up.now.includes(i) ? 'on' : '') + '"><i class="c-' + (st.up.now.includes(i) ? 'now' : st.up.old.includes(i) ? 'old' : 'none') + '"></i><b>On YouTube</b><small>' + up + '</small></li></ol>';
}
/**
 * A video's own card, for the box "Tell Claude what to do" in its window: the message is an instruction on this video in
 * this language, as from any card (pageOpsVideos.ts), with what is wrong in it, and its answer comes back here.
 */
const vsOwn = (v) => {
  const f = VIDEOS && VIDEOS.stages && VIDEOS.stages.found[VIDEOS.videos.findIndex((x) => x.tutorial === v.tutorial && x.language === v.language)];
  return { kind: 'video', tutorial: v.tutorial, language: v.language, title: v.title, at: null, who: 'claude', instructed: v.told || null,
    inputIds: (VIDEOS ? VIDEOS.admin : []).filter((a) => a.tutorial === v.tutorial && a.language === v.language).flatMap((a) => a.inputIds || []).slice(0, 20),
    instruct: ('About the video "' + v.title + '" (' + v.language + '): ' + (f && f.said ? f.said : v.states.map((s) => s.text).join('; '))).slice(0, 200) };
};
/** The card a box or a message is on, by its id: one of the page's cards, or a video's own. */
function videoCardOf(id) {
  if (!VIDEOS) return null;
  const own = id.startsWith('video-') ? VIDEOS.videos.find((v) => cardId(vsOwn(v)) === id) : null;
  return own ? vsOwn(own) : VIDEOS.admin.find((x) => cardId(x) === id) || null;
}
/** A video in the window over the page: where it is, its problem with the picture, the box for Claude, and what happened. id: tutorial/language. */
function vsWindow(id) {
  if (!VIDEOS || !VIDEOS.stages) return null;
  const d = withSends(VIDEOS), i = d.videos.findIndex((v) => v.tutorial + '/' + v.language === id), v = d.videos[i];
  if (!v) return null;
  const cards = d.admin.filter((a) => onSquare(a, v)).sort((a, b) => Number(vsAsks(b, v)) - Number(vsAsks(a, v)) || Number(b.who === 'you') - Number(a.who === 'you'));
  // What a person must answer comes first, each with its own buttons and box; then the box for anything else.
  const asks = cards.some((a) => vsAsks(a, v));
  const f = d.stages.found[i], mine = cardWithSend(vsOwn(v), SENDS.get('video:' + cardId(vsOwn(v))));
  const pic = f && f.picture ? pictureStrip([f.picture]) : vsNewest(d, v);
  const box = '<h4>Tell Claude what to do with this video in ' + esc(languageName(v.language)) + '</h4>' + talkHtml(mine.instructed, mine.send, 'video:' + cardId(mine)) + tellBox(mine, true);
  // Each problem's card keeps its answers; its own box only where it speaks of more than this video's film, or asks a person.
  const problems = cards.length ? '<div class="icards">' + cards.map((a) => adminCard(a, { tell: vsAsks(a, v) || (a.language !== v.language && a.kind !== 'held' && a.kind !== 'fails') })).join('') + '</div>' : '';
  return '<article class="icard vs-video" data-card="' + esc('vsv:' + id) + '"><header class="ihead"><div class="ihl"><p class="itags"><span class="tag">' + esc(languageName(v.language)) + '</span>' + (v.youtube ? '' : vsNewTag([v.language], 1)) + v.states.map((s) => '<span class="tag ' + esc(s.level) + '">' + esc(s.text) + '</span>').join('') + '</p><h4>' + esc(v.title) + '</h4></div></header>' +
    '<div class="vs-do">' + watchOnYouTube(v.tutorial, v.language) + '</div>' + scoreLine(v) + vsSteps(d.stages, i) +
    (asks ? '</article>' + problems + '<article class="icard vs-video"><details' + (mine.instructed || mine.send ? ' open' : '') + '><summary>Something else about this video</summary>' + box + '</details></article>'
      : pic + (f && f.said && !(f.picture && f.picture.caption) ? '<p class="setup">' + esc(f.said) + '</p>' : '') + box + '</article>' + problems) +
    (v.marks && v.marks.length ? '<article class="icard vs-video">' + vsPast(v) + '</article>' : '');
}
/** A still of a video's newest film, which opens the film. */
function vsNewest(d, v) {
  const m = [...(v.marks || [])].reverse().find((x) => x.kind === 'film' && x.detail && x.detail.films[0]), href = m && m.detail.films[0].href;
  return href && href.startsWith('/api/tutorials/') ? '<figure class="vstill"><a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" aria-label="Open the film">' + filmStill(href + '#t=3') + '</a><figcaption>The newest film, ' + when(m.at) + '</figcaption></figure>' : '';
}
lnSpec({ key: 'vsvideo', list: '', aria: 'A tutorial video', states: {}, items: () => '', open: vsWindow, again: vsWindow, closed() {}, redraw() {} });
/** The block at the top of the Tutorial videos page. */
function videoStagesHtml(raw) {
  if (!raw.stages || !raw.videos.length) return '';
  // A video that is open in the window is drawn again, once this is on the page.
  setTimeout(() => lnCardAgain('vsvideo'), 0);
  const d = withSends(raw), none = d.stages.up.none.length;
  return '<div class="vs" id="vs"><div class="vs-top"><a href="#stages/videos">Open the map of the videos</a>' + (none ? '<a class="vs-new" href="#stages/' + STAGE.up.id + '"><i class="c-none"></i>Not on YouTube yet <b>' + num(none) + '</b></a>' : '') + '</div>' +
    '<div class="vs-cal">' + vsCalendar(d) + '</div><p class="vs-foot">Tap a stage to see on the map what waits there, to start it now, or to change how much it does. The times after now are estimates from the speed of the last 7 days. New films make the YouTube line longer.</p></div>';
}
/** A film's still loads when it comes near the screen: only the part of the film that holds the picture. */
const vsSeen = typeof IntersectionObserver === 'function' ? new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { vsSeen.unobserve(x.target); x.target.preload = 'metadata'; x.target.src = x.target.dataset.still; } }, { rootMargin: '200px' }) : null;
if (vsSeen) new MutationObserver(() => { for (const v of document.querySelectorAll('video[data-still]:not([data-seen])')) { v.dataset.seen = '1'; vsSeen.observe(v); } }).observe(document.body, { childList: true, subtree: true });
`;
