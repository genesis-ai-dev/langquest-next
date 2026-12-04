// The script builds SQL, and `step` builds imports on a local stack; what staff and admins may do is held by
// server/publisherImportSmoke.sql.
import type { SupabaseClient } from '@supabase/supabase-js';
import { canonicalJson } from '@langquest-next/core';
import { createHash } from 'node:crypto';
import { IMPORT_BYTES, type ImportedItem, type OpenRun } from '../server/publisherImport';
import { buildWaiting, importerOf, IMPORTERS, languagesOf, parseArgs } from './publisher-import';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** A local stack with one FIA run waiting, in English: what `step` is asked to build. */
function waitingFia() {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const v11n = canonicalJson({ format: 'versification@1', code: 'eng', name: 'English', maxVerses: { JHN: [51] } });
  const run: OpenRun = { id: 'run-1', orgId: 'org-1', importer: 'fia', source: 'BibleAquifer', options: { languages: ['eng'] }, cursor: {}, done: 0, total: null };
  let taken = false;
  const sb = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      switch (fn) {
        case 'import_run_next': { const r = taken ? null : run; taken = true; return { data: r, error: null }; }
        case 'library_docs_for_publisher': return { data: [{ hash: sha(v11n), body: v11n, is_current: true }], error: null };
        case 'import_run_put_documents': return { data: (args['p_bodies'] as string[]).map(sha), error: null };
        case 'import_publish_staff_runs': return { data: 0, error: null };
        default: return { data: true, error: null };
      }
    }
  } as unknown as SupabaseClient;
  const files: Record<string, unknown> = {
    'BibleAquifer/FIATranslationGuide/main/eng/metadata.json': {
      scripture_burrito: { languages: [{ name: { en: 'English' } }], ingredients: { 'json/43.content.json': {} } },
      article_metadata: { 'eng-jhn-p1-v1': {} }
    },
    'BibleAquifer/FIATranslationGuide/main/eng/json/43.content.json': [
      { content_id: 'eng-jhn-p1-v1', title: 'John 1:1–5', media_type: 'Text', index_reference: '43001001-43001005', content: '<h2>Hear</h2><p>Listen.</p>' }
    ]
  };
  const fetch = (async (url: string) => {
    const body = files[url.replace('https://raw.githubusercontent.com/', '')];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }) as unknown as typeof globalThis.fetch;
  return { sb, fetch, calls };
}

describe('npm run publisher-import -- step (LAN-295)', () => {
  it('builds a waiting import to its end, even past what one Worker tick may read', async () => {
    const stack = waitingFia();
    // As English FIA does: its one step reads past a tick's share of the source (decisions.md 174: 47 MB).
    const out = await buildWaiting(stack.sb, { fetch: stack.fetch, meter: { bytes: IMPORT_BYTES - 1 } });
    expect(out).toEqual({ steps: 2, errors: 0, published: 0 });
    const finish = stack.calls.find((c) => c.fn === 'import_run_finish');
    // Finished, so the sheet offers Publish: the tutorial "Bring in your own material" waits for it.
    expect((finish?.args['p_manifest'] as ImportedItem[] | undefined)?.map((i) => i.itemId)).toEqual(['fia.eng']);
  });
});

describe('npm run publisher-import (decisions.md 174)', () => {
  it('reads the command, the organization, the importer and where to work', () => {
    expect(parseArgs(['grant', 'org-wc', 'fia', '--source', 'WordCollective', '--hosted'])).toEqual({
      command: 'grant', org: 'org-wc', importer: 'fia', source: 'WordCollective', languages: undefined, hosted: true, json: false, workdir: undefined
    });
    expect(parseArgs(['request', 'langquest', 'aquifer-notes', 'eng,fra', '--hosted'])).toMatchObject({
      command: 'request', org: 'langquest', importer: 'aquifer-notes', languages: 'eng,fra', hosted: true
    });
    expect(parseArgs(['list', '--workdir', '/tmp/stack', '--json'])).toMatchObject({ command: 'list', hosted: false, json: true, workdir: '/tmp/stack' });
    expect(parseArgs([]).command).toBe('list');
  });

  it('takes only an importer it knows, each with where it reads from', () => {
    expect(importerOf('fia')).toBe('fia');
    expect(IMPORTERS['fia']!.source).toBe('BibleAquifer');
    expect(importerOf('aquifer-notes')).toBe('aquifer-notes');
    expect(IMPORTERS['aquifer-notes']!.source).toBe('BibleAquifer');
    expect(importerOf('aquifer-uw')).toBe('aquifer-uw');
    expect(IMPORTERS['aquifer-uw']!.languages).toContain('swh');
    expect(importerOf('aquifer-ubs')).toBe('aquifer-ubs');
    expect(languagesOf('aquifer-ubs', 'all')).toEqual(['apd', 'arb', 'bis', 'eng', 'fra', 'hau', 'hin', 'ibo', 'ind', 'por', 'rus', 'spa', 'swh', 'tpi', 'vie', 'zhs', 'zht', 'zlm']);
    expect(IMPORTERS['aquifer-ubs']!.langquestOnly).toBe(true);
    expect(importerOf('aquifer-bibles')).toBe('aquifer-bibles');
    expect(languagesOf('aquifer-bibles', 'all')).toEqual(['arb', 'bis', 'eng', 'fas', 'fra', 'grc', 'guj', 'hau', 'heb', 'hin', 'ibo', 'ind', 'nep', 'por', 'spa', 'swh', 'vie', 'zhs', 'zht']);
    expect(IMPORTERS['aquifer-bibles']!.langquestOnly).toBe(true);
    for (const bad of [undefined, 'door43', "fia'; drop table x; --"]) expect(() => importerOf(bad)).toThrow();
  });

  it('asks for languages by their codes, or all that an importer offers', () => {
    expect(languagesOf('aquifer-notes', ' eng,fra,eng ')).toEqual(['eng', 'fra']);
    expect(languagesOf('aquifer-notes', 'all')).toEqual(['eng', 'arb', 'fra', 'hin', 'ind', 'por', 'rus', 'spa', 'swh', 'zht']);
    expect(() => languagesOf('fia', 'all')).toThrow(/Name fia's languages/);
    for (const bad of [undefined, '', 'English', "eng'); drop table x; --", 'eng,,FRA']) expect(() => languagesOf('aquifer-notes', bad)).toThrow();
  });
});
