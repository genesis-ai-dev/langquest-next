import { describe, expect, it } from 'vitest';
import { localizedSubjects } from './acai.mjs';

describe('localizedSubjects', () => {
  it('keeps only requested subjects and non-English localizations', () => {
    const subjectIds = new Set(['flora:Acacia']);
    const entries = [
      {
        id: 'flora:Acacia',
        localizations: {
          eng: { preferred_label: 'Acacia' },
          fra: {
            preferred_label: 'Acacia français',
            descriptions: [{ source: 'acai', description: 'Un arbre.' }],
          },
          spa: { preferred_label: 'Acacia' },
        },
      },
      { id: 'unrelated:Thing', localizations: { fra: { preferred_label: 'Autre' } } },
    ];

    const result = localizedSubjects(subjectIds, entries);

    const credit = expect.stringMatching(
      /BiblioNexus.*Mission Mutual.*CC BY-SA 4\.0.*ACAI\/tree\/[a-f0-9]{40}/
    );
    expect(result).toStrictEqual([
      {
        language: 'fra', tag: 'fr', name: 'Français', credit, episodes: [],
        labels: {
          'flora:Acacia': { title: 'Acacia français', description: 'Un arbre.' }
        }
      },
      {
        language: 'spa', tag: 'es', name: 'Español', credit, episodes: [],
        labels: { 'flora:Acacia': { title: 'Acacia' } }
      }
    ]);
  });

  it('keeps scripts distinct and leaves missing translations absent', () => {
    const ids = new Set(['realia:Door', 'realia:Stone']);
    const records = localizedSubjects(ids, [
      { id: 'realia:Door', localizations: {
        zhs: { preferred_label: '门' },
        zht: { preferred_label: '門' }
      } },
      { id: 'realia:Stone', localizations: {
        zhs: { preferred_label: '石' },
        zht: { preferred_label: ' ' },
        eng: { preferred_label: 'Stone' }
      } }
    ]);
    expect(records.map(r => [r.tag, r.labels])).toEqual([
      ['zh-Hans', {
        'realia:Door': { title: '门' },
        'realia:Stone': { title: '石' }
      }],
      ['zh-Hant', { 'realia:Door': { title: '門' } }]
    ]);
  });

  it('omits markup and third-party descriptions and rejects ambiguous IDs', () => {
    const ids = new Set(['realia:Altar']);
    const entry = { id: 'realia:Altar', localizations: {
      fra: { preferred_label: 'Autel', descriptions: [
        { source: 'other', description: 'Unknown source' },
        { source: 'acai', description: '<em>Texte</em>' }
      ] }
    } };
    expect(localizedSubjects(ids, [entry])[0]?.labels).toStrictEqual({
      'realia:Altar': { title: 'Autel' }
    });
    expect(() => localizedSubjects(ids, [entry, entry])).toThrow(/Duplicate/);
  });
});
