// Study guides from the library, for screens to follow (study/libraryGuides.ts).
import { libraryItemView, type LanguageState, type StudyDoc, type StudyDoc2 } from '@langquest-next/core';
import { useMemo } from 'react';
import { Platform } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { useLibraryDocs } from '../library/useLibrary';
import { chosenGuideLanguage, chosenOnly, type ChosenGuideLanguage } from '../reference/guideSets';
import { teamLanguage } from '../reference/languages';
import { useKnownLanguages } from '../account/useKnownLanguages';
import { uniqueCodes } from '../reference/knownModel';
import { guideOffer, type Offered } from '../reference/offered';
import { bestGuide, guideFromDoc, passageVerses, type GuideSource } from './guideMatch';
import type { StudyGuide } from './guides';
import { guideWait, lookedUp, type GuideWait } from './prefetchModel';

/** The guide for a passage, or null while its documents load or when none covers it. */
export function useStudyGuide(ctx: Ctx, unitId: string | null | undefined): StudyGuide | null {
  return usePassageGuide(ctx, unitId).guide;
}

/**
 * The same, with what it waits for (`guideWait`), so a screen can say a guide
 * may still come. The passage is open, so its guide is read before what is
 * read in the background: every kept passage's guides, every Bible others share.
 *
 * `missing`: when the passage has no guide, the guide set's languages its
 * team chose, none of which has one for it; the passage's path says so
 * (LAN-383). Null while its guides are looked up, or when no set is chosen.
 */
export function usePassageGuide(ctx: Ctx, unitId: string | null | undefined): { guide: StudyGuide | null; wait: GuideWait; missing: ChosenGuideLanguage | null } {
  const ids = useMemo(() => (unitId ? [unitId] : []), [unitId]);
  const set = useStudyGuideSet(ctx, ids, { first: true });
  const guide = set.guides.get(unitId ?? '') ?? null;
  return { guide, wait: unitId ? guideWait({ lookedUp: set.lookedUp.has(unitId), failed: set.failed }) : null, missing: set.missing.get(unitId ?? '') ?? null };
}

/**
 * Guides for many passages at once (the offline prefetch, decisions.md 61),
 * with the passages whose guide has been looked up, found or not
 * (`lookedUp`, study/prefetchModel.ts). A passage missing from `guides` and
 * not looked up may only not have loaded, and the prefetch must not count
 * its study files as here (decisions.md 166). A read that failed is asked
 * again when the device comes back online.
 *
 * `failed`: the last read of what the passages are offered, or of a guide
 * chosen, did not reach the server.
 *
 * `state`: the language state to look up in, when it is not the one on
 * screen: the prefetch follows the language a few seconds behind
 * (StudyPrefetch.tsx), since it looks up every passage a person keeps and a
 * sync changes the language many times a second. `first`: these passages are
 * on screen, so their documents wait behind no longer read (`loadDocs`).
 * `entries: false`: only which guide each passage has is wanted (`chosen`), so
 * the guides' own documents are not read: a download's list asks their sizes
 * of the server and fetches none of them (study/useContentList.ts).
 *
 * `chosen`: each passage's guide, by its document and the item or shared set
 * it is from.
 */
export function useStudyGuideSet(
  ctx: Ctx, unitIds: readonly string[], how: { state?: LanguageState | null; first?: boolean; entries?: boolean } = {}
): { guides: Map<string, StudyGuide>; lookedUp: Set<string>; failed: boolean; chosen: Map<string, { hash: string; item: string }>; missing: Map<string, ChosenGuideLanguage> } {
  const state = how.state === undefined ? ctx.language.state : how.state;
  const first = how.first ?? false;
  const orgId = ctx.language.orgId;
  // What each passage is offered: recommended or linked to it first, then the organization's own (reference/offered.ts).
  // The library is read once for them all, and passages offered the same share one answer (`guideOffer`).
  const offered = useMemo(() => {
    const library = ctx.org.state?.library ?? {};
    // An item this organization controls (not a follow) is named, so its single guides offer Edit (guides/GuideEditor.tsx).
    const named = (s: { key: string; hash: string; origin: string }): GuideSource => {
      const it = libraryItemView(library, s.key);
      return it && it.source !== 'subscription' ? { ...s, itemId: it.itemId } : s;
    };
    const offer = guideOffer(library, ctx.org.state?.recommendations, state);
    const same = new Map<Offered, { recommended: GuideSource[]; own: GuideSource[] }>();
    const out = new Map<string, { recommended: GuideSource[]; own: GuideSource[] }>();
    for (const unitId of unitIds) {
      const o = offer(unitId);
      let sources = same.get(o);
      if (!sources) same.set(o, (sources = { recommended: o.recommended.map(named), own: o.own.map(named) }));
      out.set(unitId, sources);
    }
    return out;
  }, [ctx.org.state, state, unitIds]);
  const sel = state?.template?.value;
  // Among guides that fit, the one in a language this person knows (Me → Languages I know), in their order, then the
  // team's reference language (decision 84). A team can offer a set in several languages (Caleb, 2026-12-08), so
  // two people on one team can each read FIA in their own; where theirs has no guide, the team's language shows.
  const team = teamLanguage(ctx.org.state, state, ctx.language.languageId);
  const { chosen } = useKnownLanguages(ctx.session.actorId);
  const reads = useMemo(() => uniqueCodes([...chosen, team]), [chosen, team]);
  const hashes = useMemo(() => [...new Set([...offered.values()].flatMap((o) => [...o.recommended, ...o.own].map((s) => s.hash)))], [offered]);
  // Nothing to match, nothing to load: the prefetch on the web, or a screen with no passage yet.
  const online = ctx.language.online !== false;
  const offeredDocs = useLibraryDocs(orgId, unitIds.length ? [...hashes, sel?.docHash] : [], { again: online, first });
  const { get } = offeredDocs;

  const choices = useMemo(() => {
    const out = new Map<string, NonNullable<ReturnType<typeof bestGuide>>>();
    if (!state) return out;
    // A guide set's languages the team did not choose stay out (decision 84): worked out once for passages offered the same.
    const groupsOf = new Map<object, GuideSource[][]>();
    for (const unitId of unitIds) {
      const o = offered.get(unitId);
      if (!o) continue;
      let groups = groupsOf.get(o);
      if (!groups) groupsOf.set(o, (groups = chosenOnly([o.recommended, o.own], get)));
      // A part of an outline template has no verses; guides placed on it by template node still match.
      const passage = passageVerses(state, unitId, get);
      const choice = bestGuide({ unitId, range: passage?.range ?? null, versification: passage?.versification ?? null }, groups, get, reads);
      if (choice) out.set(unitId, choice);
    }
    return out;
  }, [state, unitIds, offered, get, reads]);

  // The chosen guides' own documents (a collection's entries) load on demand.
  const entry = useLibraryDocs(orgId, how.entries === false ? [] : [...choices.values()].map((c) => c.hash), { again: online, first });
  const entryGet = entry.get;
  const guides = useMemo(() => {
    const out = new Map<string, StudyGuide>();
    for (const [unitId, choice] of choices) {
      const doc = entryGet(choice.hash);
      if (!doc || (doc.format !== 'study@1' && doc.format !== 'study@2')) continue;
      // Only a single guide of an item this organization controls is edited in place; the rest are adapted from a copy.
      const direct = choice.source.hash === choice.hash && choice.source.itemId;
      const origin = { docHash: choice.hash, ...(direct ? { itemId: choice.source.itemId } : {}) };
      out.set(unitId, guideFromDoc(choice.id, doc as StudyDoc | StudyDoc2, { phone: Platform.OS !== 'web', origin }));
    }
    return out;
  }, [choices, entryGet]);
  const offeredRead = offeredDocs.read;
  const entryRead = entry.read;
  const known = useMemo(() => lookedUp({
    unitIds, found: guides, template: sel?.docHash, read: offeredRead, entryRead,
    offered: new Map([...offered].map(([unitId, o]) => [unitId, [...o.recommended, ...o.own].map((s) => s.hash)])),
    chosen: new Map([...choices].map(([unitId, c]) => [unitId, c.hash]))
  }), [unitIds, guides, sel?.docHash, offeredRead, entryRead, offered, choices]);
  const failed = !!offeredDocs.error || !!entry.error;
  const chosenGuides = useMemo(() => new Map([...choices].map(([unitId, c]) => [unitId, { hash: c.hash, item: c.source.key }])), [choices]);
  // A passage looked up with no guide, where the team chose languages of a guide set: none of them has one for it (LAN-383).
  const missing = useMemo(() => {
    const out = new Map<string, ChosenGuideLanguage>();
    for (const unitId of unitIds) {
      const o = offered.get(unitId);
      if (!o || !known.has(unitId) || choices.has(unitId)) continue;
      const chosen = chosenGuideLanguage(o.recommended, get);
      if (chosen) out.set(unitId, chosen);
    }
    return out;
  }, [unitIds, offered, known, choices, get]);
  return useMemo(() => ({ guides, lookedUp: known, failed, chosen: chosenGuides, missing }), [guides, known, failed, chosenGuides, missing]);
}
