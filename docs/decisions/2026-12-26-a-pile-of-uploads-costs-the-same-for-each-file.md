# A pile of recordings that wait to upload costs the same for each file, however many wait

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: Caleb asked whether anyone had tested the upload of 50,000 waiting recordings, because the
old app's work grew with the square of the pile. Nobody had. `scripts/bench/uploads.ts` now plays it
(the app's own language session on SQLite and simulated time), and the same fault was here: after
each uploaded file the phone wrote the whole list of files still waiting, counted them all again,
and, on a slow link, worked the whole list out again. With 50,000 waiting that was 3.7 MB written and
380 ms of processor time for each file (Node on a cloud machine); it is now 32 KB and 48 ms, and
16 ms with 5,000 waiting. One more part recorded with no signal still costs more the more wait
(1.0 s with 50,000, 1.8 s before; 26 ms with 1,000): it lists and counts once.

Two choices make it so. Work that reads every file here is spaced by `listPace` (transferWorker.ts):
none for fewer than 500 files, 10 s for 50,000, so a small pile, which is every pile in the
diagnostics so far (the longest was 96), behaves as before. A pass that a pull stopped goes on with
the list it has. The price is that counts on a very big pile may be some seconds old, and that a file
nobody asked for by hand may wait that long to be listed; what a person asks for (`trigger`,
`relist`) is listed at once. And the list a backup reads (unsentFiles.ts) is kept in parts by the
first two characters of a file's hash, so one file writes one part. We did not keep the list as a
table of its own, or keep the work lists up to date file by file: rule 1 of docs/blobs.md, that the
list is worked out and never stored as a queue, is what keeps uploads from being lost, and a list
worked out now and then keeps it.

The local checkpoint stays at every 2,000 confirmed events (PLAN.md invariant 10), though each one
taken while events wait folds those again: for 50,000 recordings that is about a minute of processor
time in all, once.

Reverse if: phones in the field hold thousands of waiting recordings and people see counts or uploads
that lag; or the upload list can be read from an index at a cost that does not depend on the files here.
