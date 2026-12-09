# Nearby session keys add an X25519MLKEM768 opening and keep the X25519 one

Date: 2026-12-09 · By: Keean · Status: accepted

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
