/**
 * The list of the Issues page (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md): every issue of
 * the team in one table, with who found it, who acts next and how long it waits. The filters are the counts: who acts
 * next (the one rule's answer, server/issueWay.ts, in the words of wayWords.ts WHO) and who found it. The Timeline and
 * the Map of the same issues are the page's other views (pageHomes.ts). A row opens the issue at the side
 * (pageIssueList.ts ixPanel). Claude's work (pageNow.ts) counts with the same rows, so the two pages agree.
 */

export const IT_CSS = String.raw`
.ittop { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-start; margin: 0 0 16px; } .ittop input { width: 320px; max-width: 100%; min-height: 42px; }
.ittop .ixnew { margin: 0 0 0 auto; } .ittop .ixnew[open] { flex: 1 1 100%; margin: 0; } .ittop .ixnew > summary { min-height: 42px; }
.itrow { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 6px 12px; align-items: center; margin: 0 0 10px; } .itrow > span { color: var(--muted); font-size: 14px; } .itrow > div { display: flex; flex-wrap: wrap; gap: 7px; }
table.wt { width: 100%; border-collapse: collapse; font-size: 14.5px; margin-top: 6px; }
table.wt th { text-align: start; font-size: 12.5px; font-weight: 600; color: var(--muted); padding: 8px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
table.wt td { padding: 11px 10px; border-bottom: 1px solid var(--line); vertical-align: middle; } table.wt tr:last-child td { border-bottom: 0; }
table.wt td.nw { white-space: nowrap; } table.wt td small { display: block; font-size: 12.5px; color: var(--muted); }
table.wt tr[data-ixopen] { cursor: pointer; } table.wt tr[data-ixopen]:hover { background: var(--soft); } table.wt tr[aria-current="true"] { background: var(--soft); }
table.wt td a.t { color: var(--ink); font-weight: 600; text-decoration: none; overflow-wrap: anywhere; } table.wt td a.t:hover, table.wt td a.t:focus-visible { text-decoration: underline; } table.wt td.id a { color: var(--muted); text-decoration: none; }
.itmore { display: flex; flex-wrap: wrap; gap: 10px; } .itmore label { display: grid; gap: 3px; font-size: 12px; font-weight: 600; color: var(--muted); } .itmore select { min-height: 42px; width: auto; max-width: 240px; }
@media (max-width: 760px) {
  .itrow { grid-template-columns: minmax(0, 1fr); } .itrow > div { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin-inline: -14px; padding-inline: 14px; } .itrow .fchip { flex: none; min-height: 44px; } .ittop input { width: 100%; min-height: 48px; } .ittop .ixnew { margin: 0; } .ittop .ixnew > summary { min-height: 48px; }
  table.wt, table.wt tbody, table.wt tr { display: block; } table.wt thead { display: none; }
  table.wt tr { display: flex; flex-wrap: wrap; gap: 2px 14px; padding: 12px 0; border-bottom: 1px solid var(--line); align-items: baseline; } table.wt td { padding: 0; border: 0; } table.wt td.ti { flex: 1 1 100%; order: -1; } table.wt td .how { display: inline; padding: 0 0 0 6px; }
}
`;

/** Pure: apps/admin/test/issueTable.test.ts runs these with new Function. */
export const IT_LOGIC = String.raw`
/** Who found an issue, in the order of the filters. */
const FOUND_BY = [['research', 'Research'], ['users', 'Users'], ['videos', 'Videos'], ['agents', 'Test agents'], ['night', 'Night tests'], ['team', 'Our team']];
const foundName = (id) => (FOUND_BY.find((f) => f[0] === id) || ['', ''])[1];
/** Who found an issue, from the label or the first words that the job that filed it gives it. */
function foundBy(row) {
  const labels = row.labels || [], t = String(row.title || '');
  if (labels.includes('User issue') || /^User issue:/i.test(t)) return 'users';
  if (/^Research:/i.test(t)) return 'research';
  if (/^Tutorial feedback:/i.test(t)) return 'videos';
  if (/^Nightly:/i.test(t)) return 'night';
  if (labels.some((l) => /^Agents: /.test(l)) || labels.includes('Found by Claude')) return 'agents';
  return 'team';
}
/** The filters of who acts next; Open is there only for an issue whose rule could not be read. */
const WHO_FILTERS = ['you', 'claude', 'check', 'store', 'later', 'open', 'done'];
/**
 * Every issue with who acts next. ways: the one rule's answer for each issue; questions: what each issue that waits for
 * a person asks, by issue ({ kind: the kind of answer, at }), which says more than the rule.
 */
function issueTable(issues, ways, questions) {
  return (issues || []).map((r) => {
    const w = r.closed ? { who: 'done', how: /cancell?ed|duplicate/i.test(r.state || '') ? 'Closed with no fix' : 'Fixed' } : whoOf(ways[r.issue]), q = w.who === 'you' ? questions[r.issue] : null;
    return { issue: r.issue, title: plainTitle(r.title), found: foundBy(r), who: w.who || 'open', how: q ? answerSaid(q.kind) : w.how, at: (q && q.at) || (r.closed ? r.closedAt : r.createdAt) || '', row: r };
  });
}
/** How many rows each filter holds: open counts all that are not done. */
function whoCounts(rows) {
  const n = { all: rows.filter((r) => r.who !== 'done').length };
  for (const w of WHO_FILTERS) n[w] = rows.filter((r) => r.who === w).length;
  return n;
}
/**
 * The order: for a person, the order of the Overview (order: issue to place); else the priority, then the one that waits
 * longest. Done: the newest first.
 */
function issueOrder(rows, who, order) {
  const p = (r) => Number(r.row.priority) || 3, at = (r) => (r.issue in order ? order[r.issue] : 1e6);
  return rows.slice().sort((a, b) => who === 'done' ? String(b.at).localeCompare(String(a.at)) : (a.who === 'done') - (b.who === 'done') || at(a) - at(b) || p(a) - p(b) || String(a.at || '9').localeCompare(String(b.at || '9')));
}
/** The page's sentence. */
function issuesSaid(n) {
  return { tone: n.you ? 'watch' : 'ok', text: (n.all ? n.all + (n.all === 1 ? ' issue is open. ' : ' issues are open. ') : 'No issue is open.') + (!n.all ? '' : n.you ? n.you + (n.you === 1 ? ' waits for you.' : ' wait for you.') : 'None waits for you.') };
}
`;

export const IT_SCRIPT = String.raw`
/** The filters chosen: who acts next ('' until a tap: You when something waits, else all open; 'any' while the box finds in all), and who found it. */
let itWho = '', itFound = 'all', itKept = null;
/** Every issue with who acts next, read once for all that draws together; null before the issues are read. */
function itRows() {
  if (itKept) return itKept.rows;
  const d = okData(results, 'issues'), ud = userIssuesData();
  const got = yqNow(), order = {}, questions = {};
  got.rows.forEach((q, i) => { for (const x of [q.issue].concat(q.also || []).filter(Boolean)) { order[x] = i; questions[x] = { kind: questionKind(q), at: q.at }; } });
  const ways = { ...((ud && ud.ways) || {}) };
  // A message sent a moment ago: Claude acts next, before the rule has read it.
  if (ud) for (const [issue, notes] of Object.entries(notesWithSends(ud.notes, SENDS) || {})) if (ways[issue] && ways[issue].who !== 'done' && toldNow(notes)) ways[issue] = { why: 'told' };
  itKept = { rows: d ? issueTable(d.issues, ways, questions) : null, order };
  setTimeout(() => { itKept = null; }, 0);
  return itKept.rows;
}
/** Who found an issue, for the small line of its question: "found by Research"; '' for what is no issue here. */
function foundSaid(issue) { const r = issue && (itRows() || []).find((x) => x.issue === issue); return r ? 'found by ' + foundName(r.found) : ''; }
const itSay = () => { const rows = itRows(); return rows ? issuesSaid(whoCounts(rows)) : null; };
PAGE_SAY.issues = itSay;
PAGE_SAY.userissues = itSay;

function itRow(r) {
  const href = '#g/issues/' + esc(r.issue), waits = r.who === 'done' ? (r.at ? ago(r.at) : '') : howLong(r.at).replace(/ \d+ (h|min)$/, '');
  return '<tr data-ixopen="' + esc(r.issue) + '"' + (ixOpen === r.issue ? ' aria-current="true"' : '') + '><td class="id nw"><a href="' + href + '" tabindex="-1">' + esc(r.issue) + '</a></td><td class="ti"><a class="t" href="' + href + '">' + esc(r.title) + '</a></td>' +
    '<td class="nw">' + esc(foundName(r.found)) + '</td><td class="nw">' + whoMark(r.who === 'open' ? '' : r.who, r.how) + '</td><td class="nw">' + esc(waits) + '</td></tr>';
}
function issuesHtml(d) {
  const all = itRows() || [], people = [...new Set(d.issues.map((r) => r.assignee).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const labels = [...new Set(d.issues.flatMap((r) => r.labels || []))].sort((a, b) => a.localeCompare(b)), states = [...new Set(d.issues.map((r) => r.state).filter(Boolean))].sort();
  // Each row of filters counts what the other filters leave, so a number is what a tap shows.
  const found = all.filter((r) => ixMatches(r.row, ixQ, ixState, ixLabel)), byFound = (r) => itFound === 'all' || r.found === itFound;
  const n = whoCounts(found.filter(byFound)), who = itWho === 'any' ? 'any' : itWho && (itWho === 'all' || n[itWho]) ? itWho : ixQ ? 'any' : n.you ? 'you' : 'all';
  const byWho = (r) => who === 'any' || (who === 'all' ? r.who !== 'done' : r.who === who), f = found.filter(byWho);
  const rows = issueOrder(f.filter(byFound), who, itKept.order), shown = ixAll ? rows : rows.slice(0, IX_ROWS);
  const chip = (kind, id, word, count, on) => '<button type="button" class="fchip' + (kind === 'who' && id !== 'all' ? ' who ' + id : '') + '" ' + (kind === 'who' ? 'data-itwho' : 'data-itfound') + '="' + id + '" aria-pressed="' + on + '">' + esc(word) + ' <small>' + num(count) + '</small></button>';
  const pick = (id, name, list, now, none) => '<label for="' + id + '">' + name + '<select id="' + id + '" data-' + id.replace('-', '') + '><option value="' + none[0] + '">' + none[1] + '</option>' + ixOpts(list.map((l) => [l, l]), now) + '</select></label>';
  return '<div class="ittop"><label for="ix-q" hidden>Find an issue</label><input type="search" id="ix-q" data-ixq placeholder="Find: LAN-378 or a word" value="' + esc(ixQ) + '">' + ixNewForm(labels) + '</div>' +
    '<datalist id="ix-people">' + people.map((x) => '<option value="' + esc(x) + '"></option>').join('') + '</datalist>' +
    '<div class="itrow"><span>Who acts next</span><div role="group" aria-label="Who acts next">' + chip('who', 'all', 'All open', n.all, who === 'all') + WHO_FILTERS.filter((w) => n[w] || w === 'you' || w === 'claude' || w === 'done').map((w) => chip('who', w, whoName(w), n[w], who === w)).join('') + '</div></div>' +
    '<div class="itrow"><span>Found by</span><div role="group" aria-label="Found by">' + chip('found', 'all', 'Everyone', f.length, itFound === 'all') + FOUND_BY.map(([id, word]) => chip('found', id, word, f.filter((r) => r.found === id).length, itFound === id)).join('') + '</div></div>' +
    '<details class="nfold"' + (ixLabel || ixState !== 'all' ? ' open' : '') + '><summary>More filters</summary><div class="itmore">' + pick('ix-label', 'Label', labels, ixLabel, ['', 'All labels']) + pick('ix-state', 'State', states, ixState, ['all', 'All states']) + '</div></details>' +
    (rows.length ? '<table class="wt"><thead><tr><th>Issue</th><th></th><th>Found by</th><th>Who acts next</th><th>' + (who === 'done' ? 'Closed' : 'Waits') + '</th></tr></thead><tbody>' + shown.map(itRow).join('') + '</tbody></table>' +
      (shown.length < rows.length ? '<div class="ixmore"><button type="button" data-ixall>Show all ' + num(rows.length) + ' issues</button></div>' : '')
      : '<p class="sempty">No issue matches.</p>') + ixPanel();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-itwho], [data-itfound]');
  if (!b) return;
  if (b.dataset.itwho) itWho = b.dataset.itwho; else itFound = b.dataset.itfound;
  ixAll = false;
  holdFree();
  ixRedraw();
});
`;
