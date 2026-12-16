/**
 * The few actions an admin takes from the page (decisions.md 162): post and perform, what each tap says while it goes
 * and after, and which parts it reads again. Browser code, after the renderers (pageOpsRender.ts).
 */
export const OPS_ACTIONS_SCRIPT = String.raw`
// ---- the few actions (decisions.md 162): the app Worker checks the person again and records each ----
async function post(action) {
  const t = await token();
  if (!t) { showSignIn(); throw new Error('Signed out'); }
  const res = await fetch('/ops/api/actions', { method: 'POST', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: JSON.stringify(action) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || ('HTTP ' + res.status));
  return body;
}
const SUGGESTION_KINDS = { script: 'Script', screen: 'Screens', voice: 'Voice', code: 'App code', new: 'New video' };
const DECIDED = { accepted: 'Accepted.', 'accepted:waiting': 'Accepted. The comments job puts it in Linear tonight.', rejected: 'Rejected.', edited: 'Saved.' };
const PUBLISHED = {
  started: 'Going up on YouTube now, 100 a day.', running: 'A run is going; it takes them too, or the next daily run does.',
  disabled: 'Chosen, but publishing is off here (no YouTube client).'
};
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
/** What a button says while its tap goes, by the tap's kind. */
const BUSY = { run: 'Starting…', 'tutorials-publish': 'Publishing…', 'tutorial-note': 'Sending…', 'user-issue-note': 'Sending…', 'tutorial-suggestion': 'Saving…', 'tutorial-reply': 'Saving…', 'tutorial-filming': 'Saving…', 'tutorial-fix': 'Sending…', 'card-question': 'Sending…', 'line-resolve': 'Saving…', 'line-show': 'Saving…', 'issue-claim': 'Saving…', 'issue-close': 'Closing…' };
/** The parts a tap changes, read again from their source when it is done (page.ts reread). */
const AFTER = { 'tutorial-note': ['videos', 'ops'], 'tutorial-suggestion': ['videos', 'ops'], 'tutorial-fix': ['videos', 'ops'], 'tutorial-reply': ['videos', 'ops'], 'tutorial-filming': ['videos', 'ops'], 'tutorials-publish': ['videos', 'ops'],
  'user-issue-note': ['ops', 'videos'], 'card-question': ['questions'], 'line-resolve': ['resolves'], 'line-show': ['resolves'], 'issue-claim': [], 'issue-close': ['ops'], 'agent-lesson-remove': ['ops'], 'quiet-account': ['ops'], verification: ['ops'], 'language-request': ['ops'], feedback: ['diag'], run: ['diag', 'container'] };
/** Each part of the page a message to Claude shows on, drawn again from what the page holds. */
function redrawSends() { for (const id of ['videos', 'userissues', 'userreports', 'research']) if (results[id]) show(id, results[id]); redrawAsks(); }
/**
 * One tap on the page, from start to end (docs/decisions/2026-11-21-every-dashboard-tap-shows-its-state.md).
 * The button says it works at once and cannot be tapped again until the answer. The answer shows next to
 * the button and at the top of the page, which stays in view. Then the parts the tap changed are read again
 * from their source. talk: a message to Claude ({ key, text, box }), which shows on its card at once, as
 * sending, then sent with when Claude reads it, or not sent with the reason and the words back in the box.
 * card: a tutorial video card the answer takes off the list ({ key, a, said, where }), which leaves a short
 * card in its place that says what happened and where the card is now.
 */
async function perform(action, button, opts) {
  const o = opts || {}, talk = o.talk || null;
  const label = button ? button.innerHTML : '';
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = BUSY[action.kind] || 'Working…'; }
  if (talk) { SENDS.set(talk.key, { key: talk.key, text: talk.text, at: Date.now(), state: 'sending' }); const box = talk.box && $(talk.box); if (box) box.value = ''; redrawSends(); liveShow(talk.box); }
  const answer = (text, tone) => { say(text, tone); sayAt(button, text, tone); };
  try {
    const body = await post(action);
    const said = action.kind === 'run' ? (body.result === 'started' ? 'Started ' + action.key + '.' : action.key + ' was ' + body.result + '; nothing started.')
      : action.kind === 'verification' ? 'Blue check ' + body.result + '.'
      : action.kind === 'language-request' ? (body.result === 'added' ? 'Confirmed. It is no longer pending.' : 'Declined. The apps unlink it.')
      : action.kind === 'tutorials-publish' ? num(action.items.length) + ' chosen. ' + (PUBLISHED[body.result] || body.result)
      : action.kind === 'tutorial-note' ? (body.result === 'instructed' ? 'Sent. Claude starts the change at its next fix run, ' + fixRunSaid() + '.' : 'Sent. Claude reads it at its next look (10:00 UTC).')
      : action.kind === 'user-issue-note' ? (body.run === 'started' ? 'Sent. ' + STARTS_SAID : 'Sent. Claude reads it at the next run of the watch, ' + watchSaid() + '.')
      : action.kind === 'card-question' ? (body.run === 'started' ? 'Sent. ' + STARTS_SAID : 'Sent. Claude starts on it at about ' + askNext() + '.') + ' The answer shows under your question.'
      : action.kind === 'line-resolve' ? (action.lines.length === 1 ? 'Resolved. It shows again when the problem comes back.' : num(action.lines.length) + ' resolved. Each shows again when its problem comes back.')
      : action.kind === 'line-show' ? 'It shows again.'
      : action.kind === 'issue-claim' ? (body.result === 'claimed' ? 'You claimed ' + action.issue + '.' : 'You released ' + action.issue + '.')
      : action.kind === 'issue-close' ? 'You closed ' + action.issue + ' in Linear. It is ' + body.result + ' there now.'
      : action.kind === 'agent-lesson-remove' ? 'Removed. Claude no longer follows that rule.'
      : action.kind === 'quiet-account' ? (action.ok ? 'Marked not an issue. Its quiet installs no longer count in the warning.' : 'Its quiet installs count in the warning again.')
      : action.kind === 'tutorial-filming' ? languageName(action.language) + (body.result === 'on' ? ' is filmed from the next filming at 20:10 UTC.' : ' is paused. Its videos on YouTube stay as they are.')
      : action.kind === 'tutorial-reply' ? (body.result === 'posted' ? 'Marked as posted.' : body.result === 'none' ? 'Marked: no reply needed.' : 'The reply waits again.')
      : action.kind === 'tutorial-fix' ? (body.result === 'fixing:waiting' ? 'Sent. It goes to Linear tonight, then Claude\'s agent team fixes the app.' : 'Sent as ' + body.result.slice(7) + '. Claude\'s agent team starts the app fix within 15 minutes.')
        + (action.askFirst ? ' The fix waits for your yes before it merges.' : ' The fix merges by itself when it keeps the rules, and then the video is filmed again.')
      : action.kind === 'tutorial-suggestion' ? (DECIDED[body.result] || (body.result.startsWith('accepted:') ? 'Accepted, and filed in Linear as ' + body.result.slice(9) + '.' : body.result))
      : 'Feedback marked ' + body.result + '.';
    if (talk) { if (action.kind === 'user-issue-note' || action.kind === 'card-question') markStart(talk.key, body.run); SENDS.set(talk.key, { ...SENDS.get(talk.key), state: 'sent' }); say(said, 'good'); if (action.kind === 'user-issue-note') liveSoon(); }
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
  } catch (err) {
    const why = err.message === 'Signed out' ? 'You are signed out. Sign in, then send it again.' : err.message;
    if (talk) {
      SENDS.set(talk.key, { ...SENDS.get(talk.key), state: 'refused', error: why });
      redrawSends();
      const box = talk.box && $(talk.box);
      if (box && !box.value) box.value = talk.text;
      say('Not sent: ' + why + ' Your words are back in the box.', 'red');
    } else if (err.message !== 'Signed out') answer(why, 'red');
    if (button && button.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = label; }
    // A refusal can mean the card changed under the admin (another admin answered it first): show it as it is now.
    if (err.message !== 'Signed out' && AFTER[action.kind]) reread(AFTER[action.kind]);
  }
}
`;
