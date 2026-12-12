/**
 * Works out the size of every library document that has none yet
 * (server/librarySizes.ts, docs/offline-content-plan.md section 5), a batch
 * at a time until nothing is left. The Worker does the same every ten
 * minutes and also looks up, in the file store, files a document names
 * without a size; this does not, so run it after a seed to have sizes at
 * once and leave those files to the Worker.
 *
 *   npm run library:sizes                 the local stack
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run library:sizes
 */
import { createClient } from '@supabase/supabase-js';
import { sizeLibraryDocuments } from '../server/librarySizes';

const url = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54421';
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
if (!key) {
  console.error('SUPABASE_SERVICE_ROLE_KEY is required');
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
