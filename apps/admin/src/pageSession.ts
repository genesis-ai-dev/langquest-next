/**
 * The ops dashboard's own sign-in, kept live (LAN-351). A tab keeps its
 * session in sessionStorage and renews it with its refresh token when it is
 * about to run out. Two rules:
 *
 * - One renewal for the whole page. A load starts some twenty reads at once,
 *   and each asks for a token: when every one renewed by itself, one person
 *   sent twenty-four renewals of the same refresh token in one second, and
 *   when the network dropped them, Supabase Auth logged each as a server
 *   error.
 * - Only Supabase Auth's own refusal (a 4xx that is not a timeout or a rate
 *   limit) ends the sign-in. A lost network or a 5xx leaves it saved, and the
 *   read fails with a message; the next load renews again. Before, any failed
 *   renewal deleted the session and asked the person to sign in again.
 *
 * Plain JavaScript inside page.ts's script; page.ts makes `token` with
 * tokenSource. Tested in apps/admin/test/session.test.ts.
 */
export const SESSION_LOGIC = String.raw`
/** Whether Supabase Auth's answer to a renewal ends the sign-in: its own refusal, not a timeout, a rate limit, a 5xx or a lost network (no status). */
function renewalEnds(status) {
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
}
/** The message of a read whose renewal did not get through; the session stays saved. */
const RENEWAL_FAILED = 'Could not renew the sign-in. Try again in a moment.';
/**
 * The page's live access token: the tab's own, renewed when it is about to run out, else the app's while it lasts.
 * deps: session() and borrowed() read the saved ones; renew(refreshToken) asks Supabase Auth, rejecting with the
 * answer's status when there is one; forget() deletes the tab's session; now() is the clock.
 */
function tokenSource(deps) {
  let renewing = null;
  async function renewNow(s) {
    try { return (await deps.renew(s.refresh_token)).access_token; }
    catch (err) {
      if (renewalEnds(err && err.status)) { deps.forget(); return null; }
      throw new Error(RENEWAL_FAILED);
    }
  }
  return async function token() {
    const s = deps.session();
    if (!s) return deps.borrowed();
    if ((s.expires_at || 0) * 1000 > deps.now() + 60000) return s.access_token;
    if (!renewing) renewing = renewNow(s).finally(() => { renewing = null; });
    return renewing;
  };
}
`;
