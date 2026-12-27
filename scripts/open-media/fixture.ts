import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode, store, buildGroups } from './release.mjs';

export function fixture(dir: string) {
  mkdirSync(join(dir, 'v1'), { recursive: true });
  const save = store(dir);
  const groups = buildGroups({
    topics: [], overviews: [],
    passages: [
      ['f-rut-1-1', '1:1', 'First', 120],
      ['f-rut-1-2', '1:2', 'Second', 240]
    ]
  }, {
    'f-rut-1-1': { lines: [['A', 'Line one']] },
    'f-rut-1-2': { lines: [['B', 'Line two']] }
  }, save);
  const preview = save.put(Buffer.from('cover'), 'webp');
  const flora = save.json({ items: [{
    id: 'flora-barley', subject: 'flora:Barley', title: 'Barley',
    examples: ['RUT 1:1'], direct: [], cover: 1,
    views: [{ number: 1, caption: 'A caption', preview, variants: [] }]
  }] });
  const root = save.json({
    version: 1, groups, books: [{ code: 'RUT' }], images: { flora }, credit: {}
  });
  writeFileSync(join(dir, 'v1/latest.json'), encode({ version: 1, root }));
  return { root, save };
}
