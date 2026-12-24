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
 * The session lives in each tab's own sessionStorage, so a tab a link opened
 * knew nothing of the tab beside it that was signed in, and asked for the
 * password and the code again. The open tabs now hand it to each other over a
 * BroadcastChannel (docs/decisions/2026-12-24-open-dashboard-tabs-share-one-sign-in.md):
 * a new tab asks, a renewal and a sign-out are told to all, and one tab renews
 * at a time (a Web Lock), since a refresh token is good once. Nothing is kept
 * outside the tabs: closing the last one still signs out.
 *
 * Plain JavaScript run inside the scripts of two Workers' pages, so it is here and not in
 * either: the dashboard (apps/admin/src/page.ts) and the timing samples
 * page (apps/web/worker/timingReviewPage.ts); apps/admin/test/session.test.ts
 * runs it with new Function.
 */
export const SESSION_LOGIC = String.raw`
/** Supabase Auth refused the refresh token itself: a 4xx that is not a timeout or a rate limit. */
function renewalRefused(status) { return status >= 400 && status < 500 && status !== 408 && status !== 429; }

/** What a token says of itself: aal ('aal2' once a code was entered), sub (the account) and session_id. */
function claims(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } }

/** A new tab waits this long for the others before it asks for the password; a later answer still signs it in. */
const ASK_MS = 500;

/**
 * This tab's session, shared with the other open tabs of the same browser.
 * o.storage and o.key hold it; o.channel (a BroadcastChannel) and o.locks (navigator.locks) reach the
 * other tabs, null where the browser has none; o.wait(ms) is setTimeout;
 * o.opened() runs when another tab's sign-in arrives, o.ended() when this one was signed out in another tab.
 */
function tabSession(o) {
  const waiting = new Set();
  let refused = null;
  function read() { try { return JSON.parse(o.storage.getItem(o.key) || 'null'); } catch { return null; } }
  function write(s) { o.storage.setItem(o.key, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at })); }
  function drop() { o.storage.removeItem(o.key); }
  const verified = (s) => !!s && claims(s.access_token).aal === 'aal2';
  const tell = (message) => { if (o.channel) o.channel.postMessage(message); };
  /** Takes another tab's session when this tab has none, or an older copy of the same one. Never another account's. */
  function adopt(s) {
    if (!verified(s) || s.access_token === refused) return false;
    const mine = read();
    if (mine) {
      const m = claims(mine.access_token), c = claims(s.access_token);
      if (m.sub !== c.sub) return false;
      if (m.aal === 'aal2' && (m.session_id !== c.session_id || s.expires_at <= mine.expires_at)) return false;
    }
    write(s);
    return true;
  }
  if (o.channel) o.channel.onmessage = (e) => {
    const m = e.data || {};
    if (m.ask) { const s = read(); if (verified(s)) tell({ have: s }); }
    if (m.have && adopt(m.have)) {
      for (const found of waiting) found();
      o.opened();
    }
    if (m.ended) {
      const mine = read();
      if (mine && claims(mine.access_token).session_id === m.ended) { drop(); o.ended(); }
    }
  };
  return {
    read, drop,
    keep(s) { write(s); if (verified(s)) tell({ have: read() }); },
    /** The server refused this token: forget the session, and do not take the same one back from a tab that still has it. */
    refuse(token) { refused = token; drop(); },
    /** Signed out here: every tab on this session is. Returns the session it ended. */
    end() {
      const s = read();
      drop();
      const id = s && claims(s.access_token).session_id;
      if (id) tell({ ended: id });
      return s;
    },
    /** Asks the other tabs; true as soon as one gave this tab a session it did not have. */
    ask() {
      if (!o.channel) return Promise.resolve(false);
      return new Promise((done) => {
        const found = () => { waiting.delete(found); done(true); };
        waiting.add(found);
        tell({ ask: true });
        o.wait(ASK_MS).then(() => { waiting.delete(found); done(false); });
      });
    },
    /** Runs work while no other tab does; a tab that holds the lock too long is not waited for. */
    async alone(work) {
      if (!o.locks) return work();
      let began = false;
      try { return await o.locks.request(o.key, { signal: AbortSignal.timeout(20000) }, () => { began = true; return work(); }); }
      catch (err) { if (began) throw err; return work(); }
    }
  };
}

/**
 * token(): a live access token, null when there is no sign-in (or Auth ended it),
 * or an error when the token ran out and could not be renewed just now.
 * o.tab is tabSession's; o.borrowed() the app's verified token or null;
 * o.post(refreshToken) the renewal's answer as { status, body }, rejecting with no network;
 * o.now() the time in ms.
 */
function sessionTokens(o) {
  let running = null;
  const fresh = (s) => (s.expires_at || 0) * 1000 > o.now() + 60000;
  async function renew() {
    // A tab that slept may hold a copy another tab has renewed since, whose refresh token is spent.
    await o.tab.ask();
    const s = o.tab.read();
    if (!s) return null;
    if (fresh(s)) return s.access_token;
    let res = null;
    try { res = await o.post(s.refresh_token); } catch { res = null; }
    if (res && res.status >= 200 && res.status < 300 && res.body && res.body.access_token) {
      o.tab.keep(res.body);
      return res.body.access_token;
    }
    if (res && renewalRefused(res.status)) {
      // A sign-in that came meanwhile, here or from another tab, is not the one Auth refused.
      const now = o.tab.read();
      if (now && now.refresh_token !== s.refresh_token) return fresh(now) ? now.access_token : null;
      o.tab.drop();
      return null;
    }
    if ((s.expires_at || 0) * 1000 > o.now()) return s.access_token;
    throw new Error('Could not renew the sign-in just now. The next refresh tries again.');
  }
  return function token() {
    const s = o.tab.read();
    if (!s) return Promise.resolve(o.borrowed());
    if (fresh(s)) return Promise.resolve(s.access_token);
    if (!running) running = o.tab.alone(renew).finally(() => { running = null; });
    return running;
  };
}

/** A page's sign-in with the browser's own parts: { tab, token, borrowed }. o.supabaseUrl, o.anonKey, o.key, o.appKey, o.opened, o.ended. */
function pageSession(o) {
  /** The web app's own session on this host, while it is verified and still fresh. Only read, never renewed. */
  function borrowed() {
    try {
      const s = JSON.parse(localStorage.getItem(o.appKey) || 'null');
      if (!s || !s.access_token || (s.expires_at || 0) * 1000 <= Date.now() + 60000) return null;
      return claims(s.access_token).aal === 'aal2' ? s.access_token : null;
    } catch { return null; }
  }
  const tab = tabSession({
    storage: sessionStorage, key: o.key, opened: o.opened, ended: o.ended,
    channel: typeof BroadcastChannel === 'function' ? new BroadcastChannel(o.key) : null,
    locks: (typeof navigator !== 'undefined' && navigator.locks) || null,
    wait: (ms) => new Promise((r) => setTimeout(r, ms))
  });
  const token = sessionTokens({
    tab, borrowed, now: () => Date.now(),
    post: async (refreshToken) => {
      const res = await fetch(o.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { apikey: o.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken }),
        signal: AbortSignal.timeout(15000)
      });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    }
  });
  return { tab, token, borrowed };
}
`;
