/**
 * The face of every card on the ops dashboard (docs/card-words.md "The face of a card";
 * docs/decisions/2026-12-16-every-card-face-is-five-short-lines.md). Caleb Koster, 2026-12-16, on the LAN-295 card:
 * "I open the card and get assaulted with this wall of text. Like wtf am I supposed to do with this?" He approved this
 * shape: a title that names the problem, then What you see, Why, Fix and What to do, each one short sentence, and
 * everything else under one Details tap, closed. Then he added So far: "an equally brief summary of the history of
 * the problem and what Claude's attempted to do, and past conversation with the agent".
 *
 * The limits come from plain-language research: readers understand more than 90% of sentences of about 14 words, and
 * it becomes difficult at 25 (GOV.UK, "Sentence length: why 25 words is our limit"); the bottom line comes first
 * (BLUF); a status update says the impact, the state, and what happens next, in a few sentences (Atlassian incident
 * templates). So each line of the face is one sentence of at most 25 words, and the face at most 110 words: about
 * 30 seconds of reading.
 *
 * Each line takes the FIRST sentence of what Claude wrote for the card: the rest stays whole under Details, so
 * nothing is cut in the middle. What to do and So far are not Claude's words: the page writes them from what is true
 * now (the pull request's state, the messages, the steps), so they cannot go stale.
 * Plain JavaScript inside page.ts's script (inside pageIssues.ts's ISSUE_LOGIC); everything shown is escaped.
 */

/** The face's look: the card's lines (pageIssues.ts dl.three) with room for the labels, and the state word in bold. */
export const FACE_CSS = String.raw`
dl.three.face { grid-template-columns: 96px minmax(0, 1fr); gap: 8px 14px; }
dl.three.face dd b.fst { font-weight: 600; margin-right: 4px; }
dl.three.face dd b.fst.bad { color: var(--red); } dl.three.face dd b.fst.good { color: var(--green); }
dl.three.face dd.todo { font-weight: 600; }
dl.three.face dd.todo .faceask { display: block; margin-top: 8px; }
dl.three.face dd.todo .tsaid { white-space: pre-line; }
dl.three.face dd.todo .fways { display: flex; flex-wrap: wrap; gap: 8px; }
@container (max-width: 560px) { dl.three.face { grid-template-columns: minmax(0, 1fr); gap: 2px 0; } dl.three.face dd { margin-bottom: 8px; } }
`;

/** Pure: the words of the face, which the tests and scripts/card-words.mjs read too. Uses the page's esc. */
export const FACE_LOGIC = String.raw`
/**
 * The limits of a card's face (docs/card-words.md "The face of a card"): words in one line (one sentence), in So far
 * (at most three short sentences), in the whole face, and in a title. scripts/card-words.mjs FACE_LIMITS holds the same.
 */
const FACE_LIMITS = { line: 25, soFar: 45, face: 110, title: 12 };
/** The face's lines, in order, with their labels. */
const FACE_LABELS = [['see', 'What you see'], ['why', 'Why'], ['fix', 'Fix'], ['soFar', 'So far'], ['todo', 'What to do']];
/** The words in a text, HTML tags left out. */
const faceWords = (t) => String(t || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
/**
 * The sentences of a text: a sentence ends at . ! or ? before a space and a capital, a digit or a quote. A dot inside
 * a word (server/tutorialPublish.ts, e.g., 4.2 s) does not end one.
 */
function sentencesOf(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  return t.split(/(?<=[A-Za-z0-9)"'”’%][.!?])\s+(?=["'“‘(]?[A-Z0-9])/).map((s) => s.trim()).filter(Boolean);
}
/** The first sentence of a text: what the face shows of it. The rest stays under Details. '' for no text. */
const firstSaid = (text) => sentencesOf(text)[0] || '';
/** A short quote of a person's words: at most n words, with … when there were more. */
function quoteOf(text, n) {
  const w = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return w.length <= n ? w.join(' ') : w.slice(0, n).join(' ').replace(/[,.;:]$/, '') + '…';
}
/** The time when a fix merges by itself (pageIssues.ts issueWay later), in the viewer's clock: ['tomorrow', '9:00 PM'], or null when it is over and the next run of the watch merges it. */
function mergesDay(iso, now) {
  const t = now || Date.now(), d = new Date(iso), next = new Date(t);
  next.setDate(next.getDate() + 1);
  if (!(d.getTime() > t)) return null;
  const day = d.toDateString() === new Date(t).toDateString() ? 'today' : d.toDateString() === next.toDateString() ? 'tomorrow' : dayOf(iso);
  return [day, d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })];
}
/** The same inside a sentence: "merges tomorrow at 9:00 PM". */
function mergesSaid(iso, now) {
  const w = mergesDay(iso, now);
  return 'merges ' + (w ? (/^to/.test(w[0]) ? '' : 'on ') + w[0] + ' at ' + w[1] : 'at the next run of the watch');
}
/** The button that keeps such a pull request until a person says yes. */
const STOP_ASK = { label: 'Stop it', text: 'Stop it. Wait for my yes.' };
/** A day in the viewer's clock, as "Dec 15". */
const dayOf = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };

/**
 * What to do, for a user issue's card: one action for the reader, or "Nothing" and who acts. Who acts is the one rule's
 * (way.why, server/issueWay.ts); its pull request, the team's record and the messages to Claude say what the action is. Never a guess: LAN-295's card said "The draft fix merges when its
 * checks pass" while pull request 1152 was a draft with a conflict, and nothing would merge it.
 *
 * When the action is a message with known words to Claude, ask holds them: { label, text }. The card shows a button
 * with the label that sends the text (askButton), and the line names the button. Caleb Koster, 2026-12-22, on
 * LAN-517's card ("Tell Claude to write the fix again, in the box below"): "if there is guidance to tell claude to do
 * something specific, it would be nice to have a button for that specific thing."
 *
 * When a person must act, short holds that action in two to six words, for the User issues timeline ("choose a way",
 * pageIssueLine.ts); without it nobody has to do anything. ways: a button for each way Claude's question offers.
 */
function issueNext(o) {
  const way = o.way || {}, pr = o.pr || null, fix = o.fix || null, issue = o.issue || 'the issue';
  const n = pr && pr.number ? pr.number : null;
  const said = (todo, ask, short) => ({ todo, ask: ask || null, ...(ask || short ? { short: ask ? 'tap ' + ask.label : short } : {}) });
  // A message sent from this page that the server does not hold yet: no second tap while it goes.
  if ((o.notes || []).some((x) => x.local && x.state === 'sending')) return said('Nothing. Your message goes to Claude now.');
  // What the dots show failed or going on (pageTrack.ts issueTrack), so this line and the dots say the same.
  const dots = o.track ? o.track.dots : [];
  const failed = dots.find((d) => d.state === 'failed');
  if (failed && failed.key === 'claude') {
    if (failed.words !== 'Claude did not answer') return said('Nothing. Claude\'s run failed. Claude tries again ' + failed.sub.replace(/^tries again /, '') + '.');
    const last = (o.notes || []).filter((x) => !x.local && x.text).pop();
    return last ? said('Claude did not answer your message. Tap Send it again.', { label: 'Send it again', text: String(last.text) })
      : said('Claude did not answer your message. Send it again, in the box below.', null, 'send your message again');
  }
  // Claude repairs its own fix that merges alone (scripts/agent-team.mjs nextStep), and hands it to a person after its last try.
  if (failed && failed.again && n) return said('Nothing. ' + (failed.key === 'checks' ? 'The checks of pull request ' + n + ' failed.' : 'Pull request ' + n + ' no longer fits the newest code.') + ' Claude repairs it at the next run of the watch.');
  const fixChecks = (k) => ({ label: 'Fix the checks', text: 'Fix the failed ' + k + ' of pull request ' + n + '.' });
  if (failed && failed.key === 'checks' && n) return said('The checks of pull request ' + n + ' failed. Tap Fix the checks.', fixChecks('checks'));
  const again = dots.find((d) => d.key === 'claude' && d.state === 'wait' && d.words === 'Claude tries again');
  if (again) return said('Nothing. Claude tries again ' + again.sub + '.');
  const waits = dots.find((d) => d.key === 'claude' && d.state === 'wait' && d.words === 'Waits for Claude');
  if (waits) return said('Nothing. Claude reads your message ' + waits.sub + '.');
  if (toldNow(o.notes)) return said('Nothing. Claude works on your message now.');
  if (way.tab === 'closed') return said('Nothing. ' + issue + ' is closed.');
  if (way.back) return said('Nothing. Claude looks at it again at the next run of the watch.');
  if (way.why === 'again') return said('Nothing. The daily check found something in this repair, and Claude writes it again now. Then the new one comes back.');
  // A change Claude offered in its last answer and waits to make (pageIssues.ts offerOf), unless a proven fix is ready to merge
  // (LAN-551, 2026-12-27: the card asked to write a fix again that Claude had offered to close as not needed).
  if (way.tab === 'you' && o.offer && !(n && o.canMerge && o.proven !== false)) return said('Claude offers this: ' + firstSaid(o.offer) + ' Tap Make this change.', { label: 'Make this change', text: ('Make this change: ' + o.offer).slice(0, 2000) });
  // An admin does not edit code, and Claude writes the fix again on today's code (docs/card-words.md: never ask a
  // person to do a step Claude can do). LAN-562: the line said "Fix the conflict", a step only a developer can do.
  if (way.over) { const next = overNext(way.over, o.issue); return said(next.todo, next.ask); }
  if (way.why === 'repairs') return said('Nothing. Pull request ' + n + ' cannot merge now. Claude repairs it at the next run of the watch.');
  if (way.tab === 'you' && n && pr.conflict) return said('Pull request ' + n + ' no longer fits the newest code. Tap Write the fix again.',
    { label: 'Write the fix again', text: 'Write the fix again on the newest code. Pull request ' + n + ' no longer fits it.' });
  // It merges by itself after a time: nobody has to act, so there is no short, and the button is there for who wants to.
  if (way.why === 'day' && n) return { todo: 'Nothing. Pull request ' + n + ' ' + (way.later ? mergesSaid(way.later, o.now) : 'merges by itself') + '. Tap Stop it to keep it.', ask: STOP_ASK, later: true };
  if (way.tab === 'claude' && n) return said('Nothing. Pull request ' + n + ' merges by itself when its checks pass.');
  if (way.tab === 'merged') return said('Nothing. The fix is merged and goes live by itself.');
  // The merge is done, and nothing goes on by itself: Claude can find why only when a person asks.
  if (way.why === 'outage') return said('The fix merged and did not go live. Tap Repair it.', { label: 'Repair it', text: 'The last fix did not go live: its deploy failed. Find why, and repair it.' });
  if (way.tab === 'you' && n) {
    if (fix && fix.reason === 'checks') return said('Read the failed check of pull request ' + n + ', or tap Fix the checks.', fixChecks('check'));
    // Caleb Koster, 2026-12-16: "The cause and the solution always need to be proven". An unproven fix never asks a
    // person to merge it: Claude proves it first (a plan going), or the card asks Claude to.
    if (o.proven === false) return said('Tap Prove the cause and the fix.', proveAsk(n));
    if (o.canMerge) return said('Tap Merge pull request ' + n + ', or read it first.', null, 'merge pull request ' + n);
    return said('Read pull request ' + n + ', then merge it.', null, 'read pull request ' + n);
  }
  if (way.why === 'told') return said('Nothing. Claude works on your message now.');
  if (way.why === 'working') return said('Nothing. Claude works on it now.');
  if (way.why === 'writesAgain') return said('Nothing. Claude writes the fix again when its turn comes.');
  if (way.why === 'plan') return said('Nothing. Claude proves the cause first, then writes the fix.');
  if (way.why === 'video') return said('Answer on its card, on Tutorial videos.', null, 'answer on Tutorial videos');
  if (way.why === 'noAnswer') return said('Claude started and gave no answer. Tap Try again.', { label: 'Try again', text: 'Try again: your last run ended with no answer. Find the cause, prove it, and write the fix.' });
  // Claude's question comes before its tries: LAN-330 (2026-12-27) had both, and only the person's choice moves it.
  const ways = fix && fix.reason === 'decision' ? waysOf(fix.why) : [];
  if (way.tab === 'you' && ways.length) return { todo: 'Choose a way, or write your own answer in the box below.' + ways.map((w, i) => '\n' + (i + 1) + '. ' + w).join(''), ask: null, short: 'choose a way',
    ways: ways.map((w, i) => ({ label: 'Way ' + (i + 1), text: ('Do way ' + (i + 1) + ': ' + w).slice(0, 2000) })) };
  if (way.tab === 'you' && fix && fix.reason === 'decision') return said('Choose a way, in the box below: ' + (fix.why || 'Claude needs your choice.'), null, 'choose a way');
  if (way.why === 'choice') return said('Choose a way, in the box below.', null, 'choose a way');
  const quiet = way.gone ? 'The problem does not show now. Close ' + issue + ', or tell' : 'Tell';
  if (way.tab === 'you' && planStopped(fix)) return said('Claude stopped after ' + (Number(fix.plan.tries) || PLAN_TRIES) + ' tries. ' + quiet + ' Claude what to try next, in the box below.', null, way.gone ? 'close it or tell Claude' : 'tell Claude what to try');
  if (way.why === 'developer') return said('Nothing. A developer works on it.');
  // No agent takes it by itself, so the button is there for who wants to start it. Nobody has to: no short.
  if (way.why === 'new') return { todo: 'No agent takes ' + issue + ' by itself. To start it, tap Start Claude.', ask: { label: 'Start Claude', text: 'Work on this issue: find the cause, prove it, and write the fix.' } };
  if (way.tab === 'nofix' && way.gone) return said('Nothing. The problem does not show now. Claude looks for its cause when its turn comes.');
  if (way.tab === 'nofix') return said('Nothing. Claude takes it when its turn comes.');
  if (way.tab === 'open') return said('Nothing yet. The page could not read who acts next.');
  if (fix && fix.reason === 'not_a_bug') return said('Close ' + issue + ' if you agree that it is not a bug. If not, tell Claude why.', null, 'close it if you agree');
  return said(quiet + ' Claude what to do next, in the box below.', null, way.gone ? 'close it or tell Claude' : 'tell Claude what to do');
}
/** The ways of a question Claude asks ("1. Wait. 2. Skip."), each without its number; none when it does not count 1, 2. */
function waysOf(why) {
  const t = String(why || '').replace(/\s+/g, ' ').trim(), at = [], re = /(^|\s)(\d)[.)]\s/g;
  let m;
  while ((m = re.exec(t))) if (Number(m[2]) === at.length + 1) at.push(m.index + m[1].length);
  return at.length < 2 ? [] : at.map((p, i) => t.slice(p + 2, at[i + 1]).trim());
}
/** What to do, in words only (issueNext). */
const issueTodo = (o) => issueNext(o).todo;
/** The message that asks Claude to prove an unproven fix (issueNext, pageResearch.ts researchFace). */
const proveAsk = (n) => ({ label: 'Prove the cause and the fix', text: 'Prove the cause of this problem, and prove that pull request ' + n + ' fixes it.' });
/**
 * The button of What to do: one tap sends ask.text to Claude as a message on the issue, as if the admin wrote it in
 * the box (pageIssues.ts, the data-faceask handler). '' with no issue or no ask.
 */
function askButton(issue, ask) {
  return issue && ask ? '<button type="button" class="primary faceask" data-faceask="' + esc(issue) + '" data-text="' + esc(ask.text) + '">' + esc(ask.label) + '</button>' : '';
}
/** What to do as HTML: the words, then the button of their ask (pageTrack.ts draws it again from the same). */
function todoHtml(issue, next) {
  return '<span class="tsaid">' + esc(next.todo) + '</span>' + askButton(issue, next.ask) +
    (issue && next.ways ? '<span class="fways">' + next.ways.map((w) => askButton(issue, w)).join('') + '</span>' : '');
}

/**
 * So far, for a user issue's card: when it was found, what Claude tried, and the last message with Claude's answer,
 * in at most three short sentences (Caleb Koster, 2026-12-16). From the issue's steps (newest 25, ops.user_issue_steps)
 * and its messages; the whole story stays in Steps and Talk with Claude, under Details.
 *
 * In the order of the days (Caleb Koster, 2026-12-21, on LAN-295, docs/card-words.md "A new reader follows the chain"):
 * the card said "Pull request 1152 merged on Dec 17. Dec 15, an admin wrote "merge it". Claude: I approved the draft
 * fix in pull request 1152 as…". He could not tell whether "merge it" was about the problem the card showed now. So a
 * message names the pull request it was about; a merged fix says that the issue opened again after it, and the fix
 * Claude wrote since; and Claude's answer shows only when the message is the newest event and the answer's whole first
 * sentence fits, never cut in the middle.
 */
function issueSoFar(o) {
  const out = [];
  const t = (iso) => Date.parse(iso) || 0;
  const people = Number(o.people) || 0;
  const issue = o.issue || 'The issue';
  if (o.firstAt) out.push([t(o.firstAt), 'Found ' + dayOf(o.firstAt) + (people ? ', ' + people + (people === 1 ? ' person' : ' people') + ' hit it' : '') + '.']);
  const steps = (o.steps || []).slice().sort((a, b) => t(a.at) - t(b.at));
  // A merged step of a pull request that GitHub says is open is not a merge: Linear was set done with it linked
  // (LAN-300, 2026-12-17: "Pull request 1312 merged on Dec 17", and 1312 was an open draft).
  const open = (o.openPrs || []).map(Number);
  const merged = steps.filter((s) => s.kind === 'merged' && !open.includes(Number(s.pr))).pop();
  // What came after the last merged fix: an issue that opened again is a new story, and its tries count anew.
  const since = merged ? steps.filter((s) => t(s.at) > t(merged.at)) : steps;
  const again = merged ? since.find((s) => s.kind === 'reopened') : null;
  const tries = since.filter((s) => s.kind === 'handed').length;
  const fixes = since.filter((s) => s.kind === 'fix' && s.pr && (!merged || String(s.pr) !== String(merged.pr)));
  const last = fixes[fixes.length - 1];
  if (merged) out.push([t(merged.at), 'Pull request ' + merged.pr + ' merged on ' + dayOf(merged.at) + (again ? ', and ' + issue + ' opened again on ' + dayOf(again.at) : '') + '.']);
  if (last && last.detail && last.detail.reason === 'stalled') out.push([t(last.at), 'Claude wrote pull request ' + last.pr + ', then used all its tries to merge it.']);
  else if (last) out.push([t(last.at), 'Claude wrote pull request ' + last.pr + ' on ' + dayOf(last.at) + (tries > 1 && !merged ? ', after ' + tries + ' tries' : '') + '.']);
  else if (tries && (!merged || again)) out.push([t(steps[steps.length - 1].at), 'Claude made ' + tries + (tries === 1 ? ' try' : ' tries') + ' and has no fix yet.']);
  const notes = (o.notes || []).filter((n) => !n.local);
  const note = notes[notes.length - 1];
  let reply = null;
  if (note) {
    const answer = note.state === 'answered' ? firstSaid(note.answer) : '';
    // Claude's answer only when its whole first sentence fits; a cut sentence says less than none.
    const whole = answer && quoteOf(answer, 16) === answer.replace(/\s+/g, ' ').trim();
    const said = dayOf(note.at) + ', an admin wrote "' + quoteOf(note.text, 8) + '"' + (note.pr ? ' about pull request ' + note.pr : '') + '.';
    const after = note.state === 'answered' ? ' Claude answered.' : ' No answer yet.';
    reply = { at: t(note.at), short: said + after, long: whole ? said + ' Claude: ' + answer : said + after };
  }
  const join = (useLong) => out.concat(reply ? [[reply.at, useLong ? reply.long : reply.short]] : []).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(' ');
  // Claude's answer only when the message is the last thing that happened; after it, the later steps say more.
  const latest = reply && out.every((x) => x[0] <= reply.at);
  const long = join(true);
  return latest && faceWords(long) <= FACE_LIMITS.soFar ? long : join(false);
}

/**
 * A card's face as HTML. face: { see, why, fix, soFar, todo }, each [state, words] or words; a state is a short bold
 * word before the words ("Not proven yet."), with its look ('bad', 'good' or ''). see, why and soFar are text; fix and
 * todo may hold HTML that the caller escaped (a link to the pull request). A line with no words is left out. face.labels
 * may give a line another label ({ see: 'What can happen' }).
 */
function faceHtml(face) {
  const rows = FACE_LABELS.map(([key, word]) => {
    // A card may name a line its own way: a research item's risk is what can happen, not what a person sees now.
    const label = (face.labels && face.labels[key]) || word;
    const v = face[key];
    if (!v) return '';
    const [state, words, look] = Array.isArray(v) ? v : ['', v, ''];
    if (!words && !state) return '';
    const html = key === 'fix' || key === 'todo' ? words : esc(words);
    return '<dt>' + esc(label) + '</dt><dd' + (key === 'todo' ? ' class="todo"' : '') + '>' + (state ? '<b class="fst' + (look ? ' ' + look : '') + '">' + esc(state) + '</b>' : '') + html + '</dd>';
  }).join('');
  return rows ? '<dl class="three face">' + rows + '</dl>' : '';
}
/** The words of a face, as scripts/card-words.mjs and the tests count them. */
function faceWordCount(face) {
  return FACE_LABELS.reduce((n, [key]) => { const v = face[key]; return n + (Array.isArray(v) ? faceWords(v[0]) + faceWords(v[1]) : faceWords(v)); }, 0);
}
/**
 * A talk's parts (pageIssues.ts issueTalk, pageAsk.ts askTalk, pageIssues.ts talkHtml): the past messages, which go
 * under Details, and the box to send one, which stays on the face of the card. live: Claude's work on the newest message
 * (pageLive.ts liveHtml, which holds no div of its own), for the top of the opened card; the talk then says where it is
 * (Caleb Koster, 2026-12-22: "It's really nice to see", and it was only under Details).
 */
function talkParts(html) {
  const t = String(html || ''), i = t.indexOf('<div class="tell">');
  const log = i < 0 ? t : t.slice(0, i), box = i < 0 ? '' : t.slice(i);
  const from = log.lastIndexOf('<div class="ilive"'), to = from < 0 ? -1 : log.indexOf('</div>', from) + 6;
  return from < 0 ? { log, box, live: '' }
    : { log: log.slice(0, from) + '<small>Claude\'s work on it shows at the top of this card.</small>' + log.slice(to), box, live: log.slice(from, to) };
}
`;
