import type { CollectionDoc, LibraryDoc } from '@langquest-next/core';
import { compareCollections, compareReport, liveGuidesToRead } from './seed-compare';

const S3 = 'https://s3.amazonaws.com/cbbt-er.public/pericopes/eng/luk/p2';
const step = (id: string, text: string, url?: string) => ({ id, title: id, text, audio: { ...(url ? { url } : {}), seconds: 60 } });
const guide = (ref: string, steps: ReturnType<typeof step>[]) =>
  ({ format: 'study@1', title: ref, pattern: 'FIA', about: '', source: '', language: 'eng', ref, versification: 'v'.repeat(64), steps, resources: [], terms: [], deps: [] }) as unknown as LibraryDoc;
const docs = new Map<string, LibraryDoc>([
  // Luke 1:5-25 as published: every step with its recording.
  ['luk-live', guide('LUK 1:5-25', [step('hear', 'Listen.', `${S3}/s1/v1/vbr6.mp3`), step('stage', 'Zechariah…', `${S3}/s2/v1.1/vbr6.mp3`), step('scenes', 'Scenes…', `${S3}/s3/v1.1/vbr6.mp3`)])],
  // FIA's revision: new text for two steps, one without its recording yet, one at its new address.
  ['luk-next', guide('LUK 1:5-25', [step('hear', 'Listen.', `${S3}/s1/v1/vbr6.mp3`), step('stage', 'Zechariah, revised…'), step('scenes', 'Scenes, revised…', `${S3}/s3/v1.2/vbr6.mp3`)])],
  ['jhn-live', guide('JHN 3:1-21', [step('hear', 'Listen.')])],
  ['jhn-next', guide('JHN 3:1-21', [step('hear', 'Listen.', 'https://example.org/jhn.mp3')])],
  ['gen-same', guide('GEN 2:4-25', [step('hear', 'Listen.', 'https://example.org/gen.mp3')])],
  ['mat-live', guide('MAT 1:1-17', [step('hear', 'Listen.', 'https://example.org/mat.mp3')])],
  ['act-next', guide('ACT 1:1-11', [step('hear', 'Listen.', 'https://example.org/act.mp3')])]
]);
const collection = (entries: [string, string][]): Pick<CollectionDoc, 'entries'> => ({ entries: entries.map(([ref, doc]) => ({ ref, title: ref, doc })) });
const live = collection([['GEN 2:4-25', 'gen-same'], ['MAT 1:1-17', 'mat-live'], ['LUK 1:5-25', 'luk-live'], ['JHN 3:1-21', 'jhn-live']]);
const next = collection([['GEN 2:4-25', 'gen-same'], ['LUK 1:5-25', 'luk-next'], ['JHN 3:1-21', 'jhn-next'], ['ACT 1:1-11', 'act-next']]);
const read: string[] = [];
const liveDoc = (h: string) => { read.push(h); return docs.get(h); };

describe('comparing a collection with the one published', () => {
  it('finds the steps that would lose their recording and the passages left out, and counts the rest', () => {
    expect(compareCollections(live, liveDoc, next, (h) => docs.get(h))).toEqual({
      guides: { before: 4, after: 4, changed: 2 },
      dropped: ['MAT 1:1-17'],
      added: ['ACT 1:1-11'],
      silenced: ['LUK 1:5-25 stage'],
      moved: 1, voiced: 1, reworded: 2
    });
    // A guide that is the same document is never read.
    expect(read).not.toContain('gen-same');
  });

  it('reads only the published guides that changed', () => {
    expect(liveGuidesToRead(live, next).sort()).toEqual(['jhn-live', 'luk-live']);
  });

  it('matches several guides at one passage in order', () => {
    const two = collection([['LUK 1:5-25', 'luk-live'], ['LUK 1:5-25', 'jhn-live']]);
    const one = collection([['LUK 1:5-25', 'luk-live']]);
    expect(compareCollections(two, (h) => docs.get(h), one, (h) => docs.get(h))).toMatchObject({ dropped: [], silenced: [], guides: { changed: 0 } });
  });

  it('stops for silent steps and left-out passages, and says which', () => {
    const report = compareReport([
      { itemId: 'langquest.fia.eng', change: compareCollections(live, (h) => docs.get(h), next, (h) => docs.get(h)) },
      { itemId: 'langquest.fia.fra', change: null }
    ]);
    expect(report.blocking).toBe(2);
    expect(report.text).toBe([
      'compared with what is published:',
      '  langquest.fia.eng: 4 guides → 4, 2 changed; recordings moved 1, gained 1, text changed in 2 steps; 1 passages added',
      '    steps that would lose their recording: 1 (LUK 1:5-25 stage)',
      '    passages left out: 1 (MAT 1:1-17)',
      '  langquest.fia.fra: not published yet'
    ].join('\n'));
    expect(report.tsv).toBe('langquest.fia.eng\tloses its recording\tLUK 1:5-25 stage\nlangquest.fia.eng\tleft out\tMAT 1:1-17\n');
    expect(compareReport([{ itemId: 'langquest.fia.eng', change: compareCollections(live, (h) => docs.get(h), live, (h) => docs.get(h)) }]))
      .toMatchObject({ blocking: 0, tsv: '' });
  });
});
