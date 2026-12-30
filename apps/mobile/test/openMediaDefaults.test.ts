import { expect, it } from 'vitest';
import { emptyOrgState, foldLanguage, foldOrg, followLibraryItem, offerOpenMedia, openMediaOn, recommendedFor, type AnyEvent } from '@langquest-next/core';
import { referenceStudy } from '../src/reference/passagesModel';
import { defaultMedia, editionCodes, mediaShelf } from '../src/reference/openMediaModel';

const row = (language: string, hash = 'a'.repeat(64)) => ({
  item_id: `open-media.words.${language}`,
  name: language,
  doc_hash: hash,
});

const languageOf = (itemId: string) => itemId.split('.')[2] ?? '';

it('defaults open media on for an empty org', () => {
  expect(openMediaOn(emptyOrgState())).toBe(true);
});

it('turns open media off when the content type is disabled', () => {
  const org = { ...emptyOrgState(), contentTypes: { 'open-bible-media': { value: false, hlc: '1', eventId: 'off' } } };
  expect(openMediaOn(org)).toBe(false);
});

it('defaults to English when no requested language is available', () => {
  const rows = [row('eng'), row('fra')];
  const result = defaultMedia(rows, ['deu']);
  expect(result.some(r => languageOf(r.item_id) === 'eng')).toBe(true);
});

it('excludes languages outside the requested list', () => {
  const rows = [row('eng'), row('fra'), row('deu')];
  const result = defaultMedia(rows, ['fra']);
  expect(result.every(r => languageOf(r.item_id) !== 'deu')).toBe(true);
});

it('drops rows with malformed hashes', () => {
  const rows = [row('eng', 'bad'), row('fra')];
  const result = defaultMedia(rows, ['eng', 'fra']);
  expect(result.some(r => r.doc_hash === 'bad')).toBe(false);
});

const envelope = (spec: { type: string; payload: unknown }, i: number) => ({
  ...spec, id: 'e' + i, actorId: 'a', deviceId: 'd', orgId: 'o', streamId: '_org',
  hlc: String(i + 1).padStart(15, '0') + ':000000:d'
}) as AnyEvent;

it('offers an existing team all five kinds without writing recommendations, then respects a hide', () => {
  const org = emptyOrgState();
  const language = foldLanguage([]);
  const defaults = ['pictures', 'words', 'read', 'speech', 'topics'].map(kind => ({
    ...row('eng'), item_id: 'open-media.' + kind + '.eng'
  }));
  const { items, recommendations } = mediaShelf(org, defaults);
  expect(items).toHaveLength(5);
  expect(recommendedFor(recommendations, language).size).toBe(5);
  language.languageReferences[items[0]!.itemId] = { value: 'hidden', eventId: 'x', hlc: '1' };
  expect(recommendedFor(recommendations, language).size).toBe(4);
  expect(org.library).toEqual({});
  expect(org.recommendations).toEqual({});
});

it('keeps an older pin, disables followed and default editions together, and can restore both', () => {
  const rows = [row('eng'), row('fra')];
  const itemId = 'sub.langquest.open-media.words.eng';
  const pin = 'b'.repeat(64);
  const events = followLibraryItem(null, {
    itemId, kind: 'material', sourceOrgId: 'langquest', sourceOrgName: 'LangQuest',
    sourceItemId: rows[0]!.item_id, name: 'Words', autoUpdate: false, docHash: pin
  }).map(envelope);
  const org = foldOrg(events);
  expect(mediaShelf(org, rows).items.map(i => i.current)).toEqual([pin, rows[1]!.doc_hash]);
  expect(offerOpenMedia(org, true)).toEqual([]);
  const off = envelope(offerOpenMedia(org, false)[0]!, 3);
  const disabled = foldOrg([...events, off]);
  expect(openMediaOn(disabled)).toBe(false);
  expect(mediaShelf(disabled, rows).items).toEqual([]);
  const on = envelope(offerOpenMedia(disabled, true)[0]!, 4);
  expect(mediaShelf(foldOrg([on, off, ...events, off]), rows).items).toHaveLength(2);
});

it('selects a single script and keeps partial coverage and English fallback', () => {
  expect(editionCodes(['zho', 'swa'])).toEqual(expect.arrayContaining(['cmn', 'zhs', 'zht', 'swh', 'eng']));
  expect(editionCodes(Array.from({ length: 100 }, (_, i) => 'x' + i))).toHaveLength(64);
  expect(defaultMedia([row('zhs'), row('zht'), row('eng')], ['cmn'])).toHaveLength(2);
  expect(defaultMedia([row('zhs'), row('zht')], ['zht'])).toEqual([row('zht')]);
});

it('requires real help and caps picture previews by file identity', () => {
  const input = {
    here: [{ kind: 'pictures' as const, itemId: 'p' }, { kind: 'source' as const, itemId: 'b' }],
    notesOf: () => [], articlesOf: () => null, hasWords: false, hasWritten: false
  };
  expect(referenceStudy(input).available).toBe(false);
  expect(referenceStudy({ ...input, hasWords: true }).available).toBe(true);
  const notes = ['a', 'a', 'b', 'c', 'd'].map(hash => ({
    row: { id: hash, ref: '1:1', text: hash, pictureFile: { hash, format: 'webp' } }
  }));
  const result = referenceStudy({ ...input, notesOf: () => notes });
  expect(result.available).toBe(true);
  expect(result.pictures.map(p => p.row.id)).toEqual(['a', 'b', 'c']);
});
