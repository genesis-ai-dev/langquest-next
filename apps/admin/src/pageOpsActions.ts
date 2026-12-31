/**
 * The few actions an admin takes from the page (decisions.md 162): post and perform, what each tap says while it goes
 * and after, and which parts it reads again. Browser code, after the renderers (pageOpsRender.ts).
 */

/**
 * Pure: apps/admin/test/opsActions.test.ts runs these with new Function, so what a tap answers, and what a refused
 * tap says and gives back, is tested without a browser (LAN-419). The page's helpers come in as an argument.
 */
export const OPS_ACTIONS_LOGIC = String.raw`
const DECIDED = { accepted: 'Accepted.', 'accepted:waiting': 'Accepted. The comments job files it as an issue tonight.', rejected: 'Rejected.', edited: 'Saved.' };
const PUBLISHED = {
  started: 'Going up on YouTube now, 100 a day.', running: 'A run is going; it takes them too, or the next daily run does.',
  disabled: 'Chosen, but publishing is off here (no YouTube client).'
};
/** What a button says while its tap goes, by the tap's kind. */
const BUSY = { run: 'Starting…', 'tutorials-publish': 'Publishing…', 'tutorial-note': 'Sending…', 'user-issue-note': 'Sending…', 'tutorial-suggestion': 'Saving…', 'issue-new': 'Filing…', 'issue-comment': 'Sending…', 'issue-change': 'Saving…', 'tutorial-reply': 'Saving…', 'tutorial-filming': 'Saving…', 'tutorial-setting': 'Saving…', 'tutorial-start': 'Starting…', 'tutorial-fix': 'Sending…', 'card-question': 'Sending…', 'line-resolve': 'Saving…', 'line-show': 'Saving…', 'issue-claim': 'Saving…', 'issue-close': 'Closing…', 'forward-address': 'Saving…', 'forward-kind': 'Saving…', 'report-mark': 'Saving…', 'report-issue': 'Filing…', 'content-request': 'Sending…', 'content-files': 'Getting the links…', 'assistant-limit': 'Saving…' };
/** The parts a tap changes, read again from their source when it is done (page.ts reread). */
const AFTER = { 'tutorial-note': ['videos', 'ops'], 'tutorial-suggestion': ['videos', 'ops'], 'tutorial-fix': ['videos', 'ops'], 'tutorial-reply': ['videos', 'ops'], 'tutorial-filming': ['videos', 'ops'], 'tutorial-setting': ['videos'], 'tutorial-start': ['videos'], 'tutorials-publish': ['videos', 'ops'],
  'user-issue-note': ['ops', 'videos'], 'card-question': ['questions'], 'line-resolve': ['resolves'], 'line-show': ['resolves'], 'issue-claim': [], 'issue-close': ['ops'], 'issue-new': ['issues'], 'issue-comment': [], 'issue-change': ['issues', 'ops'], 'agent-lesson-remove': ['ops'], 'quiet-account': ['ops'], 'forward-address': ['ops'], 'forward-kind': ['ops'], 'report-mark': ['ops'], 'report-issue': ['ops'], verification: ['ops'], 'content-request': ['ops'], 'content-files': [], 'assistant-limit': ['ops'], 'language-request': ['ops'], feedback: ['diag'], run: ['diag', 'container'] };
/** Why the app Worker refused a tap: its own words, or the HTTP status when it sent none. */
function refusedWords(status, body) { return (body && body.error) || ('HTTP ' + status); }
/**
 * What a tap answers when the app Worker took it, by its kind. page: the page's helpers that read the clock or the
 * page ({ num, languageName, emailKind, fixRunSaid, watchSaid, askNext, startsSaid }), and keptUntil: while the Claude plan is
 * full, when it starts again (pageLimit.ts), else ''.
 */
function actionSaid(action, body, page) {
  const k = action.kind;
  // While the Claude plan is full, what was sent waits for it: the workflows take nothing until the plan starts again.
  const kept = page.keptUntil ? 'Sent and kept. Claude\'s plan is used up: Claude starts on it after the plan starts again, ' + page.keptUntil + '.' : '';
  return k === 'run' ? (body.result === 'started' ? 'Started ' + action.key + '.' : action.key + ' was ' + body.result + '; nothing started.')
    : k === 'verification' ? 'Blue check ' + body.result + '.'
    : k === 'language-request' ? (body.result === 'added' ? 'Confirmed. It is no longer pending.' : 'Declined. The apps unlink it.')
    : k === 'tutorials-publish' ? page.num(action.items.length) + ' chosen. ' + (PUBLISHED[body.result] || body.result)
    : k === 'tutorial-note' ? (body.result === 'instructed' ? kept || (body.run === 'started' ? 'Sent. ' + page.startsSaid : 'Sent. Claude starts the change at its next fix run, ' + page.fixRunSaid() + '.') : 'Sent. Claude reads it at its next look (10:00 UTC).')
    : k === 'user-issue-note' ? kept || (body.run === 'started' ? 'Sent. ' + page.startsSaid : 'Sent. Claude reads it at the next run of the watch, ' + page.watchSaid() + '.')
    : k === 'card-question' ? (kept || (body.run === 'started' ? 'Sent. ' + page.startsSaid : 'Sent. Claude starts on it at about ' + page.askNext() + '.')) + ' The answer shows under your question.'
    : k === 'line-resolve' ? (action.lines.length === 1 ? 'Resolved. It shows again when the problem comes back.' : page.num(action.lines.length) + ' resolved. Each shows again when its problem comes back.')
    : k === 'line-show' ? 'It shows again.'
    : k === 'issue-claim' ? (body.result === 'claimed' ? 'You claimed ' + action.issue + '.' : 'You released ' + action.issue + '.')
    : k === 'issue-close' ? 'You closed ' + action.issue + '. It is ' + body.result + ' now.'
    : k === 'issue-new' ? 'Filed as ' + body.result + '.'
    : k === 'issue-comment' ? 'Your comment is on ' + action.issue + '.'
    : k === 'issue-change' ? 'You changed ' + action.issue + '.' + (action.state ? ' It is ' + action.state + ' now.' : '')
    : k === 'agent-lesson-remove' ? 'Removed. Claude no longer follows that rule.'
    : k === 'forward-address' ? (body.result === 'added' ? action.email + ' gets every kind of email from now on. Clear the checkmarks that this address does not need.' : action.email + ' gets no more emails.')
    : k === 'forward-kind' ? 'Saved. ' + action.email + (body.result === 'on' ? ' gets these emails from now on: ' : ' gets no more of these emails: ') + page.emailKind(action.what) + '.'
    : k === 'report-mark' ? ({ in_progress: 'Marked in progress.', resolved: 'Marked resolved.', archived: 'Archived.', open: 'Open again.' }[action.mark] || 'Saved.')
    : k === 'report-issue' ? 'Filed as ' + body.result + '. ' + (page.keptUntil ? 'Claude\'s plan is used up: its agent team takes it after the plan starts again, ' + page.keptUntil + '.'
      : body.run === 'started' ? 'Claude\'s agent team starts on it now.' : 'Claude\'s agent team takes it at the next run of the watch, ' + page.watchSaid() + '.')
    : k === 'content-request' ? ({ making: 'The day is set. The organization sees it in the app.', say: 'Sent. The organization sees it in the app.', ready: 'Sent. The organization can check the content now.', close: 'Closed. The organization reads your words in the app.' }[body.result] || 'Saved.')
    : k === 'assistant-limit' ? 'The limit is set. It holds now.'
    : k === 'content-files' ? 'The links are next to the button. They work for 6 hours.'
    : k === 'quiet-account' ? (action.ok ? 'Marked not an issue. Its quiet installs no longer count in the warning.' : 'Its quiet installs count in the warning again.')
    : k === 'tutorial-filming' ? page.languageName(action.language) + (body.result === 'on' ? ' is filmed from the next filming at 20:10 UTC.' : ' is paused. Its videos on YouTube stay as they are.')
    : k === 'tutorial-setting' ? 'Saved: ' + page.num(action.value) + '. The next run uses it.'
    : k === 'tutorial-start' ? (action.what === 'look' ? 'Started. Claude looks at the videos now.' : action.what === 'change' ? 'Started. Claude reads the test films that are ready, then makes the changes that wait.' : 'Started. The filming begins, or it begins when the run that films now ends.')
    : k === 'tutorial-reply' ? (body.result === 'posted' ? 'Marked as posted.' : body.result === 'none' ? 'Marked: no reply needed.' : 'The reply waits again.')
    : k === 'tutorial-fix' ? (body.result === 'fixing:waiting' ? 'Sent. It becomes an issue tonight, then Claude\'s agent team fixes the app.' : 'Sent as ' + body.result.slice(7) + '. ' + (page.keptUntil ? 'Claude\'s plan is used up: its agent team starts the app fix after the plan starts again, ' + page.keptUntil + '.' : 'Claude\'s agent team starts the app fix within 15 minutes.'))
      + (action.askFirst ? ' The fix waits for your yes before it merges.' : ' The fix merges by itself when it keeps the rules, and then the video is filmed again.')
    : k === 'tutorial-suggestion' ? (DECIDED[body.result] || (body.result.startsWith('accepted:') ? 'Accepted, and filed as ' + body.result.slice(9) + '.' : body.result))
    : 'Feedback marked ' + body.result + '.';
}
/**
 * What a refused tap says and gives back. message: the error's message ('Signed out' when the page signed the admin
 * out, and shows its own sign-in). talk: the message to Claude, or null. boxValue: what the message's box holds now.
 * notice: the words at the top of the page (and next to a button that sent no message), or null for none.
 * words: what to put back in the box, or null to leave the box as it is: the admin's words come back, unless the
 * admin typed again while the tap went. reread: the parts to read again, because a refusal can mean the card
 * changed under the admin (another admin answered it first), or null.
 */
function refusalOf(action, message, talk, boxValue) {
  const signedOut = message === 'Signed out';
  const why = signedOut ? 'You are signed out. Sign in, then send it again.' : message;
  return {
    why,
    notice: talk ? 'Not sent: ' + why + ' Your words are back in the box.' : signedOut ? null : why,
    words: talk && !boxValue ? talk.text : null,
    reread: !signedOut && AFTER[action.kind] ? AFTER[action.kind] : null
  };
}
`;

export const OPS_ACTIONS_SCRIPT = String.raw`
// ---- the few actions (decisions.md 162): the app Worker checks the person again and records each ----
${OPS_ACTIONS_LOGIC}
async function post(action) {
  const t = await token();
  if (!t) { showSignIn(); throw new Error('Signed out'); }
  const res = await fetch('/ops/api/actions', { method: 'POST', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: JSON.stringify(action) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(refusedWords(res.status, body));
  return body;
}
const SUGGESTION_KINDS = { script: 'Script', screen: 'Screens', voice: 'Voice', code: 'App code', new: 'New video' };
/**
 * A button's answer also next to the button: the page's notice is at the top of the page, often out
 * of view when the button is far down (the box to tell Claude what to do on a card).
 */
function sayAt(button, text, tone) {
  if (!button || !button.isConnected) return;
  const box = button.closest('.tell');
  let p = box ? box.querySelector(':scope > .here') : button.nextElementSibling && button.nextElementSibling.classList.contains('here') ? button.nextElementSibling : null;
  if (!p) {
    p = document.createElement('p');
    p.setAttribute('role', tone === 'red' ? 'alert' : 'status');
    if (box) box.appendChild(p); else button.insertAdjacentElement('afterend', p);
  }
  p.className = 'here notice ' + (tone || 'good');
  p.textContent = text;
}
/** Each part of the page a message to Claude shows on, drawn again from what the page holds. */
function redrawSends() { for (const id of ['videos', 'userissues', 'userreports', 'research']) if (results[id]) show(id, results[id]); redrawAsks(); }
/**
 * One tap on the page, from start to end (docs/decisions/2026-11-21-every-dashboard-tap-shows-its-state.md).
 * The button says it works at once and cannot be tapped again until the answer. The answer shows next to
 * the button and at the top of the page, which stays in view. Then the parts the tap changed are read again
 * from their source. talk: a message to Claude ({ key, text, box }), which shows on its card at once, as
 * sending, then sent with when Claude reads it, or not sent with the reason and the words back in the box.
 * card: a tutorial video card the answer takes off the list ({ key, a, said, where }), which leaves a short
 * card in its place that says what happened and where the card is now. What the tap answers, and what a
 * refused tap says and gives back, are OPS_ACTIONS_LOGIC's actionSaid and refusalOf. tell: shows the answer in
 * place of both, for a button on a part that has its own place for an answer (the Videos and issues map).
 */
async function perform(action, button, opts) {
  const o = opts || {}, talk = o.talk || null;
  const label = button ? button.innerHTML : '';
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = BUSY[action.kind] || 'Working…'; }
  if (talk) { SENDS.set(talk.key, { key: talk.key, text: talk.text, at: Date.now(), state: 'sending' }); const box = talk.box && $(talk.box); if (box) box.value = ''; redrawSends(); liveShow(talk.box); }
  const answer = o.tell || ((text, tone) => { say(text, tone); sayAt(button, text, tone); });
  try {
    const body = await post(action);
    const full = claudeLimit(results, Date.now());
    const said = actionSaid(action, body, { num, languageName, emailKind, fixRunSaid, watchSaid, askNext, startsSaid: STARTS_SAID, keptUntil: full ? limitWhen(full) : '' });
    if (talk) { if (body.run) markStart(talk.key, body.run); SENDS.set(talk.key, { ...SENDS.get(talk.key), state: 'sent' }); say(said, 'good'); if (action.kind === 'user-issue-note' || action.kind === 'card-question') liveSoon(); }
    if (o.card) {
      const c = o.card;
      GONE.set(c.key, { key: c.key, tab: c.tab, index: c.index, title: c.a.title, tags: c.tags || '', said: c.said || said, where: c.where || null, text: talk ? talk.text : '', at: Date.now(), pill: c.pill || null });
      if (!talk) say(said, 'good');
    }
    if (talk || o.card) { redrawSends(); if (talk) liveShow(talk.box); } else { if (button) { button.removeAttribute('aria-busy'); button.textContent = 'Done'; } answer(said, 'good'); }
    await reread(AFTER[action.kind] || []);
    if (talk) liveShow();
    if (!AFTER[action.kind]) load(false);
    // A button the new answer did not draw again can be tapped again; its answer stays next to it.
    if (button && button.isConnected && !talk && !o.card) { button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = label; }
    return body;
  } catch (err) {
    const box = talk && talk.box && $(talk.box);
    const r = refusalOf(action, err.message, talk, box ? box.value : '');
    if (talk) {
      SENDS.set(talk.key, { ...SENDS.get(talk.key), state: 'refused', error: r.why });
      redrawSends();
      if (box && r.words !== null) box.value = r.words;
      say(r.notice, 'red');
    } else if (r.notice) answer(r.notice, 'red');
    if (button && button.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = label; }
    if (r.reread) reread(r.reread);
  }
}
`;
