# 118. A Worker request needs a session that is still live

Date: 2026-10-15 · By: Carl Sauder · Status: accepted

Reason: the Worker verifies access tokens itself (`getClaims`), and a
verified token stays valid until it expires, an hour, after its session is
gone. A security audit found that a lost phone signed out from another
(`sign-in-code`'s "sign out my other phones"), or a deleted account, kept
reading recordings and reports, and could mint API tokens, until then. Now
`profileOf` also asks `session_is_live` for the token's `session_id`
(migration 20261016100000), remembering the answer for 30 seconds per
isolate so a run of blob requests asks once (`apps/web/worker/liveSessions.ts`).
When the question cannot be answered, the verified token stands: a
database hiccup must not sign every phone out.
Reverse if: the extra query shows in the Worker's latency; then ask only on
the routes that mint credentials or change data.

Amended (2026-12-13, Carl Sauder): the database asks too, before every API
request (LAN-442). The phones' own requests (sync's `append_events` and
`pull_events`, the snapshots, invites, sign-in codes) go to PostgREST, which
checks only a token's signature and expiry, so a lost phone signed out from
another still read and added the person's work for up to an hour. PostgREST
now runs `request_session_live` first (`pgrst.db_pre_request`, migration
20261213150000; `server/sessionLiveSmoke.sql`): a token whose `session_id`
is no longer in `auth.sessions`, or is past its `not_after`, gets `LQ002`.
A request with no `session_id` passes (the public and service role keys,
and claims set by hand: the nearby relay, the SQL smokes). On `LQ002` the
app renews its sign-in at once (`supabaseTransport.ts`), and Supabase Auth
refuses an ended one. supabase-js (2.120) keeps a sign-in whose renewal was
refused while its access token is still valid, so the lost phone still shows
the person signed in until that token ends, as before; every sync it tries
meanwhile is refused and stays queued on it. Then the next refusal signs it
out, as decision 87 does, so nothing but Auth's answer ends a sign-in.
`packages/sync/test/integration.test.ts` signs a phone out from another and
syncs it: on the old database it sent a change, now it sends and gets
nothing. Unlike the
Worker, the database cannot fail to answer its own question, so there is
no fallback. It costs one read of `auth.sessions` by its primary key per
request. Rejected: a check inside each sync function (every other RPC
stayed open, and each new one would need it), and a 10-minute token (it
shrinks the gap, does not close it, and makes every phone renew six times
as often). Reverse if: the per-request read shows in the database's
statement times; then check only in the RPCs that read or change work.
