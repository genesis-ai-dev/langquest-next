/**
 * What only the dashboard knows of the stages of the videos, for the Videos and issues map (apps/admin/map/host.ts
 * VideoHost; docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md): Run now on each stage, or why it
 * cannot start; the numbers that an admin can set at once; the last 14 days; the picture of each video's problem; and
 * the videos on YouTube by language. The map is in a shadow root, so its look (SV_CSS) and its buttons (data-video)
 * go through the map, and no handler of the page sees them. The rules and the data are pageVideoStages.ts's. Plain
 * JavaScript inside page.ts's script; everything shown is escaped.
 */

/** The look, in the map's own colors (apps/admin/map/style.ts). */
export const SV_CSS = String.raw`
/* On a stage's card: one row with the kind of the stage, so that no card gets higher and no line moves. */
.n .k .run { margin-inline-start: auto; order: 1; flex: none; display: inline-flex; gap: 4px; align-items: center; height: 19px; min-height: 0; line-height: 1; font-size: 12px; font-weight: 650; white-space: nowrap; position: relative; z-index: 1; }
.n .k .run ~ i, .n .k .run ~ em { margin-inline-start: 0; order: 2; } .n .k:has(.run) span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.n .k button.run { padding: 0 8px; color: var(--violet); border: 1px solid currentColor; background: var(--card); } .n .k button.run::after { content: ''; position: absolute; inset: -12px -10px; }
.n .k button.run:hover { background: var(--violet); color: var(--on); } .n .k .run svg { width: 9px; height: 9px; fill: currentColor; } .n .k b.run { padding: 0; color: var(--muted); display: inline-flex; }
#map.replays .run { visibility: hidden; }
/* In a stage's panel. */
#body .v-do { display: flex; gap: 12px; align-items: center; margin: 10px 0; } .v-do > span { flex: 1; font-size: 13.5px; color: var(--ink2); } .v-do .pill { min-height: 48px; flex: none; color: var(--violet); border-color: var(--violet); } .v-do .pill:hover { background: var(--violet); color: var(--on); } .v-do .pill svg { width: 13px; height: 13px; fill: currentColor; }
#body .v-set { display: flex; gap: 6px; align-items: center; margin: 6px 0; } .v-set button { min-width: 48px; min-height: 48px; font-size: 20px; border: 1px solid var(--line); background: var(--card); } .v-set button:hover:not(:disabled) { background: var(--soft); } .v-set b { min-width: 40px; text-align: center; font-size: 20px; font-variant-numeric: tabular-nums; } .v-set span { font-size: 13.5px; color: var(--ink2); margin-inline-start: 6px; }
#body .v-links { display: flex; flex-wrap: wrap; gap: 0 18px; margin: 0 0 8px; font-size: 14px; } .v-links a, .v-links button { color: var(--violet); min-height: 40px; display: inline-flex; align-items: center; font-weight: 600; }
.v-hist { display: block; width: 100%; height: auto; } .v-hist text { font-size: 11px; fill: var(--muted); } .v-hist text.v { fill: var(--ink); font-weight: 650; } .v-hist .ok { fill: var(--blue); } .v-hist .bad { fill: var(--red); } .v-hist .base { stroke: var(--line); }
.v-key { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; color: var(--ink2); } .v-key span { display: inline-flex; gap: 6px; align-items: center; } .v-sw { width: 12px; height: 12px; border-radius: 3px; flex: none; background: var(--blue); } .v-sw.bad { background: var(--red); } .v-sw.now { background: var(--green); } .v-sw.old { background: var(--grey); } .v-sw.none { background: var(--new); }
/* The picture of a video's problem, in its row. */
.rev:has(.v-pic) time { width: 40px; } .rev .v-says { color: var(--ink2); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; margin-top: 3px; }
.rev .v-pic { position: relative; flex: none; width: 120px; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: var(--soft); }
.v-pic video, .v-pic img { width: 100%; height: 100%; object-fit: contain; display: block; } .rev .v-pic span { position: absolute; inset: 0; transform-origin: 0 0; } .v-pic .vring { position: absolute; inset: 0; width: 100%; height: 100%; } .v-pic .vring rect { fill: none; stroke: var(--red); stroke-width: 4; }
/* The videos by language. */
.v-langs details { border-top: 1px solid var(--line); } .v-langs summary { min-height: 48px; display: flex; gap: 8px; align-items: center; cursor: pointer; font-size: 14.5px; list-style: none; } .v-langs summary::before { content: '▸'; color: var(--muted); } .v-langs details[open] > summary::before { content: '▾'; } .v-langs summary b { margin-inline-start: auto; font-variant-numeric: tabular-nums; }
.v-langs ul { list-style: none; margin: 0 0 8px; padding: 0; } .v-langs li button { min-height: 44px; width: 100%; display: flex; gap: 8px; align-items: center; text-align: start; font-size: 14px; padding: 0 4px; } .v-langs li button:hover { background: var(--soft); } .v-langs li small { margin-inline-start: auto; color: var(--muted); white-space: nowrap; font-size: 13px; }
`;

/** Uses pageVideoStages.ts's rules and pictures, pageOpsVideos.ts's VIDEOS, pageSends.ts's withSends, perform and lnOpen. */
export const SV_SCRIPT = String.raw`
/** When Run now was pressed here, by the action it takes, until GitHub shows the run. */
const SV_SENT = {};
/** The action of a stage's Run now: the test films are read by the run that makes the changes. */
const SV_START = { film: 'film', look: 'look', change: 'change', test: 'change', tube: 'tube' };
const SV_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3l15 9-15 9z"/></svg>';
/** The videos with what was sent since, and the stage's line of them; null for another stage, and before the videos are here. */
function svOf(stage) {
  const key = stageKey(stage);
  return key && VIDEOS && VIDEOS.stages ? { key, d: withSends(VIDEOS), st: VIDEOS.stages } : null;
}
/** Whether a stage can start early now (stRun), with what the page knows of the plan, YouTube and the cards. */
function svCan(d, key) {
  const now = Date.now(), full = claudeLimit(results, now);
  return stRun(d.stages, key, now, { plan: full ? limitWhen(full) : '', tubeFull: stTubeFull(d.youtube, now), clock: vsClock, cards: key === 'person' ? videoTabs(d, null).you.length : 0, sent: SV_SENT[SV_START[key]] || 0 });
}
/** What a stage's button does (svPress). */
const svDoes = (key) => key === 'person' ? 'tab you' : 'run ' + SV_START[key];
/** On the card of a stage: Run now, or why it cannot start now. That nothing waits, the card says already. */
function svRun(stage) {
  const x = svOf(stage), r = x && svCan(x.d, x.key);
  if (!r) return '';
  if (r.can) return '<button class="run" tabindex="-1" data-video="' + svDoes(x.key) + '" title="' + esc(r.why) + '" aria-label="' + esc(r.words + ': ' + STAGE[x.key].name) + '">' + (x.key === 'person' ? '' : SV_PLAY) + esc(r.words) + '</button>';
  return r.words === 'Nothing waits' ? '' : '<b class="run" title="' + esc(r.why) + '">' + esc(r.words) + '</b>';
}
/** A number that an admin can set: one press on less or more saves it. */
function svSetting(st, key, label) {
  const v = st.settings[key];
  const b = (way, sign, says) => '<button data-video="set ' + key + ' ' + way + '"' + (stStep(key, v, way) === null ? ' disabled' : '') + ' aria-label="' + esc(says + ': ' + label) + '">' + sign + '</button>';
  return '<div class="v-set">' + b(-1, '−', 'Fewer') + '<b>' + num(v) + '</b>' + b(1, '+', 'More') + '<span>' + esc(label) + '. The next run uses it.</span></div>';
}
/** At the top of a stage's panel: Run now, how fast its line goes, the number that an admin can set, and its runs. */
function svNow(stage) {
  const x = svOf(stage), r = x && svCan(x.d, x.key);
  if (!r) return '';
  const { key, st } = x, f = st.filming, n = st.lines[key].length, p = (s) => '<p class="hint">' + s + '</p>', links = [];
  const link = (href, words) => { if (href) links.push(outLink(href, words)); };
  const turns = n && (key === 'look' || key === 'change' || key === 'tube') ? stTurns(st, key) : null;
  const ends = (one, more) => turns ? p('At this speed the line ends after ' + num(turns) + ' ' + (turns === 1 ? one : more) + '.') : '';
  let h = '<div class="v-do">' + (r.can ? '<button class="pill" data-video="' + svDoes(key) + '">' + (key === 'person' ? '' : SV_PLAY) + esc(r.words) + '</button>' : '') + '<span role="status">' + esc(r.why) + '</span></div>';
  if (key === 'film') {
    if (f.now) h += p(esc(vsFilms(f)) + '. One language takes 1 to 2 hours.');
    h += svSetting(st, 'filmLanguages', 'languages at the same time');
    if (f.on) links.push(f.queued > 0 ? '<span>One more filming waits already.</span>' : '<button data-video="run film">Film again after it</button>');
    link(f.url, 'The last filming');
    links.push('<button data-video="tab videos">Turn a language on or off</button>');
  }
  if (key === 'look') { h += ends('look', 'looks') + svSetting(st, 'lookFilms', 'films at each look'); link(vsLooks(st) ? st.lookRun.url : ((st.looks || [])[0] || {}).runUrl, vsLooks(st) ? 'Watch it work' : 'The last look'); }
  if (key === 'change') h += ends('start', 'starts') + svSetting(st, 'fixChanges', 'videos at each start');
  if ((key === 'change' || key === 'test') && st.changeRun) link(st.changeRun.url, st.changeRun.status === 'completed' ? 'The last run' : 'Watch it work');
  if (key === 'tube') { h += ends('day', 'days') + p('Google sets the limit: 100 uploads and 10,000 units each day.') + scoreExplain(); links.push('<button data-video="tab yt">See the use of each day</button>'); }
  return h + (links.length ? '<p class="v-links">' + links.join('') + '</p>' : '');
}
/** A stage's last 14 days: a bar for each day, what failed in red on top. On YouTube: also its videos by language. */
function svPast(stage) {
  const x = svOf(stage);
  if (!x) return '';
  const { key, d, st } = x, h = st.done[key === 'up' ? 'tube' : key], said = STAGE[key], W = 420, H = 118, step = W / st.days.length;
  const top = Math.max(1, ...h.ok.map((n, i) => n + h.bad[i])), y = (n) => (H - 34) * n / top;
  const words = (i) => num(h.ok[i]) + ' ' + said.done + (h.bad[i] ? ', ' + num(h.bad[i]) + ' ' + said.bad : '');
  const chart = !h.ok.some(Boolean) && !h.bad.some(Boolean) ? '<p class="hint">Nothing in the last 14 days.</p>' :
    '<svg class="v-hist" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(st.days.map((day, i) => ytDate(day) + ': ' + words(i)).join('; ')) + '">' + st.days.map((day, i) => {
      const ok = y(h.ok[i]), bad = y(h.bad[i]), px = (i * step + 4).toFixed(1), w = (step - 8).toFixed(1), n = h.ok[i] + h.bad[i], last = i === st.days.length - 1;
      return '<g><title>' + esc(ytDate(day) + ': ' + words(i)) + '</title><rect x="' + (i * step).toFixed(1) + '" y="0" width="' + step.toFixed(1) + '" height="' + H + '" fill="transparent"/>' +
        (h.ok[i] ? '<rect class="ok" x="' + px + '" y="' + (H - 18 - ok).toFixed(1) + '" width="' + w + '" height="' + ok.toFixed(1) + '" rx="2"/>' : '') +
        (h.bad[i] ? '<rect class="bad" x="' + px + '" y="' + (H - 18 - ok - bad - (h.ok[i] ? 1 : 0)).toFixed(1) + '" width="' + w + '" height="' + bad.toFixed(1) + '" rx="2"/>' : '') +
        (n ? '<text class="v" x="' + (i * step + step / 2).toFixed(1) + '" y="' + (H - 22 - ok - bad).toFixed(1) + '" text-anchor="middle">' + num(n) + '</text>' : '') +
        (i % 3 === 1 || last ? '<text x="' + (last ? W : i * step + step / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="' + (last ? 'end' : 'middle') + '">' + esc(last ? 'today' : ytDate(day)) + '</text>' : '') + '</g>';
    }).join('') + '<path class="base" d="M0 ' + (H - 17.5) + 'H' + W + '"/></svg><p class="v-key"><span><i class="v-sw"></i>' + esc(said.done) + (said.bad ? '' : ' each day') + '</span>' + (said.bad ? '<span><i class="v-sw bad"></i>' + esc(said.bad) + '</span>' : '') + '</p>';
  const lists = key !== 'up' ? '' : [['none', 'Not on YouTube yet'], ['old', 'Older film'], ['now', 'Up to date']].filter((u) => st.up[u[0]].length)
    .map((u) => '<h3>' + u[1] + ' (' + num(st.up[u[0]].length) + ')</h3>' + svLangs(d, st.up[u[0]], u[0])).join('');
  return '<h3>The last 14 days</h3>' + chart + lists;
}
/** Videos as their languages, the longest list first, each with its videos under a tap. */
function svLangs(d, videos, cls) {
  const by = new Map();
  for (const i of videos) { const l = d.videos[i].language; by.set(l, [...(by.get(l) || []), i]); }
  return '<div class="v-langs">' + [...by].sort((a, b) => b[1].length - a[1].length).map(([l, xs]) => '<details><summary>' + esc(languageName(l)) + '<b>' + num(xs.length) + '</b></summary>' + openList('<ul>' +
    xs.map((i) => { const v = d.videos[i]; return '<li><button data-video="open ' + esc(v.tutorial + '/' + v.language) + '" aria-haspopup="dialog"><i class="v-sw ' + cls + '"></i>' + esc(v.title) + (v.film ? '<small>' + when(v.film.madeAt) + '</small>' : '') + '</button></li>'; }).join('') + '</ul>') + '</details>').join('') + '</div>';
}
/**
 * The picture and the words of the problem of a video that waits: for Claude's look, what stopped its film; then the
 * card that a person must answer, or the change that Claude makes. In the line for YouTube: its upload score and why.
 * Null in the filming, the line with no problem.
 */
function svProblem(stage, id) {
  const key = stageKey(stage), d = VIDEOS;
  if (d && d.stages && key === 'tube') {
    const s = (d.videos.find((v) => v.tutorial + '/' + v.language === id) || {}).score;
    return s ? { words: (s.place === null ? '' : 'Place ' + num(s.place) + '. ') + (s.first ? '' : 'Score: ' + scoreSum(s) + '. ') + scoreWhy(s), picture: '' } : null;
  }
  if (!d || !d.stages || !['look', 'person', 'change', 'test'].includes(key)) return null;
  const i = d.videos.findIndex((v) => v.tutorial + '/' + v.language === id), v = d.videos[i];
  if (!v) return null;
  let from = null, words = '';
  if (key === 'look') {
    const f = d.stages.found[i] || { picture: null, said: '', film: null };
    from = f.picture ? { picture: f.picture } : f.film ? { film: f.film + '#t=3' } : null; words = f.picture ? f.picture.caption : f.said;
  } else {
    const card = key === 'person' ? d.admin.find((a) => vsAsks(a, v)) || d.admin.find((a) => a.who === 'you' && onSquare(a, v)) : null;
    const change = card ? null : (d.changes || []).find((c) => c.tutorial === v.tutorial && (c.state === 'open' || c.state === 'working'));
    from = card || change ? cardPicture(card || change) : null;
    words = card ? firstSaid(detailParts(card.problem ? card.problem.said : card.detail)[0]) || card.title : change ? detailParts(change.change)[0] : (v.states[0] || {}).text || '';
  }
  const pic = from && from.picture, ring = pic && Array.isArray(pic.ring) && pic.ring.length === 4 ? pic.ring.map((n) => Math.max(0, Math.min(1, Number(n) || 0))) : null;
  const r = ring ? ring.map((n) => (n * 100).toFixed(2) + '%') : null;
  return { words: words, picture: !from ? '' : '<i class="v-pic">' + (pic ? '<span' + (ring ? ' data-ring="' + ring.map((n) => n.toFixed(4)).join(',') + '"' : '') + '><img src="/api/tutorial-pictures/' + encodeURIComponent(pic.picture) + '" alt="" loading="lazy">' +
    (r ? '<svg class="vring" aria-hidden="true"><rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="4"></rect></svg>' : '') + '</span>' : filmStill(from.film)) + '</i>' };
}
/** A small picture shows its ringed place larger, set through the CSSOM: at most 3 times, never past the picture's edge. */
function svZoom(box) {
  const [x, y, w, h] = box.dataset.ring.split(',').map(Number), k = Math.max(1, Math.min(3, 0.6 / Math.max(w, h, 0.01)));
  const move = (at, size) => Math.min(0, Math.max(1 - k, 0.5 - k * (at + size / 2)));
  box.style.transform = 'translate(' + (100 * move(x, w)).toFixed(1) + '%, ' + (100 * move(y, h)).toFixed(1) + '%) scale(' + k.toFixed(2) + ')';
  box.querySelector('.vring rect').style.strokeWidth = String(4 / k);
}
/** The Tutorial videos page at one of its tabs. */
function svTab(tab) {
  videoTab = tab;
  saveDetails('tutorials', true);
  showPart('tutorials', 'videos');
  location.hash = '#g/tutorials';
  const show = () => { const t = document.querySelector('#card-tutorials [data-vtab="' + tab + '"]'); if (t) { holdFree(); t.scrollIntoView({ block: 'start' }); t.focus({ preventScroll: true }); } return !!t; };
  setTimeout(() => { if (!show()) setTimeout(show, 600); }, 60);
}
/**
 * A press on one of the buttons above. Run now: its place says Starts soon until GitHub shows the run, so nobody starts
 * it two times; 20 seconds later the page reads the stages again. Answers true when a number of the map is different now.
 */
async function svPress(button) {
  const [does, of, way] = button.dataset.video.split(' ');
  // The answer shows in the map itself, so that the map does not move.
  const tell = { tell: (text) => smOn.editor.say(text) };
  if (does === 'open') lnOpen('vsvideo', of);
  if (does === 'tab') svTab(of);
  if (does === 'set') {
    const value = VIDEOS ? stStep(of, VIDEOS.stages.settings[of], Number(way)) : null;
    return value !== null && !!(await perform({ kind: 'tutorial-setting', key: of, value }, button, tell));
  }
  if (does !== 'run') return false;
  SV_SENT[of] = Date.now();
  const body = await perform(of === 'tube' ? { kind: 'run', key: 'tutorial-publish' } : { kind: 'tutorial-start', what: of }, button, tell);
  if (!body || (body.result !== 'started' && body.result !== 'running')) delete SV_SENT[of];
  else setTimeout(() => reread(['videos']), 20000);
  return false;
}
/** What the map gets (apps/admin/map/host.ts VideoHost). */
const svHost = {
  css: SV_CSS, run: svRun, now: svNow, past: svPast, problem: svProblem, press: svPress,
  drawn: (root) => {
    if (vsSeen) for (const v of root.querySelectorAll('video[data-still]')) vsSeen.observe(v);
    for (const box of root.querySelectorAll('[data-ring]')) { const img = box.querySelector('img'); if (img.complete) svZoom(box); else img.addEventListener('load', () => svZoom(box), { once: true }); }
  }
};
`;
