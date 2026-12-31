/**
 * Your questions (#g/questions): one list of every thing on the ops dashboard that waits for the answer of a person
 * (docs/decisions/2026-12-31-one-list-with-all-the-questions.md; docs/admin.md "Your questions"). Caleb Koster,
 * 2026-12-31, after he answered 24 questions in 20 minutes on a page with one picture, one question, Yes, No and a
 * text box for each: "Yes have the pictures there with buttons, but keep the remaining systems for the cards like
 * having conversations with claude, the flowchart image showing issue progress and stages, and so on".
 *
 * The list has no store and no rule of its own. It reads what the other pages read: the user issues that wait on a
 * person (pageIssues.ts issueWay), the research team's items (pageResearch.ts researchWay), Claude's suggestions about
 * the tutorial videos (sources/videos.ts), and each open pull request of the team that is in none of them. An answer
 * is the message or the tap that the full card sends today, so the watch acts on it in the same way. The title opens
 * the full card, with the talk, the dots and the details.
 *
 * An answer goes 5 seconds after the tap, so that Undo can really take it back: a Yes puts a change live for every
 * team. The answered card stays in its place until the next visit. Changes that merge by themselves after a day
 * (sources/fixes.ts mergesAt) are no questions: they stand under the list, each with one button, Stop it.
 * Plain JavaScript run inside page.ts's script; everything shown is escaped.
 */

/** The look, inside page.ts's style element. */
export const QUESTIONS_CSS = String.raw`
#questionsv { max-width: 860px; margin: 0 auto; }
.yqlist { display: grid; gap: 18px; }
.yqcard { display: grid; gap: 14px; padding: 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--card); min-width: 0; }
.yqcard h3 { margin: 0; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
.yqcard h3 a { display: inline-flex; align-items: center; min-height: 48px; color: var(--ink); text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 4px; }
.yqcard h3 a:hover, .yqcard h3 a:focus-visible { text-decoration-color: currentColor; }
.yqtop small { display: block; color: var(--muted); font-size: 13px; }
.yqcard p { margin: 0; overflow-wrap: anywhere; }
.yqnone { padding: 14px; border: 1px dashed var(--line); border-radius: 12px; color: var(--muted); font-size: 14px; }
.yqtext { display: grid; gap: 6px; } .yqtext .yqsaid { font-size: 15px; line-height: 1.45; }
.yqask { font-size: 19px; line-height: 1.35; font-weight: 700; } .yqwhy { font-size: 14px; color: var(--ink2); }
.yqnames { margin: 0; display: grid; gap: 4px; font-size: 13px; color: var(--muted); } .yqnames > div { display: block; } .yqnames dt { display: inline; font-weight: 600; } .yqnames dd { display: inline; margin: 0; }
.yqgo { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.yqgo.ways { grid-template-columns: minmax(0, 1fr); }
.yqgo button { min-height: 60px; padding: 10px 14px; font-size: 17px; line-height: 1.3; white-space: normal; overflow-wrap: anywhere; }
.yqgo.ways button { font-size: 15px; text-align: start; }
.yqgo button small { display: block; margin-top: 2px; font-size: 13px; font-weight: 400; color: inherit; }
.yqtell { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 10px; align-items: end; }
.yqtell label, .yqtell .yqwith { grid-column: 1 / -1; font-size: 13.5px; } .yqtell label { font-weight: 600; }
.yqtell textarea { min-height: 48px; width: 100%; resize: vertical; } .yqtell textarea.wide { grid-column: 1 / -1; }
.yqtell button { min-height: 48px; }
.yqwith { display: none; color: var(--ink2); } .yqtell:has(textarea:not(:placeholder-shown)) .yqwith { display: block; }
.yqdone { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; padding: 14px; border-radius: 12px; background: var(--greenbg); color: var(--ink); min-height: 60px; }
.yqdone > span { flex: 1 1 260px; min-width: 0; } .yqdone b { display: block; } .yqdone button { min-height: 48px; }
.yqcard .yqbad { padding: 12px 14px; border-radius: 12px; background: var(--redbg); color: var(--red); font-weight: 600; }
.yqlater { margin-top: 34px; } .yqlater > h2 { margin: 0 0 2px; font-size: 20px; } .yqlater > p { margin: 0 0 14px; color: var(--ink2); }
.yqwhen { font-size: 17px; font-weight: 700; }
.yqfew a { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 14px; min-height: 48px; padding: 10px 14px; border-top: 1px solid var(--line); color: var(--ink); text-decoration: none; }
.yqfew a:first-child { border-top: 0; } .yqfew a:hover, .yqfew a:focus-visible { background: var(--soft); }
.yqfew b { flex: 1 1 260px; min-width: 0; font-weight: 600; overflow-wrap: anywhere; } .yqfew small { color: var(--muted); font-size: 13px; } .yqfew a.yqall { color: var(--primary); font-weight: 600; }
@media (prefers-color-scheme: dark) { .yqgo button.primary { color: #16102b; } }
@media (max-width: 560px) { .yqcard { padding: 14px 12px; } .yqgo button { padding: 10px 8px; } }
`;

/** The page's place, inside page.ts's #board. */
export const QUESTIONS_HTML = String.raw`    <div id="questionsv" hidden></div>`;

/** The first questions on the Overview, inside its markup (pageOverview.ts). */
export const QUESTIONS_FEW_HTML = String.raw`<section class="sblock" id="ov-questions" aria-labelledby="ov-questions-h" hidden>
        <div class="sh"><h2 id="ov-questions-h">Your questions</h2><span class="cnt watch" id="ov-questions-n" hidden></span><span class="sp"></span></div>
        <div class="yqfew" id="start-questions"></div>
      </section>`;

/** Pure: apps/admin/test/questions.test.ts runs these with new Function, after pageFace.ts FACE_LOGIC. */
export const QUESTIONS_LOGIC = String.raw`
/** The order: what can hurt a translation team first (a research item's severity; 2 for a change that is ready), then the rest. */
const YQ_RANK = { critical: 0, high: 1, ready: 2, ask: 3, medium: 4, low: 5, video: 6, other: 7 };
/** How long an answer waits before it goes, so that Undo can take it back. */
const YQ_UNDO_MS = 5000;
/** What No sends about a change that waits, and about an issue with no change. Claude then closes both (docs/agent-team.md). */
const YQ_NO_CHANGE = { text: 'No. Do not merge this. Close the pull request and the issue.', then: 'Claude closes it. The app stays as it is.' };
const YQ_NO_ISSUE = { text: 'No. Do not work on this. Close the issue.', then: 'Claude closes the issue. Nothing changes.' };
/** Names a person does not see in the app, with what each is. A card explains the ones in its own words. */
const YQ_NAMES = [
  [/\bpull requests?\b/i, 'Pull request', 'a change that waits to go into the app.'],
  [/\bmerge[sd]?\b/i, 'Merge', 'to put a change into the app.'],
  [/\bdatabase\b/i, 'Database', 'where LangQuest keeps the work of every team.'],
  [/\bmigrations?\b/i, 'Migration', 'a change to how the database keeps the work.'],
  [/\bservers?\b/i, 'Server', 'the computer that each phone sends its work to.'],
  [/\bsync(s|ed|ing)?\b/i, 'Sync', 'a phone sends its work and gets the work of others.'],
  [/\bcache[sd]?\b/i, 'Cache', 'a copy that the app keeps, so that it opens faster.'],
  [/\bAPI\b/, 'API', 'the way that one program asks another one for something.'],
  [/\bLinear\b/, 'Linear', 'the list where LangQuest keeps its issues.'],
  [/\bGitHub\b/, 'GitHub', 'the place where LangQuest keeps its code.'],
  [/\bthe watch\b/i, 'The watch', 'the look at new problems that starts every 15 minutes.'],
  [/\bnightly\b/i, 'Nightly', 'the tests that run each night.'],
  [/\bstaging\b/i, 'Staging', 'a copy of LangQuest for tests. No team uses it.']
];
/** The names in a card's words, each with what it is: at most four, so that the card stays short. */
const yqNames = (text) => YQ_NAMES.filter(([re]) => re.test(String(text || ''))).slice(0, 4).map(([, name, is]) => ({ name, is }));

/** What a file that always waits for a person changes (scripts/agent-team.mjs refusalOf), in one sentence. */
function yqPathSaid(why) {
  const file = String(why || '').split(' ')[0];
  const parts = [
    [/size limit/, why, 'It makes the web app larger.'],
    [/^supabase\/|\.sql$/, file, 'It changes the database.'],
    [/tutorials\//, file, 'It changes a tutorial video.'],
    [/^\.github\/|^scripts\//, file, 'It changes the tools that Claude works with.'],
    [/sign|auth|session/i, file, 'It changes how people sign in.'],
    [/sync|outbox|transport/i, file, 'It changes how phones send and get work.'],
    [/permission|privilege|roles?\b/i, file, 'It changes who may do what.'],
    [/privacy|diagnostic/i, file, 'It changes what the app records about its use.'],
    [/^server\/|worker\/|\/server\//, file, 'It changes the server.']
  ];
  const hit = parts.find(([re, of]) => re.test(String(of || '')));
  return hit ? hit[2] : 'It changes a part of LangQuest that always waits for a person.';
}
/** Why a question is a person's, in one sentence: from the reason of Claude's record (server/userIssues.ts FIX_REASONS) and its words. */
function yqWhy(reason, why) {
  const own = firstSaid(why);
  // Claude's own words when they are one plain sentence: no file, no code, at most a line of the card's face.
  const plain = own && faceWords(own) <= FACE_LIMITS.line && !/[\x60_{}<>]|\w\/\w|[a-z]\.[a-z]{2,4}\b/.test(own) ? own : '';
  if (reason === 'paths') return yqPathSaid(why);
  if (reason === 'review') return plain || 'Claude wants a person to look at this change.';
  return { mode: 'Claude asks a person before each change goes live.', decision: 'It needs a choice that only a person can make.', reviewer: 'A second Claude read the change and wants a person to look.',
    instruction: 'You asked to see it before it goes live.', checks: 'A test of this change failed.', cause: 'Nothing shows yet that this change works.', unconfirmed: 'Claude did not prove the cause.',
    app: 'Claude could not finish it without a person.', stalled: 'Claude tried to finish it, and could not.', claimed: 'A developer took this issue, so Claude only suggests the change.',
    not_a_bug: 'Only a person closes an issue that Claude calls no bug.' }[reason] || plain || 'Claude stopped here and waits for a person.';
}
/** Claude's question with numbered ways: the words before way 1, and the question in them. */
function yqLead(why) {
  const t = String(why || '').replace(/\s+/g, ' ').trim(), at = t.search(/(^|\s)1[.)]\s/), all = sentencesOf(at < 0 ? t : t.slice(0, at));
  const last = all[all.length - 1] || '', asks = /\?["'”’)]*$/.test(last);
  return { said: (asks ? all.slice(0, -1) : all).join(' ').replace(/:$/, '.'), ask: asks ? last : '' };
}
/** What a fix changes, as a sentence: the record can start it with a small letter. */
const yqCap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** Whether a question takes Yes or No: it starts with a verb and offers no second way. */
const yqYesNo = (ask) => /^(do|does|did|is|are|was|must|should|shall|can|could|may|will|would|has|have)\b/i.test(ask) && !/\bor\b/i.test(ask);

/**
 * The question of one issue that waits on a person, or null when no person has to answer. The same order as the
 * card's What to do (pageFace.ts issueNext), so the list and the card never ask two different things.
 *
 * o: issue, title, href, at (when it began), way (issueWay, researchWay: a question only when its tab is 'you'), pr (its
 * open pull request), fix (the team's record), proven, canMerge (the card has the Merge button), offer, gone, item (a research item), choice(c) (the text
 * of a choice of it), note (the last message), stopped (a person tapped Stop it, and the watch did not run since).
 */
function yqAsk(o) {
  const fix = o.fix || null, pr = o.pr || null, n = pr && pr.number ? pr.number : null, reason = fix && fix.reason, item = o.item || null;
  const row = { id: o.issue, issue: o.issue, title: o.title, href: o.href, at: (fix && fix.at) || o.at || '', pr: n, fix, gone: !!o.gone, said: '', why: yqWhy(reason, fix && fix.why), rank: item && item.severity ? item.severity : 'ask', no: n ? YQ_NO_CHANGE : YQ_NO_ISSUE };
  const live = 'It goes live when its tests pass.';
  const change = firstSaid(fix && fix.card && fix.card.solution);
  if (o.stopped && n) return { ...row, at: o.note.at, rank: row.rank === 'ask' ? 'ready' : row.rank, ask: 'Do you want this change?', said: 'Stopped. It waits for your Yes.', change, why: 'You stopped it.', yes: { text: 'merge it', then: live }, merges: true };
  const way = o.way || {};
  if (way.tab !== 'you') return null;
  // What Claude said to the last message, so an answer that comes back here is not lost in the full card.
  const reply = o.note && o.note.state === 'answered' ? firstSaid(o.note.answer) : '';
  if (o.note && o.note.state === 'stopped') row.said = 'Claude did not act on your last message. Answer again.';
  else if (reply && faceWords(reply) <= FACE_LIMITS.line) row.said = 'Claude answered you: ' + reply;
  const ready = !!n && !!o.canMerge && o.proven !== false;
  // A video's own card asks its question (yqVideo).
  if (way.why === 'video') return null;
  if (way.why === 'outage') return { ...row, pr: null, ask: 'Must Claude repair this?', said: 'The fix merged and did not go live.', why: 'Claude does not start again without a person.', yes: { text: 'The last fix did not go live: its deploy failed. Find why, and repair it.', then: 'Claude repairs it.' }, no: YQ_NO_ISSUE };
  if (way.over && !n) {
    const next = overNext(way.over, o.issue);
    return { ...row, ask: 'Must Claude try again?', said: 'Pull request ' + way.over + ' is not open now, but the issue is open.', why: 'Claude does not start again without a person.', yes: { text: next.ask.text, then: 'Claude tries again.' }, no: YQ_NO_ISSUE };
  }
  if (o.offer && !(ready && !pr.conflict)) return { ...row, ask: 'Must Claude make this change?', said: o.offer, why: 'Claude offers this, and waits for your Yes.', yes: { text: ('Make this change: ' + o.offer).slice(0, 2000), then: 'Claude makes this change.' }, no: { text: 'No. Do not make this change.', then: 'Claude leaves it as it is.' } };
  if (n) {
    if (pr.conflict && ready) return { ...row, rank: row.rank === 'ask' ? 'ready' : row.rank, ask: 'Do you want this change?', change, said: 'The app changed since Claude wrote it.',
      yes: { text: 'Merge it. First write it again on the newest code: pull request ' + n + ' no longer fits it.', then: 'Claude first writes it again on the newest code. Then it goes live.' }, merges: true };
    if (pr.conflict && (pr.team || fix)) return { ...row, ask: 'Must Claude write this change again?', change, said: 'The app changed since Claude wrote it.',
      yes: { text: 'Write the fix again on the newest code. Pull request ' + n + ' no longer fits it.', then: 'Claude writes it again. Then it asks you.' } };
    if ((pr.checks === 'failed' || reason === 'checks') && (pr.team || fix)) return { ...row, ask: 'Must Claude repair this change?', change, why: 'A test of this change failed.',
      yes: { text: 'Fix the failed checks of pull request ' + n + '.', then: 'Claude repairs it. Then it asks you.' } };
    if (o.proven === false && fix) return { ...row, ask: 'Must Claude prove this change first?', change, why: 'Nothing shows yet that this change works.', yes: { text: proveAsk(n).text, then: 'Claude proves it. Then it asks you.' } };
    if (o.canMerge) return { ...row, rank: row.rank === 'ask' ? 'ready' : row.rank, ask: 'Do you want this change?', change, yes: { text: 'merge it', then: live }, merges: true };
    // A pull request that the team's record does not have: Claude cannot say what a Yes does, so there is only the box.
    return { ...row, rank: 'other', ask: 'What must happen with this change?', change: change || pr.title || '', why: pr.team ? 'Claude has no record of this change, so a Yes cannot make it live.' : 'A person wrote this change, so Claude does not make it live.', yes: null, no: null };
  }
  if (item && item.ask && !o.note) return { ...row, at: o.at || '', ask: 'Which one do you want?', why: item.ask.why || 'It needs a choice that only a person can make.', yes: null, no: null, ways: item.ask.choices.map((c, i) => ({ label: c.label, small: c.then || '', pick: i === 0, text: o.choice(c).slice(0, 2000) })) };
  if (reason === 'decision') {
    const ways = waysOf(fix.why), lead = yqLead(fix.why);
    if (ways.length) return { ...row, ask: lead.ask || 'Which way must Claude take?', said: lead.said, yes: null, no: null, ways: ways.map((w, i) => ({ label: w, small: '', pick: false, text: ('Do way ' + (i + 1) + ': ' + w).slice(0, 2000) })) };
    const plain = lead.ask && yqYesNo(lead.ask);
    return { ...row, ask: lead.ask || 'What must Claude do?', said: lead.said, yes: plain ? { text: 'Yes. You asked: ' + lead.ask, then: 'Claude goes on with your Yes.' } : null, no: plain ? { text: 'No. You asked: ' + lead.ask, then: 'Claude goes on with your No.' } : null };
  }
  const close = (as) => ({ close: as, then: 'The issue closes. Nothing changes in the app.' });
  if (reason === 'not_a_bug') return { ...row, ask: 'Must this issue close?', said: 'Claude found no bug. ' + firstSaid(fix.why), yes: close('canceled'), no: { text: 'No. This is a real problem. Look at it again.', then: 'Claude looks at it again.' } };
  if (o.gone) return { ...row, ask: 'Must this issue close?', said: 'The problem does not show now.', why: 'Claude did not end the problem itself, so a person says that it is over.', yes: close('completed'), no: { text: 'No. Keep this issue open, and find the cause.', then: 'Claude looks for the cause again.' } };
  if (way.why === 'noAnswer' || (fix && /ended before it wrote its verdict/.test(fix.why || ''))) return { ...row, ask: 'Must Claude try again?', said: 'Claude stopped before it had an answer.', why: 'Claude does not start again without a person.', yes: { text: 'Try again: your last run ended before it wrote its verdict.', then: 'Claude tries again.' } };
  const tries = planStopped(fix) ? Number(fix.plan.tries) || PLAN_TRIES : 0;
  return { ...row, ask: 'Must Claude try again?', said: tries ? 'Claude stopped after ' + tries + ' tries.' : firstSaid(fix && fix.why) || row.said, why: tries ? 'Claude does not start again without a person.' : yqWhy(reason, ''), yes: { text: 'Try again: find the cause, prove it, and write the fix.', then: 'Claude tries again.' } };
}

/** The question of a suggestion about a tutorial video (sources/videos.ts, kind approve): the taps of its own card. */
function yqVideo(a, parts) {
  const s = a.suggestion, why = firstSaid(s.waits && s.waits.why);
  const id = 'video:' + s.id, accept = { kind: 'tutorial-suggestion', id: s.id, decision: 'accept', detail: null, reason: null };
  const row = { id, issue: (a.problem && a.problem.issue) || s.issue || '', title: a.title, at: a.at || '', pr: null, fix: null, rank: 'video', sid: a.sid || s.id, pictures: a.pictures || [], said: firstSaid(parts[0]), why: why || 'More than one answer is right, so a person chooses.', video: { id: s.id, parts, app: !!a.fixApp },
    no: { calls: [{ ...accept, decision: 'reject' }], then: a.fixApp ? 'Claude leaves the app as it is.' : 'Claude leaves the video as it is.' } };
  if (a.fixApp) return { ...row, ask: 'Must Claude repair this in the app?', yes: { calls: [{ kind: 'tutorial-fix', id: s.id, askFirst: false }], then: 'Claude repairs the app and films the video again.' } };
  if (s.kind === 'code') return { ...row, ask: 'Must this become an issue?', yes: { calls: [accept], then: 'It becomes an issue.' } };
  if (s.kind === 'new') return { ...row, ask: 'Do you want this new video?', yes: { calls: [accept], then: 'LangQuest keeps it as accepted.' } };
  return { ...row, ask: 'Must Claude change the video like this?', yes: { calls: [accept], then: 'Claude changes the video.' } };
}
/** A suggestion's words with the person's own in them, before its technical part (pageOpsVideos.ts detailParts). */
function yqDetail(parts, words) {
  const own = '\n\nThe admin adds: ' + words, tech = parts[1] ? '\n\nFor the fix: ' + parts[1] : '';
  return parts[0].slice(0, Math.max(0, 4000 - own.length - tech.length)) + own + tech.slice(0, 4000 - own.length);
}

/**
 * What an answer sends, and what the card says then. how: 'yes', 'no', 'words' (Send), or 'way0', 'way1'…
 * words: what the person typed. Words with a Yes to a change that waits are a change to it: Claude makes that first,
 * and nothing goes live before a new Yes, so the message must never read as "merge it" (scripts/agent-team.mjs
 * saysMerge, saysAskFirst). null when there is nothing to send.
 */
function yqAnswer(q, how, words) {
  const w = String(words || '').trim().slice(0, 1800);
  const out = (said, now, note, calls) => ({ said, now, words: w, note: note ? note.slice(0, 2000) : '', calls: calls || [{ kind: 'user-issue-note', issue: q.issue, text: note.slice(0, 2000) }] });
  if (how === 'words') return w && !q.video ? out('You wrote to Claude.', 'Claude reads your words and does what they say.', w) : null;
  const way = /^way\d+$/.test(how) ? (q.ways || [])[Number(how.slice(3))] : null;
  if (way) return out('You chose: ' + way.label.replace(/\.$/, '') + '.', 'Claude goes on with your choice.', way.text + (w ? '\nAnd this: ' + w : ''));
  const pick = how === 'yes' ? q.yes : how === 'no' ? q.no : null;
  if (!pick) return null;
  const said = how === 'yes' ? 'You said Yes.' : 'You said No.';
  if (q.video) {
    if (!w) return out(said, pick.then, '', pick.calls);
    if (how === 'no') return out(said, pick.then + ' Claude reads your words.', '', [{ ...pick.calls[0], reason: w.slice(0, 500) }]);
    const detail = yqDetail(q.video.parts, w);
    return out(said, pick.then + ' Your words go with it.', '', q.video.app ? [{ kind: 'tutorial-suggestion', id: q.video.id, decision: 'edit', detail, reason: null }, pick.calls[0]] : [{ ...pick.calls[0], detail }]);
  }
  // Close needs no Claude; with words, Claude reads them and closes the issue.
  if (pick.close) return w ? out(said, 'Claude reads your words and closes the issue.', 'Yes. Close this issue. ' + w) : out(said, pick.then, '', [{ kind: 'issue-close', issue: q.issue, as: pick.close }]);
  if (how === 'yes' && q.merges && w) return out(said, 'Claude makes your change first. Then it asks you again.', 'Yes to pull request ' + q.pr + ', but first do this: ' + w + '\nThen show me the result, and wait for my yes.');
  // A No closes the issue of the question; Claude decides about the others that the same pull request fixes.
  const others = how === 'no' && yqAlso(q) ? ' It is also the pull request of ' + yqAlso(q) + ': close each that needs no other fix.' : '';
  return out(said, pick.then, pick.text + others + (w ? '\n' + (how === 'no' ? 'Why: ' : 'And this: ') + w : ''));
}

/** The questions, each once, in their order: what can hurt a team first, then the one that waits longest. */
function yqSort(rows) {
  const seen = new Set(), rank = (r) => YQ_RANK[r.rank] ?? 3;
  return rows.filter(Boolean).sort((a, b) => rank(a) - rank(b) || String(a.at || '9').localeCompare(String(b.at || '9')))
    .filter((r) => { const k = r.issue || r.id; if (seen.has(k)) return false; seen.add(k); return true; });
}
/**
 * One row for each pull request, also when it fixes several issues (1743 for LAN-694 to LAN-698, 2026-12-31): the
 * first keeps the others in also. rows: in their order. goes: the pull requests a person answered on one of their issues.
 */
function yqByPr(rows, goes) {
  const by = new Map();
  return rows.filter((r) => {
    if (!r.pr) return true;
    if (goes && goes.has(Number(r.pr))) return false;
    const first = by.get(Number(r.pr));
    if (first) { first.also.push(r.issue); return false; }
    by.set(Number(r.pr), r);
    r.also = [];
    return true;
  });
}
/** The other issues of a question's pull request, in words: "LAN-695 and LAN-696". '' for none. */
const yqAlso = (r) => (r.also && r.also.length ? (r.also.length > 1 ? r.also.slice(0, -1).join(', ') + ' and ' : '') + r.also[r.also.length - 1] : '');
/** What a question waits for, in the Overview's row. */
const yqState = (q) => (q.yes && q.no ? 'Yes or No' : q.ways ? 'Your choice' : 'Your words');
/** When a change that merges by itself does so: "Merges tomorrow, 9:00 PM". */
function yqMerges(iso, now) { const w = mergesDay(iso, now); return w ? 'Merges ' + w[0] + ', ' + w[1] : 'Merges at the next run of the watch'; }
/** The line under the page's title. */
function yqVerdict(n, later) {
  return { tone: n ? 'watch' : 'ok', text: (n ? n + (n === 1 ? ' question waits' : ' questions wait') + ' for you.' : 'No question waits for you.') + (later ? ' ' + later + (later === 1 ? ' change merges' : ' changes merge') + ' without you.' : '') };
}
`;

/** Reads the questions from what the page holds, draws them and sends the answers; uses the page's helpers. */
export const QUESTIONS_SCRIPT = String.raw`
/** The answers of this visit, by question: { state: 'held' | 'sending' | 'sent' | 'failed', ...yqAnswer, row, at, timer, more, why }. */
const YQ_SENT = new Map();
/** The changes a person stopped on this visit: each stays in its place under the list, now as a question. */
const YQ_STOPS = new Set();
/** The questions the page showed last, by id, so that an answered card keeps its words after the parts are read again. */
let yqShown = new Map(), yqKept = null, yqWant = '';
/** The parts the list is made from, and their names when one cannot be read. */
const YQ_PARTS = [['userissues', 'the user issues'], ['research', 'the research items'], ['videos', 'the video suggestions']];

/**
 * Every question and every change that merges by itself, from the parts the page already loads. loading: a part has not
 * answered, so the list would change under the reader. unread: the parts that could not be read.
 */
function yqRead() {
  const ud = userIssuesData(), rd = researchNow(), fixes = (ud && ud.fixes) || {}, prs = readPrs();
  const sent = notesWithSends((ud && ud.notes) || {}, SENDS) || {};
  const rows = [], later = [], done = new Set(), goesPr = new Set();
  // An open pull request by its number. While the pull requests cannot be read, the record's number stands for it.
  const prOf = (n) => prs.find((p) => p.state === 'open' && Number(p.number) === Number(n)) || (n && !(fixData && fixData.state === 'ok') ? { number: Number(n), state: 'open', team: true } : null);
  /** Where an open issue is that has no row of its own here (pageIssues.ts issueWay). */
  const ruledWay = (issue, list, fix) => { const way = ruleOf(issue); return way ? issueWay({ issue, way }, list, [], fix) : null; };
  /** One issue, by its way: a question, a change that merges by itself, or neither. */
  const take = (o) => {
    if (!o.issue || done.has(o.issue)) return;
    const notes = o.notes || [], note = notes[notes.length - 1] || null, pr = o.pr && o.pr.state !== 'merged' ? o.pr : null;
    const goes = notes.some((x) => x.state === 'waiting' || x.state === 'working' || (x.local && x.state === 'sending'));
    const stop = !!note && String(note.text || '').trim() === STOP_ASK.text, sending = !!note && note.state === 'sending';
    const at = (pr && o.way.later) || '';
    if (at && (!goes || (stop && sending))) { later.push({ id: o.issue, issue: o.issue, title: o.title, href: o.href, pr: pr.number, fix: o.fix, change: firstSaid(o.fix && o.fix.card && o.fix.card.solution) || pr.title || '', at, stopping: sending }); done.add(o.issue); return; }
    const stopped = goes && stop && !sending && !!pr;
    // Claude acts now: on the person's last message, or on what the daily check found.
    if ((goes && !stopped) || o.way.why === 'again') { done.add(o.issue); if (pr) goesPr.add(Number(pr.number)); return; }
    const shown = fixFor(o.fix, pr), proof = pr ? fixProof(shown) : null;
    const q = yqAsk({ ...o, pr, fix: shown || (pr ? null : o.fix), note, stopped, proven: pr && shown ? !!(proof && proof.state === 'proven') : undefined, canMerge: !!pr && (!!o.merge || !!mergeButton(o.issue, shown, notes)), offer: offerOf(o.issue, notes), choice: choiceText });
    if (q) { rows.push(q.issue && o.sid ? { ...q, sid: o.sid } : q); done.add(o.issue); }
  };
  // The research items first: an item that is also a user issue keeps its severity, so what can hurt a team stays first.
  for (const item of (rd && rd.items) || []) {
    const fix = item.issue ? (rd.fixes || {})[item.issue] || fixes[item.issue] || null : null;
    const notes = item.issue ? sent[item.issue] || (rd.notes || {})[item.issue] || [] : [];
    const way = researchWay(item, []);
    if (item.issue && way.tab !== 'fixed' && way.tab !== 'reject') take({ issue: item.issue, title: item.title, href: cardHref('research', 'research:' + item.tag), at: item.firstAt, way, pr: way.pr ? prOf(way.pr.number) : null, fix, notes, item });
  }
  for (const w of issueWays() || []) {
    const r = w.row;
    if (r.issue && w.way.tab !== 'closed') take({ issue: r.issue, title: r.title || firstSaid(r.problem) || r.issue, href: cardHref('userissues', r.issue), at: r.firstAt, way: w.way, pr: w.way.pr && w.way.pr.number ? w.way.pr : null, fix: w.fix, notes: sent[r.issue] || [], gone: r.gone });
  }
  for (const a of (VIDEOS && VIDEOS.admin) || []) {
    if (a.kind === 'approve' && a.who === 'you' && a.suggestion) rows.push({ ...yqVideo(a, detailParts(a.suggestion.detail)), href: cardHref('tutorials', cardId(a)) });
    else if (a.kind === 'appFix' && a.app && a.app.issue) {
      const fix = fixes[a.app.issue] || null, way = ruledWay(a.app.issue, prs, fix);
      if (way && way.pr) take({ issue: a.app.issue, title: a.title, href: cardHref('tutorials', cardId(a)), sid: a.sid, at: a.at, way, pr: way.pr, fix, notes: sent[a.app.issue] || [], merge: way.tab === 'you' && !fix });
    }
  }
  // An issue that is on no page's list (a nightly test's, or one that a person made) and waits still: it comes last, with
  // the address of its issue. One with no record of the team and no pull request has no question that the page can ask.
  for (const issue of Object.keys((ud && ud.ways) || {})) {
    const fix = fixes[issue] || null, way = done.has(issue) ? null : ruledWay(issue, prs, fix);
    if (way && (way.pr ? fix && Number(fix.pr) === Number(way.pr.number) : fix && way.tab === 'you')) take({ issue, title: (fix.card && fix.card.title) || (way.pr && way.pr.title) || issue, href: '#g/issues/' + encodeURIComponent(issue), at: fix.at, way, pr: way.pr, fix, notes: sent[issue] || [] });
  }
  const failedPart = ([p]) => results[p] && results[p].state === 'error';
  return { rows: yqByPr(yqSort(rows), goesPr), later: yqByPr(later.sort((a, b) => String(a.at).localeCompare(String(b.at)))), loading: YQ_PARTS.some(([p]) => !results[p]) || !fixData,
    unread: YQ_PARTS.filter(failedPart).map(([p, name]) => ({ part: p, name, error: results[p].error || '' })).concat(fixData && fixData.state === 'error' ? [{ part: 'userissues', name: 'the changes that wait', error: fixData.error || '' }] : []) };
}
/** The same, read once for the menu, the Overview and the page when they draw together. */
function yqNow() {
  if (!yqKept) { yqKept = yqRead(); setTimeout(() => { yqKept = null; }, 0); }
  return yqKept;
}
/** Whether a question has an answer from this visit that goes or went. One that Claude gave back since counts again. */
function yqAnswered(id) { const a = YQ_SENT.get(id); return !!a && a.state !== 'failed'; }
const yqOpen = () => yqNow().rows.filter((r) => !yqAnswered(r.id));
/** The menu line's number. A list that cannot be read must not stop the menu. */
function yqCount() { try { return yqNow().loading ? null : yqOpen().length; } catch { return null; } }

/** The picture of a question: the drawing of its issue, else the pictures before and after or of the film, else one honest line. */
function yqPicture(r) {
  const drawn = r.issue ? issuePicture(r.issue, { fixed: !!r.pr, over: !!r.gone }) : '';
  return drawn || (r.pictures && r.pictures.length ? pictureStrip(r.pictures) : '') || (r.issue ? fixPictures(r.fix, r.issue, !!r.pr, null) : '') ||
    '<p class="yqnone">No picture yet.' + (r.issue ? ' Claude draws new ones when they wait.' : '') + '</p>';
}
const yqTitle = (r, small) => '<div class="yqtop"><h3><a href="' + esc(r.href) + '" data-yqopen="' + esc(r.id) + '">' + esc(r.title) + '</a></h3><small>' + small + '</small></div>';
const yqNamesHtml = (text) => { const l = yqNames(text); return l.length ? '<dl class="yqnames" aria-label="Names on this card">' + l.map((x) => '<div><dt>' + esc(x.name) + ':</dt> <dd>' + esc(x.is) + '</dd></div>').join('') + '</dl>' : ''; };
/** Under a question after its answer: what was said, what happens now, and Undo while it can still take the answer back. */
function yqDoneHtml(r, a) {
  const id = esc(r.id);
  const now = a.state === 'held' ? 'It goes in 5 seconds. ' + a.now : a.state === 'sending' ? 'Sending…' : a.now + (a.more ? ' ' + a.more : '');
  return '<div class="yqdone" role="status"><span><b>' + esc(a.said) + '</b>' + esc(now) + '</span>' + (a.state === 'held' ? '<button type="button" data-yqundo="' + id + '">Undo</button>' : '') + '</div>';
}
/** The buttons and the text box of a question. */
function yqButtons(r) {
  const id = esc(r.id);
  const button = (how, label, small, first) => '<button type="button"' + (first ? ' class="primary"' : '') + ' data-yq="' + id + '" data-yqdo="' + how + '">' + esc(label) + (small ? '<small>' + esc(small) + '</small>' : '') + '</button>';
  const group = (cls, inside) => '<div class="yqgo' + cls + '" role="group" aria-labelledby="yqa-' + id + '">' + inside + '</div>';
  const go = r.ways ? group(' ways', r.ways.map((w, i) => button('way' + i, w.label + (w.pick ? ' (the team\'s pick)' : ''), w.small, w.pick)).join(''))
    : r.yes && r.no ? group('', button('yes', 'Yes', r.yes.then, true) + button('no', 'No', r.no.then, false)) : '';
  const words = r.merges ? 'With your words, Yes means: Claude makes your change first, and then asks you again.' : r.yes || r.ways ? 'Your words go with the button that you tap.' : '';
  return go + '<div class="yqtell"><label for="yqt-' + id + '">' + (r.video ? 'Your words, with Yes or No' : go ? 'Or tell Claude what to do' : 'Tell Claude what to do') + '</label>' +
    '<textarea id="yqt-' + id + '"' + (r.video ? ' class="wide"' : '') + ' rows="2" maxlength="1800" placeholder="Write here"></textarea>' + (r.video ? '' : '<button type="button" data-yq="' + id + '" data-yqdo="words">Send</button>') +
    (words ? '<small class="yqwith">' + esc(words) + '</small>' : '') + '</div>';
}
function yqCard(r) {
  const a = YQ_SENT.get(r.id), waits = howLong(r.at), pic = yqPicture(r);
  // The change in one sentence, when no drawing says it already.
  const said = [r.said, r.change && !pic.includes('class="dw-say"') ? yqCap(r.change) : ''].filter(Boolean).join(' ');
  const seen = [r.title, said, r.ask, r.why].concat((r.ways || []).map((w) => w.label + ' ' + w.small), r.yes ? r.yes.then : '', r.no ? r.no.then : '').join(' ');
  return '<article class="yqcard" data-card="' + esc('yq:' + r.id) + '">' + yqTitle(r, esc([r.issue, waits ? 'Waits ' + waits : ''].filter(Boolean).join(' · '))) + pic +
    '<div class="yqtext">' + (said ? '<p class="yqsaid">' + esc(said) + '</p>' : '') + '<p class="yqask" id="' + esc('yqa-' + r.id) + '">' + esc(r.ask) + '</p><p class="yqwhy"><b>Why you:</b> ' + esc(r.why) + '</p>' + (yqAlso(r) ? '<p class="yqwhy"><b>Also for:</b> ' + esc(yqAlso(r)) + '. It is the same change.</p>' : '') + '</div>' + yqNamesHtml(seen) +
    (a && a.state === 'failed' ? '<p class="yqbad" role="alert">' + esc('Not sent: ' + a.why) + '</p>' : '') + (a && a.state !== 'failed' ? yqDoneHtml(r, a) : yqButtons(r)) + '</article>';
}
/** A change that merges by itself: its picture, what changes, when, and the one button that keeps it. */
function yqLaterCard(r) {
  return '<article class="yqcard" data-card="' + esc('yq:' + r.id) + '">' + yqTitle(r, esc(r.issue)) + yqPicture(r) + '<div class="yqtext">' + (r.change ? '<p class="yqsaid">' + esc(yqCap(r.change)) + '</p>' : '') + '<p class="yqwhen" id="' + esc('yqa-' + r.id) + '">' + esc(yqMerges(r.at)) + '</p></div>' +
    '<div class="yqgo ways"><button type="button" data-yqstop="' + esc(r.id) + '" aria-describedby="' + esc('yqa-' + r.id) + '"' + (r.stopping ? ' disabled aria-busy="true">Stopping…' : '>Stop it<small>It then waits for your Yes.</small>') + '</button></div></article>';
}

/** Draws the page, when it is open. An answered card stays where it was until the next visit. */
function drawQuestions() {
  const el = $('questionsv');
  if (!el || el.hidden) return;
  const got = yqNow();
  if (got.loading) { sayVerdict({ tone: 'wait', text: 'Checking…' }); redraw(el, skel('cards')); return; }
  // Claude gave a question back since the answer went: it is a new question.
  for (const [id, a] of YQ_SENT) if (a.state === 'sent' && Date.now() - a.at > 120000 && got.rows.some((r) => r.id === id)) YQ_SENT.delete(id);
  const rows = got.rows.map((r) => (yqAnswered(r.id) ? YQ_SENT.get(r.id).row : r)), have = new Set(rows.map((r) => r.id));
  for (const [id, a] of YQ_SENT) if (!have.has(id) && a.state !== 'failed') rows.push(a.row);
  yqShown = new Map(rows.map((r) => [r.id, r]));
  const kept = rows.filter((r) => YQ_STOPS.has(r.id)), list = rows.filter((r) => !YQ_STOPS.has(r.id));
  sayVerdict(yqVerdict(yqOpen().length, got.later.length));
  const html = got.unread.map((u) => failed('The dashboard could not read ' + u.name + ', so this list is not complete. ' + u.error, retryPart(u.part))).join('') +
    (list.length ? '<div class="yqlist">' + list.map(yqCard).join('') + '</div>' : got.unread.length ? '' : '<p class="sempty">No question waits for you.</p>') +
    (got.later.length || kept.length ? '<section class="yqlater" aria-labelledby="yq-later-h"><h2 id="yq-later-h">These merge without you</h2><p>Each one goes live at the time on its card, when you do nothing.</p><div class="yqlist stops">' + kept.map(yqCard).concat(got.later.map(yqLaterCard)).join('') + '</div></section>' : '');
  if (redraw(el, html)) wirePictures();
  if (yqWant) {
    const card = [...el.querySelectorAll('[data-card]')].find((c) => c.dataset.card === 'yq:' + yqWant);
    yqWant = '';
    if (card) { holdFree(); card.scrollIntoView({ block: 'start' }); }
  }
}
/** The first questions on the Overview, and the way to all of them. */
function drawFewQuestions() {
  const box = $('ov-questions');
  if (!box || $('start').hidden) return;
  const got = yqNow(), open = got.loading ? [] : yqOpen(), later = got.loading ? 0 : got.later.length;
  box.hidden = !open.length && !later;
  setCount('ov-questions-n', open.length);
  if (box.hidden) return;
  redraw($('start-questions'), open.slice(0, 3).map((r) => '<a href="' + esc('#g/questions/' + encodeURIComponent(r.id)) + '"><b>' + esc(r.title) + '</b><small>' + esc(yqState(r)) + '</small></a>').join('') +
    '<a class="yqall" href="#g/questions">' + esc(open.length ? 'See ' + (open.length === 1 ? 'the question' : 'all ' + open.length + ' questions') : yqVerdict(0, later).text) + ' ' + svgIcon('go') + '</a>');
}
function yqDraw() { yqKept = null; drawNav(); drawFewQuestions(); drawQuestions(); }
/** The page opens or closes. Leaving it sends each answer that still waits for its 5 seconds, and forgets the ones that went. */
function questionsRoute(v) {
  const el = $('questionsv'), on = v.name === 'questions';
  if (!on && !el.hidden) { yqFlush(); YQ_STOPS.clear(); for (const [id, a] of YQ_SENT) if (a.state === 'sent' || a.state === 'failed') YQ_SENT.delete(id); }
  el.hidden = !on;
  if (on) { yqWant = v.at || ''; drawQuestions(); }
}

/** Takes an answer: the card says it at once, and it goes after YQ_UNDO_MS. */
function yqTake(id, how, words) {
  const row = yqShown.get(id), a = row && !yqAnswered(id) ? yqAnswer(row, how, words) : null;
  if (!a) return false;
  YQ_SENT.set(id, { ...a, row, state: 'held', at: Date.now(), timer: setTimeout(() => yqSend(id), YQ_UNDO_MS) });
  yqDraw();
  const undo = [...document.querySelectorAll('[data-yqundo]')].find((b) => b.dataset.yqundo === id);
  if (undo) undo.focus({ preventScroll: true });
  return true;
}
/** Sends an answer: the same messages and taps as the full card, so the card shows the message at once too. */
async function yqSend(id) {
  const a = YQ_SENT.get(id);
  if (!a || a.state !== 'held') return;
  clearTimeout(a.timer);
  Object.assign(a, { state: 'sending', at: Date.now() });
  const key = a.note ? 'issue:' + a.row.issue : '', last = a.calls[a.calls.length - 1];
  if (key) { SENDS.set(key, { key, text: a.note, at: Date.now(), state: 'sending' }); redrawSends(); }
  // Undo goes: the keyboard stays on the card.
  const f = document.activeElement, held = !!f && f.dataset.yqundo === id;
  yqDraw();
  if (held) { const t = [...document.querySelectorAll('[data-yqopen]')].find((x) => x.dataset.yqopen === id); if (t) t.focus({ preventScroll: true }); }
  try {
    let body = null;
    for (const c of a.calls) body = await post(c);
    if (key) { if (body.run) markStart(key, body.run); SENDS.set(key, { ...SENDS.get(key), state: 'sent' }); liveSoon(); }
    const full = claudeLimit(results, Date.now());
    Object.assign(a, { state: 'sent', at: Date.now(), more: a.note || last.kind === 'tutorial-fix' || /^accepted:/.test(body.result || '')
      ? actionSaid(last, body, { num, languageName, emailKind, fixRunSaid, watchSaid, askNext, startsSaid: 'Claude starts on it now, or after the work that it does now.', keptUntil: full ? limitWhen(full) : '' }).replace(/^Sent\. /, '') : '' });
  } catch (err) {
    Object.assign(a, { state: 'failed', why: refusalOf(last, err.message, null, '').why });
    if (key) SENDS.delete(key);
    if ($('questionsv').hidden) say('Your answer about ' + (a.row.issue || a.row.title) + ' was not sent: ' + a.why, 'red');
  }
  if (key) redrawSends();
  yqDraw();
  if (a.state === 'failed') yqWords(id, a.words);
  await reread(AFTER[last.kind] || []);
  if (a.state === 'sent' && $('questionsv').hidden) YQ_SENT.delete(id);
  yqDraw();
}
/** Sends every answer that still waits for its 5 seconds: the page closes or the person goes to another one. */
function yqFlush() { for (const [id, a] of YQ_SENT) if (a.state === 'held') yqSend(id); }
/** The words of an answer that did not go are back in its box. */
function yqWords(id, words) { const box = document.getElementById('yqt-' + id); if (box && !box.value) box.value = words || ''; return box; }
/** Opens the full card over the list: the window of its own page, with the talk, the dots and the details. */
function yqOpenCard(id) {
  const got = yqNow(), r = yqShown.get(id) || got.later.find((x) => x.id === id);
  if (!r) return false;
  if (/^#g\/userissues\//.test(r.href)) ilOpen(r.issue);
  else if (/^#g\/research\//.test(r.href)) lnOpen('research', decodeURIComponent(r.href.split('/').pop()).replace(/^research:/, ''));
  else if (r.sid) {
    // A video's change has its own bar, or stands on the bar of the problem it repeats (sources/videoLine.ts).
    const bar = ((VIDEOS && VIDEOS.line) || []).find((x) => x.id === r.sid || (x.also || []).includes(r.sid));
    if (bar) lnOpen('videos', bar.id);
  }
  return !!document.querySelector('#il-dlg[open], #ln-dlg[open]');
}
document.addEventListener('click', (e) => {
  const at = (s) => (e.target.closest ? e.target.closest(s) : null);
  const go = at('[data-yq]'), undo = at('[data-yqundo]'), stop = at('[data-yqstop]'), open = at('[data-yqopen]');
  if (go) {
    const id = go.dataset.yq, box = document.getElementById('yqt-' + id);
    if (!yqTake(id, go.dataset.yqdo, box ? box.value : '') && go.dataset.yqdo === 'words') { say('Write your words first.', 'red'); if (box) box.focus(); }
  }
  if (undo) {
    const id = undo.dataset.yqundo, a = YQ_SENT.get(id);
    if (!a || a.state !== 'held') return;
    clearTimeout(a.timer);
    YQ_SENT.delete(id);
    yqDraw();
    yqWords(id, a.words);
    const first = [...document.querySelectorAll('[data-yq]')].find((b) => b.dataset.yq === id);
    if (first) first.focus({ preventScroll: true });
  }
  if (stop && !stop.disabled) {
    const id = stop.dataset.yqstop;
    YQ_STOPS.add(id);
    perform({ kind: 'user-issue-note', issue: id, text: STOP_ASK.text }, stop, { talk: { key: 'issue:' + id, text: STOP_ASK.text, box: null } }).then((ok) => { if (!ok) YQ_STOPS.delete(id); yqDraw(); });
    yqDraw();
  }
  // A plain click opens the full card over the list; with a key held, or when the card has no window here, the link does its work.
  if (open && !e.defaultPrevented && !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && yqOpenCard(open.dataset.yqopen)) e.preventDefault();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') yqFlush(); });
window.addEventListener('pagehide', yqFlush);
`;
