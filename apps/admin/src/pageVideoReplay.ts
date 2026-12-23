/**
 * The slider under the map of the tutorial videos (docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md):
 * the last 72 hours, dragged or played, with each video's square flying from the stage it left, through that stage's
 * box, to the stage it went to. The moves are ops.tutorial_places' (GET /ops/api/videoplaces); the last frame is the
 * map as the page has it now. In the past the map shows only what was kept: how many videos waited at each stage, and
 * not a stage's speed now. Plain JavaScript inside page.ts's script, after pageVideoStages.ts, whose map it moves.
 */

export const VR_CSS = String.raw`
.vs-map { position: relative; }
.vs-map canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.vs-map.past g[data-stage]:not([data-stage="up"]) text.m, .vs-list.past small { visibility: hidden; }
.vr { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 4px 14px; align-items: center; margin: 12px 0 0; padding: 10px 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
.vr[hidden] { display: none; }
.vr button { min-height: 48px; min-width: 48px; } .vr .vr-play { grid-row: 1 / 3; border-radius: 50%; padding: 0; display: grid; place-items: center; }
.vr .vr-play svg { width: 22px; height: 22px; fill: currentColor; stroke: none; }
.vr-at { font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; margin: 0; } .vr-at small { font-weight: 400; font-size: 13px; color: var(--muted); margin-inline-start: 8px; }
.vr-now { grid-row: 1 / 3; grid-column: 3; }
.vr-line { grid-column: 2; min-width: 0; }
.vr-line svg { display: block; width: 100%; height: 34px; } .vr-line svg rect { fill: var(--grey); } .vr-line svg rect.on { fill: var(--primary); }
.vr-line input { width: 100%; height: 48px; margin: -10px 0; accent-color: var(--primary); cursor: ew-resize; touch-action: pan-y; display: block; }
.vr-days { position: relative; height: 18px; font-size: 12px; color: var(--muted); } .vr-days span { position: absolute; top: 0; white-space: nowrap; transform: translateX(-50%); }
.vr-note { grid-column: 1 / -1; font-size: 13px; color: var(--muted); margin: 4px 0 0; }
@media (max-width: 560px) { .vr .vr-play, .vr-now { grid-row: 1; } .vr-line { grid-column: 1 / -1; } .vr-at small { display: block; margin: 0; } }
`;

/** Pure: apps/admin/test/videoReplay.test.ts runs these with new Function. */
export const VR_LOGIC = String.raw`
/** A place's letters (sources/videoStages.ts placeCode) as the map's stages; the last letter is what YouTube has. */
const VR_STAGE = { f: 'film', l: 'look', p: 'person', c: 'change', t: 'test', y: 'tube' }, VR_UP = { n: 'now', o: 'old', x: 'none' };
/** Where a square comes from when its video was in no line: a stage's box, or the videos on YouTube. */
const VR_FROM = { film: 'up', look: 'box:film', tube: 'box:film', person: 'box:look', change: 'box:person', test: 'box:change' };
/**
 * Each video's places in time order, [seconds, place], by its place in the page's list; the last is the page's own
 * now. A video the records do not know stands where it is now all the time.
 */
function vrTracks(h, videos, codes, now) {
  const at = new Map(videos.map((v, i) => [v.tutorial + '/' + v.language, i])), out = videos.map(() => []);
  for (const m of [...(h.start || []), ...(h.moves || [])]) { const i = at.get(m[0] + '/' + m[1]); if (i !== undefined) out[i].push([m[2], m[3]]); }
  out.forEach((t, i) => { if (!t.length) t.push([h.from, codes[i]]); else if (t[t.length - 1][1] !== codes[i]) t.push([now, codes[i]]); });
  return out;
}
/** A video's place at a time, and since when it has been in each of its lines. Before its first record: that record. */
function vrPlace(track, t) {
  let code = track[0][1], since = {};
  for (const c of code) since[c] = track[0][0];
  for (let k = 1; k < track.length && track[k][0] <= t; k += 1) {
    const next = {};
    for (const c of track[k][1]) next[c] = code.includes(c) ? since[c] : track[k][0];
    code = track[k][1]; since = next;
  }
  return { code, since };
}
/** The map's lines at a time, as sources/videoStages.ts gives them for now: the videos with no film on YouTube, then the longest wait. */
function vrStages(tracks, t) {
  const lines = { film: [], look: [], person: [], change: [], test: [], tube: [] }, up = { now: [], old: [], none: [] }, codes = [];
  tracks.forEach((track, i) => {
    const p = vrPlace(track, t);
    codes.push(p.code);
    for (const c of p.code) if (VR_STAGE[c]) lines[VR_STAGE[c]].push([i, p.since[c]]); else up[VR_UP[c]].push(i);
  });
  const none = (x) => codes[x[0]].endsWith('x') ? 0 : 1;
  for (const k of Object.keys(lines)) lines[k].sort((a, b) => none(a) - none(b) || a[1] - b[1] || a[0] - b[0]);
  return { lines, up, codes };
}
/**
 * The ways a video's square goes from one place to the next, [from, to]: a line it left to a line it came to, in the
 * order of the path; a line it left for none, to the videos on YouTube; a line it came to from none, from where such a
 * video comes (VR_FROM). from and to are a stage, 'up', or 'box:' and a stage.
 */
function vrWays(was, is) {
  const left = [...was].filter((c) => VR_STAGE[c] && !is.includes(c)), came = [...is].filter((c) => VR_STAGE[c] && !was.includes(c)), out = [];
  // An upload goes to YouTube, whatever else its video does.
  if (left.includes('y')) { left.splice(left.indexOf('y'), 1); out.push(['tube', 'up']); }
  while (left.length || came.length) {
    const a = left.shift(), b = came.shift();
    out.push(a && b ? [VR_STAGE[a], VR_STAGE[b]] : a ? [VR_STAGE[a], 'up'] : [VR_FROM[VR_STAGE[b]], VR_STAGE[b]]);
  }
  return out;
}
/** How many videos moved in each hour, the oldest first. */
function vrHours(tracks, from, now) {
  const out = Array.from({ length: Math.max(1, Math.ceil((now - from) / 3600)) }, () => 0);
  for (const t of tracks) for (const m of t.slice(1)) if (m[0] > from && m[0] <= now) out[Math.min(out.length - 1, Math.floor((m[0] - from) / 3600))] += 1;
  return out;
}
/** A point along a way at 0 to 1, with a slow start and end; the way is two or three points. */
function vrAlong(way, k) {
  const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k), len = way.slice(1).map((p, i) => Math.hypot(p[0] - way[i][0], p[1] - way[i][1]));
  let d = e * len.reduce((a, b) => a + b, 0);
  for (let i = 0; i < len.length; i += 1) {
    if (d <= len[i] || i === len.length - 1) { const f = len[i] ? Math.min(1, d / len[i]) : 1; return [way[i][0] + (way[i + 1][0] - way[i][0]) * f, way[i][1] + (way[i + 1][1] - way[i][1]) * f]; }
    d -= len[i];
  }
  return way[0];
}
`;

/** Uses page.ts's $, esc, num and api, pageOpsVideos.ts's VIDEOS, and pageVideoStages.ts's map (VS_PILE, VS_BOX, stFit, stSquares, vsList, vsCount). */
export const VR_SCRIPT = String.raw`
// ---- the last 72 hours of the map, dragged or played (pageVideoReplay.ts) ----
/** data: the moves the server has; t: the time shown in seconds, or null for now; fly: the squares on their way. */
const VR = { data: null, asked: 0, tracks: null, of: null, t: null, shown: null, fly: new Map(), raf: 0, playing: false, last: 0, drag: false };
const VR_PLAY_S = 45, VR_FLY_MS = 900;
const VR_ICON = { play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>', pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>' };
/** While a person drags or plays, the page's own refresh waits (pageSummary.ts drawSummary). */
const vrBusy = () => VR.drag || VR.playing;
const vrNow = () => Math.floor(Date.now() / 1000);
const vrSaid = (t) => new Date(t * 1000).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function vrAgo(t) { const h = Math.round((vrNow() - t) / 3600); return h < 1 ? 'less than an hour ago' : num(h) + (h === 1 ? ' hour ago' : ' hours ago'); }
/** The slider's frame, under the map; vrMount fills it when the moves are read. */
const vrHtml = () => '<div class="vr" id="vr" hidden><button type="button" class="vr-play primary" data-vrplay aria-label="Play the last 72 hours">' + VR_ICON.play + '</button>' +
  '<p class="vr-at" id="vr-at"></p><div class="vr-line"><div id="vr-bars"></div><input type="range" id="vr-t" step="60" aria-label="The last 72 hours"><div class="vr-days" id="vr-days"></div></div>' +
  '<button type="button" class="vr-now" data-vrnow>Now</button><p class="vr-note" id="vr-note"></p></div>';
async function vrLoad() {
  VR.asked = Date.now();
  try { const d = await api('/ops/api/videoplaces'); if (d && Array.isArray(d.moves)) { VR.data = d; VR.of = null; } } catch (e) { /* the map works without its past */ }
  vrMount();
}
/** After the map is drawn: the slider with what is read, at the time it showed before. */
function vrMount() {
  const box = $('vr');
  if (!box || !VIDEOS || !VIDEOS.stages || !VIDEOS.stages.codes) return;
  if (Date.now() - VR.asked > 600000) { vrLoad(); }
  if (!VR.data) return;
  if (VR.of !== VIDEOS) { VR.of = VIDEOS; VR.now = vrNow(); VR.tracks = vrTracks(VR.data, VIDEOS.videos, VIDEOS.stages.codes, VR.now); }
  const from = VR.data.from, span = VR.now - from, input = $('vr-t');
  input.min = String(from); input.max = String(VR.now);
  const hours = vrHours(VR.tracks, from, VR.now), top = Math.max(1, ...hours), w = 1000 / hours.length;
  $('vr-bars').innerHTML = '<svg viewBox="0 0 1000 34" preserveAspectRatio="none" aria-hidden="true">' + hours.map((n, i) => n ? '<rect data-hour="' + i + '" data-help="' + esc(vrSaid(from + i * 3600) + ': ' + num(n) + (n === 1 ? ' video moved.' : ' videos moved.')) + '" x="' + (i * w + 1).toFixed(1) + '" width="' + (w - 2).toFixed(1) + '" y="' + (34 - Math.max(3, 34 * Math.sqrt(n / top))).toFixed(1) + '" height="' + Math.max(3, 34 * Math.sqrt(n / top)).toFixed(1) + '"/>' : '').join('') + '</svg>';
  // Midnights in the person's own time.
  const day = new Date(from * 1000), marks = []; day.setHours(24, 0, 0, 0);
  for (; day.getTime() / 1000 < VR.now; day.setDate(day.getDate() + 1)) marks.push(day.getTime() / 1000);
  const days = $('vr-days'); days.textContent = '';
  for (const m of marks) { const s = document.createElement('span'); s.textContent = new Date(m * 1000).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); s.style.left = Math.max(6, Math.min(94, 100 * (m - from) / span)) + '%'; days.appendChild(s); }
  const seen = VR.data.seen;
  $('vr-note').textContent = seen && seen <= from ? '' : 'Until ' + vrSaid(seen || VR.now) + ', the places come from the dates of the films, the answers and the changes.' + (seen ? ' After it, the dashboard notes each move.' : '');
  $('vr-note').hidden = !!seen && seen <= from;
  box.hidden = false;
  VR.shown = null;
  vrShow();
}
/** The place of a square on the map: its line's pile, or its square in the videos on YouTube. */
function vrSpot(st, where, i) {
  if (where.startsWith('box:')) return VS_BOX[where.slice(4)];
  if (where === 'up') {
    const n = [...st.up.now, ...st.up.old, ...st.up.none], fit = stFit(n.length, VS_PILE.up[2], VS_PILE.up[3]), at = n.indexOf(i);
    return [VS_PILE.up[0] + (at % fit.cols) * (fit.s + 2), VS_PILE.up[1] + Math.floor(at / fit.cols) * (fit.s + 2)];
  }
  const p = VS_PILE[where], line = st.lines[where], fit = stFit(line.length, p[2], p[3]), at = Math.max(0, line.findIndex((x) => x[0] === i));
  return [p[0] + (at % fit.cols) * (fit.s + 2), p[1] + Math.floor(at / fit.cols) * (fit.s + 2)];
}
/** The map at the slider's time. A video that moved since the time shown before flies there. */
function vrShow() {
  const map = document.querySelector('#vs .vs-map'), box = $('vr');
  if (!map || !box || !VR.tracks) return;
  const past = VR.t !== null, t = past ? VR.t : VR.now, was = VR.shown, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const st = vrStages(VR.tracks, t);
  if (was && !still && map.offsetWidth) {
    const back = t < was.t, now = performance.now();
    st.codes.forEach((code, i) => {
      const old = was.st.codes[i];
      if (old === code) return;
      const ways = back ? vrWays(code, old).map((w) => [w[1], w[0]]) : vrWays(old, code);
      ways.forEach(([a, b], k) => {
        // Work is done in the box of the stage the video leaves, or, going back, of the one it goes back to.
        const via = VS_BOX[back ? b : a], key = i + ':' + k, had = VR.fly.get(key), start = had ? vrAlong(had.way, Math.min(1, (now - had.at) / VR_FLY_MS)) : vrSpot(was.st, a, i);
        VR.fly.set(key, { way: via ? [start, via, vrSpot(st, b, i)] : [start, vrSpot(st, b, i)], at: now, to: b, none: code.endsWith('x'), cls: code.endsWith('x') ? 'none' : b === 'up' ? 'now' : b.replace('box:', '') });
      });
    });
  }
  VR.shown = { t, st };
  map.classList.toggle('past', past);
  const list = document.querySelector('#vs .vs-list');
  if (list && list.offsetWidth) { list.outerHTML = vsList({ ...VIDEOS, stages: { ...VIDEOS.stages, lines: st.lines, up: st.up } }); document.querySelector('#vs .vs-list').classList.toggle('past', past); }
  const input = $('vr-t');
  if (Number(input.value) !== t) input.value = String(t);
  input.setAttribute('aria-valuetext', past ? vrSaid(t) : 'Now');
  $('vr-at').innerHTML = past ? esc(vrSaid(t)) + '<small>' + esc(vrAgo(t)) + '</small>' : 'Now<small>drag to see the last 72 hours</small>';
  const hour = Math.floor((t - VR.data.from) / 3600);
  for (const r of box.querySelectorAll('#vr-bars rect')) r.classList.toggle('on', past && Number(r.dataset.hour) <= hour);
  box.querySelector('[data-vrnow]').disabled = !past;
  vrPaint();
  if (VR.fly.size && !VR.raf) VR.raf = requestAnimationFrame(vrTick);
}
/** The piles without the squares still on their way to them, and those squares over the map. */
function vrPaint() {
  const map = document.querySelector('#vs .vs-map'), st = VR.shown && VR.shown.st;
  if (!map || !st) return;
  const now = performance.now(), coming = {};
  for (const [k, f] of VR.fly) if (now - f.at >= VR_FLY_MS) VR.fly.delete(k); else { const to = f.to + (f.none ? '-none' : ''); coming[to] = (coming[to] || 0) + 1; }
  const set = (key, d) => { const p = map.querySelector('[data-pile="' + key + '"]'); if (p && p.getAttribute('d') !== d) p.setAttribute('d', d); };
  const say = (key, words) => { const e = map.querySelector('[data-pn="' + key + '"]'); if (e && e.textContent !== words) e.textContent = words; };
  for (const key of Object.keys(st.lines)) {
    const n = st.lines[key].length, m = st.lines[key].filter((x) => st.codes[x[0]].endsWith('x')).length, p = VS_PILE[key], fit = stFit(n, p[2], p[3]);
    set(key + '-none', stSquares(0, Math.max(0, m - (coming[key + '-none'] || 0)), fit, p[0], p[1]));
    set(key, stSquares(m, Math.max(m, n - (coming[key] || 0)), fit, p[0], p[1])); say(key, vsCount(n));
  }
  const n = [st.up.now.length, st.up.old.length, st.up.none.length], u = VS_PILE.up, fit = stFit(n[0] + n[1] + n[2], u[2], u[3]);
  set('now', stSquares(0, n[0], fit, u[0], u[1])); set('old', stSquares(n[0], n[0] + n[1], fit, u[0], u[1])); set('none', stSquares(n[0] + n[1], n[0] + n[1] + n[2], fit, u[0], u[1]));
  say('now', num(n[0])); say('old', num(n[1])); say('none', num(n[2]));
  let c = map.querySelector('canvas');
  if (!VR.fly.size) { if (c) c.remove(); return; }
  if (!c) { c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); map.appendChild(c); }
  const w = map.clientWidth, h = map.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), k = w / 1130;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext('2d'), css = getComputedStyle(document.querySelector('#vs')), colour = {};
  g.setTransform(dpr * k, 0, 0, dpr * k, 0, 0); g.clearRect(0, 0, 1130, 1130 * h / w);
  for (const f of VR.fly.values()) {
    const [x, y] = vrAlong(f.way, (now - f.at) / VR_FLY_MS);
    g.fillStyle = colour[f.cls] || (colour[f.cls] = css.getPropertyValue(f.cls === 'now' ? '--green' : f.cls === 'none' ? '--new' : '--st-' + f.cls).trim() || css.color);
    g.fillRect(x - 1, y - 1, 10, 10);
  }
}
function vrTick(now) {
  VR.raf = 0;
  if (!$('vr')) { VR.playing = false; VR.fly.clear(); return; }
  if (VR.playing) {
    const t = Math.min(VR.now, (VR.t === null ? VR.data.from : VR.t) + (now - VR.last) / 1000 * (VR.now - VR.data.from) / VR_PLAY_S);
    VR.last = now;
    if (t >= VR.now) { VR.playing = false; VR.t = null; vrButton(); } else VR.t = t;
    vrShow();
  } else vrPaint();
  if ((VR.playing || VR.fly.size) && !VR.raf) VR.raf = requestAnimationFrame(vrTick);
}
function vrButton() {
  const b = document.querySelector('[data-vrplay]');
  if (!b) return;
  b.innerHTML = VR.playing ? VR_ICON.pause : VR_ICON.play;
  b.setAttribute('aria-label', VR.playing ? 'Pause' : 'Play the last 72 hours');
}
function vrStop() { if (VR.playing) { VR.playing = false; vrButton(); } }
document.addEventListener('click', (e) => {
  const t = e.target.closest ? e.target : null;
  if (!t || !VR.tracks) return;
  if (t.closest('[data-vrnow]')) { vrStop(); VR.t = null; vrShow(); $('vr-t').focus({ preventScroll: true }); }
  if (t.closest('[data-vrplay]')) {
    if (VR.playing) { vrStop(); return; }
    // From the start, when the slider is at now: that jump is a new beginning, not a move.
    if (VR.t === null) { VR.t = VR.data.from; VR.shown = null; VR.fly.clear(); vrShow(); }
    VR.playing = true; VR.last = performance.now(); vrButton();
    if (!VR.raf) VR.raf = requestAnimationFrame(vrTick);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'vr-t' || !VR.tracks) return;
  vrStop();
  const t = Number(e.target.value);
  VR.t = t >= VR.now - 60 ? null : t;
  vrShow();
});
document.addEventListener('pointerdown', (e) => { if (e.target && e.target.id === 'vr-t') VR.drag = true; }, true);
for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, () => { VR.drag = false; }, true);
`;
