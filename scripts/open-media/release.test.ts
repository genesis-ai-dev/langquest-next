import { describe, expect, it } from 'vitest';
import { encode, sha } from './release.mjs';

describe('deterministic serialization', () => {
  it('hashes equal for objects with keys in different orders', () => {
    expect(sha(encode({ b: 2, a: 1 }))).toBe(sha(encode({ a: 1, b: 2 })));
  });
});

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildGroups, store } from './release.mjs';
import { bounded, reader, safeName } from './client.mjs';

it('changes just one branch, handles an ETag, verifies each file and keeps the last working copy', async () => {
  const root = mkdtempSync(join(tmpdir(), 'obml-'));
  try {
    const cloud = store(root);
    const release = (line: string) => {
      const audio = { topics: [], overviews: [], passages: [
        ['f-rut-2-1', '2:1–23', 'Harvest', 547], ['f-luk-1-1', '1:1', 'Luke', 12]
      ] };
      const groups = buildGroups(audio, {
        'f-rut-2-1': { lines: [['A', line]] }, 'f-luk-1-1': { lines: [['B', 'unchanged']] }
      }, cloud);
      return { version: 1, root: cloud.json({ version: 1, groups, optionalField: 'future v1 client' }) };
    };
    let pointer = release('old');
    let bad = false;
    const paths: string[] = [];
    const client = reader(join(root, 'phone'), async (url: string, opts: RequestInit) => {
      const path = new URL(url).pathname;
      paths.push(path);
      if (path === '/v1/latest.json') {
        if (new Headers(opts.headers).get('If-None-Match') === pointer.root.sha256) return new Response(null, { status: 304 });
        return Response.json(pointer, { headers: { etag: pointer.root.sha256 } });
      }
      const data = readFileSync(join(root, path));
      if (bad && data.toString().includes('"new"')) data[0] = 42;
      return new Response(data);
    });
    await client.syncGroup(await client.latest(), 'RUT');
    await client.syncGroup(pointer, 'LUK');
    const active = () => readFileSync(join(root, 'phone/RUT.active.json'), 'utf8');
    const previous = active();
    paths.length = 0;
    await client.syncGroup(await client.latest(), 'RUT');
    expect(paths).toEqual(['/v1/latest.json']);
    pointer = release('new');
    bad = true;
    paths.length = 0;
    await expect(client.syncGroup(await client.latest(), 'RUT')).rejects.toThrow('Invalid media');
    expect(active()).toBe(previous);
    expect(paths).toHaveLength(4);
    bad = false;
    paths.length = 0;
    await client.syncGroup(pointer, 'RUT');
    await client.syncGroup(pointer, 'LUK');
    expect(active()).not.toBe(previous);
    expect(paths).toHaveLength(1);
    await expect(client.syncGroup({ ...pointer, version: 2 }, 'RUT')).rejects.toThrow('Unsupported');
    expect(() => safeName({ ...pointer.root, path: '/objects/../other' })).toThrow();
    await expect(bounded(new Response('too long'), 2)).rejects.toThrow('Oversized');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
