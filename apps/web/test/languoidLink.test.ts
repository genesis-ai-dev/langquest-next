import { validateDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { languoidCode, languoidOf, languoidsFor, withLanguoid } from '../../../server/languoidLink';
import { languoidTable, LANGUOIDS } from './fakeLanguoids';

const db = (opts: { fail?: boolean } = {}) => {
  const t = languoidTable(LANGUOIDS, opts);
  return { sb: { from: t.from } as unknown as SupabaseClient, asked: t.asked };
};
const id = (code: string) => LANGUOIDS.find((l) => l.code === code)!.id;

describe('the languoid of an imported item', () => {
  it('files a source code under the code the world list uses', () => {
    expect(['zht', 'zhs', 'nep', 'swa', 'ZHO', 'cug', 'eng', 'hin'].map(languoidCode)).toEqual(['cmn', 'cmn', 'npi', 'swh', 'cmn', 'cnq', 'eng', 'hin']);
  });

  it('finds every code in one read, by the code as given', async () => {
    const { sb, asked } = db();
    const found = await languoidsFor(sb, ['eng', 'zht', 'zhs', 'nep', 'xyz']);
    expect(asked).toEqual([['eng', 'cmn', 'npi', 'xyz']]);
    expect(Object.fromEntries(found)).toEqual({
      eng: { id: id('eng'), code: 'eng' },
      zht: { id: id('cmn'), code: 'cmn' },
      zhs: { id: id('cmn'), code: 'cmn' },
      // Not Glottolog's "nep", which is the Eastern Pahari family.
      nep: { id: id('npi'), code: 'npi' }
    });
  });

  it('takes a language, never a family, and a language before a dialect', async () => {
    const t = languoidTable([
      { code: 'abc', id: '00000000-0000-4000-8000-0000000000d1', level: 'dialect' },
      { code: 'abc', id: '00000000-0000-4000-8000-0000000000d2', level: 'language' },
      { code: 'fam', id: '00000000-0000-4000-8000-0000000000d3', level: 'family' },
      { code: 'old', id: '00000000-0000-4000-8000-0000000000d4', active: false }
    ]);
    const found = await languoidsFor({ from: t.from } as unknown as SupabaseClient, ['abc', 'fam', 'old']);
    expect(Object.fromEntries(found)).toEqual({ abc: { id: '00000000-0000-4000-8000-0000000000d2', code: 'abc' } });
  });

  it('leaves an item the list has no language for unlinked, and asks nothing for no codes', async () => {
    const { sb, asked } = db();
    expect(await languoidOf(sb, 'xyz')).toBeNull();
    expect(await languoidsFor(sb, [])).toEqual(new Map());
    expect(asked).toEqual([['xyz']]);
  });

  it('throws when the list does not answer, so the step is tried again', async () => {
    await expect(languoidOf(db({ fail: true }).sb, 'eng')).rejects.toThrow(/did not answer/);
  });

  it('puts the languoid on a document that stays valid', async () => {
    const doc = { format: 'material@1', kind: 'key_terms', title: 'Words', language: 'zht', terms: [], deps: [] };
    const linked = withLanguoid(doc, await languoidOf(db().sb, 'zht'));
    expect(linked).toEqual({ ...doc, languoid: { id: id('cmn'), code: 'cmn' } });
    expect(validateDoc(linked)).toBeNull();
    expect(withLanguoid(doc, null)).toBe(doc);
    expect(validateDoc({ ...doc, languoid: { id: 'cmn', code: 'cmn' } })).toBe('languoid names an id and a code');
    expect(validateDoc({ ...doc, languoid: { id: id('cmn'), code: 'Mandarin' } })).toBe('languoid names an id and a code');
  });
});
