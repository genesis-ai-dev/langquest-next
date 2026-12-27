# A phone sends up to five recordings at once, and one at a time on a poor connection

Date: 2026-12-27 · By: Caleb Koster · Status: accepted

Reason: uploads went one after another. In the field a recording of 30 KB and one of 300 KB both
take about 0.8 s (diag.records, 60 days to 2026-12): most of the time is waiting for the server's
answer, not sending bytes. So 50,000 waiting recordings took more than 10 hours on a good
connection. Translators in the field had tens of thousands of audio files waiting several times with
the last app, so Caleb asked for several at the same time, tested as close to life as possible.

One at a time was a choice for memory: the last app sent 4 and fetched 25 with whole files in memory
(docs/blobs.md rule 6). A phone's upload here is read from disk by the system and never enters
JavaScript, so that reason holds only for the web, where the shared 24 MB budget holds it.

Measured with the app's own language session, real audio files (168 KB each, the field's mean) and
the local server over a connection made slow (`npm run bench:uploads:server`), seconds for each file:

| Connection | 1 at once | 3 | 5 | 8 |
| --- | --- | --- | --- | --- |
| Good: 80 ms, 1,250 KB/s up | 0.76 | 0.26 | 0.16 | 0.16 |
| Usual: 300 ms, 375 KB/s up | 1.32 | | 0.57 | |
| Slow: 600 ms, 64 KB/s up | 4.28 | | 3.02 | |

Five, because eight were no faster, and because Android's network code sends at most five requests
to one server at once; uploads have a client of their own there, so they take no place from sync.

The number is not fixed. Several files on a poor connection only share it: each takes longer, and a
drop loses all of them part-way. So a phone starts with one, takes one more after each file that went
in under 4 s, one fewer after one that took over 10 s, and half after a failure. We did not read the
connection's kind from the phone: "4G" says nothing about the speed at that place.

The test found a second fault, older than this change. With the connection gone a file fails in
milliseconds, and the phone went on to the next, so the whole pile failed within seconds and each
file then waited out its own backoff (30 s, up to 30 minutes) with the connection long back. In a
test with 600 recordings and a connection cut again and again there were 944 failed tries, and
nothing went up for about 45 s after each cut. Now three failures in a row pause the files not yet
tried, from 5 s to 60 s: 18 failed tries, and the uploads go on within seconds. A file the server
itself refuses does not count, so refused files never hold up good ones.

A pull still stops new files (rule 7), and files on their way go on meanwhile. After it the free
places are filled at once, where a pass used to wait for its slowest file.

Reverse if: phones in the field fail more uploads than before (`transfer` records, `up`), or sync
gets slower while a pile goes up.
