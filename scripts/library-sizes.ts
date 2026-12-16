/**
 * Works out the size of every library document that has none yet
 * (server/librarySizes.ts, docs/offline-content-plan.md section 5), a batch
 * at a time until nothing is left. The Worker does the same every ten
 * minutes and also looks up, in the file store, files a document names
 * without a size; this does not, so run it after a seed to have sizes at
 * once and leave those files to the Worker.
 *
 * The local stack runs it after its library step (scripts/local-db.mjs):
 * wrangler dev fires none of the Worker's crons, and the local job tick
 * fires only the five-minute one (scripts/job-tick.mjs), so locally nothing
 * else sizes a document and a download's list says "Size not known yet".
 *
 *   npm run library:sizes                 the local stack (its key from `supabase status`)
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run library:sizes
 */
import { createClient } from '@supabase/supabase-js';
import { sizeLibraryDocuments } from '../server/librarySizes';
import { LOCAL_URL, supabaseKey } from './local-supabase';

const url = process.env['SUPABASE_URL'] ?? LOCAL_URL;
let key: string;
try {
  key = supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
const sb = createClient(url, key, { auth: { persistSession: false } });
let sized = 0;
let unread = 0;
for (;;) {
  const r = await sizeLibraryDocuments(sb, { limit: 200 });
  sized += r.sized;
  unread += r.unread;
  if (r.sized === 0) break;
}
console.log(JSON.stringify({ sized, unread }));
