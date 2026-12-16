# On Android, every connection the app's requests use is pinged every 15 seconds

Date: 2026-12-02 · By: Carl Sauder · Status: accepted

Reason: Cloudflare's Worker logs showed why the Acts download of 2026-12-02
waited (`docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md`,
its amendment of that day). The request for chapter 20's link never reached
the Worker. For 16 minutes no request from that phone reached it. In that
time the phone sent its diagnostics to Supabase, and a computer on the same
network reached the same Worker every few minutes. Then six of the phone's
requests arrived within a fifth of a second, and each was answered in under
one. On Android, React Native's fetch sends every request to one host over
one shared HTTP/2 connection (OkHttp), and it sets no ping and no time
limit. That connection most likely went dead without a reset. Each request
then queued on it until Android's TCP gave up on it, which takes about a
quarter of an hour. Bible Brain and the Worker did not hang.

The 2-minute limit (`limitedFetch`) ends each wait. Stopping a request,
though, leaves its connection in OkHttp's pool, so the try 30 seconds later
waits on the same dead connection. After three such waits a chapter counts
as failed until the app restarts. Requests left waiting also take up the 5
places OkHttp gives one server.

So an Android-only Expo module, `apps/mobile/modules/http-pings`, gives
React Native's client factory (`OkHttpClientProvider.setOkHttpClientFactory`)
React Native's own builder with an HTTP/2 ping every 15 seconds
(`PING_SECONDS`).
- A connection whose answer has not come by the next ping fails, with every
  request on it, and OkHttp sends those requests again on a new connection.
  A dead connection is found within 15 to 30 seconds.
- React Native's WebSocket module builds on the same client, so the realtime
  channel's socket gets the ping too.
- 15 seconds is the realtime channel's heartbeat (`src/server/supabase.ts`),
  which already wakes the radio that often while the app is open. OkHttp
  keeps an idle connection, and pings it, for up to 5 minutes after its
  last request.
- The time limits stay the app's own (`limitedFetch`): an OkHttp read limit
  would also end slow answers that are still coming.

It is a native change, so merging it makes a new Android build for store
review, and only that build pings. The module is Android's alone
(`expo-module.config.json`), so the iPhone's fingerprint does not change and
no iPhone build is made: an iPhone's requests go through NSURLSession, not
OkHttp, and no hang like this one has been seen there. The `android-native`
job compiles the module, runs its JUnit tests and lints it
(`scripts/ci-scope.mjs`). `apps/mobile/test/httpPings.test.ts` checks what
autolinking needs to find it.

Reverse if: field diagnostics show the pings costing battery or data that
people notice, or the 2-minute stops (`no_answer`) keep coming on good links
from builds that ping. The second would mean a dead connection was not the
cause.
