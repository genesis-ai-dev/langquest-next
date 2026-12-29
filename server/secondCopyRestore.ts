/**
 * Brings files back from the second copy: what Backblaze holds and R2 does not (docs/blobs.md, The second copy).
 *   npm run second-copy:restore                               counts them, changes nothing
 *   npm run second-copy:restore -- --prefix <org>/<stream>/   only one organization's or language's
 *   npm run second-copy:restore -- --apply                    puts them into R2, through the app's Worker
 * Export SUPABASE_SERVICE_ROLE_KEY, API_URL (the Worker) and SECOND_COPY_B2_KEY.
 */
import { parseArgs } from 'node:util';
import { workerBlobs } from '@langquest-next/sync/server';
import { b2SignIn, b2Store } from './b2';
import { restoreRecordings } from './secondCopyJob';

const { values } = parseArgs({ options: { apply: { type: 'boolean', default: false }, prefix: { type: 'string', default: '' } } });
const apiUrl = process.env['API_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const b2Key = process.env['SECOND_COPY_B2_KEY'];
if (!apiUrl || !key || !b2Key) {
  console.error('API_URL, SUPABASE_SERVICE_ROLE_KEY and SECOND_COPY_B2_KEY are required');
  process.exit(1);
}
const r = await restoreRecordings(workerBlobs(apiUrl, key), b2Store(await b2SignIn(b2Key)), { apply: values.apply, prefix: values.prefix });
console.log(`${r.missing} files (${Math.round(r.bytes / 1e6)} MB) are only at Backblaze; ${values.apply ? `${r.restored} restored, ${r.failed} failed` : 'add --apply to restore them'}`);
if (r.failed > 0) process.exit(1);
