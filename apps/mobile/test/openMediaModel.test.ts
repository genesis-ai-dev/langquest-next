import { expect, it } from 'vitest';
import {
  foldLanguage, parseRef, type AnyEvent, type LibraryDoc, type PlacedRow
} from '@langquest-next/core';
import { listsReaching, ownTermId, wordsOnPassage } from '../src/keyTerms/listsModel';
import type { SharedItem } from '../src/library/model';
import { newLanguageOffers } from '../src/org/newLanguageOffersModel';
import { followedMedia, mediaId, mediaRank, wantedMedia } from '../src/reference/openMediaModel';
import { helpCards } from '../src/reference/passagesModel';
import type { RefItem } from '../src/reference/useReference';

const range = parseRef('RUT 1:1-2')!;
const names = ['eng', 'fra'];
const make = (kind: string, language: string, count = 2): RefItem => {
  const words = kind === 'words', pictures = kind === 'pictures', topics = kind === 'topics';
  const itemId = 'open-media.' + kind + '.' + language;
  const subscription = { sourceOrgId: 'langquest', sourceItemId: itemId, active: true };
  const doc = {
    language, title: itemId, pictures: pictures ? count : undefined,
    ...(language.startsWith('zh') ? { languoid: { code: 'cmn' } } : {}),
    format: words ? 'material@1' : topics ? 'dictionary@1' : 'helps@1',
    kind: words ? 'key_terms' : pictures ? 'pictures' : topics ? 'articles' : 'notes',
    pattern: language === 'eng' ? 'Words' : 'Words [' + language + ']',
    terms: ['a', 'b'].slice(0, count).map(id => ({
      id, term: language + id, gloss: '', links: [{ ref: 'RUT 1:1' }]
    }))
  } as unknown as LibraryDoc;
  return {
    it: { itemId, name: itemId, subscription } as RefItem['it'], doc,
    kind: words ? 'words' : pictures ? 'pictures' : topics ? 'dictionary' : 'note'
  };
};

it('filters by the catalog, verifies the subscription, and respects script choices', () => {
  const wanted = (code: string, choice: string) =>
    wantedMedia(mediaId('langquest', 'open-media.words.' + code), [choice]);
  expect(wanted('swh', 'swa')).toBe(true);
  expect(wanted('zht', 'cmn')).toBe(true);
  expect(wanted('zhs', 'zht')).toBe(false);
  expect(wanted('fra', 'eng')).toBe(false);
  expect(mediaRank('zht', ['zht', 'cmn'])).toBeLessThan(mediaRank('zhs', ['zht', 'cmn']));
  const { it, doc } = make('read', 'fra');
  const sub = it.subscription!;
  expect(followedMedia(sub, doc)?.language).toBe('fra');
  expect(followedMedia(sub, make('read', 'eng').doc)).toBeNull();
  expect(followedMedia(sub, make('words', 'fra').doc)).toBeNull();
  expect(followedMedia({ ...sub, active: false }, doc)).toBeNull();
  expect(followedMedia({ ...sub, sourceOrgId: 'other' }, doc)).toBeNull();
});

it('offers caption-free artwork for partial coverage and one script by default', () => {
  const rows = [make('pictures', 'zxx'), make('pictures', 'fra', 1),
    make('pictures', 'eng'), make('pictures', 'zht'), make('pictures', 'zhs'),
    make('read', 'fra'), make('words', 'fra'), make('speech', 'fra')];
  const suggest = (...readsAll: string[]) => {
    const offers = newLanguageOffers({
      readsAll, own: [], sets: [],
      others: rows.map(({ it }) => ({
        org_id: 'langquest', name: it.name, item_id: it.itemId, latest_hash: it.itemId
      }) as SharedItem),
      doc: key => rows.find(r => r.it.itemId === key)?.doc ?? null
    });
    return [...offers.suggested].map(k => k.split('open-media.')[1]).sort();
  };
  expect(suggest('amh')).toEqual(['pictures.zxx']);
  expect(suggest('fra')).toEqual(['pictures.fra', 'pictures.zxx', 'read.fra', 'words.fra']);
  expect(suggest('fra', 'eng')).toEqual(['pictures.eng', 'pictures.fra', 'read.fra', 'words.fra']);
  expect(suggest('cmn')).toEqual(['pictures.zhs']);
  expect(suggest('zht')).toEqual(['pictures.zht']);
});

it('fills individual missing words and keeps the same adopted word across editions', () => {
  const items = [make('words', 'eng'), make('words', 'fra', 1)];
  const state = foldLanguage(items.map(({ it }, i) => ({
    id: 'e' + i, orgId: 'o', streamId: 'L1', actorId: 'admin', deviceId: 'd',
    hlc: '000000000000001:00000' + i + ':d', type: 'v1.ReferenceSet',
    payload: { itemId: it.itemId, state: 'recommended' }
  }) as AnyEvent));
  const lists = listsReaching({ items, recommendations: undefined, state, languages: ['fra', 'eng'] });
  expect(lists.map(l => l.language)).toEqual(['fra', 'eng']);
  expect(new Set(lists.map(l => ownTermId(l, l.words[0]!)))).toEqual(new Set(['words:a']));
  const words = wordsOnPassage({
    lists, range, numbering: null, versificationOf: () => null, bibles: [], own: []
  });
  expect(words.map(w => w.word.term).sort()).toEqual(['engb', 'fraa']);
});

it('selects each picture, topic, reading and recording separately, preferring held audio offline', () => {
  const items = names.flatMap(lang => ['read', 'speech', 'topics', 'pictures'].map(k => make(k, lang)));
  const ids = (k: string) => k.endsWith('.fra') ? ['a'] : ['a', 'b'];
  const cards = (offline: boolean, missing = '') => helpCards({
    state: foldLanguage([]), unitId: 'u', languages: ['fra', 'eng'],
    helps: { here: items.map(({ it, kind }) => ({
      itemId: it.itemId, kind, why: 'language', match: 'book'
    })), hidden: [], range, versification: null },
    ownGuide: null, canManage: false, byId: new Map(items.map(i => [i.it.itemId, i])),
    studies: { get: () => null }, guideFor: new Map(), verseText: '',
    get: () => null, detail: () => null, notes: [], inApp: [], termsHere: [],
    onLink: () => undefined,
    ...(offline ? { heldAudio: (h: string) => h === 'eng-a' } : {}),
    articlesOf: k => ids(k).map(id => ({ id, w: id, p: 0 })),
    notesOf: k => k === missing ? null : ids(k).map(id => ({ row: {
      id, text: id, ref: '1:1', pictureFile: { hash: id },
      audio: { hash: k.slice(-3) + '-' + id }
    } }) as PlacedRow)
  }).flatMap(c => [
    ...(!c.notes && !c.articles ? ['empty'] : []),
    ...(c.notes ?? []).map(p => c.key.slice(11) + '-' + p.row.id),
    ...(c.articles ?? []).map(a => c.key.slice(11) + '-' + a.id)
  ]).sort();
  const expected = ['pictures', 'read', 'speech', 'topics'].flatMap(k => [k + '.fra-a', k + '.eng-b']);
  expect(cards(false)).toEqual(expected.sort());
  expect(cards(true, 'open-media.pictures.fra')).toEqual(expected
    .map(k => k.replace('pictures.fra', 'pictures.eng').replace('speech.fra', 'speech.eng')).sort());
  expect(cards(true)).toEqual(expected.map(k => k.replace('speech.fra', 'speech.eng')).sort());
});
