/**
 * The Frontier Claude plan at its limit
 * (docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md). While a window of the plan is
 * full Claude can start nothing: every page says so in one line under the top bar, with when the plan starts
 * again. Every button stays on: what an admin sends to Claude waits in the database, because the workflows ask
 * the plan before they start Claude and take nothing while it is full
 * (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md). The answer to a tap says until when
 * (pageOpsActions.ts actionSaid, `keptUntil`).
 *
 * The page knows the limit from the hourly reading (sources/claudePlan.ts), and says it only on a reading young
 * enough to trust. Plain JavaScript inside page.ts's script; LIMIT_LOGIC is pure and the tests run it.
 */
export const LIMIT_CSS = `
#claude-limit { margin: 0 0 14px; padding: 10px 14px; border: 1px solid var(--amber); border-left-width: 4px; border-radius: 10px; background: var(--amberbg); color: var(--ink); font-size: 14px; line-height: 1.45; }
#claude-limit b { display: block; }
`;

export const LIMIT_LOGIC = String.raw`
/** A reading older than this says nothing of now: the plan is read every hour, and an old reading may be of a plan since filled again. */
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
/** The line under the top bar of every page while the plan is full; when: the time it starts again, as the page writes times. */
function limitSaid(limit, when) {
  return {
    title: limit.window === 'week' ? 'Claude\'s plan for this week is used up. It starts again ' + when + '.' : 'Claude\'s plan is used up for now. It starts again ' + when + '.',
    text: 'Until then Claude answers nothing and fixes nothing. Everything you send to Claude is kept: Claude takes it by itself when the plan starts again, and you need not send it again.'
  };
}
`;

export const LIMIT_SCRIPT = String.raw`
// ---- the Claude plan at its limit: one line on every page (pageLimit.ts) ----
const limitWhen = (limit) => new Date(limit.resetsAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** The line under the top bar, from the reading the page holds. */
function drawLimit() {
  const limit = claudeLimit(results, Date.now());
  const el = $('claude-limit');
  if (!el) return;
  el.hidden = !limit;
  const said = limit ? limitSaid(limit, limitWhen(limit)) : null;
  el.innerHTML = said ? '<b>' + esc(said.title) + '</b>' + esc(said.text) : '';
}
// The minute's look ends the line when the plan started again.
if (typeof document !== 'undefined' && typeof setInterval !== 'undefined') setInterval(drawLimit, 60000);
`;
