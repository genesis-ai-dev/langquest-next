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
 * A session with a code entered is kept in localStorage, one for every tab, until
 * Sign out or KEEP_MS without a renewal
 * (docs/decisions/2026-12-31-the-dashboard-keeps-its-sign-in-for-7-days.md), so
 * a link opens the dashboard also when no other tab is open or the browser put
 * it to sleep. A password without its code stays in its own tab
 * (sessionStorage). A sign-in and a sign-out are told to the open tabs over a
 * BroadcastChannel, and one tab renews at a time (a Web Lock), since a refresh
 * token is good once.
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

/** A sign-in ends this long after its last token ran out: each use renews it, so this is the time without use. */
const KEEP_MS = 7 * 24 * 3600 * 1000;

/** A tab with no sign-in waits this long for the others before it asks for the password; a later answer still signs it in. */
const ASK_MS = 500;

/**
 * This browser's session, one for all its tabs. o.shared (localStorage) holds it under o.key once a code was
 * entered, o.own (this tab's sessionStorage) until then; o.now() is the time in ms; o.channel (a BroadcastChannel)
 * and o.locks (navigator.locks) reach the other tabs, null where the browser has none; o.wait(ms) is setTimeout;
 * o.opened() runs when another tab's sign-in arrives, o.ended() when this one was signed out in another tab.
 */
function tabSession(o) {
  const waiting = new Set();
  let refused = null;
  // The session this tab last used: another tab's sign-out has already taken it from the shared store.
  let used = null;
  const verified = (s) => !!s && claims(s.access_token).aal === 'aal2';
  const parsed = (storage) => { try { return JSON.parse(storage.getItem(o.key) || 'null'); } catch { return null; } };
  function drop() { o.shared.removeItem(o.key); o.own.removeItem(o.key); }
  function read() {
    let s = parsed(o.shared);
    if (s && !(s.expires_at * 1000 + KEEP_MS > o.now())) { o.shared.removeItem(o.key); s = null; }
    s = s || parsed(o.own);
    if (s) used = claims(s.access_token).session_id;
    return s;
  }
  function write(s) {
    const text = JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at });
    if (verified(s)) { o.shared.setItem(o.key, text); o.own.removeItem(o.key); } else o.own.setItem(o.key, text);
    used = claims(s.access_token).session_id;
  }
  const tell = (message) => { if (o.channel) o.channel.postMessage(message); };
  /** Takes a session when this browser has none, or an older copy of the same one. Never another account's. */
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
  // A tab from before 2026-12-31 kept its verified session to itself; it moves to the shared store.
  const before = parsed(o.own);
  if (verified(before)) { o.own.removeItem(o.key); if (before.expires_at * 1000 + KEEP_MS > o.now()) adopt(before); }
  if (o.channel) o.channel.onmessage = (e) => {
    const m = e.data || {};
    if (m.ask) { const s = read(); if (verified(s)) tell({ have: s }); }
    if (m.have && m.have.access_token !== refused) {
      // The tab that signed in wrote the shared store before it told, so there may be nothing left to take.
      const mine = read();
      if (adopt(m.have) || (mine && mine.access_token === m.have.access_token)) {
        for (const found of waiting) found();
        o.opened();
      }
    }
    if (m.ended) {
      const mine = read();
      if (mine && claims(mine.access_token).session_id === m.ended) drop();
      if (used === m.ended) { used = null; o.ended(); }
    }
  };
  return {
    read, drop,
    keep(s) { write(s); if (verified(s)) tell({ have: read() }); },
    /** The server refused this token: forget its session, and do not take the same one back from a tab that still has it. */
    refuse(token) {
      refused = token;
      const s = read();
      if (s && s.access_token === token) drop();
    },
    /** Signed out here: every tab on this session is. Returns the session it ended. */
    end() {
      const s = read();
      drop();
      const id = s && claims(s.access_token).session_id;
      used = null;
      if (id) tell({ ended: id });
      return s;
    },
    /** Asks the other tabs, for one opened before 2026-12-31 that keeps its sign-in to itself; true as soon as one gave it. */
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
    // Another tab may have renewed it while this one waited for its turn.
    const s = o.tab.read();
    if (!s) return null;
    if (fresh(s)) return s.access_token;
    let res = null;
    try { res = await o.post(s.refresh_token); } catch { res = null; }
    // Meanwhile a tab may have signed out, which a late answer must not undo, or signed in, which is not what Auth answered about.
    const now = o.tab.read();
    if (!now) return null;
    if (now.refresh_token !== s.refresh_token) return fresh(now) ? now.access_token : null;
    if (res && res.status >= 200 && res.status < 300 && res.body && res.body.access_token) {
      o.tab.keep(res.body);
      return res.body.access_token;
    }
    if (res && renewalRefused(res.status)) { o.tab.drop(); return null; }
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
    shared: localStorage, own: sessionStorage, key: o.key, now: () => Date.now(), opened: o.opened, ended: o.ended,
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
