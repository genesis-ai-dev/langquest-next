# Nearby opens only with X25519MLKEM768, a QR-started join too

Date: 2026-12-10 · By: Carl Sauder · Status: accepted

Supersedes `docs/decisions/2026-12-09-nearby-session-keys-add-mlkem768.md`, and
amends decision 225.

Reason: the 2026-12-09 decision added an X25519MLKEM768 opening beside the
80-byte X25519 one, so that a phone with it could still meet a phone without
it, and kept links a QR code began on X25519. Keeping both forms took a room
that tried a teammate again at once with X25519 after an unanswered offer, a
Hello ability saying which form a phone takes, a ten-minute timer and two
diagnostics counts. It also left a way to hold two phones on X25519 (block the
radio until no Hello gets through), and a length that tells a listener which
build a phone runs. None of it was needed: no organization but the test one
had nearby sync on, so no phone in the field spoke the 80-byte opening. So
every opening is now X25519MLKEM768, one form each way, 1264 bytes from the
initiator and 1168 from the responder, and there is nothing to choose and
nothing to fall back to.

A QR-started join uses it too, because a join is the session a recording is
worth most for later. Its `kSess` comes from the code's 16-byte secret, which
a photo of the screen gives. After Give the app, the same secret goes to the
new phone over the group's Wi-Fi, under a 10-character password that a
recording of the handshake lets anyone try offline. The join carries the
language's discovery key and the starting copy, and one decrypted join would
also take `kSess` away from every recorded teammate session of that
generation. With X25519 alone, a recorded join stayed closed only while X25519
held. With ML-KEM-768 in the opening, it stays closed unless ML-KEM-768 is
broken too. The inviter still draws its X25519 key and nonce before it shows
the code, and the pin covers those. Its ML-KEM ciphertext, made to the
newcomer's key, cannot be drawn ahead and needs no pin: a rogue group that
sends the pinned X25519 key cannot work out the X25519 secret, so it has no
keys.

The opening is frozen for the life of the app, as the 80-byte one was
(decision 225): a build from before this decision and a build since are
strangers to each other, and neither reaches Hello's "get a newer app". That is
acceptable only because no phone in the field had nearby sync on. Before staff
turn it on for another organization, that organization's phones need a build
from this date or later. The library stays `@noble/post-quantum` 0.7.1,
pinned, for the reasons the 2026-12-09 decision gives. The layout is
`packages/core/src/nearbySigning.ts`, the opening
`packages/sync/src/nearbyOpening.ts`, and the test signer
(`packages/sync/src/testing/memoryNearbyLink.ts`) runs Node's own ML-KEM-768,
which makes the phone's keys from the same seeds, so the fleet and every
session test run this opening and `packages/sync` still imports no library
beyond Node in its doubles (decision 104).

Reverse if: a phone in the field shows the longer opening too slow or too
large for its pipe, or ML-KEM-768 is found weak. Once an organization in the
field has nearby sync on, either change is a new opening under a new `info`
that a responder tries beside this one, with a way for an initiator to choose,
as the 2026-12-09 decision built.
