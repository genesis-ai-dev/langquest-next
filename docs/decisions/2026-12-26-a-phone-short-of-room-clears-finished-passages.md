# A phone short of room clears the audio of its person's finished passages, once the server has confirmed all of it

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: a phone never deleted a recording of a passage its person had worked
on (docs/blobs.md rule 10), however long ago it was finished. A person who
records many passages fills the phone, and then cannot record. LangQuest v2
kept audio for good and had this problem (LAN-18, LAN-20, LAN-213). Caleb
chose (2026-12-26) that the phone may clear it, on the condition that it
removes only audio that is confirmed to be uploaded to the server.

A recording of a passage the person worked on may go only when all of these
are true (`packages/core/src/finishedAudio.ts`):

- **The server confirmed it.** The server's own `v1.BlobStored` for the file
  is on this phone, no later event says the file is gone or damaged, and its
  size is exactly the size of the file here. The server writes that event
  only after storage took the bytes and checked them against the file's name
  (decisions.md 69); a phone cannot write it. If one file of the passage here
  is not confirmed so, the passage keeps all its files.
- **The passage is finished.** Every step of its flow is done, whatever the
  flow, and it has no draft, no open request and no unanswered feedback.
- **The person did not choose to keep it.** A book's Download now marks every
  passage of the book as chosen, the person's own too.
- **The phone needs the space.** Less than the 500 MB kept for recording is
  free, and teammates' recordings that the server has cannot free enough. The
  2 GB cap on the store does not count as need.

The passage with the oldest version goes first, and no more go than the space
asks for. They go before a teammate's unconfirmed copies (decision 226,
level 2), since the server has these and may not have those.

A cleared passage is not kept any more: its button offers the download, it
plays online, and a person who downloads it has chosen it, so it stays. It
comes back by itself only when all that is missing fits in what is free above
1 GB. Without that gap a phone would fetch it, be short again, and clear it
again, on the person's data. This narrows decision 61, where work done kept a
passage for good.

Considered: taking finished passages out of what a phone keeps by default. It
is simpler, but a phone with plenty of room would lose offline audio for
nothing. Asking the server about each file again at the moment of clearing: a
phone that is offline and full could then not record, and the confirmation
already comes from the server alone. Sharing nearby keeps its own rules
unchanged: a phone may still take a cleared passage from a teammate's phone
when it has room.

After this, the server holds the only copy of some recordings. A second copy
of the server's files is LAN-443's, and is decided there.
Reverse if: people offline miss the audio of finished passages (then clear
only after asking), or a cleared recording cannot be fetched again from the
server (then stop clearing until a second copy exists).
