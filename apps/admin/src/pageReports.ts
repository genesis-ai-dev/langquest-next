/**
 * The User reports page (docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md):
 * each report a person sent from help mode in the app in the last 90 days, a
 * problem or an idea, as a card in the User issues page's format (pageIssues.ts
 * issueCard): what the person said and from which screen, and its Linear
 * issue, with what goes wrong, what Claude found and what happens next. The
 * open problems lead, the most important first, as the fix team takes them.
 * Linear keeps each issue's state: the page only reads it. The box to tell
 * Claude what to do is on the report's card too, with the issue's one talk:
 * the same words and answers as on its card on User issues
 * (docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md). Staff mark each report and each email In progress,
 * Resolved or Archived, or turn one into a Linear issue for the agent team
 * (docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md). Plain JavaScript inside
 * page.ts's script, like pageIssues.ts; everything shown is escaped.
 */

/** The page's look, inside page.ts's style element. */
export const REPORT_CSS = String.raw`
.rplead { margin: 0 0 14px; padding: 14px 18px; border-radius: 14px; background: var(--amberbg); color: var(--ink); font-size: 15px; line-height: 1.45; }
.rplead.calm { background: var(--greenbg); }
.rplead b { font-weight: 650; }
.rpsaid { margin: 0; padding: 10px 12px; border-radius: 12px; border-end-start-radius: 4px; background: var(--soft); font-size: 14.5px; line-height: 1.45; white-space: pre-line; overflow-wrap: anywhere; }
.rpshots { margin: 6px 0 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; }
.rpshots p { margin: 0; }
.rpnote { margin: 12px 0 0; font-size: 13px; color: var(--muted); }
.ibar a.ilink { font-size: 13.5px; font-weight: 600; color: var(--primary); }
/* The emails sent to contact@langquest.org (pageOpsRender.ts contactemails). */
.cmail { margin: 0 0 10px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 12px; }
.cmail summary { cursor: pointer; line-height: 1.4; }
.cmail p { margin: 8px 0 0; }
.cmail.done summary { color: var(--muted); }
/* A report's or an email's marks and Turn into an issue (reportMarks). */
.rpmarks { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 10px 0 0; }
.rpmarks button { min-height: 40px; }
.rpmarks button[aria-pressed="true"] { background: var(--primary); border-color: var(--primary); color: #fff; }
.rpmarks .rpwho { font-size: 13px; color: var(--muted); }
.cmtabs { margin: 0 0 10px; }
/* The addresses that get emails to the team, each with its checkmarks (pageOpsRender.ts forwarding). */
.fwdlist { margin: 0 0 10px; padding: 0; list-style: none; }
.fwdlist > li { padding: 12px 0; border-bottom: 1px solid var(--line); }
.fwdwho { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; overflow-wrap: anywhere; }
.fwdwho button { margin-inline-start: auto; }
.fwdkinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 0 12px; margin: 6px 0 0; padding: 0; border: 0; min-width: 0; }
.fwdkinds label { display: flex; align-items: center; gap: 8px; min-height: 48px; margin: 0; cursor: pointer; }
.fwdkinds input { width: 20px; height: 20px; margin: 0; flex: none; }
.fwdkinds input:disabled { cursor: progress; }
.fwdsaid { margin: 0 0 14px; }
.fwdsaid dt { font-weight: 600; margin-top: 8px; }
.fwdsaid dd { margin: 0; color: var(--muted); }
.fwdadd { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 8px; }
.fwdadd input { flex: 1 1 220px; min-width: 0; min-height: 40px; padding: 6px 10px; }
`;

/** Pure: apps/admin/test/reports.test.ts runs these with new Function. */
export const REPORT_LOGIC = String.raw`
/** The tabs of the User reports page, in order. */
const REPORT_TABS = [['open', 'Open'], ['waiting', 'Not an issue yet'], ['idea', 'Ideas'], ['closed', 'Fixed or closed'], ['noise', 'Not a problem'], ['archived', 'Archived'], ['all', 'All']];
/** The marks staff give a report or an email, as each button says them; open is none. */
const REPORT_MARKS = [['in_progress', 'In progress'], ['resolved', 'Resolved'], ['archived', 'Archived']];
const MARK_SAID = { in_progress: 'In progress', resolved: 'Resolved', archived: 'Archived' };
/** Linear's priority names (scripts/user-issues-fix.mjs PRIORITY_NAMES); 0 is none. */
const REPORT_PRIORITY = ['', 'Urgent', 'High', 'Medium', 'Low'];
/**
 * The tab of one report (sources/ops.ts UserReport). An idea never goes to Linear. A problem is open while
 * its Linear issue is open, closed once Linear closed it or the watch found it already fixed, not a problem
 * when the watch judged it noise, and not in Linear yet before the watch looked at it.
 */
function reportTab(r) {
  // A staff member's mark goes first: Archived has its own tab, and Resolved is closed.
  if (r.mark === 'archived') return 'archived';
  if (r.mark === 'resolved') return 'closed';
  if (r.kind === 'idea') return 'idea';
  if (r.issue) return r.closedAt ? 'closed' : 'open';
  if (r.verdict === 'fixed') return 'closed';
  if (r.verdict === 'noise') return 'noise';
  return 'waiting';
}
/** How the fix team ranks an issue by Linear's priority: Urgent 1, High 2, Medium or none 3, Low 4 (ops_user_issue_order). */
const reportLevel = (r) => ({ 1: 1, 2: 2, 4: 4 })[Number(r.priority)] || 3;
/**
 * The reports in the page's order: the open problems first, the most important first and then the one that
 * waits longest, as the fix team takes them; then those the watch did not look at yet, the oldest first;
 * then the rest, the newest first.
 */
function reportOrder(reports) {
  const rank = { open: 0, waiting: 1 };
  return (reports || []).slice().sort((a, b) => {
    const ta = reportTab(a), tb = reportTab(b);
    const ra = ta in rank ? rank[ta] : 2, rb = tb in rank ? rank[tb] : 2;
    if (ra !== rb) return ra - rb;
    if (ra === 0 && reportLevel(a) !== reportLevel(b)) return reportLevel(a) - reportLevel(b);
    return ra < 2 ? Date.parse(a.at) - Date.parse(b.at) : Date.parse(b.at) - Date.parse(a.at);
  });
}
/** How many reports each tab holds, and the tab to open: the one chosen while it holds a report, else the first that does. */
function reportTabs(reports, chosen) {
  const count = { all: (reports || []).length };
  for (const t of REPORT_TABS) if (t[0] !== 'all') count[t[0]] = (reports || []).filter((r) => reportTab(r) === t[0]).length;
  const tab = chosen && count[chosen] ? chosen : (REPORT_TABS.find((t) => count[t[0]]) || ['all'])[0];
  return { count, tab };
}
/** A report's title: its Linear issue's, else the first line of what the person said, cut at a word. */
function reportTitle(r) {
  if (r.title) return String(r.title).replace(/^User issue: /, '');
  const first = String(r.says || '').trim().split(/\n/)[0];
  if (!first) return r.voiceMs ? 'A voice note' : 'A report with no words';
  return first.length <= 90 ? first : first.slice(0, 90).replace(/\s+\S*$/, '') + '…';
}
/**
 * The tab of one email to the contact address (sources/ops.ts ContactEmail), as a report's: a staff member's mark first
 * (In progress is still open); then what the watch decided: open while its Linear issue is open, closed once it closed
 * or was fixed already, not a problem when Claude judged so, and new before Claude looked.
 */
function emailTab(e) {
  if (e.mark === 'archived') return 'archived';
  if (e.mark === 'resolved') return 'closed';
  if (e.issue) return e.closedAt ? 'closed' : 'open';
  if (e.verdict === 'fixed') return 'closed';
  if (e.verdict === 'noise') return 'noise';
  return e.mark === 'in_progress' ? 'open' : 'waiting';
}
/** The tabs of the emails, in order. */
const EMAIL_TABS = [['open', 'Open'], ['waiting', 'Claude looks next'], ['closed', 'Resolved or closed'], ['noise', 'Not a problem'], ['archived', 'Archived'], ['all', 'All']];
/** How many emails each tab holds, and the tab to open: the one chosen while it holds one, else the first that does. */
function emailTabs(emails, chosen) {
  const count = { all: (emails || []).length };
  for (const t of EMAIL_TABS) if (t[0] !== 'all') count[t[0]] = (emails || []).filter((e) => emailTab(e) === t[0]).length;
  const tab = chosen && count[chosen] ? chosen : (EMAIL_TABS.find((t) => count[t[0]]) || ['all'])[0];
  return { count, tab };
}
/** The open problems a person sent: the number on the menu line and the page's first line. */
function reportsOpen(reports) {
  return (reports || []).filter((r) => reportTab(r) === 'open' || reportTab(r) === 'waiting').length;
}
`;

/**
 * The buttons that mark a report or an email, and the emails to the contact address (pageOpsRender.ts contactemails),
 * inside page.ts's script before REPORT_SCRIPT. apps/admin/test/renderText.test.ts draws the emails with it.
 */
export const REPORT_MARKS_SCRIPT = String.raw`
let emailTabChosen = null;
/**
 * The buttons that mark a report or an email (source 'report' or 'email', its id): In progress, Resolved and Archived,
 * the one it has pressed (a tap on it opens the item again), and Turn into an issue while it is in no issue.
 * Each button's value is source:id:mark, or source:id.
 */
function reportMarks(source, id, mark, markedAt, issue) {
  const item = source + ':' + id;
  return '<div class="rpmarks" role="group" aria-label="Mark it">' +
    REPORT_MARKS.map((m) => {
      const on = mark === m[0];
      return '<button type="button" class="ghost" data-rpmark="' + esc(item + ':' + (on ? 'open' : m[0])) + '" aria-pressed="' + on + '"' +
        (on ? ' title="Click again to open it again"' : '') + '>' + esc(m[1]) + '</button>';
    }).join('') +
    (issue ? '' : '<button type="button" data-rpissue="' + esc(item) + '">Turn into an issue</button>') +
    (mark && MARK_SAID[mark] && markedAt ? '<span class="rpwho">Marked ' + esc(MARK_SAID[mark].toLowerCase()) + ' ' + when(markedAt) + '</span>' : '') + '</div>';
}
/**
 * The emails sent to contact@langquest.org (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md),
 * by tab, the newest first: each with who sent it, its text and its files' names, what Claude decided about it (its
 * Linear issue, or why it is not a problem), and the buttons that mark it or turn it into an issue. Staff answer
 * from the mailbox.
 */
function contactEmailsHtml(d) {
  const failing = (m) => m.failedAt && (!m.readAt || Date.parse(m.failedAt) > Date.parse(m.readAt));
  const box = (m) => esc(m.mailbox) + ': ' + (failing(m) ? '<span class="bad">not read, ' + esc(m.failure || 'the job could not read the mailbox') + '</span> (' + when(m.failedAt) + ')'
    : m.readAt ? 'read ' + when(m.readAt) : '<span class="muted">not read yet</span>');
  let h = '<div class="stats">' + stat(num(d.week), 'emails in the last 7 days', '', '') + stat(num(d.total), 'emails in the last 90 days', '', '') + '</div>';
  h += d.mailboxes.length ? '<p class="muted">' + d.mailboxes.map(box).join('<br>') + '. Every 10 minutes the job copies the new emails here, and Claude reads each one within 15 minutes: it files a problem as an issue for the agent team, or says why it is not one. Answer them from the mailbox: this page shows a copy.</p>'
    : '<p class="muted">The job has not read contact@langquest.org yet. It reads it every 10 minutes once a developer gives the job the mailbox\'s password in GitHub.</p>';
  if (!d.emails.length) return h + '<p class="muted">No emails in the last 90 days.</p>';
  const t = emailTabs(d.emails, emailTabChosen);
  const person = (name, address) => (name ? esc(name) + ' ' : '') + '&lt;' + esc(address) + '&gt;';
  const who = (e) => e.senderEmail ? person(e.senderName, e.senderEmail) : esc(e.senderName || 'no sender');
  const size = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const issueLink = (e) => safeLink(e.issueUrl) ? outLink(e.issueUrl, esc(e.issue), 'lin') : '<b>' + esc(e.issue) + '</b>';
  // What Claude decided, in one line: its issue and the issue's state, or why it is not a problem, or when it looks.
  const claude = (e) => e.issue ? 'In ' + issueLink(e) + (e.title ? ': ' + esc(e.title) : '') + '. ' + (e.closedAt ? 'Closed (' + esc(e.state || 'closed') + ').' : 'Claude\'s agent team works on it. ' + 'It is ' + esc(e.state || 'Open') + '.')
    : e.verdict === 'fixed' ? 'Claude found it fixed already' + (e.fixedBy ? ' by ' + prLink({ number: e.fixedBy }) : '') + '.' + (e.note ? ' ' + esc(e.note) : '')
    : e.verdict === 'noise' ? 'Not a problem: ' + esc(e.note || 'Claude judged it not a problem.')
    : e.mark === 'resolved' || e.mark === 'archived' ? 'Claude did not read it: it was marked ' + esc(MARK_SAID[e.mark].toLowerCase()) + ' first.'
    : 'Claude reads it at the next run of the watch, ' + watchSaid() + '.';
  const tag = (e) => {
    const at = emailTab(e);
    const said = e.mark && MARK_SAID[e.mark] ? MARK_SAID[e.mark] : { open: 'Open', waiting: 'New', closed: 'Closed', noise: 'Not a problem', archived: 'Archived' }[at];
    return '<span class="tag' + (at === 'open' || at === 'waiting' ? ' bad' : '') + '">' + esc(said) + '</span>' + (e.issue ? ' ' + esc(e.issue) : '');
  };
  return h + '<div class="cmlist"><div class="itabs cmtabs" role="group" aria-label="Emails by state">' +
    EMAIL_TABS.filter((x) => x[0] === 'all' || x[0] === 'open' || t.count[x[0]]).map((x) =>
      '<button type="button" data-cmtab="' + x[0] + '" aria-pressed="' + (x[0] === t.tab) + '">' + esc(x[1]) + '<span class="count">' + num(t.count[x[0]]) + '</span></button>').join('') + '</div>' +
    // Each email starts closed to its subject, as every list of items does (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md).
    d.emails.map((e) => {
      const at = emailTab(e);
      const done = at === 'closed' || at === 'noise' || at === 'archived';
      return '<details class="cmail' + (done ? ' done' : '') + '" data-tab="' + at + '"' + (t.tab !== 'all' && at !== t.tab ? ' hidden' : '') + '><summary>' + tag(e) + ' <b>' + esc(e.subject || '(no subject)') + '</b><br><small>' + who(e) + ' · ' + when(e.receivedAt) +
        (e.files.length ? ' · ' + num(e.files.length) + (e.files.length === 1 ? ' file' : ' files') : '') + '</small></summary>' +
        (e.replyEmail ? '<p class="muted">Answers go to ' + esc(e.replyEmail) + '.</p>' : '') +
        (e.recipients.length ? '<p class="muted">To ' + e.recipients.map((r) => person(r.name, r.address)).join(', ') + '</p>' : '') +
        '<p class="rpsaid">' + esc(e.body || '(no text)') + '</p>' +
        (e.cut ? '<p class="muted">The text stops here. The whole email is in the mailbox.</p>' : '') +
        (e.files.length ? '<p class="muted">Files: ' + e.files.map((f) => esc(f.name) + ' (' + esc(f.type) + ', ' + size(f.bytes) + ')').join(', ') + '</p>' : '') +
        '<p><b>Claude:</b> ' + claude(e) + '</p>' +
        reportMarks('email', e.id, e.mark, e.markedAt, e.issue) + '</details>';
    }).join('') + '</div>';
}
`;

/** The page, inside page.ts's script after pageIssues.ts. */
export const REPORT_SCRIPT = String.raw`
let reportTabChosen = null;
/** A report's card: what the person said, then its Linear issue's Wrong, Known and Next, as a user issue's card. */
function reportCard(r, tab, ud, prs) {
  const at = reportTab(r);
  const row = r.issue && ud ? (ud.issues || []).find((x) => x.issue === r.issue) || null : null;
  // The issue's talk with Claude, with what this page sent and the server does not hold yet: the same talk as on its card on User issues.
  const notes = ud ? notesWithSends(ud.notes, SENDS) : null;
  const way = row && at === 'open' ? issueWay(row, prs, notes ? notes[r.issue] : null, ud.fixes ? ud.fixes[r.issue] : null) : null;
  const closed = /^(cancell?ed|duplicate)$/i.test(String(r.state || '')) ? r.state : r.fixedBy || /^live$/i.test(String(r.state || '')) ? 'Fixed' : 'Closed';
  const pill = {
    open: way ? [way.pill, way.level] : ['Open', 'you'],
    waiting: ['The watch looks next', 'claude'],
    idea: ['Idea', ''],
    closed: r.mark === 'resolved' ? ['Resolved', 'done'] : [closed, closed === 'Fixed' || closed === 'Closed' ? 'done' : ''],
    noise: ['Not a problem', ''],
    archived: ['Archived', '']
  }[at];
  const prio = REPORT_PRIORITY[Number(r.priority)] || '';
  const tags = (r.issue ? (safeLink(r.issueUrl) ? outLink(r.issueUrl, esc(r.issue), 'lin') : '<b>' + esc(r.issue) + '</b>') : '') +
    '<span class="tag">' + (r.kind === 'idea' ? 'Idea' : 'Problem') + '</span>' +
    (prio && at === 'open' ? '<span class="tag' + (Number(r.priority) <= 2 ? ' bad' : '') + '">' + esc(prio) + '</span>' : '') +
    (r.verdict === 'known' ? '<span class="tag">Added to an issue the team had</span>' : '') +
    (r.mark === 'in_progress' ? '<span class="tag">In progress</span>' : '');
  // The screenshot or picture is at the left of the card (pics), as on a prayer-robin card; a voice note is a line.
  const shots = r.voiceMs ? '<p>A voice note, ' + num(Math.max(1, Math.round(Number(r.voiceMs) / 1000))) + ' s: play it in <a href="#g/support">Support</a>.</p>' : '';
  const said = (r.says ? '<blockquote class="rpsaid">' + esc(r.says) + '</blockquote>' : '') + (shots ? '<div class="rpshots">' + shots + '</div>' : '');
  const fixedIn = r.fixedBy ? prLink({ number: r.fixedBy }) : '';
  // Next on an open issue says what its card on User issues says: the pull request, Claude's plan to prove the
  // cause, the choice Claude needs, or what Claude says fixes it (pageIssues.ts userIssueCard).
  const record = r.issue && ud && ud.fixes ? ud.fixes[r.issue] || null : null;
  // The picture: the screen before and after the issue's fix, the report's own screenshot first as Before (pageIssues.ts fixPictures).
  const own = [{ id: r.id, screenshot: !!r.screenshot, picture: !!r.picture }];
  const pics = r.issue && at === 'open' ? fixPictures(record, r.issue, !!fixFor(record, way ? way.pr : null), ud && ud.diagrams ? ud.diagrams[r.issue] : null, own)
    : r.screenshot || r.picture ? fixPictures(null, '', false, null, own) : '';
  const openNext = () => {
    if (way && way.pr && way.pr.number) return prLink(way.pr) + (way.tab === 'merged' ? ' merged. ' + esc(r.issue) + ' is ' + esc(r.state || 'open') + '.' : way.tab === 'claude' ? ' merges without a person when its checks pass.' : ' waits on its merge.');
    if (fixFor(record, null) && record.decision === 'none') return planGoing(record) ? planLine(record.plan) : noFixSaid(record);
    return r.solution ? esc(r.solution) : way ? esc(stepWords(ISSUE_STEPS, way.at) || way.pill) + '.' : '';
  };
  const next = {
    open: openNext(),
    waiting: 'The watch for user issues looks at it at its next run, ' + watchSaid() + '. It files it as an issue or adds it to an issue the team has.',
    idea: 'Ideas do not become issues. Read it, and tell the team when you want it built.',
    archived: 'A staff member archived it ' + when(r.markedAt) + '.',
    closed: r.mark === 'resolved' ? 'A staff member marked it resolved ' + when(r.markedAt) + '.' + (r.issue ? ' ' + esc(r.issue) + ' is ' + esc(r.state || 'open') + '.' : '')
      : !r.issue ? (fixedIn ? fixedIn + ' fixed it before the watch looked.' : 'A change on main fixed it before the watch looked.')
      : (fixedIn ? 'Fixed in ' + fixedIn + '. ' : '') + esc(r.issue) + ' is ' + esc(r.state || 'closed') + (r.closedAt ? ', ' + when(r.closedAt) : '') + '.',
    noise: r.note ? esc(r.note) : 'The watch judged it not a problem.'
  }[at];
  // The face (pageFace.ts): what the person said, then, for a report on an open issue, its issue's face.
  const issueNotes = notes && r.issue ? notes[r.issue] || [] : [];
  const rec = r.issue && ud && ud.fixes ? ud.fixes[r.issue] || null : null;
  const face = way && row ? issueFace(row, way, rec, fixFor(rec, way.pr), issueNotes, ud.steps ? ud.steps[r.issue] : [], false) : {
    see: firstSaid(r.problem) || firstSaid(r.says),
    why: at === 'noise' ? firstSaid(r.note) || 'The watch judged it not a problem.' : '',
    todo: esc({ waiting: 'Nothing. The watch looks at it within 15 minutes.', idea: 'Read it, and tell the team when you want it built.', closed: 'Nothing. It is closed.', noise: 'Nothing.', archived: 'Nothing. It is archived.', open: 'Open its card on User issues.' }[at] || '')
  };
  return issueCard({
    face: { ...face, labels: { see: 'What they sent' }, see: firstSaid(r.says) ? quoteOf(firstSaid(r.says), 25) : face.see },
    card: 'report:' + r.id, tab: at, hidden: tab !== 'all' && at !== tab,
    // Folded to its line until the admin opens it, as a user issue's card (pageIssues.ts foldCard).
    fold: { open: issueOpen.has('report:' + r.id), num: r.issue || '', area: r.kind === 'idea' ? 'Idea' : 'Problem' },
    tags, title: reportTitle(r),
    meta: ['Sent ' + when(r.at), r.screen ? 'from the screen ' + esc(r.screen) : '', r.os ? esc(r.os) : ''].filter(Boolean).join(' · '),
    pill, pics,
    short: {
      lines: [
        ['Said', said],
        ['Wrong', r.problem && at !== 'noise' ? '<p>' + esc(r.problem) + '</p>' : ''],
        ['Known', r.known && at === 'open' ? '<p>' + esc(r.known) + '</p>' : ''],
        ['Next', next]
      ],
      bar: (r.issue && safeLink(r.issueUrl) ? outLink(r.issueUrl, 'Open ' + esc(r.issue), 'button') : '') +
        (r.issue && row ? '<a class="ilink" href="' + esc(cardHref('userissues', r.issue)) + '">Its card on User issues</a>' : '') +
        reportMarks('report', r.id, r.mark, r.markedAt, r.issue)
    },
    // Tell Claude what to do here, on the report: the box, the words sent, and Claude's work on them live (pageLive.ts).
    talk: r.issue && notes ? issueTalk({ issue: r.issue, closedAt: r.closedAt }, notes, 'rp') : ''
  });
}
function userReportsHtml(d) {
  const ud = userIssuesData();
  const prs = fixData && fixData.state === 'ok' && fixData.data ? fixData.data.prs : null;
  const reports = reportOrder(d.reports);
  const t = reportTabs(reports, reportTabChosen);
  const open = t.count.open, waiting = t.count.waiting;
  const lead = open || waiting
    ? '<p class="rplead"><b>' + (open ? countOf(open, 'problem that people sent is', 'problems that people sent are') + ' open.' : '') +
      (waiting ? ' ' + countOf(waiting, 'new report waits', 'new reports wait') + ' for the watch.' : '') + '</b> The fix team takes these before every other issue.</p>'
    : '<p class="rplead calm"><b>No problem that people sent is open.</b> The fix team takes a new one before every other issue.</p>';
  const stats = '<div class="stats">' + stat(num(open), 'open', open ? 'warn' : '', NOW) + stat(num(waiting), 'not issues yet', waiting ? 'warn' : '', NOW) +
    stat(num(t.count.closed), 'fixed or closed', '', '90 days') + stat(num(t.count.idea), 'ideas', '', '90 days') + stat(num(d.test || 0), 'from test accounts, not shown', '', '90 days') + '</div>';
  if (!reports.length) return lead + stats + '<p class="muted">Nobody sent a report in the last 90 days.</p>';
  return lead + stats + '<div class="rplist"><div class="itabs" role="group" aria-label="Reports by state">' +
    REPORT_TABS.filter((x) => x[0] === 'all' || x[0] === 'open' || t.count[x[0]]).map((x) =>
      '<button type="button" data-rptab="' + x[0] + '" aria-pressed="' + (x[0] === t.tab) + '">' + esc(x[1]) + '<span class="count">' + num(t.count[x[0]]) + '</span></button>').join('') + '</div>' +
    '<div class="icards">' + reports.map((r) => reportCard(r, t.tab, ud, prs)).join('') + '</div>' +
    '<p class="rpnote">Each problem is also a card on <a href="#g/userissues">User issues</a>, with the same talk with Claude. The Issues page keeps each issue\'s state.</p></div>';
}
document.addEventListener('click', (e) => {
  // A mark, or Turn into an issue, on a report or an email (reportMarks).
  const m = e.target.closest && e.target.closest('[data-rpmark]');
  if (m) {
    const v = m.dataset.rpmark.split(':');
    perform({ kind: 'report-mark', source: v[0], id: v[1], mark: v[2] }, m);
    return;
  }
  const t = e.target.closest && e.target.closest('[data-rpissue]');
  if (t) {
    const v = t.dataset.rpissue.split(':');
    if (confirm('Make an issue of it? Claude\'s agent team then works on it.')) perform({ kind: 'report-issue', source: v[0], id: v[1] }, t);
    return;
  }
  // The emails' tabs (pageOpsRender.ts contactemails).
  const c = e.target.closest && e.target.closest('[data-cmtab]');
  const list = c && c.closest('.cmlist');
  if (list) {
    emailTabChosen = c.dataset.cmtab;
    for (const x of list.querySelectorAll('[data-cmtab]')) x.setAttribute('aria-pressed', String(x === c));
    for (const x of list.querySelectorAll('.cmail[data-tab]')) x.hidden = emailTabChosen !== 'all' && x.dataset.tab !== emailTabChosen;
    return;
  }
  const b = e.target.closest && e.target.closest('[data-rptab]');
  const box = b && b.closest('.rplist');
  if (!box) return;
  reportTabChosen = b.dataset.rptab;
  for (const x of box.querySelectorAll('[data-rptab]')) x.setAttribute('aria-pressed', String(x === b));
  for (const c of box.querySelectorAll('.icard[data-tab]')) c.hidden = reportTabChosen !== 'all' && c.dataset.tab !== reportTabChosen;
});
`;
