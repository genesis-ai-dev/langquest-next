/**
 * Each line of the ops dashboard as a card on its section's page, and the way
 * from the Overview to it (docs/decisions/2026-11-21-each-overview-line-opens-its-card.md).
 * A tap on an Overview row opens `#g/<section>/<card id>`: the section's page
 * scrolls to that card and rings it. A line's card is the User issues card
 * format (pageIssues.ts issueCard): Claude's words for the problem, the fix and
 * its state, its steps as dots, and the talk with Claude with the box to tell
 * Claude what to do. The talk is keyed by the line's Linear issue, so the same
 * talk shows on the line's card and on the issue's card on User issues. Each
 * word and dot comes from what a part answered. A line with no Linear issue
 * has the box to ask Claude about it instead (pageAsk.ts). Plain JavaScript inside page.ts's script, after
 * pageIssues.ts; everything shown is escaped.
 */

/** The look, inside page.ts's style element. */
export const CARD_CSS = String.raw`
[data-card] { scroll-margin-top: 24px; }
.lcards { margin: 6px 0 14px; }
.icard.line { border-inline-start-width: 4px; margin: 8px 0; }
.icard.line.urgent, .icard.line.problem { border-inline-start-color: var(--red); } .icard.line.watch { border-inline-start-color: var(--yellow); }
.icard.line .itags .tag.urgent, .icard.line .itags .tag.problem { color: var(--red); background: var(--redbg); }
.icard.line .itags .tag.watch { color: var(--amber); background: var(--amberbg); }
.icard .nobox { margin: 0; font-size: 12.5px; color: var(--muted); }
.icard .inext { margin: 0; font-weight: 600; color: var(--ink); }
.icard .ifixwords { margin: 0 0 4px; color: var(--ink); }
.icard .eachissue { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
.icard .eachissue a { color: var(--primary); font-weight: 600; }
.icard.hit, .pc.hit { box-shadow: 0 0 0 3px var(--primary); animation: cardhit 2.6s ease-out 1; }
/* The card a link opened (a reply in the bell's list) keeps its ring for 10 minutes, through each redraw (remark). */
.icard.marked, .pc.marked, .vcards.marked { box-shadow: 0 0 0 3px var(--primary); }
.vcards.marked { border-radius: 14px; }
[data-card] { scroll-margin-top: 16px; }
@keyframes cardhit { 0%, 30% { box-shadow: 0 0 0 6px var(--primary); } 100% { box-shadow: 0 0 0 3px var(--primary); } }
@media (prefers-reduced-motion: reduce) { .icard.hit, .pc.hit { animation: none; } }
.alert[data-href] { cursor: pointer; transition: border-color .15s, box-shadow .15s, transform .15s; }
.alert[data-href]:hover { border-color: var(--grey); box-shadow: 0 4px 16px rgb(0 0 0 / .06); transform: translateY(-1px); }
@media (prefers-reduced-motion: reduce) { .alert[data-href]:hover { transform: none; } }
.alert .gos a.go.open { padding: 0 14px; min-height: 40px; border-radius: 999px; background: var(--soft); color: var(--primary); }
.alert[data-href]:hover .gos a.go.open { background: var(--primary); color: #fff; }
.alert .text > b a.card, .alert ul.also a.card { color: inherit; text-decoration: none; }
.alert .text > b a.card:hover, .alert .text > b a.card:focus-visible, .alert ul.also a.card:hover, .alert ul.also a.card:focus-visible { color: var(--primary); text-decoration: underline; }
`;

/** Pure: apps/admin/test/cards.test.ts runs these with new Function. */
export const CARD_LOGIC = String.raw`
/** The id of a line's card: the same on the Overview's row and on the card (as alertKinds.ts alertId). */
function lineCardId(a) { return 'line:' + (a.subject ? a.key + ':' + a.subject : a.key); }
/** The address that opens a card on its section's page. */
function cardHref(group, id) { return '#g/' + group + '/' + encodeURIComponent(id); }
/** A view's address: a section, and the card in it to open when there is one. */
function viewOf(hash, sections) {
  const h = String(hash || '').replace(/^#/, '');
  if (h === 'all') return { name: 'all' };
  // The map of where problems happen, and the table of the systems: the two views of Systems (pageHomes.ts).
  if (h === 'map') return { name: 'map' };
  if (h === 'systems') return { name: 'fold', id: 'systems' };
  // What Claude does now, and the map of the work under its tabs (pageNow.ts).
  if (h === 'claude') return { name: 'claude' };
  if (h === 'claude/map') return { name: 'stages', home: 'claude' };
  // The emails to the contact address: a part of the section User reports with a tab of its own.
  if (h === 'emails') return { name: 'group', id: 'userreports', part: 'contactemails' };
  // The map of the videos and the issues, which a person can change; #stages/<id> opens it at a stage or an area (pageStageMap.ts).
  const stage = /^stages(?:\/([\w-]+))?$/.exec(h);
  if (stage) return stage[1] ? { name: 'stages', at: stage[1] } : { name: 'stages' };
  const g = /^g\/([a-z0-9_]+)(?:\/(.+))?$/.exec(h);
  // Your questions are on the Overview, from many sections; #g/questions/<id> opens it at one question (pageQuestions.ts).
  if (g && g[1] === 'questions') { let at = ''; try { at = decodeURIComponent(g[2] || ''); } catch {} return at ? { name: 'start', at } : { name: 'start' }; }
  if (g && sections.some((s) => s.id === g[1])) {
    let card = null;
    if (g[2]) { try { card = decodeURIComponent(g[2]); } catch { card = null; } }
    return card ? { name: 'group', id: g[1], card } : { name: 'group', id: g[1] };
  }
  return { name: 'start' };
}

/** A line's steps, as ISSUE_STEPS: the last is the line going from the page when its check runs after the merge. */
const LINE_STEPS = [['Found', ''], ['Filed', 'the watch files it as an issue (each 15 minutes)'], ['Fix written', 'no fix yet'], ['Merged', 'the fix waits on its merge', 'sure'], ['Gone', 'the line goes when its check runs']];
/**
 * Where a line is (f from pageFixes.ts lineFix): the pill [words, level], the
 * step it waits at (0 when the steps do not apply) and the steps' words.
 * rule: where its one issue is and who acts next (pageIssues.ts issueWay), or null: a line whose fix is open, or whose
 * issue has no fix yet, says what the issue's own card says.
 */
function lineWay(f, rule) {
  const steps = LINE_STEPS;
  const way = {
    none: { pill: ['Not an issue yet', ''], at: 2 },
    issue: { pill: rule && rule.why && rule.tab !== 'closed' ? [rule.pill, rule.level] : ['Claude acts next', 'claude'], at: 3 },
    part: { pill: [f.fixed + ' of ' + ((f.each && f.each.length) || 0) + ' issues have a fix', ''], at: 3 },
    open: { pill: rule && rule.why && rule.tab !== 'closed' ? [rule.pill, rule.level] : ['Fix written', ''], at: 4 },
    merged: { pill: ['Fix merged', 'claude'], at: 5 },
    stuck: { pill: ['Still here after its fix', 'you'], at: 5, steps: steps.slice(0, 4).concat([['Gone', 'still here after its check']]) },
    // Linear closed its issue: the line waits for its check, as after a merge. Then still on the page: the problem shows again, and Claude looks again.
    closing: { pill: ['Issue closed', ''], at: 5 },
    back: { pill: ['Claude looks again', 'claude'], at: 3, steps: steps.slice(0, 2).concat([['Fix written', 'the problem shows again after its close']], steps.slice(3)) },
    noise: { pill: ['Claude found nothing to fix', ''], at: 0 },
    person: { pill: ['You', 'you'], at: 0 }
  }[f.state] || { pill: ['', ''], at: 0 };
  const out = { pill: way.pill, at: way.at, steps: way.steps || steps };
  return rule && rule.why === 'told' && f.issues && f.issues.length === 1 ? { ...out, pill: [rule.pill, rule.level] } : out;
}

/**
 * What happens next on a line's card, in words: who acts, and what; '' when the pill and the steps
 * say it already. own: the line names its own issue (a nightly test's: the nightly report filed it, not the watch).
 * asked: an instruction to Claude waits for its answer. issue: the line's Linear issue.
 */
function nextSaid(state, own, asked, issue) {
  if (asked) return 'Claude has your instruction. The answer shows under your words below, after the next run of the watch (each 15 minutes).';
  // The live check decides, and Linear follows it (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
  if (state === 'back') return (issue || 'The issue') + ' is closed, but the problem shows on this page now. Claude looks at it again at the next run of the watch (each 15 minutes) and opens ' + (issue || 'it') + ' again. To tell Claude what to do now, write below.';
  if (state === 'stuck') return own
    ? 'The test failed again after the fix merged. The cause can be a new one. No agent works on it now. To get a fix, tell Claude what to do below.'
    : 'The problem is still here after the fix merged. To get a new fix, tell Claude what to do below.';
  return '';
}

/**
 * The issue of a line, when the User issues part does not have it: a nightly suite that broke has an issue of its own
 * that no run of the watch took (LAN-756, 2027-01-01: its card had no words, and no button to start Claude). Its words
 * are the line's own: what happened, and what it means for people. ways: the one rule's answer for each open issue
 * (server/issueWay.ts), or null before it is read; an issue that is not in it is closed.
 */
function lineRow(issue, t, f, ways) {
  const l = (f && f.row) || {};
  return { issue, issueUrl: l.issueUrl || null, title: t.title, problem: t.next || null, known: null, context: null, solution: null, state: l.state || null,
    closedAt: l.closedAt || null, fixedBy: l.fixedBy || null, fixedAt: l.fixedAt || null, firstAt: null, people: 0, keys: [], ...(f && f.state === 'back' ? { back: true } : {}),
    way: ways ? ways[issue] || { who: 'done', why: 'closed' } : null };
}

/**
 * What a line's card says beside its buttons while the user issues are not read yet; '' once they are: the
 * card's face says what to do (pageCards.ts lineFace), so the card does not say it a second time.
 */
function noBoxSaid(state, read) {
  return read ? '' : 'Reading the user issues…';
}

/**
 * A line's words without the page's name in brackets at their end ("… wait for a yes or no (Tutorial videos)."):
 * the row or card that shows them says its page beside them, so the words do not say it too. titles: every
 * page's title.
 */
function noWhere(text, titles) {
  const names = titles || [];
  return String(text).replace(/\s*\(([^()]*)\)(?=\.?$|\.\s)/g, (all, inner) => (names.some((t) => inner === t || inner.startsWith(t + ', ')) ? '' : all));
}

/**
 * The word on a line's card for who acts, the same as the heading it is under on its page and on the Overview:
 * its level (Act now, Fix soon) when it needs a person, else You decide, On its way or Watching.
 */
const BUCKET_SAID = { decide: 'Waits for you', way: 'Next', watch: 'Watching' };
function bucketTag(level, levelTitle, fixState) {
  return BUCKET_SAID[lineBucket(level, fixState)] || levelTitle;
}
`;

/** Drawing; uses the page's helpers (esc, when, tidy, safeLink, splitAlert, fixOf, fixHtml, fixLine, fixFor, fixPictures, issueCard, issueTalk, outLink, stepsHtml) and its state. */
export const CARD_SCRIPT = String.raw`
/** A line's words as a row or card shows them: its title and what to do next, without the page's name at the end. */
function lineWords(text) { return splitAlert(noWhere(tidy(text), SECTIONS.map((s) => s.title))); }

/** One line of a part as its card. group is the section the card is in. */
function lineCard(a, group, opts) {
  const level = a.level in LEVEL ? a.level : 'watch';
  const t = lineWords(a.text);
  const ud0 = userIssuesData(), ud = ud0 && { ...ud0, notes: notesWithSends(ud0.notes, SENDS) };
  const unread = unreadLine(a);
  // "User issues open" counts Linear issues itself: its own cards are the issues on this page.
  const f = unread || a.key === 'user-issues-open' || a.key === 'user-issues-waiting' ? null : fixOf(a);
  const issue = f && f.issues.length === 1 ? f.issues[0] : null;
  const row = issue && ud ? ruled((ud.issues || []).find((x) => x.issue === issue) || null) || lineRow(issue, t, f, ud.ways || null) : issue ? lineRow(issue, t, f, null) : null;
  const recorded = issue && ud && ud.fixes ? ud.fixes[issue] || null : null;
  // The problem shows again after Linear closed the issue: what Claude found before the close is not what is true now (the card's Steps keep it).
  const record = recorded && f && f.state === 'back' && row && row.closedAt && Date.parse(recorded.at) < Date.parse(row.closedAt) ? null : recorded;
  const notes = issue && ud && ud.notes ? ud.notes[issue] || [] : [];
  const pr = f && f.pr && f.pr.number ? f.pr : null;
  const shown = fixFor(record, pr);
  // Who acts on its issue is the one rule's answer (server/issueWay.ts), as on the issue's own card.
  const rule = row ? issueWay(row, fixPrList(), notes, record) : null;
  const asked = !!rule && rule.why === 'told';
  const way = f ? lineWay(f, rule)
    : { pill: unread ? ['Could not read', ''] : ['You', 'you'], at: 0, steps: LINE_STEPS };
  const where = 'Found in ' + esc(PART_TITLE[a.part] || titleOf(group)) + (row && row.firstAt ? ' · first seen ' + when(row.firstAt) : '') + (row && row.people ? ' · ' + num(row.people) + (Number(row.people) === 1 ? ' person' : ' people') : '');
  const link = safeLink(a.link);
  // A nightly suite's line links to its issue, which is no other page: the button says so.
  const toIssue = !!issue && !!link && ixLocal(link) === '#g/issues/' + issue;
  const why = f && f.issues.length > 1 ? 'count' : !issue ? (unread ? 'unreadable' : f ? f.state : 'person') : '';
  // A fix of Claude's that waits on a developer: one tap merges it, as on the issue's own card (pageIssues.ts mergeButton).
  const merge = way.pill[1] === 'you' && pr && f.state === 'open' && !pr.conflict ? mergeButton(issue, shown, notes) : '';
  const side = claimButton(issue, !!(row && row.closedAt)) + closeButton(issue, !!(row && row.closedAt)) + merge + (way.pill[1] === 'you' && pr && f.state === 'open' ? outLink(safeLink(pr.url) || PR_URL + pr.number, 'Review pull request ' + esc(pr.number), 'button' + (merge ? '' : ' dark')) : '') +
    (pr && f.state !== 'open' ? outLink(safeLink(pr.url) || PR_URL + pr.number, 'Open pull request ' + esc(pr.number), 'button') : '') +
    (link ? outLink(link, toIssue ? 'Open ' + esc(issue) : 'Open the page', 'button') : '') +
    (issue && !toIssue && row && safeLink(row.issueUrl) ? outLink(row.issueUrl, 'Open ' + esc(issue), 'button') : '') +
    (f && f.issues.length > 1 ? '<ul class="eachissue">' + f.issues.map((i) => '<li><a href="' + esc(cardHref('userissues', i)) + '">' + esc(i) + '</a>: tell Claude what to do</li>').join('') + '</ul>' : '') +
    (why && noBoxSaid(why, unread || !!ud) ? '<p class="nobox">' + esc(noBoxSaid(why, unread || !!ud)) + '</p>' : '') +
    (unread ? '' : resolveButton([a], a.part, 'button'));
  const said = unread ? 'Could not read' : bucketTag(level, LEVEL[level].title, f ? f.state : a.key === 'user-issues-open' ? '' : 'person');
  return issueCard({
    face: lineFace({ a, t, f, row, record, shown, pr, notes, why, merge: !!merge, asked }),
    card: lineCardId(a), cls: 'line ' + level,
    // In a list the card starts folded to its line, as a user issue's card (pageIssues.ts foldCard): its title, where
    // it was found, where it stands and who acts next.
    fold: opts && opts.whole ? null : { open: issueOpen.has(lineCardId(a)), num: null, area: said },
    // Folded, the line says where the card stands; the opened card does not say it again.
    tags: (opts && opts.whole ? '<span class="tag ' + level + '">' + esc(said) + '</span>' : '') + backTag(a, 'tag back') +
      (issue ? (row && safeLink(row.issueUrl) ? outLink(row.issueUrl, esc(issue), 'lin') : '<b>' + esc(issue) + '</b>') + (row && row.state ? (f && f.state === 'back' ? '<span class="tag bad">Issue closed</span>' : '<span>' + esc(row.state) + '</span>') : '') + claimTag(issue) : ''),
    title: t.title, meta: where,
    // A line with one Linear issue: the box to tell Claude what to do with it. Any other line: the box to ask Claude about it (pageAsk.ts).
    talk: issue ? issueTalk({ issue, closedAt: row ? row.closedAt : null }, notesWithSends(ud && ud.notes, SENDS) || {}, 'ln-' + lineCardId(a)) : askTalk(lineCardId(a), group, t.title),
    // The picture at the left of the card, as on a prayer-robin card: before and after the fix, or the diagram (pageIssues.ts fixPictures).
    pics: issue ? fixPictures(record, issue, !!shown, ud && ud.diagrams ? ud.diagrams[issue] : null) : '',
    flow: issue,
    record: issue ? issueRecord(issue, row && row.firstAt ? { at: row.firstAt, who: 'The watch', said: 'found the problem' } : null, way.pill) : '',
    // Short, as a user issue's card (pageIssues.ts shortCard): Wrong, Known and Next, the rest behind Details.
    pill: way.pill,
    short: (() => {
      const n = issue && f ? nextSaid(f.state, !!(a.issues && a.issues.length), asked, issue) : '';
      const fixed = f && !why ? fixHtml(a) : f && why === 'count' ? fixHtml(a) : !f && t.next ? esc(t.next) : '';
      const claude = shown ? fixLine(shown, { ...rule, tab: f.state === 'merged' || f.state === 'stuck' ? 'merged' : '' }) : '';
      const kv = (label, html) => html ? '<div><h5 class="imh">' + esc(label) + '</h5>' + html + '</div>' : '';
      return {
        lines: [
          // Claude found that the problem an admin resolved came back (pageResolve.ts).
          ['Came back', a.backWhy ? '<p>' + esc(a.backWhy) + '</p>' : ''],
          ['Wrong', row && row.problem ? '<p>' + esc(row.problem) + '</p>' : ''],
          ['Known', row && row.known ? '<p>' + esc(row.known) + '</p>' : ''],
          // Whether Claude proved that its fix works, and how (pageIssues.ts fixProof).
          shown && fixProof(shown) ? [fixProof(shown).label, fixProof(shown).html] : ['Fix', ''],
          // The cause is not proven yet: what Claude does next, and when, leads (pageIssues.ts planLine).
          // With a fix of Claude's: what it changes for the people first (pageIssues.ts fixWords).
          // What the after-merge check found for the line's issue (pageMergeChecks.ts).
          ...(issue && mergeCheckLine(issue) ? [mergeCheckLine(issue)] : []),
          ['Next', (rule && (rule.why === 'plan' || rule.why === 'writesAgain') && planGoing(record) ? planLine(record.plan) : '') + (n ? '<p class="inext">' + esc(n) + '</p>' : '') + (fixed && shown ? fixWords(shown) : '') + (fixed ? (n ? '<small class="muted">' + fixed + '</small>' : '<p>' + fixed + '</p>') : row && row.solution ? (n ? '<small class="muted">' : '<p>') + esc(row.solution) + (n ? '</small>' : '</p>') : '')]
        ],
        bar: side,
        more: (way.at ? '<div class="iprog">' + stepsHtml(way.steps, way.at) + '</div>' : '') +
          kv('What happened', row && row.context ? '<p>' + esc(row.context) + '</p>' : '') +
          kv('The fix', row && row.solution && fixed ? '<p>' + esc(row.solution) + '</p>' : '') + kv('What Claude did', claude)
      };
    })()
  });
}

/**
 * A line's face (pageFace.ts): with one Linear issue, its issue's face (pageIssues.ts issueFace), so the line's card
 * and the issue's card say the same; else what the line says, and what to do with it.
 */
function lineFace(o) {
  const { a, t, f, row, record, shown, pr, notes, why } = o;
  const issue = row && row.issue;
  if (issue) {
    const prs = fixPrList();
    const iway = issueWay(row, prs, notes, record);
    const way = { ...iway, pr: pr || iway.pr };
    const ud = userIssuesData();
    const face = issueFace(row, way, record, shown, notes, ud && ud.steps ? ud.steps[issue] : [], o.merge);
    const own = !!(a.issues && a.issues.length);
    // The line shows still after its fix merged: the reader acts, in the admin's own words, so there is no button.
    if (!o.asked && f && f.state === 'stuck') face.todo = esc('Tell Claude what to do, in the box below. The problem is still here after its fix merged.');
    // A nightly line whose fix merged is about the night before: the next night's tests check it.
    else if (!o.asked && own && f && f.state === 'merged') face.todo = esc('Nothing. The fix merged, and the next night of tests checks it.');
    return face;
  }
  const todo = {
    none: 'Nothing now. Claude files this problem as an issue within 15 minutes.',
    noise: 'Nothing. Claude looked and found nothing to fix.',
    person: (KINDS[a.key] && KINDS[a.key].act) || 'Do this yourself, on this page.',
    unreadable: 'Nothing. A refresh reads this part again.',
    count: 'Open the card of each issue, below.'
  }[why] || (f && f.state === 'merged' ? 'Nothing. The line goes when its check runs.' : f && f.state === 'open' && pr ? 'Read pull request ' + pr.number + ', then merge it.' : '');
  // A line of several issues, as a night of failed tests: its second sentence says what it means for people, not the cause.
  const several = why === 'count';
  return { see: several ? firstSaid(t.next) : '', why: several ? '' : firstSaid(t.next), fix: pr ? prLink(pr) + (f.state === 'merged' ? ' merged.' : '.') : '', todo: esc(todo) };
}

/** A part's lines as cards, above its picture and its numbers. */
function lineCards(alerts, group, part) {
  if (!alerts || !alerts.length) return '';
  return '<div class="icards lcards">' + alerts.map((a) => lineCard(Object.assign({ part }, a), group)).join('') + '</div>';
}

/** The lines' cards read the user issues and the pull requests: when those come, every section draws its cards again. */
function redrawLineCards() {
  for (const g of SECTIONS) {
    if (g.parts.includes('userissues')) continue;
    const p = g.parts.find((x) => results[x]);
    if (p) show(p, results[p]);
  }
}

// ---- opening a card from the Overview ----
let wantCard = null;
/** The card a link opened last, and when: it keeps its ring for 10 minutes, so the admin finds it again after the page draws again. */
let markedCard = null, markedAt = 0;
const MARK_MS = 10 * 60000;
/** Puts the ring back on the card a link opened, after a redraw, and takes it off every other card. */
function remark() {
  const on = markedCard && Date.now() - markedAt < MARK_MS ? markedCard : null;
  for (const x of document.querySelectorAll('.marked')) if (x.dataset.card !== on) x.classList.remove('marked');
  if (on) for (const x of document.querySelectorAll('[data-card]')) if (x.dataset.card === on) x.classList.add('marked');
}
/** Scrolls to the card the address names, opens its tab, and rings it; waits while its section loads. */
function focusCard() {
  remark();
  const v = view();
  if (!wantCard || v.name !== 'group') return;
  // An issue's address (#g/issues/LAN-123) opens it at the side of the Issues page (pageIssueList.ts).
  if (v.id === 'issues') { const issue = wantCard; wantCard = null; return ixShow(issue); }
  // The summary draws on the next frame, and looks for the card again then.
  if (sumQueued) return;
  // The card is in the page's summary (pageSummary.ts), or in All the details (a build in Where each build and update is).
  const box = $('card-' + v.id), ids = pageIds(v.id);
  const find = () => box && [...$('sum').querySelectorAll('[data-card]'), ...ids.flatMap((id) => [...$('card-' + id).querySelectorAll('[data-card]')])].find((x) => x.dataset.card === wantCard);
  let el = find();
  if (!el) {
    const g = { parts: SECTIONS.filter((s) => ids.includes(s.id)).flatMap((s) => s.parts) };
    // Every part answered and the card is not there: the line went (its check found it fixed).
    if (g.parts.every((p) => results[p]) && results.userissues) { say(resolvedCard(wantCard) ? 'That problem is resolved. It is in Resolved on the Overview.' : 'That problem is gone from this page. It is fixed.', ''); wantCard = null; }
    return;
  }
  const id = wantCard;
  // A tutorial video's cards are under its row's "waits for you" button (pageVideos.ts): open them.
  if (el.hidden && el.classList.contains('vcards')) {
    const b = document.querySelector('[aria-controls="' + el.id + '"]');
    if (b) { b.click(); el = find() || el; }
  }
  wantCard = null;
  if (el.hidden && el.dataset.tab) {
    const b = el.closest('.issues') && el.closest('.issues').querySelector('[data-itab="' + el.dataset.tab + '"]');
    if (b) b.click();
  }
  // On the User issues timeline (pageIssueLine.ts) the card list is hidden: the issue's card opens in its window over
  // the timeline, as a tap on its bar opens it (Caleb 12-16: a reply in the bell opened only the page).
  if (typeof ilMode !== 'undefined' && ilMode === 'line' && el.closest('.icards')) {
    markedCard = id; markedAt = Date.now(); ilMarked = markedAt;
    remark();
    holdFree();
    ilOpen(id);
    return;
  }
  // A card behind "Show the numbers" (a build in Where each build and update is): open what holds it.
  for (let d = el.parentElement; d; d = d.parentElement) if (d.tagName === 'DETAILS') {
    d.open = true;
    // A report that the filter leaves out (pageReports.ts): show them all.
    if (d.hidden && d.dataset.view) document.querySelector('[data-rptab="all"]').click();
  }
  // A user issue's card starts folded to one line (pageIssues.ts foldCard): open it.
  if (el.classList.contains('fold')) foldSet(el, true);
  if (box.contains(el) && box.classList.contains('collapsed')) setOpen(v.id, true);
  el.classList.add('hit');
  markedCard = id; markedAt = Date.now();
  remark();
  holdFree();
  el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  setTimeout(() => el.classList.remove('hit'), 4000);
}

// A tap anywhere on an Overview row opens its card; its links and buttons keep their own work.
document.addEventListener('click', (e) => {
  const row = e.target.closest && e.target.closest('.alert[data-href]');
  if (!row || e.target.closest('a, button, summary, input, textarea, select, svg.mini, .chart')) return;
  if (getSelection && String(getSelection())) return;
  location.hash = row.dataset.href.replace(/^#/, '');
});
`;
