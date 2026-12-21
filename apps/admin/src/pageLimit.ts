/**
 * The Frontier Claude plan at its limit
 * (docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md). While a window of the plan is
 * full Claude can start nothing: every page says so in one line under the top bar, with when the plan starts
 * again. What an admin sends to Claude is then one of two kinds:
 *
 *   kept   a question from Ask Claude and a line marked resolved wait in the database, and each run takes them
 *          again until Claude answered (scripts/card-questions.mjs finalAnswers). They stay on.
 *   lost   an instruction on an issue or a video is taken once: a run that could not start Claude answers it
 *          "Claude wrote no fix" and the admin must send it again. Their buttons are off until the plan starts
 *          again, and perform() (pageOpsActions.ts) sends none, so the words stay in the box.
 *
 * The page knows the limit from the hourly reading (sources/claudePlan.ts), and holds a button only on a reading
 * young enough to trust. Plain JavaScript inside page.ts's script; LIMIT_LOGIC is pure and the tests run it.
 */
export const LIMIT_CSS = `
#claude-limit { margin: 0 0 14px; padding: 10px 14px; border: 1px solid var(--amber); border-left-width: 4px; border-radius: 10px; background: var(--amberbg); color: var(--ink); font-size: 14px; line-height: 1.45; }
#claude-limit b { display: block; }
button[data-claude-off] { cursor: not-allowed; }
`;

export const LIMIT_LOGIC = String.raw`
/** A reading older than this holds no button: the plan is read every hour, and an old reading may be of a plan since filled again. */
const LIMIT_TRUST_H = 3;
/**
 * The plan's limit now, or null: the window that is full (a share of 1 or more, as the reading gives it while
 * Claude Code refuses) and when Claude works again. With both windows full, that is when the later one starts
 * again. Null without a reading, on an old one, and once the window started again.
 */
function claudeLimit(results, now) {
  const s = results && results.claudeplan;
  if (!s || s.state !== 'ok' || !s.data) return null;
  const d = s.data, read = d.readAt ? Date.parse(d.readAt) : NaN;
  if (!Number.isFinite(read) || (now - read) / 36e5 > LIMIT_TRUST_H) return null;
  const full = (w) => {
    const at = w && Number(w.used) >= 1 ? Date.parse(w.resetsAt) : NaN;
    return at > now ? at : null;
  };
  const week = full(d.week), five = full(d.fiveHour);
  if (week === null && five === null) return null;
  const at = Math.max(week || 0, five || 0);
  return { window: week !== null && week >= (five || 0) ? 'week' : 'fiveHour', resetsAt: new Date(at).toISOString() };
}
/**
 * An action Claude takes once: sent while the plan is full it is answered with no work done, and must be sent
 * again. An instruction or a choice on a user issue ("merge it" too), an instruction on a video, and "Fix it".
 * A suggestion accepted for a change to a video is one too, known by its button (CLAUDE_OFF): the action alone
 * does not say whether Claude or Linear takes it.
 */
function claudeLoses(action) {
  return !!action && (action.kind === 'user-issue-note' || action.kind === 'tutorial-fix' || (action.kind === 'tutorial-note' && action.instruct === true));
}
/** The line under the top bar of every page while the plan is full; when: the time it starts again, as the page writes times. */
function limitSaid(limit, when) {
  return {
    title: limit.window === 'week' ? 'Claude\'s plan for this week is used up. It starts again ' + when + '.' : 'Claude\'s plan is used up for now. It starts again ' + when + '.',
    text: 'Until then Claude answers nothing and fixes nothing. A question you ask and a line you mark resolved are kept, and Claude takes them when the plan starts again. Instructions on an issue or a video are off until then, because Claude would lose them.'
  };
}
/** What a held button says, and what the page answers when one is sent all the same. */
function heldSaid(when) {
  return 'Not sent: Claude\'s plan is used up, so Claude would lose it. Send it after the plan starts again, ' + when + '.';
}
`;

export const LIMIT_SCRIPT = String.raw`
// ---- the Claude plan at its limit: one line on every page, and the buttons Claude would lose are off (pageLimit.ts) ----
/**
 * The buttons whose message Claude takes once: an instruction or a choice on an issue, "merge it", an instruction
 * on a video, its Try again, Fix it, a suggestion accepted for a change Claude makes, and the Overview's Run again.
 */
const CLAUDE_OFF = '[data-uinote], [data-uioffer], [data-appmerge], [data-issuemerge], [data-instruct], [data-fixapp], [data-again-issues], [data-rchoice], button.vretry[data-retry], ' +
  '[data-sg][data-decision="accept"]:not([data-kind="code"]):not([data-kind="new"])';
/** The limit the page last drew, or null. */
let claudeOff = null;
const limitWhen = (limit) => new Date(limit.resetsAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** The limit that holds this action from this button now, or null. */
function claudeHolds(action, button) {
  const limit = claudeLimit(results, Date.now());
  return limit && (claudeLoses(action) || (button && button.matches && button.matches(CLAUDE_OFF))) ? limit : null;
}
/** Each button Claude would lose: off while the plan is full, with why; as it was once the plan started again. */
function holdClaudeButtons() {
  for (const b of document.querySelectorAll(claudeOff ? CLAUDE_OFF : '[data-claude-off]')) {
    if (claudeOff) {
      if (b.disabled) continue;
      b.disabled = true;
      b.dataset.claudeOff = b.title || '';
      b.title = 'Off until Claude\'s plan starts again, ' + limitWhen(claudeOff) + '.';
    } else {
      b.disabled = false;
      if (b.dataset.claudeOff) b.title = b.dataset.claudeOff; else b.removeAttribute('title');
      delete b.dataset.claudeOff;
    }
  }
}
/** The line under the top bar and the held buttons, from the reading the page holds. */
function drawLimit() {
  claudeOff = claudeLimit(results, Date.now());
  const el = $('claude-limit');
  if (el) {
    el.hidden = !claudeOff;
    const said = claudeOff ? limitSaid(claudeOff, limitWhen(claudeOff)) : null;
    el.innerHTML = said ? '<b>' + esc(said.title) + '</b>' + esc(said.text) : '';
  }
  holdClaudeButtons();
}
// A part drawn again draws its buttons again: each new one is held too. The minute's look ends the line when the plan started again.
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
  new MutationObserver(() => { if (claudeOff) holdClaudeButtons(); }).observe(document.body, { childList: true, subtree: true });
  setInterval(drawLimit, 60000);
}
`;
