/**
 * Where every tutorial video is, at the top of the Tutorial videos page
 * (docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md): a map of the stages a video goes through,
 * with a square for each video that waits in front of the stage it waits for; the same lines as a calendar, with when
 * each stage works next and when its line ends; and one switch between them. A tap on a stage opens its panel: how it
 * works, how much it does at a time (with the settings and the buttons an admin may use there), its last 14 days, and
 * the videos that wait, each with the picture of its problem. The data is sources/videoStages.ts's, in VIDEOS.stages.
 * Plain JavaScript inside page.ts's script; everything shown is escaped.
 */
import { SETTING_LIMITS } from '../../../server/tutorialStages';

/** The boxes of the stages on the map (x, y, width) and the size of the map; the foot of each box holds its button. */
const MAP_BOX = { film: [176, 60, 190], look: [406, 232, 210], person: [856, 232, 190], change: [570, 402, 218], test: [950, 402, 130], tube: [856, 60, 190] } as const;
const MAP_W = 1130, MAP_H = 690, BOX_H = 104, FOOT_Y = 62, FOOT_H = 36;
/** The calendar: the top of its first row, a row's height, and the size of the drawing. */
const CAL_T = 34, CAL_ROW = 122, CAL_H = CAL_T + 6 * CAL_ROW + 22;
/** Where a stage's button stands over a drawing, as a share of it, since the drawing grows with the page. */
const place = (sel: string, x: number, y: number, w: number, h: number, W: number, H: number) =>
  `${sel} { left: ${(100 * x / W).toFixed(3)}%; top: ${(100 * y / H).toFixed(3)}%; width: ${(100 * w / W).toFixed(3)}%; height: ${(100 * h / H).toFixed(3)}%; }`;
const RUN_CSS = [
  ...Object.entries(MAP_BOX).map(([k, [x, y, w]]) => place(`.vs-map .vs-run.r-${k}`, x + 8, y + FOOT_Y, w - 16, FOOT_H, MAP_W, MAP_H)),
  ...['film', 'look', 'person', 'change', 'test', 'tube'].map((k, r) => place(`.vs-calin .vs-run.r-${k}`, 18, CAL_T + r * CAL_ROW + 70, 226, FOOT_H, MAP_W, CAL_H))
].join('\n');

/** The look. A stage has one color on the map, the calendar, its panel and the grid of squares (pageLists.ts). */
export const VS_CSS = String.raw`
.vs { --st-film: var(--ink2); --st-look: var(--red); --st-person: var(--amber); --st-change: var(--primary); --st-test: var(--primary); --st-tube: var(--blue); }
.vs-top { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: space-between; margin: 0 0 8px; }
.vs-top .vtabs { margin: 0; }
.vs-key { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: var(--ink2); }
.vs-key span { display: inline-flex; gap: 6px; align-items: center; }
.vs-key i, .vs-sw { width: 12px; height: 12px; border-radius: 3px; display: inline-block; flex: none; }
.vs svg.vsdraw { width: 100%; height: auto; display: block; }
.vs svg.vsdraw text { font-size: 14px; fill: var(--ink2); }
.vs svg.vsdraw text.b { font-size: 16px; font-weight: 700; fill: var(--ink); } .vs svg.vsdraw text.m { font-size: 13px; fill: var(--muted); }
.vs svg.vsdraw text.on { fill: var(--card); font-weight: 700; }
.vs .arr { fill: none; stroke: var(--muted); stroke-width: 2; } .vs .arrhead { fill: var(--muted); }
.vs .box { fill: var(--soft); stroke: var(--line); }
.vs [data-stage] { cursor: pointer; }
.vs g[data-stage]:hover .box, .vs g[data-stage]:focus-visible .box, .vs g[data-stage][aria-expanded="true"] .box { stroke: var(--ink); stroke-width: 2; }
.vs g[data-stage]:focus-visible { outline: none; }
.vs .c-film { fill: var(--st-film); background: var(--st-film); } .vs .c-look { fill: var(--st-look); background: var(--st-look); }
.vs .c-person { fill: var(--st-person); background: var(--st-person); } .vs .c-change, .vs .c-test { fill: var(--st-change); background: var(--st-change); }
.vs .c-tube { fill: var(--st-tube); background: var(--st-tube); } .vs .c-now { fill: var(--green); background: var(--green); } .vs .c-old { fill: var(--grey); background: var(--grey); }
.vs .c-none, #ln-dlgcard .c-none { fill: var(--new); background: var(--new); }
.vs-new { display: inline-flex; gap: 8px; align-items: center; min-height: 48px; font-size: 14px; } .vs-new i { width: 14px; height: 14px; border-radius: 3px; }
.vs .dayon { fill: var(--soft); } .vs .rule { stroke: var(--line); } .vs .nowline { stroke: var(--ink); stroke-width: 2; }
.vs .open { fill-opacity: .35; }
/* Run now, in the foot of each stage's box: a button when the stage can start early, else why it cannot, in a word or two. */
.vs :is(.vs-map, .vs-calin) { container-type: inline-size; } .vs-calin { position: relative; }
.vs-map .vs-run, .vs-calin .vs-run { position: absolute; box-sizing: border-box; min-height: 0; padding: 0 4px; font-size: clamp(11px, 1.25cqw, 15px); line-height: 1.1; border-radius: 8px; display: flex; gap: .45em; align-items: center; justify-content: center; white-space: nowrap; }
.vs-run svg { width: 1.15em; height: 1.15em; fill: currentColor; flex: none; }
button.vs-run { color: var(--primary); border-color: var(--primary); text-decoration: none; cursor: pointer; } button.vs-run:hover, button.vs-run:focus-visible { background: var(--primary); color: #fff; }
span.vs-run { color: var(--muted); font-weight: 500; }
.vs-map.past .vs-run, .vs-list.past .vs-run { visibility: hidden; }
/* The answer of a tap on the drawing stands at the top of the page: here it would move the drawing. */
.vs-map > .here, .vs-calin > .here { display: none; }
${RUN_CSS}
/* On a phone the map is a list of the stages in the order of the path, and the calendar scrolls sideways. */
.vs-list { display: none; }
.vs-list > div { margin: 0 0 8px; } .vs-list .vs-run { display: flex; gap: 8px; align-items: center; justify-content: center; min-height: 48px; width: 100%; font-size: 15px; } .vs-list span.vs-run { min-height: 32px; font-size: 14px; }
.vs-list [data-stage] { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; text-align: start; min-height: 56px; padding: 10px 12px; margin: 0 0 4px; background: var(--soft); border-inline-start: 5px solid var(--line); }
.vs-list [data-stage] small { grid-column: 1; font-weight: 400; } .vs-list [data-stage] b { font-size: 20px; grid-row: 1 / 3; grid-column: 2; align-self: center; }
.vs-list [data-stage] svg { grid-column: 1 / -1; width: 100%; height: auto; max-width: 340px; }
.vs-list .s-look { border-inline-start-color: var(--st-look); } .vs-list .s-person { border-inline-start-color: var(--st-person); } .vs-list .s-change, .vs-list .s-test { border-inline-start-color: var(--st-change); }
.vs-list .s-tube { border-inline-start-color: var(--st-tube); } .vs-list .s-film { border-inline-start-color: var(--st-film); } .vs-list .s-up { border-inline-start-color: var(--green); }
.vs-foot { font-size: 13px; color: var(--muted); margin: 8px 0 0; }
/* A stage's panel. */
.vs-panel { border: 1px solid var(--line); border-radius: 14px; background: var(--card); padding: 14px 16px; margin: 12px 0 4px; }
.vs-panel header { display: flex; gap: 10px; align-items: center; } .vs-panel header h3 { margin: 0; font-size: 18px; color: var(--ink); flex: 1; }
.vs-panel header button { min-height: 48px; }
.vs-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 8px 28px; }
.vs-panel h4 { margin: 12px 0 4px; font-size: 13px; color: var(--muted); font-weight: 600; }
.vs-panel ol { margin: 0; padding-inline-start: 20px; font-size: 14px; } .vs-panel ol li { margin: 0 0 4px; }
.vs-facts { font-size: 14px; margin: 0; } .vs-facts p { margin: 0 0 4px; }
#vs button:disabled { opacity: .5; cursor: default; }
.vs-set { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0; font-size: 14px; }
.vs-set b { min-width: 34px; text-align: center; font-size: 20px; } .vs-set button { min-width: 48px; min-height: 48px; padding: 0; font-size: 20px; }
.vs-set .here, .vs-do .here { flex-basis: 100%; order: 9; }
.vs-do { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 8px 0 0; } .vs-do button { min-height: 48px; }
.vs-hist text { font-size: 11px; fill: var(--muted); } .vs-hist text.v { fill: var(--ink); font-weight: 600; }
.vs-hist .bad { fill: var(--red); } .vs-hist .base { stroke: var(--line); }
.vs-gal { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(180px, 46%), 1fr)); gap: 12px; margin: 6px 0; }
.vs-th { display: grid; gap: 2px; align-content: start; text-align: start; padding: 0 0 8px; min-height: 48px; overflow: hidden; font-weight: 400; font-size: 13px; line-height: 1.35; }
.vs-th > b, .vs-th > small { padding: 0 10px; } .vs-th > b { font-size: 13.5px; margin-top: 6px; } .vs-th > .tag { justify-self: start; margin: 4px 10px; }
.vs-th > small.says { color: var(--ink2); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.vs-pic { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; background: var(--bg); overflow: hidden; }
.vs-pic video { width: 100%; height: 100%; object-fit: contain; display: block; }
.vs-pic span { position: absolute; inset: 0; transform-origin: 0 0; } .vs-pic img { width: 100%; height: 100%; object-fit: contain; display: block; } .vs-pic svg.no { width: 32px; height: 32px; fill: none; stroke: var(--muted); stroke-width: 1.6; }
.vs-langs details { border-top: 1px solid var(--line); } .vs-langs summary { min-height: 48px; display: flex; gap: 8px; align-items: center; cursor: pointer; font-size: 14px; }
.vs-langs summary b { margin-inline-start: auto; } .vs-langs summary::before { content: '▸'; color: var(--muted); } .vs-langs details[open] > summary::before { content: '▾'; }
.vs-langs ul { list-style: none; margin: 0 0 8px; padding: 0; columns: 2 280px; } .vs-langs li { break-inside: avoid; }
.vs-langs li button { min-height: 48px; width: 100%; display: flex; gap: 8px; align-items: center; border: 0; background: none; padding: 0 4px; text-align: start; font-weight: 500; font-size: 14px; }
.vs-langs li button small { margin-inline-start: auto; white-space: nowrap; font-weight: 400; }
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
@media (max-width: 760px) { .vs .vs-map { display: none; } .vs-list { display: block; } .vs-cal { overflow-x: auto; } .vs-calin { width: 900px; } }
`;

/** Pure: apps/admin/test/videoStages.test.ts runs these with new Function. */
export const VS_LOGIC = String.raw`
const ST_LIMITS = ${JSON.stringify(SETTING_LIMITS)};
/** The stages in the order of the path, then the videos on YouTube. how: how it works, a sentence a line. */
const STAGE = {
  film: { name: 'Filming', done: 'new films', how: ['Each night the filming tries every video in every language that is on.', 'It makes a new film when the words or the screens of the video changed.', 'Then the frame check looks at pictures of the new film.', 'A film that passes waits for YouTube. A film that stops, or that has a wrong picture, waits for Claude\'s look.', 'The languages with videos that are not on YouTube yet go first.'] },
  look: { name: 'Claude\'s look', done: 'changes suggested', how: ['Claude looks at each failed or held film and finds the cause.', 'When Claude is sure, Claude makes the change next.', 'When Claude is not sure, Claude asks a person.', 'The videos that are not on YouTube yet go first.'] },
  person: { name: 'A person answers', done: 'answers', how: ['A person accepts the change, rejects it, or tells Claude what to do.', 'One answer can be for the same video in many languages.', 'The answer goes to Claude, which makes the change.'] },
  change: { name: 'Claude makes the change', done: 'changes written', bad: 'not made', how: ['Claude corrects all the known problems of a video in one change.', 'The change is to the script of the video, or to the words of the app in one language.', 'Then the change waits for its test film.', 'The videos that are not on YouTube yet go first. Then the change that waits longest.'] },
  test: { name: 'Test film', done: 'passed', bad: 'failed', how: ['The changed video is filmed as a test, and the frame check looks at it.', 'When the fault is gone, the change goes live, and the test film is the new film.', 'A new film with a wrong picture waits for Claude\'s look. The others wait for YouTube.', 'The video is filmed again only when a different change touched the same screens.', 'When it fails, Claude tries again. After its last try, a person answers.'] },
  tube: { name: 'YouTube upload', done: 'videos put up', how: ['The newest film of each video goes on its language\'s channel.', 'A video that is not on YouTube yet goes first. Then the video that waits longest.', 'The new film takes the place of the older film.'] },
  up: { name: 'On YouTube', done: 'videos put up', how: ['These are all the videos, as people see them now.', 'Up to date: the newest film is on YouTube.', 'Older film: people can watch the video, but a newer film waits, or the new film failed.'] }
};
/** Whether a card asks a person about this very film; a question about every language asks on its English square. */
const vsAsks = (a, v) => a.who === 'you' && (a.language === v.language || !!(a.problem && a.problem.languages.includes(v.language)));
const STAGE_KEYS = ['film', 'look', 'person', 'change', 'test', 'tube', 'up'];
/** The largest squares, 8 at most, that fit n of them in w by h. */
function stFit(n, w, h) {
  for (let s = 8; s > 2; s -= 1) { const cols = Math.floor((w + 2) / (s + 2)); if (Math.ceil(n / cols) * (s + 2) - 2 <= h) return { s, cols }; }
  return { s: 2, cols: Math.floor((w + 2) / 4) };
}
/** Squares from to to of a pile at x, y as one path. */
function stSquares(from, to, fit, x, y) {
  let d = '';
  for (let j = from; j < to; j += 1) d += 'M' + (x + (j % fit.cols) * (fit.s + 2)) + ' ' + (y + Math.floor(j / fit.cols) * (fit.s + 2)) + 'h' + fit.s + 'v' + fit.s + 'h-' + fit.s + 'z';
  return d;
}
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
/** When a stage works next: the filming 20:10 UTC, Claude's look 10:00 UTC, a change at :20 and :50, YouTube's day at midnight in California. Null: at any time. */
function stNext(key, now) {
  if (key === 'film') return stNextUtc(now, 20, 10);
  if (key === 'look') return stNextUtc(now, 10, 0);
  if (key === 'change') { const t = new Date(now); t.setUTCSeconds(0, 0); do t.setUTCMinutes(t.getUTCMinutes() + 1); while (t.getUTCMinutes() % 30 !== 20); return t.getTime(); }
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

/** Drawing; uses page.ts's esc, num, when and languageName, pageOpsVideos.ts's VIDEOS and pictures, pageVideos.ts's cards, and perform. */
export const VS_SCRIPT = String.raw`
// ---- where every video is: the map, the calendar and a stage's panel (pageVideoStages.ts) ----
let vsView = 'map', vsOpen = null, vsAll = false;
try { if (localStorage.getItem('vsView') === 'cal') vsView = 'cal'; } catch (e) { /* the page works without it */ }
const vsClock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const vsCount = (n) => num(n) + (n === 1 ? ' video waits' : ' videos wait');
/** The videos of a line that have no film on YouTube: they stand first in it (sources/videoStages.ts). */
const vsNew = (st, key) => { const none = new Set(st.up.none); return st.lines[key].filter((x) => none.has(x[0])).length; };
/** A line's count in words, with how many of it have no film on YouTube. */
const vsSaid = (st, key) => { const n = vsNew(st, key); return vsCount(vsN(st, key)) + (n ? ', ' + num(n) + ' not on YouTube yet' : ''); };
const vsN = (st, key) => key === 'up' ? st.up.now.length + st.up.old.length + st.up.none.length : st.lines[key].length;
/** A stage's speed in a few words, under its name. */
function vsSub(d, key) {
  const st = d.stages, f = st.filming, now = Date.now();
  if (key === 'film') return f.now ? num(f.now) + (f.now === 1 ? ' language now' : ' languages now') + (f.wait ? ', ' + num(f.wait) + ' wait' : '') : 'next at ' + vsClock(stNext('film', now));
  if (key === 'look') return vsLooks(st) ? 'looks now' : 'next at ' + vsClock(stNext('look', now)) + ', up to ' + num(st.settings.lookFilms);
  if (key === 'person') { const n = videoTabs(withSends(d), null).you.length; return num(n) + (n === 1 ? ' card to answer' : ' cards to answer'); }
  if (key === 'change') return 'next at ' + vsClock(stNext('change', now)) + ', up to ' + num(st.settings.fixChanges);
  if (key === 'test') return 'all at the same time';
  if (key === 'tube') return 'about ' + num(stPerDay(st, 'tube')) + ' each day';
  return 'all ' + num(vsN(st, 'up')) + ' videos';
}
/** A look that waits or runs now. */
const vsLooks = (st) => !!st.lookRun && st.lookRun.status !== 'completed';
const vsAttrs = (key, label) => ' data-stage="' + key + '" role="button" tabindex="0" aria-expanded="' + (vsOpen === key) + '" aria-label="' + esc(label) + '"';

/** When Run now was pressed here, by the action it takes, until GitHub shows the run. */
const VS_SENT = {};
/** The action of a stage's Run now: the test films are read by the run that makes the changes. */
const VS_START = { film: 'film', look: 'look', change: 'change', test: 'change', tube: 'tube' };
/** Whether a stage can start early now (stRun), with what the page knows of the plan, YouTube and the cards. */
function vsCan(d, key) {
  const now = Date.now(), full = claudeLimit(results, now);
  return stRun(d.stages, key, now, { plan: full ? limitWhen(full) : '', tubeFull: stTubeFull(d.youtube, now), clock: vsClock, cards: key === 'person' ? videoTabs(withSends(d), null).you.length : 0, sent: VS_SENT[VS_START[key]] || 0 });
}
/** A stage's button Run now, the same on the map, the calendar, the phone's list and its panel; or why it cannot start now. */
function vsRunHtml(d, key, cls) {
  const r = vsCan(d, key);
  if (!r) return '';
  if (!r.can) return '<span class="' + cls + ' r-' + key + '" data-help="' + esc(r.why) + '">' + esc(r.words) + '</span>';
  return '<button type="button" class="' + cls + ' r-' + key + '"' + (key === 'person' ? ' data-tabgo="vtab:you"' : ' data-vsstart="' + VS_START[key] + '"') + ' data-help="' + esc(r.why) + '" aria-label="' + esc(r.words + ': ' + STAGE[key].name) + '">' + (key === 'person' ? '' : VR_ICON.play) + esc(r.words) + '</button>';
}
const vsRuns = (d) => STAGE_KEYS.slice(0, 6).map((key) => vsRunHtml(d, key, 'vs-run')).join('');

/** The map's piles (x, y, width, height) and the middle of each stage's box; the slider flies squares between them (pageVideoReplay.ts). */
const VS_PILE = { film: [10, 72, 128, 84], tube: [470, 34, 338, 138], look: [176, 232, 190, 92], person: [700, 232, 118, 84], change: [406, 402, 128, 64], test: [824, 402, 98, 64], up: [18, 598, 1086, 78] };
const VS_BOX = { film: [271, 92], tube: [951, 92], look: [511, 264], person: [951, 264], change: [679, 434], test: [1015, 434] };
/** The map: each stage a box, and in front of it the squares of the videos that wait for it. */
function vsMap(d) {
  const st = d.stages;
  const t = (x, y, s, c, a) => '<text x="' + x + '" y="' + y + '"' + (c ? ' class="' + c + '"' : '') + (a ? ' text-anchor="' + a + '"' : '') + '>' + esc(s) + '</text>';
  const arr = (p) => '<path class="arr" marker-end="url(#vs-a)" d="' + p + '"/>';
  // A pile's words stand over its squares; both stand in front of the stage they wait for.
  const pile = (key) => { const [x, y, w, h] = VS_PILE[key], n = vsN(st, key), m = vsNew(st, key), fit = stFit(n, w, h); return t(x, y - 9, vsCount(n), 'b" data-pn="' + key) + '<path class="c-none" data-pile="' + key + '-none" d="' + stSquares(0, m, fit, x, y) + '"/><path class="c-' + key + '" data-pile="' + key + '" d="' + stSquares(m, n, fit, x, y) + '"/>'; };
  const BOX = ${JSON.stringify(MAP_BOX)};
  const box = (key) => { const [x, y, w] = BOX[key]; return '<g' + vsAttrs(key, STAGE[key].name + ': ' + vsSaid(st, key) + '. Open how it works.') + '><rect class="box" x="' + x + '" y="' + y + '" width="' + w + '" height="${BOX_H}" rx="10"/><rect class="c-' + key + '" x="' + x + '" y="' + y + '" width="' + w + '" height="5" rx="2.5"/>' +
    t(x + w / 2, y + 31, STAGE[key].name, 'b', 'middle') + t(x + w / 2, y + 51, vsSub(d, key), 'm', 'middle') + '</g>'; };
  let s = '<svg class="vsdraw" viewBox="0 0 ${MAP_W} ${MAP_H}" role="group" aria-label="The path of a tutorial video"><defs><marker id="vs-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path class="arrhead" d="M0 0L8 4L0 8z"/></marker></defs>';
  // Filming, then YouTube when the film passes.
  s += pile('film') + arr('M142 92H168') + box('film');
  s += arr('M366 92H458') + t(412, 82, 'passed', 'm', 'middle') + pile('tube') + arr('M812 92H848') + box('tube');
  // A film that failed or was held: Claude's look, then a person when Claude is not sure.
  s += arr('M271 164V204') + t(281, 189, 'failed or held', 'm') + pile('look') + arr('M370 264H398') + box('look');
  s += arr('M616 264H688') + t(652, 254, 'not sure', 'm', 'middle') + pile('person') + arr('M822 264H848') + box('person');
  // The change, and its test film, which is the new film when the change is live.
  s += arr('M440 336V372') + t(450, 358, 'sure', 'm') + arr('M951 336V346H520V372') + t(951, 366, 'the answer', 'm', 'middle') + pile('change') + arr('M538 434H562') + box('change');
  s += arr('M788 434H812') + pile('test') + arr('M926 434H942') + box('test');
  s += arr('M1015 506V528H377V96') + t(550, 520, 'the change is live: the test film is the new film', 'm');
  // Every video, as it is on YouTube.
  s += arr('M1100 92V560') + '<path class="arr" d="M1046 92H1100"/>';
  const n = [st.up.now.length, st.up.old.length, st.up.none.length], u = VS_PILE.up, fit = stFit(n[0] + n[1] + n[2], u[2], u[3]);
  s += '<g' + vsAttrs('up', 'On YouTube: ' + num(n[0]) + ' up to date, ' + num(n[1]) + ' with an older film, ' + num(n[2]) + ' not up yet. Open the list.') + '><rect class="box" x="4" y="564" width="1120" height="122" rx="10"/>' +
    t(18, 586, 'On YouTube: all ' + num(n[0] + n[1] + n[2]) + ' videos', 'b') + vsUpKey(n, 330) +
    '<path class="c-now" data-pile="now" d="' + stSquares(0, n[0], fit, u[0], u[1]) + '"/><path class="c-old" data-pile="old" d="' + stSquares(n[0], n[0] + n[1], fit, u[0], u[1]) + '"/><path class="c-none" data-pile="none" d="' + stSquares(n[0] + n[1], n[0] + n[1] + n[2], fit, u[0], u[1]) + '"/></g>';
  return s + '</svg>';
}
const VS_UP = [['now', 'Up to date'], ['old', 'Older film'], ['none', 'Not on YouTube yet']];
/** The panel of the videos on YouTube shows those that are not there first. */
const VS_UP_LIST = [VS_UP[2], VS_UP[1], VS_UP[0]];
const vsUpKey = (n, x) => VS_UP.map((u, i) => '<rect class="c-' + u[0] + '" x="' + (x + i * 190) + '" y="575" width="12" height="12" rx="3"/><text x="' + (x + 18 + i * 190) + '" y="586">' + u[1] + ' <tspan class="b" data-pn="' + u[0] + '">' + num(n[i]) + '</tspan></text>').join('');
/** The map on a phone: the stages as buttons in the order of the path, each with its line. */
function vsList(d) {
  const st = d.stages;
  return '<div class="vs-list">' + STAGE_KEYS.map((key) => {
    const n = vsN(st, key), m = key === 'up' ? 0 : vsNew(st, key), fit = stFit(n, 340, 70), h = Math.ceil(n / fit.cols) * (fit.s + 2), a = st.up.now.length, b = a + st.up.old.length;
    return '<div><button type="button" class="s-' + key + '" data-stage="' + key + '" aria-expanded="' + (vsOpen === key) + '"><span>' + esc(STAGE[key].name) + '</span><small>' + esc(key === 'up' ? num(a) + ' up to date, ' + num(b - a) + ' with an older film, ' + num(n - b) + ' not on YouTube yet' : vsSub(d, key)) + (m ? '<br>' + num(m) + ' not on YouTube yet' : '') + '</small><b>' + num(n) + '</b>' +
      (n ? '<svg viewBox="0 0 340 ' + h + '" aria-hidden="true">' + (key === 'up' ? '<path class="c-now" d="' + stSquares(0, a, fit, 0, 0) + '"/><path class="c-old" d="' + stSquares(a, b, fit, 0, 0) + '"/><path class="c-none" d="' + stSquares(b, n, fit, 0, 0) + '"/>'
        : '<path class="c-none" d="' + stSquares(0, m, fit, 0, 0) + '"/><path class="c-' + key + '" d="' + stSquares(m, n, fit, 0, 0) + '"/>') + '</svg>' : '') + '</button>' + vsRunHtml(d, key, 'vs-run') + '</div>';
  }).join('') + '</div>';
}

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
    s += '<g' + vsAttrs(key, STAGE[key].name + ': ' + vsSaid(st, key) + '. Open how it works.') + '><rect class="box" x="4" y="' + (y + 6) + '" width="252" height="' + (H - 14) + '" rx="10"/><rect class="c-' + key + '" x="4" y="' + (y + 6) + '" width="6" height="' + (H - 14) + '" rx="3"/>' +
      t(20, y + 32, STAGE[key].name, 'b') + t(20, y + 53, vsCount(n), '') + (vsNew(st, key) ? '<rect class="c-none" x="140" y="' + (y + 42) + '" width="12" height="12" rx="3"/>' + t(158, y + 53, num(vsNew(st, key)) + ' not up yet', '') : '') + '</g>';
    if (key === 'film') {
      for (let at = stNext('film', now), i = 0; at < end; at += 86400000, i += 1) s += bar(x(at), W / 4, i || !n ? '' : num(n)) + (i ? '' : t(x(at) + W / 4 + 6, y + 34, vsClock(at), 'm'));
      if (st.filming.now) s += bar(x(now), 10, '') + t(x(now) + 4, y + 62, vsSub(d, 'film'), 'm');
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

/** A stage's last 14 days: a bar for each day, what failed in red on top. */
function vsHistory(st, key) {
  const h = st.done[key === 'up' ? 'tube' : key], W = 420, H = 118, step = W / st.days.length;
  const top = Math.max(1, ...h.ok.map((n, i) => n + h.bad[i])), y = (n) => (H - 34) * n / top;
  const said = STAGE[key], any = h.ok.some(Boolean) || h.bad.some(Boolean);
  if (!any) return '<p class="muted">Nothing in the last 14 days.</p>';
  return '<svg class="vsdraw vs-hist" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(st.days.map((day, i) => day + ': ' + h.ok[i] + ' ' + said.done + (h.bad[i] ? ', ' + h.bad[i] + ' ' + said.bad : '')).join('; ')) + '">' +
    st.days.map((day, i) => {
      const ok = y(h.ok[i]), bad = y(h.bad[i]), px = (i * step + 4).toFixed(1), w = (step - 8).toFixed(1), n = h.ok[i] + h.bad[i];
      return '<g>' +
        (h.ok[i] ? '<rect class="c-' + (key === 'up' ? 'now' : key) + '" x="' + px + '" y="' + (H - 18 - ok).toFixed(1) + '" width="' + w + '" height="' + ok.toFixed(1) + '" rx="2"/>' : '') +
        (h.bad[i] ? '<rect class="bad" x="' + px + '" y="' + (H - 18 - ok - bad - (h.ok[i] ? 1 : 0)).toFixed(1) + '" width="' + w + '" height="' + bad.toFixed(1) + '" rx="2"/>' : '') +
        (n ? '<text class="v" x="' + (i * step + step / 2).toFixed(1) + '" y="' + (H - 22 - ok - bad).toFixed(1) + '" text-anchor="middle">' + num(n) + '</text>' : '') +
        (i % 3 === 1 || i === st.days.length - 1 ? '<text x="' + (i === st.days.length - 1 ? W : i * step + step / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="' + (i === st.days.length - 1 ? 'end' : 'middle') + '">' + esc(i === st.days.length - 1 ? 'today' : ytDate(day)) + '</text>' : '') +
        '<rect data-help="' + esc(ytDate(day) + ': ' + num(h.ok[i]) + ' ' + said.done + (h.bad[i] ? ', ' + num(h.bad[i]) + ' ' + said.bad : '') + '.') + '" x="' + (i * step).toFixed(1) + '" y="0" width="' + step.toFixed(1) + '" height="' + H + '" fill="transparent"/></g>';
    }).join('') + '<path class="base" d="M0 ' + (H - 17.5) + 'H' + W + '"/></svg>' +
    (said.bad ? '<p class="vs-key"><span><i class="c-' + key + '"></i>' + esc(said.done) + '</span><span><i class="c-look"></i>' + esc(said.bad) + '</span></p>' : '<p class="vs-key"><span><i class="c-' + (key === 'up' ? 'now' : key) + '"></i>' + esc(said.done) + ' each day</span></p>');
}
/** A number an admin may change: one press down or up saves it. */
function vsSetting(st, key, label) {
  const v = st.settings[key], down = stStep(key, v, -1), up = stStep(key, v, 1);
  const b = (n, sign, says) => '<button type="button" data-vsset="' + key + '" data-v="' + (n === null ? '' : n) + '"' + (n === null ? ' disabled' : '') + ' aria-label="' + esc(says + ': ' + label) + '">' + sign + '</button>';
  return '<div class="vs-set">' + b(down, '−', 'Fewer') + '<b>' + num(v) + '</b>' + b(up, '+', 'More') + '<span>' + esc(label) + '</span></div>';
}
/** What a stage does at a time, when it works next, and what an admin may change or start there. */
function vsCapacity(d, key) {
  const st = d.stages, f = st.filming, now = Date.now(), n = vsN(st, key), turns = STAGE_KEYS.indexOf(key) < 6 && key !== 'film' && key !== 'person' && key !== 'test' ? stTurns(st, key) : null;
  const p = (s) => '<p>' + s + '</p>', link = (href, words) => href ? outLink(href, words) : '';
  // Run now, or why the stage cannot start now, as in its box on the map; then what is said or linked beside it.
  const go = (more) => { const r = vsCan(d, key); return '<div class="vs-do">' + (r.can ? vsRunHtml(d, key, 'primary') : '') + '<span>' + esc(r.why) + '</span>' + (more || '') + '</div>'; };
  if (key === 'film') return p('Now: ' + esc(f.now ? vsSub(d, 'film') : f.on ? 'a filming starts' : 'no filming runs') + '. Next: ' + vsClock(stNext('film', now)) + ', each day. One language takes 1 to 2 hours.') + vsSetting(st, 'filmLanguages', 'languages at the same time') +
    go((f.on ? f.queued > 0 ? '<span>One more filming waits already.</span>' : '<button type="button" data-vsstart="film">Film again after it</button>' : '') + link(f.url, 'The last filming')) +
    '<details class="vtech"><summary>Languages that are filmed each night</summary>' + d.languages.map((l) => filmingSwitch(l.language, l.nightly, d.videos.filter((v) => v.language === l.language).length)).join('') + '</details>';
  if (key === 'look') { const run = vsLooks(st) ? st.lookRun.url : ((st.looks || [])[0] || {}).runUrl; return p('Next: ' + vsClock(stNext('look', now)) + ', each day.' + (turns ? ' At this speed the line ends after ' + num(turns) + (turns === 1 ? ' look.' : ' looks.') : '')) + vsSetting(st, 'lookFilms', 'films at each look') +
    go(link(run, vsLooks(st) ? 'Watch it work' : 'The last look')); }
  const changes = st.changeRun ? link(st.changeRun.url, st.changeRun.status === 'completed' ? 'The last run' : 'Watch it work') : '';
  if (key === 'person') return p('It has no limit and no end time. A video waits here until a person answers.') + go();
  if (key === 'change') return p('Next: ' + vsClock(stNext('change', now)) + ', then each 30 minutes. Claude writes one change after the other.' + (turns ? ' At this speed the line ends after ' + num(turns) + (turns === 1 ? ' start.' : ' starts.') : '')) + vsSetting(st, 'fixChanges', 'videos at each start') + go(changes);
  if (key === 'test') return p('All the test films are made at the same time, as soon as the change is written. Claude reads the ones that are ready at ' + vsClock(stNext('change', now)) + ', then each 30 minutes. When it failed on Claude\'s last try, a person answers.') + go(changes);
  if (key === 'tube') return p('About ' + num(stPerDay(st, 'tube')) + ' videos go up each day.' + (turns ? ' At this speed the line ends in ' + num(turns) + (turns === 1 ? ' day.' : ' days.') : '') + ' Next: ' + vsClock(stNext('tube', now)) + ', when YouTube starts a new day.') +
    p('Google sets the limit: 100 uploads and 10,000 units each day, and a lower limit for each new channel. It cannot change here.') + go('<button type="button" data-tabgo="vtab:yt">See the use of each day</button>');
  return '<p class="vs-key">' + VS_UP.map((u) => '<span><i class="c-' + u[0] + '"></i>' + u[1] + ' <b>' + num(st.up[u[0]].length) + '</b></span>').join('') + '</p>' + p(num(Math.round(100 * st.up.now.length / Math.max(1, n))) + '% of the videos are up to date.');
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
/**
 * What a gallery shows of the videos that wait, each once: Claude's look has a film for each, with what stopped it; the
 * other stages have a problem for each, since one answer or one change is for the same video in many languages.
 */
function vsItems(d, key) {
  const st = d.stages;
  if (key === 'look') return st.lines.look.map(([i, at]) => {
    const f = st.found[i] || { picture: null, said: '', film: null };
    return { i, at, langs: [d.videos[i].language], none: d.videos[i].youtube ? null : [d.videos[i].language], from: f.picture ? { picture: f.picture } : f.film ? { film: f.film + '#t=3' } : null, words: f.picture ? f.picture.caption : f.said };
  });
  const by = new Map();
  for (const [i, at] of st.lines[key]) {
    const v = d.videos[i];
    const card = key === 'person' ? d.admin.find((a) => vsAsks(a, v)) || d.admin.find((a) => a.who === 'you' && onSquare(a, v)) : null;
    const change = card ? null : (d.changes || []).find((c) => c.tutorial === v.tutorial && (c.state === 'open' || c.state === 'working'));
    const about = card || change, k = card ? cardId(card) : v.tutorial, had = by.get(k);
    if (had) { had.langs.push(v.language); if (!v.youtube) had.none = [...(had.none || []), v.language]; continue; }
    by.set(k, { i, at, langs: [v.language], none: v.youtube ? null : [v.language], from: about ? cardPicture(about) : null, words: card ? firstSaid(detailParts(card.problem ? card.problem.said : card.detail)[0]) || card.title : change ? detailParts(change.change)[0] : (v.states[0] || {}).text || '' });
  }
  return [...by.values()];
}
/** The mark of a video with no film on YouTube, the same in every place; in one of more languages, which. */
const vsNewTag = (none, of) => '<span class="tag new">Not on YouTube yet' + (of > 1 ? ': ' + esc(none.length > 3 ? num(none.length) + ' languages' : none.map(languageName).join(', ')) : '') + '</span>';
function vsThumb(d, x) {
  const v = d.videos[x.i], pic = x.from && x.from.picture, ring = pic && Array.isArray(pic.ring) && pic.ring.length === 4 ? pic.ring.map((n) => Math.max(0, Math.min(1, Number(n) || 0))) : null;
  const r = ring ? ring.map((n) => (n * 100).toFixed(2) + '%') : null;
  return '<button type="button" class="vs-th" data-vsv="' + esc(v.tutorial + '/' + v.language) + '" aria-haspopup="dialog"><span class="vs-pic">' + (pic ? '<span' + (ring ? ' data-ring="' + ring.map((n) => n.toFixed(4)).join(',') + '"' : '') + '><img src="/api/tutorial-pictures/' + encodeURIComponent(pic.picture) + '" alt="" loading="lazy">' +
      (r ? '<svg class="vring" aria-hidden="true"><rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="4"></rect></svg>' : '') + '</span>'
    : x.from ? filmStill(x.from.film) : '<svg class="no" viewBox="0 0 24 24" aria-hidden="true">' + VSHAPE.film + '</svg>') + '</span>' +
    '<b>' + esc(v.title) + '</b>' + (x.none ? vsNewTag(x.none, x.langs.length) : '') + '<small>' + esc(x.langs.length > 3 ? num(x.langs.length) + ' languages' : x.langs.map(languageName).join(', ')) + (x.at ? ', ' + when(x.at) : '') + '</small><small class="says">' + esc(x.words) + '</small></button>';
}
/** A small picture shows its ringed place larger, set through the CSSOM: at most 3 times, never past the picture's edge. */
document.addEventListener('load', (e) => {
  const box = e.target && e.target.tagName === 'IMG' && e.target.closest('.vs-pic [data-ring]');
  if (!box) return;
  const [x, y, w, h] = box.dataset.ring.split(',').map(Number), k = Math.max(1, Math.min(3, 0.6 / Math.max(w, h, 0.01)));
  const move = (at, size) => Math.min(0, Math.max(1 - k, 0.5 - k * (at + size / 2)));
  box.style.transform = 'translate(' + (100 * move(x, w)).toFixed(1) + '%, ' + (100 * move(y, h)).toFixed(1) + '%) scale(' + k.toFixed(2) + ')';
  box.querySelector('.vring rect').style.strokeWidth = String(4 / k);
}, true);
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
  return '<h4>What happened</h4><ul class="vs-past">' + xs.slice(0, 5).map(line).join('') + '</ul>' + (xs.length > 5 ? '<details><summary>Show ' + num(xs.length - 5) + ' earlier</summary><ul class="vs-past">' + xs.slice(5).map(line).join('') + '</ul></details>' : '');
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
    '<div class="vs-do">' + watchOnYouTube(v.tutorial, v.language) + '</div>' + vsSteps(d.stages, i) +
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
/** A long line as its languages, each with its videos under a tap. */
function vsLangs(d, line, cls) {
  const by = new Map();
  for (const [i, at] of line) { const l = d.videos[i].language; by.set(l, [...(by.get(l) || []), [i, at]]); }
  const fresh = (xs) => xs.filter(([i]) => !d.videos[i].youtube).length;
  return '<div class="vs-langs">' + [...by].sort((a, b) => Number(!fresh(a[1])) - Number(!fresh(b[1])) || b[1].length - a[1].length).map(([l, xs]) => '<details data-card="vs-' + esc(vsOpen + cls + l) + '"><summary>' + esc(languageName(l)) + '<b>' + num(xs.length) + '</b>' + (cls !== 'none' && fresh(xs) ? '<span class="tag new">' + num(fresh(xs)) + ' not on YouTube yet</span>' : '') + '</summary><ul>' +
    xs.map(([i, at]) => '<li><button type="button" data-vsv="' + esc(d.videos[i].tutorial + '/' + d.videos[i].language) + '" aria-haspopup="dialog"><i class="vs-sw c-' + (d.videos[i].youtube ? cls : 'none') + '"></i>' + esc(d.videos[i].title) + (at ? '<small>' + when(at) + '</small>' : '') + '</button></li>').join('') + '</ul></details>').join('') + '</div>';
}
const VS_SHOWN = 24;
function vsPanel(d) {
  const st = d.stages, key = vsOpen, said = STAGE[key], n = vsN(st, key);
  let waits = '';
  if (key === 'up') waits = VS_UP_LIST.filter((u) => st.up[u[0]].length).map((u) => '<h4>' + u[1] + ' (' + num(st.up[u[0]].length) + ')</h4>' + vsLangs(d, st.up[u[0]].map((i) => [i, d.videos[i].film ? d.videos[i].film.madeAt : null]), u[0])).join('');
  else if (!n) waits = '<p class="muted">No video waits here.</p>';
  else if (key === 'tube' || key === 'film') waits = '<h4>Videos that wait (' + num(n) + ')</h4>' + vsLangs(d, st.lines[key], key);
  else {
    const items = vsItems(d, key), shown = vsAll ? items : items.slice(0, VS_SHOWN);
    waits = '<h4>' + (key === 'look' ? 'Films that failed or were held (' + num(n) + ')' : 'Videos that wait (' + num(n) + '), one picture for each problem (' + num(items.length) + ')') + '</h4><div class="vs-gal">' + shown.map((x) => vsThumb(d, x)).join('') + '</div>' +
      (shown.length < items.length ? '<button type="button" class="morerows" data-vsall>Show all ' + num(items.length) + '</button>' : '');
  }
  return '<section class="vs-panel" id="vs-panel" data-card="vs-' + key + '"><header><i class="vs-sw c-' + (key === 'up' ? 'now' : key) + '"></i><h3>' + esc(said.name) + '</h3><button type="button" data-vsclose>Close</button></header>' +
    '<div class="vs-cols"><div><h4>How it works</h4><ol>' + said.how.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol></div>' +
    '<div><h4>' + (key === 'up' ? 'Now' : 'How much it does') + '</h4><div class="vs-facts">' + vsCapacity(d, key) + '</div></div>' +
    '<div><h4>The last 14 days</h4>' + vsHistory(st, key) + '</div></div>' + waits + '</section>';
}
/** The block at the top of the Tutorial videos page. */
function videoStagesHtml(raw) {
  if (!raw.stages || !raw.videos.length) return '';
  // The slider and the video open in the window, once this is on the page.
  setTimeout(() => { vrMount(); lnCardAgain('vsvideo'); }, 0);
  const d = withSends(raw), tab = (k, words) => '<button type="button" role="tab" aria-selected="' + (vsView === k) + '" data-vsview="' + k + '">' + words + '</button>';
  return '<div class="vs" id="vs"><div class="vs-top"><div class="vtabs" role="tablist" aria-label="Where every video is">' + tab('map', 'Map') + tab('cal', 'Calendar') + '</div>' + (d.stages.up.none.length ? '<button type="button" class="vs-new" data-stage="up" aria-expanded="' + (vsOpen === 'up') + '"><i class="c-none"></i>Not on YouTube yet <b>' + num(d.stages.up.none.length) + '</b></button>' : '') + '</div>' +
    (vsView === 'cal' ? '<div class="vs-cal"><div class="vs-calin">' + vsCalendar(d) + vsRuns(d) + '</div></div><p class="vs-foot">The times after now are estimates from the speed of the last 7 days. New films make the YouTube line longer.</p>'
      : '<div class="vs-map">' + vsMap(d) + vsRuns(d) + '</div>' + vsList(d) + vrHtml() + '<p class="vs-foot">Each square is one video in one language. It stands in front of the stage that it waits for. A video that waits for a repair can also wait for YouTube or for the next filming.</p>') +
    (vsOpen ? vsPanel(d) : '') + '</div>';
}
function vsRedraw(focus) {
  drawSummaryNow();
  const el = focus && document.querySelector('#vs ' + focus);
  if (el) { el.focus({ preventScroll: true }); }
}
/** A film's still loads when it comes near the screen: only the part of the film that holds the picture. */
const vsSeen = typeof IntersectionObserver === 'function' ? new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { vsSeen.unobserve(x.target); x.target.preload = 'metadata'; x.target.src = x.target.dataset.still; } }, { rootMargin: '200px' }) : null;
if (vsSeen) new MutationObserver(() => { for (const v of document.querySelectorAll('video[data-still]:not([data-seen])')) { v.dataset.seen = '1'; vsSeen.observe(v); } }).observe(document.body, { childList: true, subtree: true });
function vsStage(key) {
  vsOpen = vsOpen === key ? null : key; vsAll = false;
  // A stage's panel is about now, so the map goes back to now with it.
  if (vsOpen) { vrStop(); VR.t = null; }
  vsRedraw('[data-stage="' + key + '"]');
  const p = vsOpen && $('vs-panel');
  if (p) { holdFree(); p.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
/** Run now. Its place says Starts soon until GitHub shows the run, so nobody starts it two times; 20 seconds later the page reads the stages again. */
async function vsGo(button) {
  const what = button.dataset.vsstart;
  VS_SENT[what] = Date.now();
  const body = await perform(what === 'tube' ? { kind: 'run', key: 'tutorial-publish' } : { kind: 'tutorial-start', what }, button);
  if (!body || (body.result !== 'started' && body.result !== 'running')) { delete VS_SENT[what]; drawSummaryNow(); return; }
  // The upload is a job, not a run on GitHub: reading the job answers nothing here, so its place is drawn again.
  if (what === 'tube') drawSummaryNow();
  setTimeout(() => reread(['videos']), 20000);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('#vs') ? e.target : null;
  if (!t) return;
  const on = (s) => t.closest(s);
  const view = on('[data-vsview]'), stage = on('[data-stage]'), v = on('[data-vsv]'), set = on('[data-vsset]'), start = on('[data-vsstart]');
  if (view) { vsView = view.dataset.vsview; try { localStorage.setItem('vsView', vsView); } catch (err) { /* only this visit */ } vsRedraw('[data-vsview="' + vsView + '"]'); }
  else if (stage) vsStage(stage.dataset.stage);
  else if (on('[data-vsclose]')) vsStage(vsOpen);
  else if (on('[data-vsall]')) { vsAll = true; vsRedraw(); }
  else if (v) lnOpen('vsvideo', v.dataset.vsv);
  else if (set) perform({ kind: 'tutorial-setting', key: set.dataset.vsset, value: Number(set.dataset.v) }, set);
  else if (start) vsGo(start);
});
document.addEventListener('keydown', (e) => {
  const g = (e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('#vs g[data-stage]');
  if (g) { e.preventDefault(); vsStage(g.dataset.stage); }
});
`;
