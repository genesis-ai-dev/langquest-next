// The script only builds SQL; what staff and admins may do is held by server/publisherImportSmoke.sql.
import { ebibleAll, importerOf, IMPORTERS, languagesOf, parseArgs } from './publisher-import';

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

  it('asks for the first languages eBible.org has a Bible for that no run took, read from its list when asked, naming the importer', async () => {
    expect(importerOf('ebible')).toBe('ebible');
    expect(IMPORTERS['ebible']).toMatchObject({ source: 'ebible.org', langquestOnly: true });
    const asked: { url: string; agent: string | null }[] = [];
    const csv = '"languageCode","translationId","title","downloadable","OTbooks","NTbooks"\n"fra","fraLSG","Louis Segond","True","39","27"\n"aai","aai","Tur","True","0","27"\n"zzz","zzzNT","Gone","False","0","27"\n"aai","aai2","Tur 2","True","0","27"\n';
    const fake = (async (url: string, init?: RequestInit) => {
      asked.push({ url, agent: new Headers(init?.headers).get('user-agent') });
      return new Response(csv);
    }) as typeof fetch;
    expect(await ebibleAll(new Set(), fake)).toEqual(['aai', 'fra']);
    expect(await ebibleAll(new Set(['aai']), fake)).toEqual(['fra']);
    await expect(ebibleAll(new Set(['aai', 'fra']), fake)).rejects.toThrow(/in a run already/);
    expect(asked[0]).toEqual({ url: 'https://ebible.org/Scriptures/translations.csv', agent: expect.stringMatching(/^LangQuest-Importer\//) });
  });
});
