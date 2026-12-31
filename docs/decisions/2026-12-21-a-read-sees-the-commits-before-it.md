# On a phone, a read sees every commit made before it was asked for

Date: 2026-12-21 · By: Carl Sauder · Status: accepted

Reason: a phone's store commits on one connection and reads on another, so
reads go on while a commit writes (`writeConnectionDriver`,
`apps/mobile/src/storage/phoneDriver.ts`; `docs/performance-audit.md` item 1). In
WAL mode the reading connection keeps one view of the database for as long as
any of its reads is open, and expo-sqlite holds each read open over several
native calls. So reads that overlapped shared the view of the first of them,
and one asked for after a commit could answer what was there before. Turning
on a memory card backup wrote "on", read itself back as "off", saved nothing
and said there was nothing to save. The same read chooses where a language's
kept rows go: rows written right after the language started afresh went to the
place being emptied, and were swept away with it.

- **A read asked for after a commit waits for the reads begun before that
  commit** (`currentReads`). When the last of them ends the old view goes,
  and the waiting reads start on a new one. With no commit in between no read
  waits, and a commit never waits for a read.
- **It is the driver's promise, not each caller's care**: about sixty places
  read `meta` alone, and several read a list, add to it and write it back.
  `SqlDriver.all` says so, for any driver written later.
- **What it costs**: on an Android emulator, with commits and three readers
  going without a pause, the old driver answered an old value 121 to 126 times
  of 150 and this one never. A commit took 0.6 ms (0.7 before) and a read with
  nothing beside it 0.4 to 0.5 ms (the same). Under that load a small read
  took 2.4 ms at the median instead of 1.1, and all reads together ran about
  a quarter fewer a second. A read can now wait as long as the longest read
  open before it.

Not chosen: reading on the write connection, where every read would wait for
the commits in hand, which is what the second connection was made to avoid;
and answering `meta` from memory, which would leave the kept rows, the unsent
queue and the file ledger as they were.

Reverse if: the slow spans of field diagnostics show screens waiting on long
reads after a commit, or expo-sqlite reads all rows in one native call and
so holds no view open between them.
