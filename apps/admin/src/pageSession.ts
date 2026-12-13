/**
 * The dashboard's own sign-in, kept live: the access token every read sends.
 *
 * A page load starts some twenty reads at once, and each one asks for a
 * token. When the token is about to run out, they all found it so in the
 * same moment, and each renewed it with the same refresh token: about two
 * dozen renewals in one millisecond, one account, once an hour (LAN-351).
 * And when any renewal failed, even for a lost connection or a server
 * error, the page forgot the sign-in and asked for the password and the
 * authenticator code again. Now one renewal runs at a time and every read
 * waits for it, and only Supabase Auth's own refusal of the refresh token
 * ends the sign-in. A renewal that got no answer keeps the sign-in: the
 * token is used while it lasts, and the next load renews again.
 *
 * Plain JavaScript run inside page.ts's script; apps/admin/test/session.test.ts
 * runs it with new Function.
 */
export const SESSION_LOGIC = String.raw`
/** Supabase Auth refused the refresh token itself: a 4xx that is not a timeout or a rate limit. */
function renewalRefused(status) { return status >= 400 && status < 500 && status !== 408 && status !== 429; }

/**
 * token(): a live access token, null when there is no sign-in (or Auth ended it),
 * or an error when the token ran out and could not be renewed just now.
 * o.read() the tab's session or null; o.borrowed() the app's verified token or null;
 * o.post(refreshToken) the renewal's answer as { status, body }, rejecting with no network;
 * o.keep(session) and o.drop() write the tab's session; o.now() the time in ms.
 */
function sessionTokens(o) {
  let running = null;
  async function renew(s) {
    let res = null;
    try { res = await o.post(s.refresh_token); } catch { res = null; }
    if (res && res.status >= 200 && res.status < 300 && res.body && res.body.access_token) {
      o.keep(res.body);
      return res.body.access_token;
    }
    if (res && renewalRefused(res.status)) {
      // A sign-in made meanwhile in this tab is not the one Auth refused.
      const now = o.read();
      if (now && now.refresh_token === s.refresh_token) o.drop();
      return null;
    }
    if ((s.expires_at || 0) * 1000 > o.now()) return s.access_token;
    throw new Error('Could not renew the sign-in just now. The next refresh tries again.');
  }
  return function token() {
    const s = o.read();
    if (!s) return Promise.resolve(o.borrowed());
    if ((s.expires_at || 0) * 1000 > o.now() + 60000) return Promise.resolve(s.access_token);
    if (!running) running = renew(s).finally(() => { running = null; });
    return running;
  };
}
`;
