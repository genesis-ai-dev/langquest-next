// The script builds SQL, and `step` builds imports on a local stack; what staff and admins may do is held by
// server/publisherImportSmoke.sql.
import type { SupabaseClient } from '@supabase/supabase-js';
import { IMPORT_BYTES, IMPORT_REQUESTS, runImports, type OpenRun } from '../server/publisherImport';
import { buildWaiting, importerOf, IMPORTERS, languagesOf, parseArgs } from './publisher-import';

/**
 * A local stack with one FIA run in English whose guides are built and whose run is not finished yet: the
 * state a Worker tick leaves when English FIA reads past its share of the source.
 */
function builtNotFinished() {
  const calls: string[] = [];
  const run: OpenRun = {
    id: 'run-1', orgId: 'org-1', importer: 'fia', source: 'BibleAquifer', options: { languages: ['eng'] },
    cursor: { items: [{ itemId: 'fia.eng', kind: 'material', name: 'FIA', description: '', docHash: 'a'.repeat(64), count: 3, language: 'eng' }] },
    done: 1, total: 1
  };
  let taken = false;
  const sb = {
    rpc: async (fn: string) => {
      calls.push(fn);
      if (fn === 'import_run_next') { const r = taken ? null : run; taken = true; return { data: r, error: null }; }
      if (fn === 'import_publish_staff_runs') return { data: 1, error: null };
      return { data: true, error: null };
    }
  } as unknown as SupabaseClient;
  const noFetch = (async () => { throw new Error('no source read is needed to finish a built run'); }) as unknown as typeof fetch;
  return { sb, calls, noFetch };
}

describe('npm run publisher-import step (LAN-295)', () => {
  it('a Worker tick that has read its share of the source leaves the run unfinished, for the next tick', async () => {
    const { sb, calls, noFetch } = builtNotFinished();
    await runImports(sb, { fetch: noFetch, meter: { bytes: IMPORT_BYTES, requests: IMPORT_REQUESTS } }, 60_000);
    expect(calls).not.toContain('import_run_finish');
  });

  it('builds the waiting run to its end at once, past a tick\'s share of the source, and publishes it', async () => {
    const { sb, calls, noFetch } = builtNotFinished();
    const r = await buildWaiting(sb, { fetch: noFetch, meter: { bytes: IMPORT_BYTES, requests: IMPORT_REQUESTS } }, 60_000);
    expect(r).toEqual({ steps: 1, errors: 0, published: 1 });
    expect(calls).toEqual(['import_run_next', 'import_run_finish', 'import_run_next', 'import_publish_staff_runs']);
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
