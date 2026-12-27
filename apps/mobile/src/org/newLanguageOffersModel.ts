// What a new language's team can be given from the start (decisions 84, 130,
// 146), as a function of library rows, documents, guide sets and the team's
// languages. The hook in useNewLanguageOffers.ts gathers those; no rendering.
import type { LibraryDoc, SourceDoc } from '@langquest-next/core';
import type { BibleSummary } from '../sources/bibleBrain';
import { fromAquifer, mediaLine } from '../sources/model';
import { t } from '../i18n';
import type { SharedItem } from '../library/model';
import { bibleBrainIdsOf, providerName } from '../reference/biblesModel';
import { refKindOf } from '../reference/model';
import { isWordSet, setName, type GuideSet, guideShortName } from '../reference/guideSets';
import { memberIn } from '../reference/languageChoices';
import { docCodes, docInLanguages, docLanguage, languagesLine, sameLanguage, languageLabel } from '../reference/languages';
import type { MaterialChoice } from './newLanguage';

/** An item of this organization's own library, as the offers read it. */
interface OwnMaterial {
  itemId: string; name: string; current: string | null;
  subscription?: { sourceOrgId: string; sourceItemId: string; active: boolean } | null;
}

// Only the publisher's actual items or active subscriptions to them. A title,
// a copied list or another publisher using the same id is never a default.
const starters = new Set(['open-media.pictures.eng', 'open-media.read.eng', 'open-media.words.eng']);
const optional = new Set(['open-media.topics.eng', 'open-media.speech.eng']);
function mediaKind(org: string | undefined, id: string | undefined, doc: LibraryDoc | null) {
  if (org !== 'langquest' || !id || !(starters.has(id) || optional.has(id))) return null;
  if (!doc || !sameLanguage(docLanguage(doc) ?? '', 'eng')) return null;
  if (id === 'open-media.words.eng') return doc.format === 'material@1' && doc.kind === 'key_terms' ? 'words' : null;
  if (id === 'open-media.topics.eng') return doc?.format === 'dictionary@1' ? 'note' : null;
  return doc?.format === 'helps@1' && doc.kind === (id === 'open-media.pictures.eng' ? 'pictures' : 'notes') ? 'note' : null;
}

/** Guide sets order FIA's first, examples last. */
export const fiaRank = (n: string) => (/fia/i.test(n) ? 0 : /example/i.test(n) ? 2 : 1);
/** The World English Bible first, before another of its name (Bible Aquifer's World English Bible Updated). */
export const webRank = (n: string) => (/^world english bible$/i.test(n.trim()) ? 0 : /world english/i.test(n) ? 1 : 2);

export const sharedKey = (s: { org_id: string; item_id: string }) => `${s.org_id}/${s.item_id}`;

/** Study guides as the offer note names them: "FIA's study guides in English", or without the language when they give none. */
function guidesOffer(name: string, doc: LibraryDoc | null): string {
  const language = docLanguage(doc);
  return language ? t('org.offers.guidesIn', { name: guideShortName(name), language: languageLabel(language) }) : t('org.offers.guides', { name: guideShortName(name) });
}

/** A Bible as the offer note names it: "the World English Bible" (an English name that reads with "the"), else its name. */
function bibleOffer(name: string): string {
  return /^World\b/.test(name) ? t('org.offers.theBible', { name }) : name;
}

function kindOfDoc(doc: LibraryDoc | null): MaterialChoice['kind'] | null {
  const k = refKindOf(doc);
  return k === 'source' ? 'source' : k === 'guide' ? 'guide' : k === 'words' ? 'words' : k === 'note' || k === 'other' ? 'note' : null;
}

interface OfferInput {
  own: readonly OwnMaterial[];
  /** Other organizations' shared items not already followed here. */
  others: readonly SharedItem[];
  doc: (hash: string) => LibraryDoc | null;
  sets: readonly GuideSet[];
  /** The languages the team reads, the main one first. */
  readsAll: readonly string[];
  /** Bible Brain's Bibles in those languages, as far as it has answered. */
  bibleBrain?: readonly BibleSummary[];
}

/**
 * Every offer, in the order shown (Bibles, guide sets, then the rest), and
 * the keys ticked until someone changes them: one Bible (the organization's
 * own first, the World English Bible first of those; of shared ones,
 * LangQuest's own before Bible Aquifer's, a whole Bible first), one set of guides
 * (FIA's first) and the key words that go with it. After the library's
 * Bibles come Bible Brain's that the library does not have, so the list
 * holds every Bible the language page counted (decision 130 amended
 * 2026-10-19, LAN-194); none of them is ticked.
 */
export function newLanguageOffers(input: OfferInput): { items: MaterialChoice[]; suggested: Set<string> } {
  const { own, others, sets, readsAll } = input;
  const reads = readsAll[0]!;
  const inTeam = (doc: LibraryDoc | null) => !!doc && (docLanguage(doc) ? docInLanguages(doc, readsAll) : readsAll.some((l) => sameLanguage('eng', l)));
  // A set's members are its one row, not rows of their own.
  const inSets = new Set(sets.flatMap((set) => set.members.map((m) => m.itemId ?? (m.shared ? sharedKey(m.shared) : ''))));
  const setRows: MaterialChoice[] = [...sets].sort((a, b) => fiaRank(a.name) - fiaRank(b.name)).flatMap((set) => {
    const member = memberIn(set, reads);
    // A method's key words are a set of their own (decision 172), offered under Key words.
    const words = isWordSet(set);
    return member ? [{
      key: `set:${set.key}`, kind: words ? 'words' as const : 'guide' as const, itemId: member.itemId, shared: member.shared, name: member.name, set, member, languages: [member.language],
      label: words
        ? t('org.offers.wordsIn', { name: setName(set.name), language: languageLabel(member.language) })
        : t('org.offers.guidesIn', { name: guideShortName(set.name), language: languageLabel(member.language) }),
      sub: words
        ? t('referenceLanguage.setWords', { name: setName(set.name), count: member.passages })
        : t('referenceLanguage.setPassages', { name: guideShortName(set.name), count: member.passages })
    }] : [];
  });
  const row = (key: string, itemId: string | null, s: SharedItem | null, name: string, doc: LibraryDoc | null, kind: MaterialChoice['kind'], owner: string): MaterialChoice => ({
    key, kind, itemId, shared: s, name, languages: docCodes(doc),
    label: kind === 'source' ? bibleOffer((doc as SourceDoc | null)?.name || name) : kind === 'guide' ? guidesOffer(name, doc) : name,
    sub: [languagesLine([docLanguage(doc)]), owner].filter(Boolean).join(' · ')
  });
  const ownRows = own.flatMap((it) => {
    const doc = it.current ? input.doc(it.current) : null;
    const sub = it.subscription;
    const kind = mediaKind(sub?.sourceOrgId, sub?.sourceItemId, doc) ?? kindOfDoc(doc);
    return kind && inTeam(doc) && !inSets.has(it.itemId) ? [row(it.itemId, it.itemId, null, it.name, doc, kind, '')] : [];
  });
  const sharedRows = others.flatMap((s) => {
    const doc = input.doc(s.latest_hash!);
    const kind = mediaKind(s.org_id, s.item_id, doc) ?? kindOfDoc(doc);
    return kind && inTeam(doc) && !inSets.has(sharedKey(s)) ? [row(sharedKey(s), null, s, s.name, doc, kind, s.org_name)] : [];
  });
  const held = bibleBrainIdsOf([...own.map((it) => (it.current ? input.doc(it.current) : null)), ...others.map((s) => input.doc(s.latest_hash!))]);
  const brainRows: MaterialChoice[] = (input.bibleBrain ?? [])
    .filter((b, i, all) => !held.has(b.bibleId) && all.findIndex((x) => x.bibleId === b.bibleId) === i)
    .map((b) => ({
      key: `biblebrain:${b.bibleId}`, kind: 'source' as const, itemId: null, shared: null, bibleBrain: { bibleId: b.bibleId }, name: b.name, languages: [b.language],
      label: bibleOffer(b.name), sub: [languagesLine([b.language]), providerName('biblebrain'), mediaLine(b)].join(' · ')
    }));
  const items = [...ownRows.filter((x) => x.kind === 'source'), ...sharedRows.filter((x) => x.kind === 'source'), ...brainRows, ...setRows,
    ...ownRows.filter((x) => x.kind !== 'source'), ...sharedRows.filter((x) => x.kind !== 'source')];
  const firstBy = (list: MaterialChoice[], rank: (n: string) => number) => [...list].sort((a, b) => rank(a.name) - rank(b.name))[0];
  // Of shared Bibles, the World English Bible first, then LangQuest's own before Bible Aquifer's, a whole Bible before a few books (orderOptions).
  const aquifer = (x: MaterialChoice) => (x.shared && fromAquifer(x.shared.item_id) ? 1 : 0);
  const books = (x: MaterialChoice) => { const d = x.shared ? input.doc(x.shared.latest_hash) : null; return d?.format === 'source@1' ? d.books.length : 0; };
  const sharedBible = sharedRows.filter((x) => x.kind === 'source')
    .sort((a, b) => webRank(a.name) - webRank(b.name) || aquifer(a) - aquifer(b) || books(b) - books(a))[0];
  const bible = firstBy(ownRows.filter((x) => x.kind === 'source'), webRank) ?? sharedBible;
  const guide = setRows.find((x) => x.kind === 'guide') ?? firstBy(ownRows.filter((x) => x.kind === 'guide'), fiaRank) ?? firstBy(sharedRows.filter((x) => x.kind === 'guide'), fiaRank);
  // The key words that go with the guides suggested come ticked with them (decision 172).
  const words = guide?.set ? setRows.find((x) => x.set?.key === `${guide.set!.key}|words`) : undefined;
  const suggested = new Set([bible?.key, guide?.key, words?.key].filter((k): k is string => !!k));
  for (const it of own) {
    const sub = it.subscription;
    if (sub?.active && it.current && starters.has(sub.sourceItemId)
        && mediaKind(sub.sourceOrgId, sub.sourceItemId, input.doc(it.current))
        && ownRows.some((r) => r.key === it.itemId)) suggested.add(it.itemId);
  }
  for (const row of sharedRows) {
    const s = row.shared;
    if (s?.latest_hash && starters.has(s.item_id) && mediaKind(s.org_id, s.item_id, input.doc(s.latest_hash))) suggested.add(row.key);
  }
  return { items, suggested };
}
