import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlobFiles } from '@langquest-next/sync/server';
import { fetchFiaFiles, fiaFileFormat, fiaFileKey, fiaFileOf, readFiaFiles, uploadFiaFiles } from './fia-files';

// LangQuest keeps FIA's files (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md):
// FIA deletes a step's recording when it publishes a newer version of it, and Luke's 20 files could not come.

const STEP = 'https://s3.amazonaws.com/cbbt-er.public/pericopes/eng/luk/p1/s1/v2/vbr6.mp3';
const MAP = 'https://s3.amazonaws.com/cbbt-er.public/maps/c47/1500.JPEG';
const GONE = 'https://s3.amazonaws.com/cbbt-er.public/pericopes/eng/luk/p1/s2/v1/vbr6.mp3';
const bytes: Record<string, Uint8Array> = { [STEP]: new TextEncoder().encode('step one'), [MAP]: new TextEncoder().encode('a map') };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

let dir = '';
let asked: string[] = [];
const get = (async (url: string) => {
  asked.push(url);
  const b = bytes[url];
  return b ? new Response(b) : new Response('AccessDenied', { status: 403 });
}) as typeof fetch;

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fia-files-')); asked = []; });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('FIA\'s files, kept by LangQuest', () => {
  it('keeps a file only in a format R2 keeps, by its extension', () => {
    expect(fiaFileFormat(STEP)).toBe('mp3');
    expect(fiaFileFormat(MAP)).toBe('jpg');
    expect(fiaFileFormat('https://x/a.png?v=2')).toBe('png');
    expect(fiaFileFormat('https://x/a.tif')).toBeNull();
    expect(fiaFileFormat('https://x/a')).toBeNull();
    expect(fiaFileFormat('not an address')).toBeNull();
  });

  it('downloads each address once, under its hash, and says which did not come', async () => {
    const first = await fetchFiaFiles([STEP, MAP, GONE, STEP, 'https://x/a.tif'], dir, { get });
    expect(first.fetched).toBe(2);
    expect(first.failed).toEqual([{ url: GONE, answer: '403' }]);
    expect(first.index.get(STEP)).toEqual({ sha256: sha(bytes[STEP]!), bytes: 8, format: 'mp3' });
    expect(readFileSync(join(dir, `${sha(bytes[MAP]!)}.jpg`))).toEqual(Buffer.from(bytes[MAP]!));
    // A format R2 does not keep is never asked for.
    expect(asked).not.toContain('https://x/a.tif');
    expect(fiaFileOf(first.index)(MAP)).toEqual({ hash: sha(bytes[MAP]!), format: 'jpg', bytes: bytes[MAP]!.length });
    expect(fiaFileOf(first.index)(GONE)).toBeUndefined();

    // A second run asks only for what did not come.
    asked = [];
    const again = await fetchFiaFiles([STEP, MAP, GONE], dir, { get });
    expect(asked).toEqual([GONE]);
    expect(again.index.size).toBe(2);
  });

  it('downloads again a file gone from the folder', async () => {
    const { index } = await fetchFiaFiles([STEP], dir, { get });
    rmSync(join(dir, `${index.get(STEP)!.sha256}.mp3`));
    expect(readFiaFiles(dir).size).toBe(0);
    asked = [];
    await fetchFiaFiles([STEP], dir, { get });
    expect(asked).toEqual([STEP]);
    expect(existsSync(join(dir, `${index.get(STEP)!.sha256}.mp3`))).toBe(true);
  });

  it('uploads to LangQuest\'s guide files only what R2 does not have yet', async () => {
    const { index } = await fetchFiaFiles([STEP, MAP], dir, { get });
    const put = new Map<string, Uint8Array>();
    const blobs: BlobFiles = {
      list: async (prefix) => (prefix === 'langquest/_org/' ? [{ key: fiaFileKey(index.get(STEP)!), size: 8 }] : []),
      get: async () => new Uint8Array(),
      put: async (key, b) => { put.set(key, b); },
      remove: async () => {}
    };
    const up = await uploadFiaFiles([...index.values(), index.get(MAP)!], dir, blobs);
    expect(up).toEqual({ had: 1, uploaded: 1 });
    expect([...put.keys()]).toEqual([`langquest/_org/${sha(bytes[MAP]!)}.jpg`]);
    expect(Buffer.from(put.get(`langquest/_org/${sha(bytes[MAP]!)}.jpg`)!)).toEqual(Buffer.from(bytes[MAP]!));
  });
});
