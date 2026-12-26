import { backupContentsOf } from '../src/backupContents';
import { MemoryStore } from '../src/memoryStore';
import type { WriteBatch } from '../src/types';
import { readUnsentFiles, UnsentList, unsentFilesKey, unsentFilesText, type UnsentFile } from '../src/unsentFiles';

const KEY = unsentFilesKey('org1', 'luke');
/** Hashes spread over the parts as real ones are. */
const files = (n: number, from = 0): UnsentFile[] => Array.from({ length: n }, (_, k) => {
  const i = from + k;
  return { hash: (i % 256).toString(16).padStart(2, '0') + i.toString(16).padStart(62, '0'), format: 'm4a' };
});
const sorted = (list: readonly { hash: string }[] | null) => (list ?? []).map((f) => f.hash).sort();

/** A store that keeps what each write held. */
function store() {
  const s = new MemoryStore();
  const writes: Record<string, string>[] = [];
  const commit = s.commit.bind(s);
  s.commit = async (b: WriteBatch) => { if (b.meta) writes.push(b.meta); await commit(b); };
  const saved = async () => readUnsentFiles(s, KEY, (await s.meta(KEY)) ?? '');
  return { s, writes, saved, list: () => new UnsentList(s, 'org1', 'luke') };
}

describe('the list of recordings still to upload', () => {
  it('writes one small part of a long list for a file that went up', async () => {
    // Why: the whole list was written after each file, 3.7 MB for 50,000 (docs/blobs.md rule 13).
    const { writes, saved, list } = store();
    const l = list();
    const all = files(5000);
    await l.write(all);
    expect(sorted(await saved())).toEqual(sorted(all));
    writes.length = 0;
    await l.write(all.slice(1));
    expect(writes).toHaveLength(1);
    expect(Object.keys(writes[0]!)).toHaveLength(1);
    expect(Object.values(writes[0]!)[0]!.length).toBeLessThan(2500);
    expect(sorted(await saved())).toEqual(sorted(all.slice(1)));
    await l.write(all.slice(1));
    expect(writes, 'the same list is not written again').toHaveLength(1);
  });

  it('is kept whole once it is short, and nothing of the long one comes back', async () => {
    const { s, saved, list } = store();
    const l = list();
    await l.write(files(1000));
    await l.write(files(3));
    expect(await s.meta(KEY)).toBe(unsentFilesText(files(3)));
    expect(sorted(await saved())).toEqual(sorted(files(3)));
    await l.write(files(400, 2000));
    expect(sorted(await saved())).toEqual(sorted(files(400, 2000)));
  });

  it('a later session reads a long list, and its first write leaves none of the old parts', async () => {
    // Why: a file left in a stale part would be saved in every backup as still to upload.
    const { saved, list } = store();
    await list().write(files(1000));
    const next = list();
    expect(sorted(await next.read())).toEqual(sorted(files(1000)));
    const left = files(1000).filter((f) => !f.hash.startsWith('0'));
    await next.write(left);
    expect(sorted(await saved())).toEqual(sorted(left));
  });

  it('a backup holds every recording of a long list', async () => {
    const { s, list } = store();
    await list().write(files(600));
    const held = await backupContentsOf(s, new Set(['org1']), new Set(files(600).map((f) => f.hash)));
    expect(sorted(held.files)).toEqual(sorted(files(600)));
  });

  it('reads the list an older build wrote, and says when it cannot read one', async () => {
    const { s, saved, list } = store();
    await s.setMeta(KEY, unsentFilesText(files(700)));
    expect(sorted(await list().read())).toEqual(sorted(files(700)));
    await s.setMeta(KEY, '{"parts":3}');
    expect(await saved()).toBeNull();
  });
});
