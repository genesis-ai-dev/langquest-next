// What Get ready offers a language's team to help it (question 2, and a
// ready language's Reference material page), and its reference languages:
// the list with every switch's write, and saving the languages. The rules
// are reference/helpItemsModel.ts; the events, reference/referenceCommands.ts.
import { followerItemId, openMediaOn, recommendedFor } from '@langquest-next/core';
import { useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import type { SharedItem } from '../library/model';
import { useLibrary, useLibraryDocs, useSharedItems } from '../library/useLibrary';
import { bibleDetail } from '../sources/bibleBrainAdmin';
import { useBibleBrainSummaries } from '../sources/useBibleBrainBibles';
import { referenceFailure } from './failureModel';
import { chooseSetLanguage, chooseSetLanguages, hideSet, setKindOf, type GuideSet, type ReferenceSay, type SetMember, guideShortName } from './guideSets';
import { guidesArriving, helpItems, helpName, setsFollowing, switchAction, turnOnSay, turnOnWith, type HelpItem, type TurnOn } from './helpItemsModel';
import { docLanguage, languagesLine, languagesSays, readerLanguage, sameCodes, teamLanguage, teamLanguages, languageLabel } from './languages';
import { listedMedia, mediaShelf, subscribedMedia, wantedMedia } from './openMediaModel';
import { recState } from './model';
import { addBibleBrainSource } from './referenceActions';
import { referenceEvents, referenceSetEvents, type ReferenceWrite } from './referenceCommands';
import { useRecommend } from './useReference';

/**
 * Everything that can help a language's team: the organization's Bibles,
 * guides, key words and notes, and the Bibles, guides and key words (in the
 * language its team reads) that other organizations share. On means
 * recommended to this language, as Bibles and Guides and Notes write it.
 * Turning one on turns on what goes with it (decision 172).
 */
export function useHelpItems(ctx: Ctx) {
  const lib = useLibrary(ctx);
  const org = ctx.org.state;
  const state = ctx.language.state;
  const languageId = ctx.language.languageId;
  const shared = useSharedItems('material', lib.orgId);
  const languages = teamLanguages(org, state, languageId);
  const reader = readerLanguage();
  const show = [...languages, reader];
  const { items: shelf, recommendations } = mediaShelf(org, ctx.org.media);
  const offered = recommendedFor(recommendations, state);
  const items = shelf.filter((it) => it.current && !it.archived &&
    (offered.has(it.itemId) || wantedMedia(subscribedMedia(it.subscription), show)));
  const known = new Map(shelf.map(it => [it.itemId, it]));
  const others = shared.rows.filter((s) => s.latest_hash && (openMediaOn(org) || !listedMedia(s)) &&
    wantedMedia(listedMedia(s), show) && !known.has(followerItemId(org?.library ?? {}, s.org_id, s.item_id)));
  // The library's own first, apart: what others share is over a thousand documents, and these were not shown until the last of them.
  const own = useLibraryDocs(lib.orgId, items.map((it) => it.current), { deps: false, first: true });
  const docs = useLibraryDocs(lib.orgId, others.map((s) => s.latest_hash), { deps: false });
  const rec = useRecommend(ctx);
  const [busy, setBusy] = useState(false);
  const reads = teamLanguage(org, state, languageId);
  // Sibling languages arrive after the one already in the library (reference/helpItemsModel.ts).
  const docsPending = items.some((it) => !docs.get(it.current) && !own.read(it.current)) || others.some((s) => !docs.get(s.latest_hash) && !docs.read(s.latest_hash));
  const guidesIncoming = guidesArriving(shared.loaded, docsPending, !!own.error || !!docs.error);
  // Bible Brain's Bibles in the team's languages, after the library's: the same Bibles New language offered (LAN-194).
  const bibleBrain = useBibleBrainSummaries(languages.flatMap(sameCodes));
  const versifications = useSharedItems('versification', lib.orgId);
  const out = helpItems({
    items, others, doc: docs.get, itemOf: id => known.get(id), recommendations, state, offered, reads, languages, reader, guidesIncoming, bibleBrain
  });
  const may = ctx.session.can('manage_reference');
  const readsName = languageLabel(reads);
  /**
   * Its item in the library: another organization's is followed first, with automatic updates (copied when it may not be followed);
   * a Bible Brain Bible is published there as Add a Bible publishes it.
   */
  const take = async (x: { itemId: string | null; shared: SharedItem | null; bibleBrain?: { bibleId: string } }) =>
    x.itemId ?? (x.bibleBrain ? await addBibleBrainSource(lib, await bibleDetail(x.bibleBrain.bibleId), versifications.rows)
      : await lib.adopt(x.shared!));
  /** The says that turn on what goes with something turned on (decision 172): a set in the language `turnOnWith` chose, anything else as its switch would. */
  async function withSays(plan: readonly TurnOn[]): Promise<ReferenceSay[]> {
    const level = { kind: 'language' as const, languageId };
    const now = ctx.language.state;
    const says: ReferenceSay[] = [];
    for (const { item, member } of plan) {
      if (item.set && member) {
        const itemId = await take(member);
        const set = { ...item.set.set, members: item.set.set.members.map((x) => (x === member ? { ...x, itemId, shared: null } : x)) };
        says.push(...chooseSetLanguage(set, itemId, now).says);
      } else {
        const itemId = await take(item);
        says.push(turnOnSay(itemId, item.kind, recState(recommendations, now, level, itemId), item.doc));
      }
    }
    return says;
  }
  const withMessage = (h: HelpItem, plan: readonly TurnOn[]) =>
    t('getReady.helps.turnedOnWith', { name: helpName(h, readsName), related: joinAnd(plan.map((p) => helpName(p.item, readsName))) });
  async function toggle(h: HelpItem) {
    if (busy || !may || !languageId) return;
    setBusy(true);
    try {
      const itemId = await take(h);
      const level = { kind: 'language' as const, languageId };
      const r = recState(recommendations, state, level, itemId);
      // Turned on, what goes with it comes on too, in one step that its switch takes back (decisions 134, 172); off touches nothing else.
      const plan = turnOnWith(h, out, docLanguage(h.doc), reader);
      if (plan.length) {
        await sayAll({ says: [turnOnSay(itemId, h.kind, r, h.doc), ...await withSays(plan)] }, withMessage(h, plan));
        return;
      }
      await rec.run(level, itemId, h.name, switchAction(h, r));
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: referenceFailure('offer reference', e) }), 'problem'); // i18n-ignore: log label
    } finally {
      setBusy(false);
    }
  }
  /** Language-stream writes for one set's says, in one step; the same row changes it back (decision 134). */
  async function sayAll(plan: { says: ReferenceSay[] }, message: string) {
    if (!plan.says.length) return;
    try {
      await ctx.act(referenceSetEvents(ctx.session.actorId, plan.says), message);
    } catch {
      // ctx.act has already said "Not saved" and why.
    }
  }
  /**
   * Offer a guide set (or FIA's key words) in one language: taken into the library first when it is another organization's,
   * then the team's only language of it. Turned on, what goes with it comes on too, in this language as far as it can (decision 172).
   */
  async function chooseLanguage(h: HelpItem, m: SetMember) {
    if (busy || !may || !languageId || !h.set) return;
    setBusy(true);
    try {
      const itemId = await take(m);
      const set = { ...h.set.set, members: h.set.set.members.map((x) => (x === m ? { ...x, itemId, shared: null } : x)) };
      const now = ctx.language.state;
      const plan = turnOnWith(h, out, m.language, reader);
      const says = [...chooseSetLanguage(set, itemId, now).says, ...await withSays(plan)];
      const message = plan.length ? withMessage(h, plan)
        : setKindOf(set) !== 'guide' ? t('getReady.helps.wordSetChosen', { name: set.name, language: languageLabel(m.language) })
        : t('getReady.helps.setChosen', { name: guideShortName(set.name), language: languageLabel(m.language) });
      await sayAll({ says }, message);
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: referenceFailure('choose guide language', e) }), 'problem'); // i18n-ignore: log label
    } finally {
      setBusy(false);
    }
  }
  /** Offer a dictionary (Caleb, 2026-12-07) or a guide set (2026-12-08) in each language ticked, each taken into the library first when it is another organization's. */
  async function chooseLanguages(h: HelpItem, ms: SetMember[]) {
    if (busy || !may || !languageId || !h.set || !ms.length) return;
    setBusy(true);
    try {
      const taken = new Map<SetMember, string>();
      for (const m of ms) taken.set(m, await take(m));
      const set = { ...h.set.set, members: h.set.set.members.map((x) => (taken.has(x) ? { ...x, itemId: taken.get(x)!, shared: null } : x)) };
      const plan = turnOnWith(h, out, ms[0]!.language, reader);
      const says = [...chooseSetLanguages(set, [...taken.values()], ctx.language.state).says, ...await withSays(plan)];
      const message = plan.length ? withMessage(h, plan) : (setKindOf(set) === 'guide'
        ? t('getReady.helps.setChosen', { name: guideShortName(set.name), language: languagesLine(ms.map((m) => m.language)) })
        : t('getReady.helps.dictionaryChosen', { name: set.name, language: languagesLine(ms.map((m) => m.language)) }));
      await sayAll({ says }, message);
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: referenceFailure('choose guide language', e) }), 'problem'); // i18n-ignore: log label
    } finally {
      setBusy(false);
    }
  }
  /** Stop offering a guide set to the team, in every language. */
  async function setOff(h: HelpItem) {
    if (busy || !may || !languageId || !h.set) return;
    setBusy(true);
    await sayAll(hideSet(h.set.set, ctx.language.state), setKindOf(h.set.set) !== 'guide'
      ? t('getReady.helps.wordSetOff', { name: h.set.set.name })
      : t('getReady.helps.setOff', { name: guideShortName(h.set.set.name) }));
    setBusy(false);
  }
  return { items: out, toggle, chooseLanguage, chooseLanguages, setOff, busy, may, reads, languages, loading: guidesIncoming, get: docs.get };
}

/**
 * Saving the team's reference languages, the main one first (decision 130):
 * a guide set the team has follows a new main language into it when it is
 * there (`setsFollowing`), taken into the library first when it is another
 * organization's. `save` is true when the step is done (saved, or nothing to
 * save) and false when it stays (not saved, said in a toast).
 */
export function useReferenceLanguageSave(ctx: Ctx) {
  const lib = useLibrary(ctx);
  const org = ctx.org.state;
  const state = ctx.language.state!;
  const may = ctx.session.can('manage_reference');
  const [busy, setBusy] = useState(false);
  async function save(c: { current: readonly string[]; values: readonly string[]; sets: readonly GuideSet[]; team: string }): Promise<boolean> {
    const moved = languagesSays(c.current, c.values).length > 0;
    if (!may || !moved) return true;
    setBusy(true);
    const says: ReferenceWrite[] = languagesSays(c.current, c.values);
    try {
      // A guide set follows the main language only.
      for (const { set, member: m } of setsFollowing(c.sets, org?.recommendations, state, c.values[0]!, c.current[0])) {
        const itemId = m.itemId ?? await lib.adopt(m.shared!);
        const held = { ...set, members: set.members.map((x) => (x === m ? { ...x, itemId, shared: null } : x)) };
        const plan = chooseSetLanguage(held, itemId, ctx.language.state);
        says.push(...plan.says.map((p) => ({ type: 'v1.ReferenceSet' as const, payload: p })));
      }
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: referenceFailure('reference language', e) }), 'problem'); // i18n-ignore: log label
      setBusy(false);
      return false;
    }
    try {
      // Choosing the earlier languages again changes it back (decision 134).
      await ctx.act(referenceEvents(ctx.session.actorId, says), t('getReady.language.saved', { team: c.team, language: joinAnd(c.values.map(languageLabel)) }));
    } catch {
      // ctx.act has already said "Not saved" and why.
      setBusy(false);
      return false;
    }
    setBusy(false);
    return true;
  }
  return { busy, may, save };
}
