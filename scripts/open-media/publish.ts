// Publish only the requested editions in the approved release. The default run reads
// the target library, verifies every file and prints a plan without writing.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { canonicalJson } from '@langquest-next/core';
import { workerBlobs } from '@langquest-next/sync/server';
import { createClient } from '@supabase/supabase-js';
import { languoidsFor } from '../../server/languoidLink';
import { uploadFiaFiles } from '../fia-files';
import { publishedDoc, SEED_ORG, seedEvents } from '../library-seed';
import { localKey, LOCAL_URL, supabaseKey } from '../local-supabase';
import { seedBehindMain } from '../seed-guards';
import { directory, read, sha } from './release.mjs';
import { buildEdition, mediaCatalog } from './seed';

const git = (args: readonly string[]) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function main() {
  const { values: args } = parseArgs({ options: {
    entities: { type: 'string' }, speech: { type: 'string' },
    language: { type: 'string', default: 'eng' },
    hosted: { type: 'boolean' }, publish: { type: 'boolean' }
  } });
  if (!args.entities) throw Error('Specify --entities');
  if (args.hosted && args.publish) {
    if (seedBehindMain(git).length || git(['rev-parse', 'HEAD']) !== git(['rev-parse', 'origin/main'])
      || git(['status', '--porcelain', '--untracked-files=no']).trim()) {
      throw Error('Hosted publication requires a clean checkout at origin/main.');
    }
  }
  const url = args.hosted ? 'https://xymxnebdwtbkfxlbylch.supabase.co' : LOCAL_URL;
  const api = args.hosted ? 'https://next.langquest.org' : 'http://127.0.0.1:8787';
  const key = args.hosted ? supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url) : localKey('SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const catalog = mediaCatalog(args.entities);
  const codes = args.language === 'localized'
    ? Object.keys(catalog.languages).filter(c => c !== 'eng') : [args.language];
  if (!codes.length || codes.some(c => !Object.hasOwn(catalog.languages, c))) throw Error('Unknown edition');
  const baseCode = (code: string) => code.split('-')[0]!;
  const languages = await languoidsFor(db, [...new Set(codes.filter(c => c !== 'zxx').map(baseCode))]);
  const build: typeof catalog.available = { items: [], documents: [] };
  const documentHashes = new Set<string>();
  const byHash = new Map<string, { sha256: string; bytes: number; format: string }>();
  const audioDirs = new Map<string, string>();
  for (const code of codes) {
    const hasSpeech = catalog.languages[code].recordings > 0;
    if (hasSpeech && !args.speech) throw Error('Specify --speech for ' + code);
    const speech = args.speech && hasSpeech
      ? args.language === 'localized' ? join(args.speech, code) : args.speech : null;
    if (args.hosted && code !== 'zxx' && !languages.has(baseCode(code))) throw Error('Missing language ' + code);
    const result = buildEdition(catalog, code, speech, languages.get(baseCode(code)) ?? null);
    build.items.push(...result.build.items);
    for (const d of result.build.documents) {
      if (!documentHashes.has(d.hash)) build.documents.push(d);
      documentHashes.add(d.hash);
    }
    for (const f of result.files) {
      byHash.set(f.sha256, f);
      if (speech && f.format === 'm4a') audioDirs.set(f.sha256, speech);
    }
  }
  const files = [...byHash.values()];
  const pins = read(new URL('./approved.json', import.meta.url));
  const unchanged = new Set<string>();
  for (const item of build.items) {
    const prior = await publishedDoc(db, item.itemId);
    const old = prior && sha(Buffer.from(canonicalJson(prior)));
    const same = old === item.docHash;
    console.log(item.itemId, !prior ? 'new' : same ? 'unchanged' : 'update from ' + old, item.docHash);
    if (args.hosted && args.publish && (pins.hosted[item.itemId] !== item.docHash
      || (!same && old !== (pins.previous[item.itemId] ?? null)))) {
      throw Error('Check the approved versions for ' + item.itemId);
    }
    if (same && prior) {
      unchanged.add(item.docHash);
      if ('deps' in prior) for (const hash of prior.deps ?? []) unchanged.add(hash);
    }
  }
  const total = files.reduce((n, f) => n + f.bytes, 0);
  console.log(build.documents.length, 'documents,', files.length, 'files,', total, 'bytes');
  if (!args.publish) return;
  const blobs = workerBlobs(api, key);
  const pictures = join(directory, 'objects');
  for (const folder of new Set([pictures, ...audioDirs.values()])) {
    const matching = files.filter(f => (audioDirs.get(f.sha256) ?? pictures) === folder);
    if (matching.length) await uploadFiaFiles(matching, folder, blobs, { log: console.log });
  }
  // No discoverable version until all the files and dependencies exist.
  const org = SEED_ORG.id;
  for (const doc of build.documents) {
    if (unchanged.has(doc.hash)) continue;
    const { data, error } = await db.rpc('library_seed_document', {
      p_org: org, p_body: canonicalJson(doc.body)
    });
    if (error || data !== doc.hash) throw Error('Storing ' + doc.hash + ': ' + (error?.message ?? 'wrong hash'));
  }
  const events = seedEvents(build, Date.now()).map(({ id, type, actorId, payload }) =>
    ({ id, type, actorId, payload }));
  const { data, error } = await db.rpc('library_seed_events', { p_org: org, p_events: events });
  if (error) throw Error('Publication: ' + error.message);
  console.log(data, 'new events');
  for (const item of build.items) {
    const doc = await publishedDoc(db, item.itemId);
    if (!doc || sha(Buffer.from(canonicalJson(doc))) !== item.docHash) throw Error('Read back ' + item.itemId);
  }
  console.log('Verified all published versions');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Publication failed');
  process.exitCode = 1;
});
