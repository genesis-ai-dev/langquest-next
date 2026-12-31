/**
 * One timeline for several pages of the dashboard (docs/decisions/2026-12-15-timelines-on-research-videos-and-uploads.md):
 * the Research page's items, the Tutorial videos page's changes and the Uploads page's languages. It is the User
 * issues page's timeline (pageIssueLine.ts) made for any list: each thing is one bar on a time line that zooms like
 * the Releases page's line of merges; a bar's parts say its state over time, and a tap on a bar opens its card in a
 * window over the page. A tap outside the window, or Escape, closes it.
 *
 * A page gives the timeline a spec (lnSpec): its states and their words, its things as bars, and what a tap opens.
 * The specs are in pageLineResearch.ts, pageLineVideos.ts and pageLineUploads.ts. Each page opens on its timeline,
 * one week on screen; the switch beside it gives the page's own list, and the browser keeps the choice.
 *
 * LN_LOGIC is pure, and apps/admin/test/line.test.ts runs it with new Function. LN_SCRIPT draws: plain JavaScript
 * inside page.ts's script; every element's place and size is set from the script (the page allows no style
 * attribute), and every word shown is escaped or set as text.
 */

/** The look, inside page.ts's style element. Every class starts with ln-; a spec's colours start with lnc-. */
export const LN_CSS = String.raw`
.ln-top { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; margin: 12px 0; }
.ln-top .itabs { margin: 0; }
.ln-seg { display: inline-flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--card); }
.ln-seg button { border: 0; border-right: 1px solid var(--line); border-radius: 0; background: none; min-height: 40px; padding: 0 14px; font-weight: 600; font-size: 14px; color: var(--ink); }
.ln-seg button:last-child { border-right: 0; }
.ln-seg button[aria-pressed="true"] { background: var(--ink); color: var(--card); }
.ln-box { --ln-zebra: rgb(0 0 0 / .018); --ln-grid: #EFEDE7; margin: 0 0 12px; }
@media (prefers-color-scheme: dark) { .ln-box { --ln-zebra: rgb(255 255 255 / .025); --ln-grid: #2A2A28; } }
.ln-zoom { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 4px 0 8px; }
.ln-sq { min-height: 40px; min-width: 44px; font-size: 18px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--ink); }
.ln-zlab { color: var(--ink2); font-size: 14px; }
.ln-push { margin-left: auto; }
.ln-mini { display: block; width: 100%; height: 50px; background: var(--soft); border-radius: 10px; cursor: pointer; }
.ln-miniax { position: relative; height: 20px; font-size: 12px; color: var(--muted); }
.ln-miniax span { position: absolute; top: 2px; transform: translateX(-50%); white-space: nowrap; }
.ln-view { position: relative; margin-top: 6px; overflow: auto; max-height: min(640px, 72vh); border: 1px solid var(--line); border-radius: 12px; background: var(--card); overscroll-behavior-x: contain; }
.ln-can { position: relative; }
.ln-axis { position: sticky; top: 0; z-index: 3; height: 30px; background: var(--card); border-bottom: 1px solid var(--line); }
.ln-tick { position: absolute; top: 7px; padding-left: 5px; font-size: 12px; color: var(--muted); white-space: nowrap; }
.ln-tick.ln-day { color: var(--ink2); font-weight: 600; }
.ln-grid { position: absolute; width: 1px; background: var(--ln-grid); }
.ln-grid.ln-gday { background: var(--line); }
.ln-zebra { position: absolute; left: 0; right: 0; background: var(--ln-zebra); }
.ln-nowl { position: absolute; width: 0; border-left: 2px dashed var(--ink2); z-index: 2; }
.ln-nowt { position: absolute; top: 5px; transform: translateX(-50%); z-index: 4; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 6px; background: var(--ink); color: var(--card); }
.ln-bar { position: absolute; display: block; padding: 0; margin: 0; border: 0; background: none; text-align: start; cursor: pointer; color: inherit; font: inherit; min-height: 0; }
.ln-bar:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 6px; }
.ln-lab { position: absolute; left: 0; top: 4px; font-size: 12px; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink2); pointer-events: none; }
.ln-lab b { font-weight: 600; color: var(--ink); margin-right: 5px; }
.ln-track { position: absolute; left: 0; right: 0; top: 22px; height: 12px; }
.ln-s { position: absolute; top: 0; height: 12px; overflow: hidden; font-size: 10.5px; line-height: 12px; font-weight: 700; white-space: nowrap; padding-left: 5px; color: #fff; }
.ln-s.ln-first { border-radius: 6px 0 0 6px; } .ln-s.ln-last { border-radius: 0 6px 6px 0; } .ln-s.ln-first.ln-last { border-radius: 6px; }
.ln-s.ln-cell { border-radius: 3px; padding-left: 0; text-align: center; }
.ln-end { position: absolute; top: -2px; width: 16px; height: 16px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: 800; color: #fff; background: var(--green); }
.ln-end.ln-no { background: var(--grey); }
.ln-go { position: absolute; top: -1px; width: 0; height: 0; border: 7px solid transparent; border-left: 8px solid var(--ink2); }
.ln-now { display: inline-block; margin-right: 6px; padding: 0 6px; border-radius: 7px; font-size: 11px; line-height: 15px; font-weight: 700; vertical-align: top; color: #fff; }
.ln-now.ln-now-end { background: var(--green); } .ln-now.ln-now-no { background: var(--grey); }
.ln-view.ln-dim .ln-bar { opacity: .25; } .ln-view.ln-dim .ln-bar.ln-on { opacity: 1; }
.ln-bar.ln-on .ln-track { outline: 2px solid var(--ink); outline-offset: 3px; border-radius: 7px; }
.ln-legend { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 12px 0 0; font-size: 13.5px; color: var(--ink2); align-items: center; }
.ln-legend > span { display: inline-flex; align-items: center; gap: 7px; }
.ln-legend i { display: inline-block; width: 26px; height: 10px; border-radius: 3px; }
.ln-legend .ln-end { position: static; }
.ln-say { color: var(--muted); font-size: 13.5px; margin: 8px 0 0; }
#ln-dlg { width: min(1040px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 0; border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 20px 60px rgb(0 0 0 / .3); }
#ln-dlg::backdrop { background: rgb(15 15 20 / .5); }
.ln-dlgin { padding: 14px 18px 18px; }
.ln-dlgtop { display: flex; justify-content: flex-end; position: sticky; top: 0; z-index: 2; margin-bottom: 10px; }
.ln-dlgtop button { min-height: 44px; min-width: 44px; font-size: 22px; line-height: 1; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); }
#ln-dlg .icard { margin: 0; }
`;

/** The pure parts: parts that touch, the rows and the words. Tested in apps/admin/test/line.test.ts. */
export const LN_LOGIC = String.raw`
const LN_H = 3600000;
/**
 * A bar from the moments its state changed, the oldest first ([{ t, st }]): its parts [{ s, e, st }], where it
 * starts, and where it ends (null while it goes on). A moment whose state is in ends closes the bar there; a
 * moment with the state it already has changes nothing.
 */
function lnParts(moments, ends, now) {
  const list = (moments || []).filter((m) => m && Number.isFinite(m.t) && m.st).slice().sort((a, b) => a.t - b.t);
  const segs = [];
  let cur = null, at = null, end = null, endAs = null;
  for (const m of list) {
    if (end !== null) break;
    if (cur === null) { cur = m.st; at = m.t; }
    // An end with no time before it (a thing answered as it was found) is a bar of no length: its mark shows.
    if (ends.includes(m.st)) { if (m.t > at || !segs.length) segs.push({ s: at, e: Math.max(m.t, at), st: cur }); end = Math.max(m.t, at); endAs = m.st; break; }
    if (m.st !== cur) { if (m.t > at) segs.push({ s: at, e: m.t, st: cur }); cur = m.st; at = m.t; }
  }
  if (cur === null) return { segs: [], start: now, end: null, endAs: null, now: null };
  if (end === null) segs.push({ s: at, e: Math.max(now, at), st: cur });
  return { segs, start: segs.length ? segs[0].s : at, end, endAs, now: endAs || cur };
}
/**
 * The pill at the start of a bar's name that says its state now (Caleb 12-16: after Fix it, a new state showed only
 * in a thin part at the bar's end, too thin to see at one week): the words of the state or the end, the pill's class,
 * and, for a state, the colour variable of its class (a spec's lnc- class names its colour variable; the pill is
 * solid, not striped). Null for a page of day boxes, and for a state the spec has no words for.
 */
function lnNowPill(spec, x) {
  if (spec.cells) return null;
  if (x.end !== null && x.endAs) {
    const e = (spec.ends || {})[x.endAs];
    return e ? { text: e[1], cls: 'ln-now ' + (e[2] ? 'ln-now-no' : 'ln-now-end'), colour: null } : null;
  }
  const st = (spec.states || {})[x.now];
  if (!st || !st[0]) return null;
  return { text: st[0], cls: 'ln-now' + (st[1] ? ' ' + st[1] : ''), colour: st[1] ? 'var(--' + st[1] + ')' : null };
}
/**
 * The rows: the things by start, each in the first row whose last thing ended at least gap before it starts;
 * a thing that goes on keeps its row. Returns the count of rows; each item gets .row.
 */
function lnPack(items, gap) {
  const ends = [];
  for (const x of [...items].sort((a, b) => a.start - b.start || String(a.id).localeCompare(String(b.id)))) {
    let r = ends.findIndex((e) => e !== null && e + gap <= x.start);
    if (r < 0) { r = ends.length; ends.push(null); }
    x.row = r; ends[r] = x.end;
  }
  return ends.length;
}
/** How much time shows, in words, as on the Releases page. */
function lnSpanSaid(hours) {
  if (hours >= 36) return 'About ' + Math.round(hours / 24) + ' days on screen';
  return 'About ' + Math.max(1, Math.round(hours)) + ' hours on screen';
}
`;

/** Uses page.ts's $ and esc. A page calls lnSpec once, lnSwitch and lnFrame where it draws, and lnLater after it. */
export const LN_SCRIPT = String.raw`
// ---- one timeline for several pages (pageLine.ts) ----
/** Each page's spec and its timeline's state: Timeline or its list, the zoom, the time at the middle, the thing open. */
const LN = {};
const LN_ROW = 40, LN_AX = 30, LN_PRESETS = [['all', 'All'], ['336', '2 weeks'], ['168', '1 week'], ['72', '3 days'], ['24', '1 day']];
/**
 * A page's timeline. spec: { key, list (the name of the page's own list, such as Cards), aria, states ({ st: [words,
 * class] }), legend ([st…]), ends ({ st: [mark, words, no] }), say (what a tap does), gap (hours before a row takes
 * a new bar; null: each bar has its own row), cells (each part is a day's box), items() (the bars, or a string that
 * says why there are none yet), open(id) (an element or HTML for the window), closed() (after the window closes) }.
 */
function lnSpec(spec) {
  let mode = 'line';
  try { mode = localStorage.getItem('lq-line-' + spec.key) === 'list' ? 'list' : 'line'; } catch {}
  LN[spec.key] = { spec, mode, hours: 168, mid: null, sel: '', t0: 0, t1: 0, px: 1, last: { items: [], rows: 0 } };
}
const lnOn = (key) => !!LN[key] && LN[key].mode === 'line';
/** The switch: the page's own list, or the timeline. */
function lnSwitch(key) {
  const L = LN[key];
  return '<div class="ln-seg" role="group" aria-label="' + esc(L.spec.aria) + '">' + [['list', L.spec.list], ['line', 'Timeline']].map((x) =>
    '<button type="button" data-lnview="' + esc(key + '|' + x[0]) + '" aria-pressed="' + (L.mode === x[0]) + '">' + esc(x[1]) + '</button>').join('') + '</div>';
}
/** The timeline's frame, while it shows; lnDraw fills it. */
function lnFrame(key) {
  const L = LN[key];
  if (!L || L.mode !== 'line') return '';
  const s = L.spec;
  const legend = (s.legend || []).map((k) => '<span><i class="' + esc(s.states[k][1]) + '"></i>' + esc(s.states[k][0]) + '</span>').join('') +
    Object.keys(s.ends || {}).map((k) => '<span><span class="ln-end' + (s.ends[k][2] ? ' ln-no' : '') + '">' + esc(s.ends[k][0]) + '</span>' + esc(s.ends[k][1]) + '</span>').join('');
  const id = (x) => 'ln-' + x + '-' + key;
  return '<div class="ln-box ' + esc(s.cls || '') + '" id="' + id('box') + '"><div class="ln-zoom"><div class="ln-seg" role="group" aria-label="Time on screen">' +
    LN_PRESETS.map((p) => '<button type="button" data-lnh="' + esc(key + '|' + p[0]) + '">' + p[1] + '</button>').join('') + '</div>' +
    '<button type="button" class="ln-sq" data-lnzoom="' + esc(key) + '|out" aria-label="Show more time">−</button><button type="button" class="ln-sq" data-lnzoom="' + esc(key) + '|in" aria-label="Show less time">+</button>' +
    '<span class="ln-zlab" id="' + id('zlab') + '"></span><span class="ln-push"></span><div class="ln-seg"><button type="button" data-lnzoom="' + esc(key) + '|newest">Newest</button></div></div>' +
    '<canvas class="ln-mini" id="' + id('mini') + '" data-lnmini="' + esc(key) + '" aria-label="All the time on the line: tap to go there"></canvas><div class="ln-miniax" id="' + id('miniax') + '"></div>' +
    '<div class="ln-view" id="' + id('view') + '" data-lnscroll="' + esc(key) + '"><div class="ln-can" id="' + id('can') + '"></div></div>' +
    '<div class="ln-legend">' + legend + '</div><p class="ln-say" id="' + id('say') + '"></p></div>';
}
/** After the page put the frame in: the bars, and the card open over them. */
function lnLater(key) { setTimeout(() => { lnDraw(key); lnCardAgain(key); }, 0); }
const lnEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const lnPlace = (e, left, top, width, height) => { e.style.left = left + 'px'; if (top !== null) e.style.top = top + 'px'; if (width !== null) e.style.width = width + 'px'; if (height !== null) e.style.height = height + 'px'; return e; };
function lnDraw(key) {
  const L = LN[key], view = $('ln-view-' + key), can = $('ln-can-' + key);
  if (!L || !view || !can) return;
  const s = L.spec, now = Date.now();
  const got = s.items();
  if (typeof got === 'string') { $('ln-say-' + key).textContent = got; can.textContent = ''; return; }
  $('ln-say-' + key).textContent = s.say;
  const items = got.filter((x) => x.segs && x.segs.length);
  const rows = s.gap === null ? items.reduce((n, x) => Math.max(n, x.row + 1), 0) : lnPack(items, s.gap * LN_H);
  L.last = { items, rows };
  const starts = items.map((x) => x.start);
  L.t0 = (starts.length ? Math.min(...starts) : now - 30 * 24 * LN_H) - 12 * LN_H; L.t1 = now + 18 * LN_H;
  const X = (t) => (t - L.t0) / LN_H * L.px;
  const w = view.clientWidth || 800, all = (L.t1 - L.t0) / LN_H;
  L.px = w / Math.min(all, L.hours || all);
  const width = Math.max(w, all * L.px), height = LN_AX + Math.max(rows, 4) * LN_ROW + 8;
  can.textContent = '';
  lnPlace(can, 0, null, width, height);
  // The ticks: days, and hours when they fit.
  const axis = lnEl('div', 'ln-axis');
  const day = new Date(L.t0); day.setHours(0, 0, 0, 0);
  const step = L.px * 3 >= 60 ? 3 : L.px * 12 >= 60 ? 12 : 24;
  const every = L.px * 24 >= 70 ? 1 : L.px * 24 * 2 >= 70 ? 2 : 7;
  let n = 0;
  for (let t = day.getTime(); t < L.t1; t += step * LN_H) {
    const d = new Date(t), mid = d.getHours() === 0;
    if (mid) n++;
    if (t < L.t0) continue;
    // A date under the Now label is left out, so the two never overlap.
    if ((mid ? (n % every === 0) : true) && Math.abs(X(t) - X(now)) > 70) axis.appendChild(lnPlace(lnEl('span', 'ln-tick' + (mid ? ' ln-day' : ''), mid ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleTimeString([], { hour: 'numeric' })), X(t), null, null, null));
    if (mid || step < 24) can.appendChild(lnPlace(lnEl('div', 'ln-grid' + (mid ? ' ln-gday' : '')), X(t), LN_AX, null, height - LN_AX));
  }
  axis.appendChild(lnPlace(lnEl('span', 'ln-nowt', 'Now'), X(now), null, null, null));
  can.appendChild(axis);
  for (let i = 1; i < Math.max(rows, 4); i += 2) can.appendChild(lnPlace(lnEl('div', 'ln-zebra'), 0, LN_AX + i * LN_ROW, null, LN_ROW));
  can.appendChild(lnPlace(lnEl('div', 'ln-nowl'), X(now), LN_AX, null, height - LN_AX));
  // The bars, each a button that opens its card.
  const byRow = new Map();
  for (const x of items) { const l = byRow.get(x.row) || []; l.push(x); byRow.set(x.row, l); }
  for (const x of items) {
    const left = X(x.start), right = X(x.end === null ? now : x.end), bw = Math.max(right - left, 6);
    const nextStart = Math.min(...(byRow.get(x.row) || []).filter((y) => y.start > x.start).map((y) => y.start), Infinity);
    const room = Math.min(X(nextStart) - left - 10, bw + 220, width - left - 4);
    const b = lnPlace(lnEl('button', 'ln-bar' + (x.id === L.sel ? ' ln-on' : '')), left, LN_AX + x.row * LN_ROW + 2, Math.max(bw, Math.min(room, 160)), LN_ROW - 4);
    b.type = 'button'; b.dataset.lnbar = key + '|' + x.id;
    const nowSaid = x.endAs ? (s.ends[x.endAs] || [])[1] : (s.states[x.now] || [])[0];
    b.setAttribute('aria-label', (x.tag ? x.tag + ': ' : '') + x.title + (nowSaid ? '. ' + nowSaid : ''));
    const lab = lnPlace(lnEl('span', 'ln-lab'), 0, null, Math.max(room, 0), null);
    if (x.tag) lab.appendChild(lnEl('b', '', x.tag));
    // Its state now, before its name, so it shows at every zoom (the label stays at the screen's left).
    const pill = lnNowPill(s, x);
    if (pill) { const pe = lnEl('span', pill.cls, pill.text); if (pill.colour) pe.style.background = pill.colour; lab.appendChild(pe); }
    lab.appendChild(document.createTextNode(x.title));
    b.appendChild(lab);
    x.lab = lab; x.left = left; x.room = room;
    const track = lnPlace(lnEl('span', 'ln-track'), 0, null, bw, null);
    x.segs.forEach((g, i) => {
      const sw = Math.max(X(g.e) - X(g.s), 2);
      const st = s.states[g.st] || [g.st, ''];
      const cls = 'ln-s ' + st[1] + (s.cells ? ' ln-cell' : (i === 0 ? ' ln-first' : '') + (i === x.segs.length - 1 && x.end === null ? ' ln-last' : ''));
      const e = lnPlace(lnEl('span', cls), X(g.s) - left + (s.cells ? 1 : 0), null, Math.max(sw - (s.cells ? 2 : 0), 2), null);
      e.title = g.tip || st[0] + ' from ' + new Date(g.s).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      if (g.text !== undefined) { if (sw > 26) e.textContent = g.text; } else if (sw > 120) e.textContent = st[0];
      track.appendChild(e);
    });
    if (x.end !== null && s.ends[x.endAs]) track.appendChild(lnPlace(lnEl('span', 'ln-end' + (s.ends[x.endAs][2] ? ' ln-no' : ''), s.ends[x.endAs][0]), bw - 8, null, null, null));
    else if (x.end === null && !s.cells) {
      // The arrow of a bar that goes on has the colour of its state now.
      const go = lnPlace(lnEl('span', 'ln-go'), bw + 2, null, null, null);
      if (pill && pill.colour) go.style.borderLeftColor = pill.colour;
      track.appendChild(go);
    }
    b.appendChild(track);
    can.appendChild(b);
  }
  view.classList.toggle('ln-dim', !!L.sel);
  // A zoom wider than all the time on the line shows all of it: All is the one pressed.
  const shown = L.hours && L.hours < all ? String(L.hours) : 'all';
  for (const p of document.querySelectorAll('[data-lnh]')) if (p.dataset.lnh.split('|')[0] === key) p.setAttribute('aria-pressed', String(p.dataset.lnh === key + '|' + shown));
  // Back to the same time at the middle, or the newest at the right.
  view.scrollLeft = L.mid === null || !L.hours ? (L.hours ? width : 0) : X(L.mid) - w / 2;
  lnMini(key);
  lnStick(key);
}
/** Each bar's name stays at the left of the screen while its bar goes on there, and shows only where it fits. */
function lnStick(key) {
  const L = LN[key], view = $('ln-view-' + key);
  if (!L || !view) return;
  const left = view.scrollLeft + 6;
  for (const x of L.last.items) {
    if (!x.lab) continue;
    const shift = Math.max(0, Math.min(left - x.left, x.room - 160));
    const fits = x.room - shift;
    x.lab.style.left = shift + 'px';
    x.lab.style.width = Math.max(fits, 0) + 'px';
    x.lab.hidden = fits < 56;
  }
}
/** The strip of all the time over the line: every bar, and the part on screen. */
function lnMini(key) {
  const L = LN[key], c = $('ln-mini-' + key), view = $('ln-view-' + key);
  if (!L || !c || !view) return;
  const w = c.clientWidth || 600, h = c.clientHeight || 50, dpr = window.devicePixelRatio || 1;
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  if (!g) return;
  g.scale(dpr, dpr);
  const css = getComputedStyle($('ln-box-' + key));
  const MX = (t) => (t - L.t0) / (L.t1 - L.t0) * w;
  const rh = Math.max(1, Math.min(3, (h - 6) / Math.max(L.last.rows, 1)));
  for (const x of L.last.items) for (const s of x.segs) {
    const col = css.getPropertyValue('--' + (L.spec.states[s.st] || [0, ''])[1]).trim();
    if (!col) continue;
    g.fillStyle = col;
    g.fillRect(MX(s.s), 3 + x.row * rh, Math.max(MX(s.e) - MX(s.s), 1), Math.max(rh - .5, 1));
  }
  const a = L.t0 + view.scrollLeft / L.px * LN_H, b = a + view.clientWidth / L.px * LN_H;
  g.strokeStyle = css.getPropertyValue('--primary').trim() || '#5A43D4'; g.lineWidth = 2;
  g.fillStyle = 'rgba(90, 67, 212, .1)';
  g.beginPath(); g.roundRect(MX(a) + 1, 1, Math.max(MX(b) - MX(a) - 2, 6), h - 2, 7); g.fill(); g.stroke();
  const ax = $('ln-miniax-' + key);
  if (ax) {
    ax.textContent = '';
    const d = new Date(L.t0); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
    for (let t = d.getTime(); t < L.t1; t += 7 * 24 * LN_H) ax.appendChild(lnPlace(lnEl('span', '', new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })), MX(t), null, null, null));
  }
  $('ln-zlab-' + key).textContent = lnSpanSaid(view.clientWidth / L.px);
}
/** Zoom about the screen's middle; from All, the newest time comes to the right. */
function lnZoom(key, hours) {
  const L = LN[key], view = $('ln-view-' + key);
  if (!L || !view) return;
  L.mid = L.hours ? L.t0 + (view.scrollLeft + view.clientWidth / 2) / L.px * LN_H : null;
  const all = (L.t1 - L.t0) / LN_H;
  L.hours = hours === null || hours >= all ? null : Math.max(6, hours);
  lnDraw(key);
}
// ---- the card over the timeline ----
/** The page whose card the window holds. */
let lnDlgKey = '';
/** The window: made once; a tap outside the card, or Escape, closes it. */
function lnDialog() {
  let d = $('ln-dlg');
  if (d) return d;
  d = document.createElement('dialog'); d.id = 'ln-dlg';
  d.setAttribute('aria-label', 'The card');
  d.innerHTML = '<div class="ln-dlgin"><div class="ln-dlgtop"><button type="button" data-lnclose aria-label="Close the card">×</button></div><div id="ln-dlgcard"></div></div>';
  document.body.appendChild(d);
  d.addEventListener('click', (e) => { if (e.target === d || (e.target.closest && e.target.closest('[data-lnclose]'))) d.close(); });
  d.addEventListener('close', () => {
    const L = LN[lnDlgKey];
    $('ln-dlgcard').textContent = '';
    if (!L) return;
    L.sel = '';
    if (L.spec.closed) L.spec.closed(); else lnDraw(lnDlgKey);
  });
  return d;
}
/** Opens a bar's card over the timeline. */
function lnOpen(key, id) {
  const L = LN[key];
  if (!L) return;
  const got = L.spec.open(id);
  if (!got) return;
  L.sel = id; lnDlgKey = key;
  const d = lnDialog(), box = $('ln-dlgcard');
  box.textContent = '';
  if (typeof got === 'string') box.innerHTML = got; else box.appendChild(got);
  if (typeof annotate === 'function') annotate(box);
  for (const b of document.querySelectorAll('[data-lnbar]')) b.classList.toggle('ln-on', b.dataset.lnbar === key + '|' + id);
  const view = $('ln-view-' + key); if (view) view.classList.add('ln-dim');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
/**
 * The page was drawn again while a card is open: the card is made again in the window, with the words the admin
 * typed in it, the place of the cursor, and each part they opened or scrolled (pageHold.ts keepOf).
 */
function lnCardAgain(key) {
  const d = $('ln-dlg'), L = LN[key];
  if (!d || !d.open || lnDlgKey !== key || !L || !L.sel || !L.spec.again) return;
  const box = $('ln-dlgcard');
  const typed = new Map([...box.querySelectorAll('textarea[id]')].map((t) => [t.id, t.value]));
  const focus = document.activeElement && box.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
  const sel = focus && typeof focus.selectionStart === 'number' ? [focus.selectionStart, focus.selectionEnd] : null;
  const got = L.spec.again(L.sel);
  if (!got) return;
  const top = d.scrollTop, kept = keepOf(box);
  box.textContent = '';
  if (typeof got === 'string') box.innerHTML = got; else box.appendChild(got);
  if (typeof annotate === 'function') annotate(box);
  keepBack(box, kept);
  for (const t of box.querySelectorAll('textarea[id]')) if (typed.has(t.id) && !t.value) t.value = typed.get(t.id);
  if (focus) { const f = document.getElementById(focus.id); if (f) { f.focus({ preventScroll: true }); if (sel) try { f.setSelectionRange(sel[0], sel[1]); } catch {} } }
  d.scrollTop = top;
}
document.addEventListener('click', (e) => {
  const z = e.target.closest && e.target.closest('[data-lnview], [data-lnh], [data-lnzoom], [data-lnbar], [data-lnmini]');
  if (!z) return;
  const [key, what] = String(z.dataset.lnview || z.dataset.lnh || z.dataset.lnzoom || z.dataset.lnbar || z.dataset.lnmini).split('|');
  const L = LN[key];
  if (!L) return;
  // The page's list or the timeline: the page is drawn again in the other way.
  if (z.dataset.lnview) {
    L.mode = what === 'list' ? 'list' : 'line';
    try { localStorage.setItem('lq-line-' + key, L.mode); } catch {}
    L.spec.redraw();
    return;
  }
  if (z.dataset.lnbar) { lnOpen(key, z.dataset.lnbar.slice(key.length + 1)); return; }
  const view = $('ln-view-' + key);
  if (!view) return;
  // The strip over the line: a tap goes to that time.
  if (z.dataset.lnmini) { const r = z.getBoundingClientRect(), t = L.t0 + (e.clientX - r.left) / r.width * (L.t1 - L.t0); view.scrollLeft = (t - L.t0) / LN_H * L.px - view.clientWidth / 2; return; }
  if (z.dataset.lnh) { lnZoom(key, what === 'all' ? null : Number(what)); return; }
  if (what === 'newest') { view.scrollLeft = view.scrollWidth; return; }
  const span = L.hours || (L.t1 - L.t0) / LN_H;
  lnZoom(key, what === 'in' ? span / 1.6 : span * 1.6);
});
document.addEventListener('scroll', (e) => {
  const key = e.target && e.target.dataset ? e.target.dataset.lnscroll : null;
  const L = key && LN[key];
  if (!L) return;
  L.mid = L.t0 + (e.target.scrollLeft + e.target.clientWidth / 2) / L.px * LN_H;
  lnMini(key); lnStick(key);
}, true);
window.addEventListener('resize', () => { for (const key of Object.keys(LN)) if ($('ln-box-' + key)) lnDraw(key); });
`;
