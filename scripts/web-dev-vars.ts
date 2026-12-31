import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { localWorkerKeys } from './local-feature-keys.mjs';
import { LOCAL_URL, localKey } from './local-supabase';

/**
 * `npm run web:dev` runs the app's Worker against the local Supabase.
 * Wrangler reads its settings for that from `apps/web/.dev.vars` (ignored by
 * git), written here from `supabase status` on every start, so it follows a
 * reset of the local database and never holds a hosted key.
 */
// The Bible routes need Faith Comes By Hearing's key; it is passed on from
// the environment when set (export BIBLE_BRAIN_ACCESS_KEY first), never
// printed, and the routes answer 503 without it.
const bibleBrain = process.env['BIBLE_BRAIN_ACCESS_KEY']?.trim();
// The content assistant (apps/web/worker/contentAssistant.ts) is off here, as in production until its key is set. Its key and,
// for another service that answers as OpenRouter does, OPENROUTER_URL and ASSISTANT_MODEL are passed on when set.
const openRouter = process.env['OPENROUTER_API_KEY']?.trim();
// Nearby sync's signing key (apps/web/worker/nearby.ts) and the server's backup
// keys (docs/backups.md): the local stack's own, which anyone can work out and no
// hosted list trusts (scripts/local-feature-keys.mjs), so its phones can share and save
// backups. A pair of your own from the environment takes their place, never a
// hosted one: NEARBY_SIGNING_KEY with NEARBY_CERT_KEYS, and BACKUP_SERVER_KEYS
// from `node scripts/backup-keys.mjs make`, with the public halves as
// EXPO_PUBLIC_NEARBY_CERT_KEYS and EXPO_PUBLIC_BACKUP_KEYS in
// apps/mobile/.env.development.local.
const { NEARBY_SIGNING_KEY: nearbyKey, NEARBY_CERT_KEYS: nearbyCertKeys, BACKUP_SERVER_KEYS: backupKeys } = localWorkerKeys();
writeFileSync(new URL('../apps/web/.dev.vars', import.meta.url),
  `SUPABASE_URL=${LOCAL_URL}\nSUPABASE_ANON_KEY=${localKey('SUPABASE_ANON_KEY')}\nSUPABASE_SERVICE_ROLE_KEY=${localKey('SUPABASE_SERVICE_ROLE_KEY')}\n` +
  (bibleBrain ? `BIBLE_BRAIN_ACCESS_KEY=${bibleBrain}\n` : '') + (openRouter ? `OPENROUTER_API_KEY=${openRouter}\n` : '') + (nearbyKey ? `NEARBY_SIGNING_KEY=${nearbyKey}\n` : '') +
  (backupKeys ? `BACKUP_SERVER_KEYS=${backupKeys}\n` : ''), { mode: 0o600 });

// Wrangler loads only the secrets wrangler.jsonc requires, and the Bible
// Brain key is deliberately not required (a deploy must not stop before a
// person applies it, decision 51). Local development runs from a copy that
// requires it too (apps/web/.wrangler.dev.jsonc, ignored by git), and the
// assets folder exists even before the app has been exported.
//
// The copy has no routes. With one, `wrangler dev` rewrites every request's
// URL to the route's custom domain, so links the Worker builds from its own
// address (recording links, review links, /connect) would point at
// production. Without one, the request keeps the address it came in on:
// localhost:8787 here, 10.0.2.2:8787 from the Android emulator.
const config = JSON.parse(readFileSync(new URL('../apps/web/wrangler.jsonc', import.meta.url), 'utf8')
  .split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')) as {
    secrets?: { required?: string[] }; routes?: unknown; vars?: Record<string, string>; assets?: { run_worker_first?: string[] }
  };
delete config.routes;
// Wrangler's endpoint for firing the cron by hand (`--test-scheduled`),
// /__scheduled, is a path the app's export does not have, so the assets
// layer would answer it with the page; the Worker gets it first. Production
// has no such endpoint.
config.assets = { ...config.assets, run_worker_first: [...(config.assets?.run_worker_first ?? []), '/__scheduled'] };
const devSecrets = [...(bibleBrain ? ['BIBLE_BRAIN_ACCESS_KEY'] : []), ...(openRouter ? ['OPENROUTER_API_KEY'] : []), ...(nearbyKey ? ['NEARBY_SIGNING_KEY'] : []), ...(backupKeys ? ['BACKUP_SERVER_KEYS'] : [])];
if (devSecrets.length) config.secrets = { required: [...new Set([...(config.secrets?.required ?? []), ...devSecrets])] };
// The job container (worker/jobs.ts) runs in Docker, where 127.0.0.1 is the
// container itself; it reaches the local database through Docker's name for
// the host. A plain var in the copy, since wrangler reads from .dev.vars only
// the secrets the config requires; production's config has no such var.
const jobsUrl = new URL(LOCAL_URL);
jobsUrl.hostname = 'host.docker.internal';
// The same for the Worker's own address (a job reads and puts files there), on
// the port this Worker is started on (WEB_PORT, from e2e/ui-web.sh), and
// no v2 import here: a local stack has no v2 keys (npm run v2 imports by hand).
// Production's nearby list is never trusted here: the local list, or none.
// A local stack has no real Digital Bible Library key: the Worker talks to
// the stand-in (e2e/fixtures/fakeDbl.ts) unless DBL_API_URL says otherwise.
// The video dictionary's small copies (scripts/video-copies.ts) come from
// VIDEO_COPIES_URL when set; without it the import keeps only the links.
const dblApi = process.env['DBL_API_URL']?.trim() || 'http://127.0.0.1:8799/v1';
config.vars = { ...config.vars, JOBS_SUPABASE_URL: jobsUrl.origin, JOBS_API_URL: `http://host.docker.internal:${process.env['WEB_PORT']?.trim() || '8787'}`, V2_IMPORT_ENABLED: 'false', NEARBY_CERT_KEYS: nearbyCertKeys ?? '', DBL_API_URL: dblApi, CONTENT_SOURCES_LOCAL: 'true', ...Object.fromEntries(['OPENROUTER_URL', 'ASSISTANT_MODEL'].flatMap((k) => { const v = process.env[k]?.trim(); return v ? [[k, v]] : []; })), ...(process.env['VIDEO_COPIES_URL']?.trim() ? { VIDEO_COPIES_URL: process.env['VIDEO_COPIES_URL'].trim() } : {}) };
writeFileSync(new URL('../apps/web/.wrangler.dev.jsonc', import.meta.url), JSON.stringify(config, null, 1));
mkdirSync(new URL('../apps/mobile/dist', import.meta.url), { recursive: true });
