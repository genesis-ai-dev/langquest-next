# A phone does no file work it cannot use: no tick offline, no fetch it has no room for, no count of nothing new

Date: 2026-12-16 · By: Carl Sauder · Status: accepted

Reason: once the fleet ran the app's own sessions (decision of
2026-12-15), it showed each phone spending more CPU on files than on
syncing, with no files to move. It also showed a full phone fetching what
could not fit, again and again (`docs/fleet-simulation.md`, What it found).
Carl asked for those costs to be cut. Three habits made them, and each now
stops where its work cannot change anything:

- **The transfer workers' minute tick passes only online.** Offline, a
  pass attempts nothing and counts what the last one counted (`blobs.md`
  rule 8). Every change to the work asks for its own pass: a file's news, a
  sync attempt (one that finds no signal too), a passage kept, a nearby
  link. The way back online calls `trigger`. Online, the tick stays the
  catch-all of rule 6. A pass that tried no file no longer works its list
  out a second time at its end, since that list cannot have changed; a
  change meanwhile asks for a pass of its own (`dirty`). In `normalDay`
  work lists went from 566,081 to 238,748 a week.
- **A download that cannot fit is not fetched.** The session asks the
  files for the space free on the device (`LocalFiles.freeBytes`; the
  app's `BlobStore` answers with `Paths.availableDiskSpace`, a browser
  with null). A file whose confirmed size is bigger fails at once with
  `NoRoomError` and waits on the backoff ladder like any failure. On a
  phone, the download writes as its bytes come, so each such try fetched
  bytes before the write failed. The test is the whole free space, not
  room above the 500 MB kept for recording (`roomBytes`): a recording a
  person's work needs still comes while it fits, as before. Only a fetch
  that could never land is held back. In `orgWeek`, downloads refused for
  want of room went from 79,007 a week to none, and the same 1,710 landed.
- **The offline count runs only when something it reads changed.** The
  client tells its listeners after every write as well as every change,
  and three in four counts in `normalDay` recounted a language that had not
  changed. The count notes what it read (the fold's revision and object,
  the files here, the passages kept, a kept language's lines, the first
  download's progress) and skips a count with the same. Counts went from
  22,955 to 5,770.

The fleet reports offline counts beside work lists, and the nightly guard
holds both (`scripts/fleet/expected.json`).

Reverse if: a phone shows files waiting while it is offline that a later
change does not count, or a phone back in reach that moves nothing until a
minute's tick (some way online returns without `trigger`); or a device's
free space is wrong low, so that files that would fit wait (then ask the
platform again before failing, or fetch and let the write decide); or
an offline mark that does not follow a change (an input of the count not in
`countInputs`).
