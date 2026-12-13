# Nearby session keys add an X25519MLKEM768 opening and keep the X25519 one

Date: 2026-12-09 · By: Keean · Status: superseded by 2026-12-10-nearby-opens-only-with-x25519mlkem768

Reason: the nearby opening agreed session keys with X25519 only
(`docs/nearby-sync-plan.md`, Session keys). A later form was always going to
be a new `info` that a responder tries beside the ones it knows. This one is
X25519MLKEM768, the TLS hybrid of that name: the initiator sends an ML-KEM-768
encapsulation key and an X25519 public key, the responder sends the ciphertext
and its X25519 public key, and both derive the session keys with HKDF-SHA256
over the ML-KEM shared secret, the X25519 shared secret and `kSess`. An
all-zero X25519 result is still refused. The 80-byte X25519 opening stays, so
a phone that only speaks it still connects, and a QR link stays on it. An
initiator that can speak the hybrid offers it first; if that peer never
answers, the next attempt uses the X25519 opening. That is a step away from
the plan's "an initiator sends the oldest form", which would leave two new
phones on X25519 for as long as an old build is supported. Ed25519
certificates, attestations and install keys are unchanged (decision 217).
ML-KEM-768 on the phone is `@noble/post-quantum` (`ml_kem768`), because Hermes
has no WebCrypto and nearby crypto is already pure JavaScript. The Worker
does not run this exchange, so it does not grow a second implementation.
The code is `packages/sync/src/nearbyOpening.ts` and
`apps/mobile/src/nearby/nearbyCryptoModel.ts`.
Reverse if: a field build shows the hybrid opening is too large for the pipe,
or `@noble/post-quantum` cannot run on Hermes.

Amended (2026-12-09, Caleb Koster): a review of this change found that a new
phone that connected first to an older one waited out the room's back-off and
the older phone's own wait to connect: in the room's tests the pair met after
24 seconds, where two older phones meet after 4. A no-answer also marked the
teammate's advert as heard, so the new phone did not try it again, and the
fallback was kept per tag for the whole run, so any lost opening (a radio at
the edge of range) left two new phones on X25519. So: an offer that gets no
answer is tried again at once with the 80-byte opening, with no back-off and
nothing marked; the pair now meets after 8 seconds. Hello's `can` says
`opening-mlkem768` on every phone that takes X25519MLKEM768, whichever opening
its session used, and the room offers each teammate what its last Hello said:
an older phone gets X25519 for the run, and a new one gets the offer again
after a lost opening. With no Hello since an offer got no answer, the room uses
X25519 with that teammate for ten minutes, then offers again. Hello is sealed,
so only a holder of `kSess` can change what it says; someone who blocks the
radio can hold a pair on X25519 only while no Hello gets through. The opening's
length tells a listener which build a phone runs. Diagnostics count
`mlkem` and `mlkemRetried` (`supabase/migrations/20261209220000_diag_nearby_mlkem.sql`).
This cites decision 225, whose 80-byte opening it extends; 225 is amended to
match. The library is `@noble/post-quantum` 0.7.1 (2026-08-27), pinned, not
0.8.0, which rewrote ML-KEM and came out the day before this change; neither
has an independent audit, and both give the same bytes. The gain is narrow,
because the session keys already mix in `kSess`: X25519MLKEM768 protects a
recorded session only where the team's discovery key also leaks and X25519 is
later broken. Fixed test values and OpenSSL 3.5's ML-KEM-768 check the opening
(`packages/sync/test/nearbyMlkem.test.ts`), and Hermes, the phone's engine,
gives the same bytes as Node.
