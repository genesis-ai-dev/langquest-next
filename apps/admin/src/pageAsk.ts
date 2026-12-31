/**
 * "Ask Claude" on every card and every page of the ops dashboard
 * (docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md). A
 * line's card with no Linear issue (pageCards.ts lineCard) has a box, and the
 * top line has one button for the page in view (drawAskTop), the Overview
 * too, in place of a box at the end of each page
 * (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md). The
 * question goes with the card's words and numbers as the page shows them, so
 * Claude knows what the admin looks at. The workflow card-questions.yml starts
 * when one waits (apps/web/worker/agentStarts.ts); Claude reads the code, production, the logs and, when
 * the question needs it, public web pages, and answers. The answer shows
 * under the question. A card with a Linear issue keeps its own box, "Tell
 * Claude what to do" (pageIssues.ts issueTalk), which also answers.
 * Plain JavaScript inside page.ts's script; everything shown is escaped.
 */

/** The look, inside page.ts's style element; the talk and the box use pageIssues.ts's .talk, .said and .tell. */
export const ASK_CSS = String.raw`
.sblock.ask .tell textarea { min-height: 64px; }
.sblock.ask .talk { margin-bottom: 10px; }
.askhint { margin: 0 0 8px; font-size: 13px; color: var(--muted); }
.top #ask-top { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 40px; }
.top #ask-top svg.i { width: 18px; height: 18px; }
#ask-top-n { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--soft); color: var(--ink2); font-size: 11px; font-weight: 700; line-height: 18px; text-align: center; }
#ask-top-n.wait { background: var(--amberbg); color: var(--amber); }
#ask-panel { position: absolute; top: calc(100% + 6px); right: clamp(16px, 3vw, 40px); z-index: 40; width: min(480px, calc(100vw - 32px)); max-height: min(76vh, 680px);
  overflow-y: auto; background: var(--raised); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 10px 32px rgb(0 0 0 / .18); padding: 0 16px 16px; }
#ask-panel > h2 { position: sticky; top: 0; margin: 0 -16px 12px; padding: 14px 16px 10px; font-size: 15px; background: var(--raised); border-bottom: 1px solid var(--line); }
#ask-panel .sblock.ask { margin: 0; padding: 0; border: 0; background: none; }
@media (max-width: 900px) { .top #ask-top span.w { display: none; } }
`;

/** The top line's button and its panel, for page.ts's header: one way to ask about the page in view. */
export const ASK_HTML = String.raw`<button id="ask-top" type="button" hidden aria-haspopup="dialog" aria-expanded="false" aria-controls="ask-panel"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H11l-4 4v-4H4z"/><path d="M9.5 9a2.5 2.5 0 114 2c-.9.6-1.5 1-1.5 2M12 15v.01"/></svg><span class="w">Ask Claude</span><span id="ask-top-n" hidden></span></button>
  <div id="ask-panel" role="dialog" aria-label="Ask Claude about this page" hidden></div>`;

/** Pure: apps/admin/test/ask.test.ts runs these with new Function. */
export const ASK_LOGIC = String.raw`
/** The minutes past each hour (UTC) by which card-questions.yml starts at the latest when a question waits. */
const ASK_MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
/** The longest card words and question the database keeps (server/cardQuestions.ts QUESTION_MAX). */
const ASK_MAX = { title: 300, context: 6000, text: 2000 };
/** A card's key as an element id: letters and digits only, the same for the same key. */
function askId(card) {
  let h = 5381;
  for (const c of String(card)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return 'ask-' + h.toString(36) + '-' + String(card).replace(/[^a-z0-9]/gi, '').slice(-24);
}
/** The card's words as the admin sees them: one line each, no blank lines, at most ASK_MAX.context characters. */
function askContext(text) {
  const lines = String(text || '').split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out = lines.join('\n');
  return out.length > ASK_MAX.context ? out.slice(0, ASK_MAX.context - 1) + '…' : out;
}
/**
 * The questions on each card as the boxes show them: the server's, and after them each question sent
 * from this page that the server does not hold yet (sending, waiting once sent, or refused with the
 * reason). sends is the page's map of them (pageSends.ts SENDS), keyed 'ask:<card>'.
 */
function questionsWithSends(questions, sends) {
  const out = { ...(questions || {}) };
  for (const s of sends.values()) {
    if (!s.key.startsWith('ask:')) continue;
    const card = s.key.slice(4), list = out[card] || [];
    if (s.state === 'sent' && sendHeld(s, list)) continue;
    out[card] = list.concat([{ id: 'send:' + s.at, text: s.text, at: new Date(s.at).toISOString(), state: s.state === 'sent' ? 'waiting' : s.state, error: s.error || '', local: true }]);
  }
  return out;
}
/** Whether Claude still owes an answer on the page: then the page reads the answers again each minute. */
function askWaits(questions) {
  return Object.values(questions || {}).some((list) => (list || []).some((q) => q.state === 'waiting' || q.state === 'working' || q.state === 'sending'));
}
/** Whether the page follows a question live, step by step: it has no answer yet, and it was sent in the last 2 hours. */
function askLives(q, now) { return (q.state === 'waiting' || q.state === 'working') && (now || Date.now()) - Date.parse(q.at) < 2 * 3600000; }
/** Claude's side of the talk for a question with no answer yet, in words; next is the clock time of the next run. */
function askSaid(q, next) {
  if (q.state === 'waiting') return (q.local ? 'Sent. ' : '') + (q.started ? STARTS_SAID + ' The answer shows here.' : 'Claude starts on it at its next run, at about ' + next + '. The answer shows here.');
  if (q.state === 'working') return 'Claude works on it now. The answer shows here in a few minutes.';
  if (q.state === 'stopped') return 'Claude did not answer. Two runs tried. Ask again.';
  if (q.state === 'answered' && !q.answer) return 'Claude ended without an answer. Ask again.';
  return q.answer || '';
}
`;

/** Drawing and sending; uses the page's helpers (esc, when, say, sayAt, $, api, perform, SENDS, saidHtml, outLink, safeLink, nextRun, sendClock). */
export const ASK_SCRIPT = String.raw`
/** Each card's questions and answers (diag.ops_card_questions), or null before the first read. */
let QUESTIONS = null;
const askNext = () => sendClock(nextRun(Date.now(), ASK_MINUTES));
/** Reads the questions again and draws every box. A failed read keeps what the page shows. */
async function loadQuestions() { takeQuestions(await api('/ops/api/questions').catch(() => undefined)); }
/** The questions as a read gave them; undefined, a read that failed, keeps what the page has. */
function takeQuestions(read) {
  QUESTIONS = read === undefined ? QUESTIONS || {} : read || {};
  pruneAsks();
  redrawAsks();
}
/** Drops each sent question the server's answer now holds. */
function pruneAsks() {
  for (const [key, s] of SENDS) if (key.startsWith('ask:') && s.state === 'sent' && QUESTIONS && sendHeld(s, QUESTIONS[key.slice(4)] || [])) SENDS.delete(key);
}
/** Every place a box is: the lines' cards, the top line's panel and the chosen merge on the Releases page. */
function redrawAsks() {
  redrawLineCards();
  drawAskTop();
  rlineAsk();
}
// While Claude owes an answer and the page is in view, the answers are read again each minute.
setInterval(() => {
  if (document.visibilityState === 'visible' && $('board') && !$('board').hidden && askWaits(questionsWithSends(QUESTIONS, SENDS))) loadQuestions();
}, 60000);

/**
 * The talk on one card and its box. card: 'line:<key>[:<subject>]' or 'page:<section>'; page: the section
 * the card is on; title: the card's title, sent with the question.
 */
function askTalk(card, page, title) {
  const list = questionsWithSends(QUESTIONS, SENDS)[card] || [];
  const talk = list.map((q) => {
    if (q.local && q.state === 'sending') return '<p class="said you sending">' + esc(q.text) + '</p><small class="you sending">Sending…</small>';
    if (q.local && q.state === 'refused') return '<p class="said you refused">' + esc(q.text) + '</p><small class="you">Not sent</small>' +
      '<div class="said claude refused" role="alert"><p>' + esc('Not sent: ' + q.error + ' Your words are back in the box. Send them again.') + '</p></div><small></small>';
    if (askLives(q)) return '<p class="said you wait">' + esc(q.text) + '</p><small class="you">' + esc(q.local ? 'You' : q.who || 'An admin') + ' · ' + when(q.at) + '</small>' + askLiveHtml(card, q, startedFor('ask:' + card, q)) + '<small></small>';
    const said = askSaid(q.state === 'waiting' && startedFor('ask:' + card, q) ? { ...q, started: true } : q, askNext());
    const run = q.state === 'working' || q.state === 'stopped' ? safeLink(q.runUrl) : '';
    return '<p class="said you">' + esc(q.text) + '</p><small class="you">' + esc(q.local ? 'You' : q.who || 'An admin') + ' · ' + when(q.at) + '</small>' +
      '<div class="said claude">' + saidHtml(said) + '</div><small>Claude' + (q.answeredAt ? ' · ' + when(q.answeredAt) : '') + (run ? ' · ' + outLink(run, 'The run') : '') + '</small>';
  }).join('');
  const id = askId(card), busy = list.some((q) => q.local && q.state === 'sending');
  return (talk ? '<div class="talk">' + talk + '</div>' : '') +
    '<div class="tell"><textarea id="' + esc(id) + '" maxlength="' + ASK_MAX.text + '" rows="3" aria-label="Your question to Claude"' + (busy ? ' readonly' : '') +
    ' placeholder="' + (list.length ? 'Ask another question…' : 'Ask Claude about this…') + '"></textarea>' +
    // What Claude reads, and when, is the button's help: said once under the pointer, not under every box.
    '<button type="button" class="primary" data-ask="' + esc(card) + '" data-ask-page="' + esc(page) + '" data-ask-title="' + esc(String(title || '').slice(0, ASK_MAX.title)) + '"' +
    ' data-help="' + esc('Claude reads this ' + (card.startsWith('page:') ? 'page' : 'card') + ', the code, production and the logs, ' + (startsNow() ? 'when you send it' : 'at about ' + askNext()) + '.') + '"' +
    (busy ? ' disabled aria-busy="true">Sending…' : '>Ask Claude') + '</button></div>';
}
/**
 * The top line's Ask Claude: questions about the page in view, with what it shows. One button on every page,
 * in place of a box at the end of each (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md).
 * The Map and the Systems page ask about the whole dashboard, as the Overview does.
 */
function askTopCard() {
  const v = view();
  return v.name === 'group' ? { card: 'page:' + v.id, page: v.id, title: titleOf(v.id) } : { card: 'page:start', page: 'start', title: 'Overview' };
}
function drawAskTop() {
  const b = $('ask-top'), panel = $('ask-panel');
  if (!b || !panel) return;
  const c = askTopCard();
  const list = questionsWithSends(QUESTIONS, SENDS)[c.card] || [];
  const waits = list.filter((q) => q.state === 'waiting' || q.state === 'working' || (q.local && q.state === 'sending')).length;
  const n = $('ask-top-n');
  n.hidden = !list.length; n.textContent = list.length ? String(list.length) : ''; n.className = waits ? 'wait' : '';
  b.setAttribute('aria-label', 'Ask Claude about ' + c.title + (list.length ? ', ' + list.length + (list.length === 1 ? ' question asked' : ' questions asked') : ''));
  if (panel.hidden) return;
  if (redraw(panel, '<h2>Ask Claude about ' + esc(c.title) + '</h2><section class="sblock ask" data-ask-card="' + esc(c.card) + '">' + askTalk(c.card, c.page, c.title) + '</section>')) annotate(panel);
}
function closeAskTop() { $('ask-panel').hidden = true; $('ask-top').setAttribute('aria-expanded', 'false'); }
document.addEventListener('click', (e) => {
  if (!e.target.closest) return;
  const panel = $('ask-panel');
  if (!e.target.closest('#ask-top')) { if (!panel.hidden && !e.target.closest('#ask-panel')) closeAskTop(); return; }
  if (!panel.hidden) { closeAskTop(); return; }
  panel.hidden = false;
  $('ask-top').setAttribute('aria-expanded', 'true');
  drawAskTop();
  const box = panel.querySelector('textarea');
  if (box) box.focus();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('ask-panel').hidden) { closeAskTop(); $('ask-top').focus(); } });
/** The words a question goes with: the card as the admin sees it, without its talk, box and record; a page's box takes the page. */
function askWordsOf(button) {
  const card = button.closest('[data-card]');
  // What the admin sees in a box, without the talks and records of the cards in it.
  const visible = (el) => {
    if (!el || el.offsetParent === null) return '';
    let t = el.innerText;
    for (const x of el.querySelectorAll('.italk, .irecord, .isteps')) { const w = x.innerText; if (w) t = t.replace(w, ''); }
    return t;
  };
  if (card) return askContext([...card.children].filter((c) => !c.matches('.italk, .irecord, .isteps, .tell, .talk')).map((c) => c.innerText).join('\n'));
  const parts = [$('view-title') ? $('view-title').innerText : '', visible($('view-say'))];
  for (const id of ['start', 'sum', 'fold']) {
    const el = $(id);
    if (!el || el.hidden) continue;
    parts.push([...el.children].map(visible).join('\n'));
  }
  return askContext(parts.join('\n'));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-ask]');
  if (!b) return;
  const card = b.dataset.ask, id = askId(card);
  const text = (($(id) || {}).value || '').trim();
  if (!text) { say('Write your question first.', 'red'); sayAt(b, 'Write your question first.', 'red'); return; }
  perform({ kind: 'card-question', card, page: b.dataset.askPage, title: b.dataset.askTitle || card, context: askWordsOf(b), text: text.slice(0, ASK_MAX.text) }, b,
    { talk: { key: 'ask:' + card, text: text.slice(0, ASK_MAX.text), box: id } });
});
/**
 * A box that talks to Claude (.tell: Ask Claude, Send to Claude): Enter sends it, as its button does, and Shift+Enter
 * starts a new line (Caleb Koster, 2026-12-15). An Enter that picks a word in a keyboard of characters (Chinese,
 * Japanese, Korean) is the keyboard's, not a send.
 */
function tellSendOf(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return null;
  const t = e.target, tell = t && t.tagName === 'TEXTAREA' && t.closest ? t.closest('.tell') : null;
  return tell ? tell.querySelector(':scope > button[data-ask], :scope > button[data-uinote], :scope > button[data-instruct]') : null;
}
document.addEventListener('keydown', (e) => {
  const b = tellSendOf(e);
  if (!b) return;
  e.preventDefault();
  if (!b.disabled && !e.target.readOnly) b.click();
});
`;
