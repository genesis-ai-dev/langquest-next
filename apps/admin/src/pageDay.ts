/**
 * Your list for today, at the top of the ops dashboard's Overview
 * (docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md): at
 * most DAY_MAX things that wait for a developer, what can hurt a translation
 * team first. Each row has one recommended answer, and one button sends every
 * answer that is ticked. An answer is the message the issue's own card sends:
 * "merge it" (pageIssues.ts mergeButton), the words of its What to do button
 * (pageFace.ts issueNext), or the research team's first choice
 * (pageResearch.ts choicesHtml). So the list needs no rule and no route of its
 * own, and the watch acts on each as on a tap on the card. After the answers
 * go, the list is done for the day; a button shows the next ones. Plain
 * JavaScript run inside page.ts's script; everything shown is escaped.
 */

/** The look, inside page.ts's style element; the rows are the Overview's own (pageOverview.ts). */
export const DAY_CSS = String.raw`
#start-day .alert { grid-template-columns: auto minmax(0, 1fr) auto; }
#start-day .alert > label { display: grid; place-items: center; min-width: 48px; min-height: 48px; margin: -8px 0 -8px -8px; cursor: pointer; }
#start-day .alert input { width: 20px; height: 20px; accent-color: var(--primary); }
#start-day .answer { margin: 4px 0 0; font-size: 13.5px; } #start-day .answer b { font-weight: 650; }
#start-day .gos { display: flex; align-items: center; gap: 4px 16px; }
@media (max-width: 900px) { #start-day .alert { grid-template-columns: auto minmax(0, 1fr); } #start-day .gos { grid-column: 2; flex-wrap: wrap; } }
.dayend { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 12px 14px; border-top: 1px solid var(--line); }
.dayend button { min-height: 48px; }
`;

/** The list's place, inside the Overview's markup. */
export const DAY_HTML = String.raw`<section class="sblock" id="ov-day" aria-labelledby="ov-day-h" hidden>
        <div class="sh"><h2 id="ov-day-h">Your list for today</h2><span class="cnt watch" id="ov-day-n" hidden></span><span class="sp"></span></div>
        <div id="start-day"></div>
      </section>`;

/** Pure: apps/admin/test/day.test.ts runs these with new Function. */
export const DAY_LOGIC = String.raw`
/** How many things the list of one day holds. */
const DAY_MAX = 10;
/** How serious a thing is, for the order: a research item's severity, else 2 for a fix that is ready. */
const DAY_RANK = { critical: 0, high: 1, ready: 2, ask: 3, medium: 4 };
/**
 * The recommended answer for a user issue that waits on a person, or null when only a person can say what to do.
 * way: pageIssues.ts issueWay; next: pageFace.ts issueNext, what the issue's card says; merge: whether the card has
 * the Merge button.
 */
function dayIssue(o) {
  const n = o.way.pr && o.way.pr.number, ask = o.next && o.next.ask;
  if (o.way.tab !== 'you' || !o.issue) return null;
  const row = { issue: o.issue, title: o.title, group: 'userissues', card: o.issue, pr: n || null, at: o.at || '' };
  // Why, from the card's own line without its last sentence ("Tap Fix the checks.").
  if (n && ask) return { ...row, rank: 'ask', label: ask.label, text: ask.text, why: String(o.next.todo || '').replace(/(^| )Tap [^.]*\.$/, '').trim() || 'Nothing shows yet that the fix works.' };
  if (n && o.merge) return { ...row, rank: 'ready', label: 'Merge pull request ' + n, text: 'merge it', why: o.change || '', merges: true };
  return null;
}
/**
 * The recommended answer for an item of the research team that waits on a person: its first choice, which is the
 * team's pick, else what its fix needs. Never for a low item: it waits on the Research page.
 */
function dayResearch(o) {
  const i = o.item, first = i.ask && i.ask.choices && i.ask.choices[0];
  if (o.way.tab !== 'you' || !i.issue || !['critical', 'high', 'medium'].includes(i.severity)) return null;
  const row = { issue: i.issue, title: i.title, group: 'research', card: 'research:' + i.tag, pr: null, at: i.firstAt || '', rank: i.severity };
  if (o.fix && o.fix.pr) return o.merge ? { ...row, pr: o.fix.pr, label: 'Merge pull request ' + o.fix.pr, text: 'merge it', why: o.change || '', merges: true } : null;
  return first && o.choice ? { ...row, label: first.label, text: o.choice, why: first.then || '' } : null;
}
/** The rows of the day, each issue once: the most serious first, then the one that waits longest. all: how many have an answer. */
function dayList(rows) {
  const seen = new Set(), all = [];
  const sorted = rows.filter(Boolean).sort((a, b) => (DAY_RANK[a.rank] ?? 5) - (DAY_RANK[b.rank] ?? 5) || String(a.at).localeCompare(String(b.at)));
  for (const r of sorted) if (!seen.has(r.issue)) { seen.add(r.issue); all.push(r); }
  return { rows: all.slice(0, DAY_MAX), all: all.length };
}
/** What the button asks before it sends: how many fixes go live, and how many other answers go to Claude. */
function dayAsks(rows) {
  const m = rows.filter((r) => r.merges).length, other = rows.length - m;
  return [m ? 'Merge ' + m + (m === 1 ? ' fix' : ' fixes') + '? GitHub merges ' + (m === 1 ? 'it when its checks' : 'each one when its checks') + ' pass, and it then goes live for every team.' : '',
    other ? (m ? 'Also send ' : 'Send ') + other + (other === 1 ? ' answer' : ' answers') + ' to Claude' + (m ? '.' : '?') : ''].filter(Boolean).join(' ');
}
`;

/** Draws the list and sends the answers; uses the page's helpers. */
export const DAY_SCRIPT = String.raw`
const DAY_KEY = 'lq-day-list';
const dayToday = () => new Date().toDateString();
/** The day the list was answered on this browser, so it stays done until tomorrow. */
let dayDone = (() => { try { return localStorage.getItem(DAY_KEY) || ''; } catch { return ''; } })();
let dayShown = [], daySending = false;
function setDayDone(day) { dayDone = day; try { localStorage.setItem(DAY_KEY, day); } catch { /* only this visit */ } }

/** Every thing that waits on a person and has a recommended answer, from what the page holds. */
function dayRows() {
  const rows = [], ud = userIssuesData();
  const sent = notesWithSends((ud && ud.notes) || {}, SENDS);
  for (const w of issueWays() || []) {
    const r = w.row, notes = sent[r.issue] || [], pr = w.way.pr, shown = fixFor(w.fix, pr);
    if (notes.some((n) => n.state === 'waiting' || n.state === 'working' || n.local)) continue;
    const merge = w.way.tab === 'you' && !(pr && pr.conflict) && !!mergeButton(r.issue, shown, notes);
    const proof = pr ? fixProof(shown) : null;
    const next = issueNext({ way: w.way, pr, fix: w.fix, notes, issue: r.issue, canMerge: merge, offer: offerOf(r.issue, notes), proven: pr ? !!(proof && proof.state === 'proven') : undefined });
    rows.push(dayIssue({ way: w.way, issue: r.issue, title: r.title || firstSaid(r.problem), at: r.firstAt, next, merge: merge && !!proof && proof.state === 'proven', change: firstSaid(shown && shown.card && shown.card.solution) }));
  }
  const rd = okData(results, 'research');
  for (const item of (rd && rd.items) || []) {
    const fix = item.issue && rd.fixes ? rd.fixes[item.issue] || null : null;
    // A message shows in the user issues' notes first: both lists count, so an answered item never comes back.
    const notes = item.issue ? ((rd.notes || {})[item.issue] || []).concat(sent[item.issue] || []) : [];
    if (notes.some((n) => n.state === 'waiting' || n.state === 'working' || n.local)) continue;
    const proof = fix && fix.pr ? fixProof(fix) : null;
    const choice = choicesHtml(item, notes) ? choiceText(item.ask.choices[0]).slice(0, 2000) : '';
    rows.push(dayResearch({ item, way: researchWay(item, fix, notes), fix, choice, merge: !!proof && proof.state === 'proven' && !!mergeButton(item.issue, fix, notes), change: firstSaid(fix && fix.card && fix.card.solution) }));
  }
  return dayList(rows);
}
function dayRow(r) {
  const href = cardHref(r.group, r.card), id = 'day-' + r.issue;
  return '<div class="alert watch"><label for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '" data-day-tick="' + esc(r.issue) + '" checked aria-label="' + esc('Send the recommended answer for ' + r.issue) + '"></label>' +
    '<div class="text"><b><a class="card" href="' + esc(href) + '">' + esc(r.issue + ' · ' + r.title) + '</a></b><p class="answer">Recommended: <b>' + esc(r.label) + '</b>' + (r.why ? '. ' + esc(r.why) : '') + '</p></div>' +
    '<div class="gos">' + (r.pr ? outLink(PR_URL + r.pr + '/files', 'See the change', 'go') : '') + rowOpenLink(href) + '</div></div>';
}
function drawDay() {
  // While the answers go, the rows stay as they were: the button says how far it is.
  if (daySending) return;
  const list = dayRows(), done = dayDone === dayToday(), el = $('start-day');
  dayShown = done ? [] : list.rows;
  $('ov-day').hidden = !list.all && !done;
  setCount('ov-day-n', dayShown.length);
  const rest = list.all - list.rows.length;
  redraw(el, done
    ? '<div class="dayend"><span>You answered the list for today.' + (list.all ? ' ' + esc(list.all + (list.all === 1 ? ' more thing waits' : ' more things wait')) + ' for tomorrow.' : '') + '</span>' + (list.all ? '<button type="button" data-day-more>Show the next ones now</button>' : '') + '</div>'
    : '<div class="alerts">' + list.rows.map(dayRow).join('') + '</div><div class="dayend"><button type="button" class="primary" data-day-accept>Accept the recommended answers</button><small class="muted">Remove the tick from an answer that you do not want. ' +
      (rest > 0 ? esc(rest + (rest === 1 ? ' more waits' : ' more wait')) + ' for the next days.' : '') + '</small></div>');
}
document.addEventListener('click', async (e) => {
  const at = (s) => e.target.closest && e.target.closest(s);
  if (at('[data-day-more]')) { setDayDone(''); drawDay(); return; }
  const b = at('[data-day-accept]');
  if (!b || b.disabled) return;
  const ticked = new Set([...document.querySelectorAll('[data-day-tick]')].filter((c) => c.checked).map((c) => c.dataset.dayTick));
  const rows = dayShown.filter((r) => ticked.has(r.issue));
  if (!rows.length) { say('No answer has a tick.', 'red'); return; }
  if (!confirm(dayAsks(rows))) return;
  daySending = true;
  b.disabled = true;
  b.setAttribute('aria-busy', 'true');
  const failed = [];
  for (const [n, r] of rows.entries()) {
    b.textContent = 'Sending ' + (n + 1) + ' of ' + rows.length + '…';
    const key = 'issue:' + r.issue, at0 = Date.now();
    try {
      await post({ kind: 'user-issue-note', issue: r.issue, text: r.text });
      SENDS.set(key, { key, text: r.text, at: at0, state: 'sent' });
    } catch (err) {
      failed.push(r.issue + ': ' + refusalOf({ kind: 'user-issue-note' }, err.message, null, '').why);
      if (err.message === 'Signed out') break;
    }
  }
  daySending = false;
  const went = rows.length - failed.length;
  if (went && !failed.length) setDayDone(dayToday());
  say((went ? went + (went === 1 ? ' answer' : ' answers') + ' sent. Claude acts on ' + (went === 1 ? 'it' : 'them') + ' at the next run of the watch.' : 'No answer was sent.') + (failed.length ? ' Not sent: ' + failed.join(' ') : ''), failed.length ? 'red' : 'good');
  redrawSends();
  drawDay();
  if (went) { liveSoon(); await reread(AFTER['user-issue-note']); }
});
`;
