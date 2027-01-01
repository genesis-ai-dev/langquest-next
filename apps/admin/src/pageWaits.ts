/**
 * The Overview's first box: every thing on the dashboard that waits for a person, each one time, with its answer beside
 * the list (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md). A row is a question
 * (pageQuestions.ts yqNow: an issue, a research item, a suggestion about a video, a pull request) or a line that only a
 * person can end, as a key to renew (alertKinds.ts person). The filters say what kind of answer it takes. A tap shows
 * the thing at the right: a question with its picture, its choices and the box for Claude; a line with its whole card.
 * On a phone the thing takes the place of the list, and "All that waits" goes back. With every row open, the list
 * scrolls in its own box beside the thing (pageMore.ts).
 * Plain JavaScript run inside page.ts's script; everything shown is escaped.
 */

/** The look, inside page.ts's style element. */
export const WAITS_CSS = String.raw`
.sblock.waits { padding: 0; overflow: hidden; display: grid; grid-template-columns: minmax(300px, 430px) minmax(0, 1fr); }
.waits > .failed, .waits > .wnone { grid-column: 1 / -1; margin: 14px 20px; }
.wlist { border-inline-end: 1px solid var(--line); padding-top: 16px; min-width: 0; } .wlist .sh { padding: 0 20px; margin-bottom: 8px; }
.wlist > [role="status"] { padding: 4px 20px 20px; }
.wfilter { display: flex; flex-wrap: wrap; gap: 7px; padding: 2px 20px 14px; }
.fchip { display: inline-flex; align-items: center; gap: 7px; min-height: 34px; padding: 0 12px; border: 1px solid var(--line); border-radius: 18px; background: var(--card); color: var(--ink); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
.fchip small { font-weight: 500; opacity: .75; color: inherit; font-size: 13px; } .fchip[aria-pressed="true"] { background: var(--ink); color: var(--card); border-color: var(--ink); } .fchip.who::before { width: 9px; height: 9px; }
.wrow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; width: 100%; min-height: 60px; padding: 10px 20px; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: none; color: var(--ink); font: inherit; text-align: start; cursor: pointer; }
.wrow b { grid-column: 1 / -1; font-size: 14.5px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; white-space: normal; } .wrow small { font-size: 12.5px; color: var(--muted); font-weight: 400; }
.wrow:hover { background: var(--soft); } .wrow[aria-current] { background: color-mix(in srgb, var(--primary) 9%, var(--card)); box-shadow: inset 4px 0 var(--primary); } .wrow.sent b { color: var(--muted); font-weight: 500; }
.wrow.more { display: flex; align-items: center; color: var(--primary); font-weight: 600; font-size: 14px; }
.wrow .narrow { display: none; }
/* Every row open: the list is as tall as the thing beside it, at least the height of an opened list, and scrolls inside. */
@media (min-width: 761px) { .wlist:has(> .wrows.lbox) { display: flex; flex-direction: column; } .wrows.lbox { flex: 1 1 0; min-height: min(560px, 65vh); max-height: none; } }
.wrows.lbox { border-top: 1px solid var(--line); } .wrows.lbox > .wrow:first-child { border-top: 0; }
.wpane { padding: 20px 26px 22px; min-width: 0; } .wpane .yqcard { padding: 0; border: 0; background: none; border-radius: 0; }
.wpane .yqcard h3 { font-size: 22px; line-height: 1.25; } .wpane .yqtop { display: flex; flex-direction: column-reverse; gap: 2px; } .wpane .yqtop small { font-size: 14px; } .wpane .yqcard h3 a { text-decoration: none; min-height: 0; } .wpane .yqcard h3 a:hover { text-decoration: underline; } .wpane .yqask { font-size: 17px; }
.wpane .yqgo button { font-size: 15px; min-height: 56px; }
.wback { display: none; } .wopen { display: inline-flex; align-items: center; min-height: 44px; color: var(--primary); font-weight: 600; text-decoration: none; }
.wlater > summary { cursor: pointer; min-height: 56px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 0 20px; font-weight: 600; } .wlater > summary small { color: var(--muted); font-weight: 400; font-size: 13px; }
.wlater { padding: 0 !important; } .wlater .yqlist { padding: 6px 20px 20px; max-width: 860px; }
@media (max-width: 1000px) { .sblock.waits { grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); } }
@media (max-width: 760px) {
  .sblock.waits { grid-template-columns: minmax(0, 1fr); } .wlist { border: 0; } .wlist .sh, .wfilter, .wrow { padding-inline: 16px; } .wfilter { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } .wfilter .fchip { flex: none; min-height: 44px; }
  .wrow .wide { display: none; } .wrow .narrow { display: inline; } .waits:not(.picked) .wrow[aria-current] { background: none; box-shadow: none; } .waits:not(.picked) .wrow.over { display: none; }
  .waits:not(.picked) .wpane, .waits.picked .wlist { display: none; } .wpane { padding: 8px 16px 18px; }
  .wback { display: inline-flex; align-items: center; min-height: 48px; padding: 0; border: 0; background: none; color: var(--primary); font: inherit; font-weight: 600; cursor: pointer; }
}
`;

/** Pure: apps/admin/test/waits.test.ts runs these with new Function. */
export const WAITS_LOGIC = String.raw`
/** The kinds of answer, in the order of the filters: the filter's word, and what a row says. */
const WAIT_KINDS = [['choose', 'Choose', 'Choose one'], ['yesno', 'Yes or no', 'Yes or no'], ['write', 'Write', 'Write an answer'], ['renew', 'Renew', 'Renew it'], ['do', 'Other', 'Do it on its page']];
const answerSaid = (kind) => (WAIT_KINDS.find((k) => k[0] === kind) || ['', '', ''])[2];
/** What kind of answer a question takes. */
const questionKind = (q) => (q.ways ? 'choose' : q.yes && q.no ? 'yesno' : 'write');
/** A line that only a person can end: a key or a sign-in to renew, else a thing to do on its page. */
const lineKind = (key) => (/expir|renew|reconnect/.test(key || '') ? 'renew' : 'do');
/**
 * Every thing that waits, each one time: the questions, then the lines that ask for a person and that no question has.
 * questions: pageQuestions.ts rows. lines: { a, group, id, title, issues }.
 */
function waitRows(questions, lines) {
  const have = new Set(questions.flatMap((q) => [q.issue].concat(q.also || [])).filter(Boolean));
  return questions.map((q) => ({ id: q.id, kind: questionKind(q), title: q.title, issue: q.issue || '', at: q.at || '', q }))
    .concat(lines.filter((l) => !(l.issues || []).some((i) => have.has(i))).map((l) => ({ id: l.id, kind: lineKind(l.a.key), title: l.title, issue: (l.issues || [])[0] || '', at: l.a.since || '', line: l })));
}
/** The filters with a count: All, then each kind that has a row. */
function waitFilters(rows) {
  return [['all', 'All', rows.length]].concat(WAIT_KINDS.map(([k, word]) => [k, word, rows.filter((r) => r.kind === k).length]).filter((f) => f[2]));
}
/** The Overview's sentence: how many things wait, and the urgent problems with who repairs them. urgent: a who for each. */
function overviewSaid(waits, urgent, loading) {
  // Before every part answered, a number would be too low.
  if (loading) return { tone: 'wait', text: 'Checking…' };
  const n = urgent.length, claude = n > 0 && urgent.every((w) => w === 'claude' || w === 'check');
  const out = [waits ? waits + (waits === 1 ? ' thing waits for you.' : ' things wait for you.') : 'Nothing waits for you.',
    !n ? '' : claude ? 'Claude repairs ' + n + (n === 1 ? ' urgent problem.' : ' urgent problems.') : n + (n === 1 ? ' problem is urgent.' : ' problems are urgent.')].filter(Boolean);
  return { tone: n && !claude ? 'need' : waits ? 'watch' : 'ok', text: out.join(' ') };
}
/**
 * Who acts next on a line of the dashboard: what the one rule says about its issue (rule: whoOf), else what the line's
 * own state says. A line with no issue yet is Claude's: the watch looks at each new line.
 */
function lineWho(f, rule) {
  if (!f || f.state === 'person') return { who: 'you', how: '' };
  if (f.state === 'merged' || f.state === 'closing') return { who: 'check', how: 'A check shows if it is gone' };
  if (rule && rule.who && rule.who !== 'done') return rule;
  if (f.state === 'open' || f.state === 'part') return { who: 'check', how: 'Merges when its checks pass' };
  if (f.state === 'noise') return { who: 'later', how: 'Not a problem to repair' };
  return { who: 'claude', how: f.issues && f.issues.length ? 'Looks at it again' : 'Looks at it at the next run' };
}
`;

/** Drawing; uses the page's helpers. */
export const WAITS_SCRIPT = String.raw`
/** The first rows; a phone shows fewer, so that they fill its first screen. */
const WAIT_ROWS = 7, WAIT_PHONE = 5;
/** The filter, the row in view, whether a person picked it (a phone then shows it alone), whether every row shows, and whether the list must scroll to the row in view. */
let wtKind = 'all', wtAt = '', wtPicked = false, wtAll = false, wtFind = false;
/** A line's address: its section and its card. */
const waitId = (group, a) => 'line:' + group + '/' + lineCardId(a);
/** The lines that only a person can end, on every page: not those that only count what a page's own list holds. */
function waitLines() {
  return SECTIONS.filter((g) => g.parts.length).flatMap((g) => pageActs(g).lines.filter((l) => l.f && l.f.state === 'person' && l.a.key !== 'unreadable')
    .map((l) => ({ a: l.a, group: g.id, id: waitId(g.id, l.a), title: lineWords(l.a.text).title.replace(/\.$/, ''), issues: l.f.issues })));
}
/** Everything that waits now, without what this visit answered. loading: a part has not answered yet. */
function waitsNow() {
  const got = yqNow();
  return { rows: waitRows(got.loading ? [] : yqOpen(), waitLines()), loading: got.loading, got };
}
/** The menu's number. A list that cannot be read must not stop the menu. */
function waitsCount() { try { const w = waitsNow(); return w.loading ? 0 : w.rows.length; } catch { return 0; } }

/** The thing in view: a question's card, or a line's whole card. */
function waitPane(r) {
  if (!r) return '';
  const back = '<button type="button" class="wback" data-wtback>‹ All that waits</button>';
  if (r.q) return back + yqCard(r.q) + '<a class="wopen" href="' + esc(r.q.href) + '" data-yqopen="' + esc(r.q.id) + '">Open the full issue</a>';
  return back + '<div class="icards lcards">' + lineCard(r.line.a, r.line.group, { whole: true }) + '</div><a class="wopen" href="' + esc(cardHref(r.line.group, lineCardId(r.line.a))) + '">Open ' + esc(titleOf(r.line.group)) + '</a>';
}
function drawWaits() {
  const el = $('ov-waits');
  if (!el || $('start').hidden) return;
  const now = waitsNow(), got = now.got;
  if (now.loading) { redraw(el, '<div class="wlist"><div class="sh"><h2>Waits for you</h2></div>' + skel('lines') + '</div><div class="wpane">' + skel('cards') + '</div>'); return; }
  // Claude gave a question back since the answer went: it is a new question.
  for (const [id, a] of YQ_SENT) if (a.state === 'sent' && Date.now() - a.at > 120000 && got.rows.some((r) => r.id === id)) YQ_SENT.delete(id);
  // An answered question stays where it was until the next visit, so that Undo is where the tap was.
  const kept = got.rows.map((r) => (yqAnswered(r.id) ? YQ_SENT.get(r.id).row : r)), have = new Set(kept.map((r) => r.id));
  for (const [id, a] of YQ_SENT) if (!have.has(id) && a.state !== 'failed') kept.push(a.row);
  yqShown = new Map(kept.map((r) => [r.id, r]));
  const all = waitRows(kept, waitLines()), filters = waitFilters(now.rows);
  if (!filters.some((f) => f[0] === wtKind)) wtKind = 'all';
  let rows = all.filter((r) => wtKind === 'all' || r.kind === wtKind);
  const asked = wtAt && all.find((r) => r.id === wtAt);
  // A link to one question shows it, whatever the filter is.
  if (asked && !rows.includes(asked)) { wtKind = 'all'; rows = all; }
  const at = asked || rows[0] || null;
  const few = !wtAll && rows.length > WAIT_ROWS && rows.indexOf(at) < WAIT_ROWS ? rows.slice(0, WAIT_ROWS) : rows;
  el.classList.toggle('picked', wtPicked && Boolean(at));
  const row = (r, n) => {
    const sent = r.q && yqAnswered(r.id), waits = howLong(r.at).replace(/ \d+ (h|min)$/, '');
    return '<button type="button" class="wrow' + (sent ? ' sent' : '') + (few.length < rows.length && n >= WAIT_PHONE ? ' over' : '') + '" data-wt="' + esc(r.id) + '"' + (r === at ? ' aria-current="true"' : '') + '><b>' + esc(r.title) + '</b><small>' +
      esc([r.issue || (r.line ? titleOf(r.line.group) : ''), sent ? 'You answered' : answerSaid(r.kind)].filter(Boolean).join(' · ')) + '</small><small>' + esc(waits) + '</small></button>';
  };
  const html = got.unread.map((u) => failed('The dashboard could not read ' + u.name + ', so this list is not complete. ' + u.error, retryPart(u.part))).join('') +
    (!all.length ? '<p class="wnone sempty">Nothing waits for you.</p>'
      : '<div class="wlist"><div class="sh"><h2 id="ov-waits-h">Waits for you</h2><span class="cnt watch">' + num(now.rows.length) + '</span></div>' +
        '<div class="wfilter" role="group" aria-label="Kind of answer">' + filters.map(([k, word, n]) => '<button type="button" class="fchip" data-wtkind="' + k + '" aria-pressed="' + (wtKind === k) + '">' + esc(word) + ' <small>' + num(n) + '</small></button>').join('') + '</div>' +
        '<div class="wrows' + (few.length === rows.length && rows.length > WAIT_ROWS ? ' lbox' : '') + '">' + few.map(row).join('') + '</div>' + (few.length < rows.length ? '<button type="button" class="wrow more" data-wtall><span class="wide">' + num(rows.length - few.length) + ' more</span><span class="narrow">' + num(rows.length - WAIT_PHONE) + ' more</span></button>' : '') + '</div>' +
        '<div class="wpane" id="ov-pane">' + waitPane(at) + '</div>');
  if (redraw(el, html)) { wirePictures(); annotate(el); }
  // A row that a link or the way back chose may be far down the list's box: the box scrolls to it, the page does not.
  const list = el.querySelector('.wrows.lbox'), on = list && list.querySelector('[aria-current]');
  if (wtFind && on && on.getClientRects().length) { list.scrollTop += on.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3; wtFind = false; }
  drawLater(got);
}
/** The changes that merge without a person, each with the one button that keeps it. */
function drawLater(got) {
  const el = $('ov-later'), stopped = got.rows.filter((r) => YQ_STOPS.has(r.id)), n = got.later.length;
  el.hidden = !n && !stopped.length;
  if (el.hidden) return;
  if (redraw(el, '<summary>' + num(n) + (n === 1 ? ' change goes' : ' changes go') + ' live without you <small>Look at ' + (n === 1 ? 'it' : 'them') + ', or stop ' + (n === 1 ? 'it' : 'one') + '.</small></summary><div class="yqlist stops">' + stopped.map(yqCard).concat(got.later.map(yqLaterCard)).join('') + '</div>')) wirePictures();
}
/** The Overview opens or closes. Leaving it sends each answer that still waits for its 5 seconds, and forgets the ones that went. */
function waitsRoute(v) {
  const on = v.name === 'start';
  if (!on) { yqFlush(); YQ_STOPS.clear(); for (const [id, a] of YQ_SENT) if (a.state === 'sent' || a.state === 'failed') YQ_SENT.delete(id); }
  wtPicked = on && Boolean(v.at);
  if (v.at && v.at !== wtAt) wtFind = true;
  if (v.at || !on) wtAt = v.at || '';
  if (!on) wtAll = false;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('#ov-waits button');
  if (!b) return;
  const d = b.dataset;
  if (d.wt !== undefined) { wtAt = d.wt; wtPicked = true; }
  else if (d.wtkind) { wtKind = d.wtkind; wtAt = ''; wtPicked = false; wtAll = false; }
  else if (d.wtall !== undefined) { wtAll = true; if (!wtAt) { const c = document.querySelector('#ov-waits .wrow[aria-current]'); wtAt = c ? c.dataset.wt : ''; } }
  else if (d.wtback !== undefined) { wtPicked = false; wtFind = true; }
  else return;
  holdFree();
  drawWaits();
  // On a phone the thing is alone on the page: it starts at its top, and the way back finds the row again.
  if (matchMedia('(max-width: 760px)').matches && (d.wt !== undefined || d.wtback !== undefined)) $('ov-waits').scrollIntoView({ block: 'start' });
  const again = d.wt !== undefined ? '[data-wt="' + CSS.escape(d.wt) + '"]' : d.wtkind ? '[data-wtkind="' + d.wtkind + '"]' : '';
  if (again) { const t = $('ov-waits').querySelector(again); if (t) t.focus({ preventScroll: true }); }
});
`;
