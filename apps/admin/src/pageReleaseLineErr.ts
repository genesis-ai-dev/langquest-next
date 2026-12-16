/**
 * The failure bars behind the line of merges (pageReleaseLineDraw.ts draws
 * them). A pointer over a bar shows, in the page's chart box (pageHover.ts),
 * which kinds of failure it holds and how many of each. A tap on a bar opens
 * the page's detail panel (pageStart.ts) with each kind, and the records
 * behind each kind as the charts' detail panel reads them
 * (/ops/api/<part>/detail).
 *
 * A change still shows nothing on hover: only a bar has a box. Plain
 * JavaScript inside page.ts's script, after pageHover.ts, pageStart.ts and
 * pageReleaseLineDraw.ts, whose helpers it uses.
 */

/** Inside page.ts's style element. */
export const RLERR_CSS = String.raw`
#rl-can .rl-ehit { fill: transparent; cursor: pointer; }
#rl-can .rl-ehit.hov { fill: var(--red); fill-opacity: .16; }
#hv .rl-etip .r span { max-width: 340px; }
#hv .rl-etip .w + .r, #hv .rl-etip .r + .w { margin-top: 2px; }
#detail .rl-ekd { border-top: 1px solid var(--line); padding: 8px 0; }
#detail .rl-ekd summary { display: flex; gap: 12px; justify-content: space-between; align-items: baseline; min-height: 32px; }
#detail .rl-ekd summary small { color: var(--muted); }
#detail .rl-ekd summary b { font-variant-numeric: tabular-nums; }
@media (pointer: coarse) { #detail .rl-ekd summary { min-height: 48px; } }
`;

/** Uses the page's helpers ($, esc, num, api, table, skel, annotate), pageHover.ts's box, pageStart.ts's panel and the line's state (RLD, RLK, rlErrSel). */
export const RLERR_SCRIPT = String.raw`
/** The kinds a bar holds, from its start a over w hours. */
const rlErrOf = (a, w) => rlErrKindsIn(RLK, rlErrSel, Date.parse(RLD.from), a, a + w * RL_H);
/** A count as the bar adds it: a day before diag.hourly's 14 days is spread over its hours, so a bar can hold part of one. */
const rlEn = (v) => (v > 0 && v < 1 ? '<1' : num(Math.round(v)));
/** "Sat 6 Dec, 2 PM to 3 PM", in the person's own time, as the line's days and hours are. */
function rlSpan(a, w) {
  const b = a + w * RL_H;
  return RL_DAY.format(new Date(a)) + ', ' + RL_HOUR.format(new Date(a)) + ' to ' + (new Date(b).getDate() !== new Date(a).getDate() && new Date(b).getHours() ? RL_DAY.format(new Date(b)) + ', ' : '') + RL_HOUR.format(new Date(b));
}

// ---- the box over a bar ------------------------------------------------------------------------------
/** Its time, its count, and its kinds most first, under their group's name: at most 8, then how many more. */
function rlErrTipHtml(a, w) {
  const ks = rlErrOf(a, w), top = ks.slice(0, 8), total = ks.reduce((p, k) => p + k.v, 0);
  const groups = [...new Set(top.map((k) => k.group))];
  let h = '<div class="rl-etip"><div class="w">' + esc(rlSpan(a, w)) + '</div><div class="r"><span><b>Failures</b></span><b>' + esc(rlEn(total)) + '</b></div>';
  for (const g of groups) {
    const in_ = top.filter((k) => k.group === g);
    if (!(in_.length === 1 && in_[0].label === g)) h += '<div class="w">' + esc(g) + '</div>';
    for (const k of in_) h += '<div class="r"><span>' + esc(k.label) + '</span><b>' + esc(rlEn(k.v)) + '</b></div>';
  }
  if (ks.length > top.length) h += '<div class="w">' + (ks.length - top.length) + ' more kind' + (ks.length - top.length === 1 ? '' : 's') + '</div>';
  return h + '<div class="w">Tap for the records</div></div>';
}
function rlErrTip(el, e) {
  if (!RLD || (hvNow && hvNow.node === el)) return;
  hvClear();
  el.classList.add('hov');
  const r = el.getBoundingClientRect();
  hvKeep({ node: el, i: -1 });
  hvPut(rlErrTipHtml(+el.dataset.rlEb, +el.dataset.rlEw), e.clientX, Math.max(r.top, $('rl-view').getBoundingClientRect().top), r.bottom);
}
hvOn('#rl-can [data-rl-eb]', rlErrTip);

// ---- the panel a tap opens -----------------------------------------------------------------------------
/** The bar the panel shows: its time, and each kind with the records read so far. */
let rlEd = null;
function rlErrOpen(a, w) {
  if (!RLD) return;
  hvHide();
  const ks = rlErrOf(a, w);
  shown = null;
  rlEd = { a, w, from: new Date(a).toISOString(), to: new Date(a + w * RL_H).toISOString(), ks: ks.map((k) => ({ k, ask: rlErrAsk(k.id), page: 0, rows: [], more: false, note: null, source: null, read: false })) };
  const d = rlEd, total = ks.reduce((p, k) => p + k.v, 0);
  $('detail').innerHTML = '<div class="head"><h2 id="detail-title">Failures · ' + esc(rlSpan(a, w)) + '</h2>' +
    '<button type="button" id="detail-close" aria-label="Close the details">Close</button></div>' +
    '<p class="muted">Releases · ' + esc(rlEn(total)) + ' failures in ' + (w === 1 ? 'this hour' : 'these ' + w + ' hours') + '</p>' +
    '<h3>In ' + (w === 1 ? 'this hour' : 'these ' + w + ' hours') + '</h3>' +
    '<div class="keyed">' + table([{ h: 'Which', v: (x) => esc(x.k.label) }, { h: 'Kind', v: (x) => esc(x.k.group) }, { h: 'Number', n: true, v: (x) => esc(rlEn(x.k.v)) }], d.ks) + '</div>' +
    (d.ks.length ? '<h3>Records behind it</h3>' + d.ks.map((x, i) => '<details class="rl-ekd" data-rl-ek="' + i + '"' + (i === 0 ? ' open' : '') + '><summary><span>' + esc(x.k.label) +
      (x.k.label !== x.k.group ? ' <small>' + esc(x.k.group) + '</small>' : '') + '</span><b>' + esc(rlEn(x.k.v)) + '</b></summary><div id="rl-ekr-' + i + '">' + skel('lines') + '</div></details>').join('') : '');
  $('detail-close').addEventListener('click', closeDetail);
  for (const el of $('detail').querySelectorAll('[data-rl-ek]')) el.addEventListener('toggle', () => { if (el.open) rlErrRows(d, +el.dataset.rlEk); });
  $('detail').hidden = false;
  $('detail-close').focus();
  if (d.ks.length) rlErrRows(d, 0);
}
/** One kind's records: the first 50 when its row opens, 50 more on Show 50 more. */
async function rlErrRows(d, i, more) {
  const x = d.ks[i];
  if (!x || (x.read && !more)) return;
  x.read = true;
  if (!x.ask) { rlErrRowsDraw(d, i, 'This kind has no records to show.'); return; }
  const q = '?metric=' + encodeURIComponent(x.ask.metric) + '&key=' + encodeURIComponent(x.ask.key) + '&from=' + encodeURIComponent(d.from) + '&to=' + encodeURIComponent(d.to) + '&page=' + x.page;
  try {
    const got = await api('/ops/api/' + encodeURIComponent(x.ask.part) + '/detail' + q);
    x.rows = x.rows.concat(got.rows || []); x.more = !!got.more; x.note = got.note || null; x.source = got.source || null;
    rlErrRowsDraw(d, i);
  } catch (err) {
    x.read = false;
    rlErrRowsDraw(d, i, 'Could not read: ' + err.message);
  }
}
function rlErrRowsDraw(d, i, bad) {
  const box = $('rl-ekr-' + i), x = d.ks[i];
  if (rlEd !== d || !box) return;
  if (bad) { box.innerHTML = '<p class="bad">' + esc(bad) + '</p>'; return; }
  box.innerHTML = (x.note ? '<p class="notice">' + esc(x.note) + '</p>' : '') +
    (x.rows.length ? table([{ h: 'When', v: (c) => c[0] }, { h: 'Who', v: (c) => c[1] }, { h: 'What', v: (c) => c[2] }], x.rows.map(rowCells)) : x.source === 'totals' ? '' : '<p class="muted">No records in this bar.</p>') +
    '<p class="tools">' + (x.more ? '<button type="button" data-rl-emore="' + i + '">Show 50 more</button>' : '') +
    (x.rows.length ? '<button type="button" data-rl-ecopy="' + i + '">Copy as JSON</button>' : '') + '</p>';
  annotate(box);
}
$('detail').addEventListener('click', async (e) => {
  const d = rlEd, b = e.target.closest && e.target.closest('[data-rl-emore], [data-rl-ecopy]');
  if (!d || !b || !$('detail').contains(b) || !$('rl-ekr-0')) return;
  if (b.dataset.rlEmore) { const x = d.ks[+b.dataset.rlEmore]; x.page += 1; b.disabled = true; rlErrRows(d, +b.dataset.rlEmore, true); return; }
  const x = d.ks[+b.dataset.rlEcopy];
  try { await navigator.clipboard.writeText(JSON.stringify({ ...x.ask, from: d.from, to: d.to, rows: x.rows }, null, 2)); b.textContent = 'Copied'; }
  catch { b.textContent = 'Could not copy'; }
});
`;
