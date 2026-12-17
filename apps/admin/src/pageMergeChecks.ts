/**
 * The line "After the merge" on an item's card: what the after-merge check found
 * (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md,
 * migration 20261216003000_ops_merge_checks.sql, sources/ops.ts mergeChecks).
 * After each merge into main, Claude looks at every open item of the dashboard
 * against what the merge changed, and proves each one it may have fixed. The
 * same line answers an admin's "is it still a problem?" with no merge. The word
 * "proven" shows only beside the proof itself: what Claude ran or read, with its numbers.
 * An item is a Linear issue (LAN-12), a research item (research:<tag>) or a
 * tutorial suggestion (tutorial:<id>). Plain JavaScript inside page.ts's script,
 * like pageIssues.ts; everything shown is escaped.
 */

/** The line's look, inside page.ts's style element. */
export const MERGE_CHECK_CSS = String.raw`
.imerge { margin: 0; } .imerge.ok b { color: var(--green); } .imerge.no b { color: var(--red); } .imerge.dim { color: var(--muted); }
`;

/** Pure: apps/admin/test/mergeChecks.test.ts runs these with new Function. */
export const MERGE_CHECK_LOGIC = String.raw`
/** How many proofs may wait, as ops._merge_check_tries(). */
const MERGE_CHECK_TRIES = 3;
/** The check a card shows: the newest that found something, else the newest; a "not fixed by this merge" only when nothing else is there. */
function mergeCheckOf(checks) {
  const list = Array.isArray(checks) ? checks.filter((c) => c && c.finding !== 'closed') : [];
  return list.find((c) => c.finding && c.finding !== 'not') || list.find((c) => !c.finding) || list[0] || null;
}
/** When Claude looks again, in the reader's own clock. */
function mergeCheckWhen(iso, now) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at) || at <= (now || Date.now()) + 60000) return 'at its next hourly run';
  const d = new Date(at), today = new Date(now || Date.now()).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return 'at about ' + (today ? time : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + time);
}
/**
 * The line's words, as plain text: { label, lead, rest, tone }. The pull request is "pull request N" in lead; the
 * page makes it a link. Null when there is nothing to say.
 */
function mergeCheckSaid(c, now) {
  if (!c) return null;
  const pr = c.pr ? 'pull request ' + c.pr : '';
  const found = c.foundPr ? 'pull request ' + c.foundPr : '';
  switch (c.finding) {
    case null: case undefined: case '':
      return { label: 'After the merge', tone: 'wait', lead: pr ? 'Claude checks whether ' + pr + ' fixed this.' : 'Claude checks whether this is still a problem.', rest: '' };
    case 'fixed':
      return { label: 'After the merge', tone: 'good', lead: 'Fixed by ' + (found || pr) + '. Proven:', rest: c.proof || '' };
    case 'gone':
      return { label: 'Checked again', tone: 'good', lead: 'Not there now. Proven:', rest: (c.proof || '') + ' No pull request is known to have fixed it: close it if you agree.' };
    case 'still':
      return { label: pr ? 'After the merge' : 'Checked again', tone: 'bad', lead: pr ? pr.charAt(0).toUpperCase() + pr.slice(1) + ' did not fix this. Still a problem:' : 'Still a problem. Proven:', rest: c.proof || '' };
    case 'not':
      return { label: 'After the merge', tone: 'muted', lead: pr.charAt(0).toUpperCase() + pr.slice(1) + ' does not fix this.', rest: c.missing || '' };
    case 'wait':
      return { label: 'After the merge', tone: 'wait', lead: (pr ? 'Maybe fixed by ' + pr + '. ' : 'Maybe gone. ') + 'Not proven yet: Claude checks again ' + mergeCheckWhen(c.checkAt, now) + '.', rest: c.missing ? 'Missing: ' + c.missing : '' };
    case 'unproven':
      return { label: 'After the merge', tone: 'bad', lead: (pr ? 'Maybe fixed by ' + pr + ', ' : '') + 'not proven after ' + MERGE_CHECK_TRIES + ' checks. A developer must look.', rest: c.missing ? 'Missing: ' + c.missing : '' };
    default:
      return null;
  }
}
`;

/** Draws the line: [label, html] for a card's lines, or null. Needs page.ts's esc and PR_URL. */
export const MERGE_CHECK_SCRIPT = String.raw`
/** Every item's checks, from the User issues part's answer (sources/ops.ts). */
function mergeChecksAll() {
  const d = typeof userIssuesData === 'function' ? userIssuesData() : null;
  return d && d.mergeChecks ? d.mergeChecks : null;
}
function mergeCheckLine(item) {
  const all = mergeChecksAll();
  const said = item && all ? mergeCheckSaid(mergeCheckOf(all[item]), Date.now()) : null;
  if (!said) return null;
  const linked = esc(said.lead).replace(/pull request (\d+)/i, (m, n) => '<a href="' + esc(PR_URL + n) + '" target="_blank" rel="noopener noreferrer">' + m + '</a>');
  const cls = said.tone === 'good' ? 'ok' : said.tone === 'bad' ? 'no' : said.tone === 'muted' ? 'dim' : '';
  return [said.label, '<p class="imerge' + (cls ? ' ' + cls : '') + '"><b>' + linked + '</b>' + (said.rest ? ' ' + esc(said.rest) : '') + '</p>'];
}
`;
