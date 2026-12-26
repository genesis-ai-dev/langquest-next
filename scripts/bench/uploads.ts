/**
 * A phone with thousands of recordings that wait to upload (LAN-58): the app's own language session
 * on SQLite, kept on disk as the app keeps it, against the in-memory server, on simulated time. The
 * translator recorded offline for weeks; the phone then opens the language, records one more part
 * with no signal, and gets a signal. Each number is the phone's own work (CPU of this process, and
 * what it writes to its database), never the network's time, for a few sizes of the pile.
 *
 *   npm run bench:uploads                        1,000, 5,000 and 20,000 recordings
 *   npm run bench:uploads -- 50000               one size
 *   npm run bench:uploads -- 50000 --files=300   stop after 300 uploads (a slow build)
 *   npm run bench:uploads -- 5000 --call=1500    a slow link: 1.5 s for each answer
 *
 * What must hold: the cost of one more recording and of one uploaded file does not grow with the
 * pile. Node on a laptop: compare runs with each other, not with a phone.
 */
import { measureUploads } from '../../packages/sync/src/testing/uploadPile';

const sizes = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number);
const files = Number(process.argv.find((a) => a.startsWith('--files='))?.slice(8) ?? Infinity);
const callMs = Number(process.argv.find((a) => a.startsWith('--call='))?.slice(7) ?? 300);

for (const recordings of sizes.length ? sizes : [1000, 5000, 20000]) {
  const r = await measureUploads({ recordings, files, callMs });
  console.log(`${recordings} recordings waiting: ${JSON.stringify(r)}`);
}

// A call still out when the session closed holds a real timer; nothing waits for it.
process.exit(0);
