// Words that `packages/core` writes in English, said in the language showing
// (LAN-42). Core stays pure and English (the server and the tests read it);
// the app shows these instead:
// - the review states and the shipped kinds of review (a kind an
//   organization renamed shows its own name),
// - a passage's one-line state (core's `passageSummary` says which, by key),
// - the errors core's commands throw (`CommandError`, by its `code`),
// - the licenses, and the books of the Bible by their core ids.
// Templates, flows and reference material are library documents (decision
// 36): their names and words are the organization's, shown as written.
import {
  checkTeamId, type CommandError, DEFAULT_KINDS, deriveKinds as coreKinds, kindOf as coreKindOf, passageSummary as coreSummary,
  type FlowStep, type KindDef, type KindState, type LanguageState, type License, type PassageGlance
} from '@langquest-next/core';
import type { Catalog } from './';
import { t } from './';

export function stateLabel(state: KindState): string {
  switch (state) {
    case 'todo': return t('core.states.todo');
    case 'asked': return t('core.states.asked');
    case 'suggestions': return t('core.states.suggestions');
    case 'addressed': return t('core.states.addressed');
    case 'approved': return t('core.states.approved');
    case 'skipped': return t('core.states.skipped');
    case 'locked': return t('core.states.locked');
  }
}

type ShippedKind = keyof Catalog['core']['kinds'];
const SHIPPED = new Map(DEFAULT_KINDS.map((k) => [k.id, k]));

/** A shipped kind of review in the language showing, unless the organization changed its words. */
export function localKind(kind: KindDef): KindDef {
  const shipped = SHIPPED.get(kind.id);
  if (!shipped) return kind;
  const id = kind.id as ShippedKind;
  const same = (a: string | undefined, b: string | undefined) => (a ?? '') === (b ?? '');
  const out: KindDef = { ...kind };
  if (same(kind.name, shipped.name)) out.name = t(`core.kinds.${id}.name`);
  if (same(kind.description, shipped.description)) out.description = t(`core.kinds.${id}.description`);
  if (same(kind.usualReviewer, shipped.usualReviewer)) out.usualReviewer = t(`core.kinds.${id}.usualReviewer`);
  if (kind.produces && shipped.produces && id === 'bt') {
    out.produces = {
      ...kind.produces,
      ...(same(kind.produces.what, shipped.produces.what) ? { what: t('core.kinds.bt.produces.what') } : {}),
      ...(same(kind.produces.action, shipped.produces.action) ? { action: t('core.kinds.bt.produces.action') } : {}),
      // The language it goes into, named in the language showing ("English", "Inglés").
      ...(same(kind.produces.into, shipped.produces.into) && shipped.produces.into === 'English' ? { into: t('uiLanguage.names.en') } : {})
    };
  }
  return out;
}

/** Core's `deriveKinds`, with the shipped kinds in the language showing. */
export function deriveKinds(state: LanguageState): KindDef[] {
  return coreKinds(state).map(localKind);
}

/** Core's `kindOf`, with a shipped kind in the language showing. */
export function kindOf(state: LanguageState, kindId: string): KindDef {
  return localKind(coreKindOf(state, kindId));
}

/** A flow step by its kinds: "Peer Review + Back Translation". */
export function stepName(kinds: KindDef[], step: Pick<FlowStep, 'kindIds'>): string {
  return step.kindIds.map((id) => localKind(kinds.find((k) => k.id === id) ?? { id, name: id, description: '', usualReviewer: '' }).name).join(' + ');
}

/** Core's `passageSummary` in the language showing: core decides which line it is, this only says it. */
export function passageSummary(s: PassageGlance, kinds: KindDef[], actorId: string, name: (id: string) => string): string {
  const sum = coreSummary(s, actorId);
  const kind = (kindId: string) => {
    const found = kinds.find((k) => k.id === kindId);
    return found ? localKind(found).name : t('core.summary.aReview');
  };
  switch (sum.key) {
    case 'recordedDone': return t('core.summary.recordedDone');
    case 'done': return t('core.summary.done');
    case 'recording': return t('core.summary.recording');
    case 'notStarted': return t('core.summary.notStarted');
    case 'feedbackForYou': return t('core.summary.feedbackForYou');
    case 'waitingOnFeedback': return t('core.summary.waitingOnFeedback', { name: name(sum.profileId) });
    case 'yourTurn': return t('core.summary.yourTurn', { kind: kind(sum.kindId) });
    case 'waitingOnTeam': {
      // A check's own team is called by its check: its saved name is in the language of whoever put its people there.
      const own = s.steps.some((st) => st.kinds.some((k) => k.kindId === sum.kindId && k.request?.teamId === checkTeamId(k.kindId)));
      return t('core.summary.waitingOnTeam', { team: own ? kind(sum.kindId) : sum.team ?? t('core.summary.theReviewTeam'), kind: kind(sum.kindId) });
    }
    case 'waitingOnPerson': return t('core.summary.waitingOnPerson', { name: sum.who ? name(sum.who) : t('core.summary.aReviewer'), kind: kind(sum.kindId) });
    case 'next': return t('core.summary.next', { step: stepName(kinds, sum) });
    case 'version': return t('core.summary.version', { n: sum.n });
  }
}

/** What a core command refused, in the language showing, by its code; one the app made is in that language already. */
export function commandErrorText(e: CommandError): string {
  switch (e.code) {
    case 'nothingToKeep': return t('core.errors.nothingToKeep');
    case 'recordBeforePublishing': return t('core.errors.recordBeforePublishing');
    case 'nothingChanged': return t('core.errors.nothingChanged');
    case 'sayWhatChanged': return t('core.errors.sayWhatChanged');
    case 'pickVersionHeard': return t('core.errors.pickVersionHeard');
    case 'onlyPublishedReviewed': return t('core.errors.onlyPublishedReviewed');
    case 'sayWhatToChange': return t('core.errors.sayWhatToChange');
    case 'recordBeforeSaving': return t('core.errors.recordBeforeSaving');
    case 'onlyPublishedBackTranslated': return t('core.errors.onlyPublishedBackTranslated');
    case 'sayWhy': return t('core.errors.sayWhy');
    case 'pickWhoToAsk': return t('core.errors.pickWhoToAsk');
    case 'teamOrPerson': return t('core.errors.teamOrPerson');
    case 'requestNamesKind': return t('core.errors.requestNamesKind');
    case 'noteNeedsContent': return t('core.errors.noteNeedsContent');
    case 'nameKind': return t('core.errors.nameKind');
    case 'stepNeedsKind': return t('core.errors.stepNeedsKind');
    case 'nameTerm': return t('core.errors.nameTerm');
    case 'giveTitle': return t('core.errors.giveTitle');
    case 'versionOrReview': return t('core.errors.versionOrReview');
    case 'draftGone': return t('core.errors.draftGone');
    case 'draftNotYours': return t('core.errors.draftNotYours');
    case 'draftNotHere': return t('core.errors.draftNotHere');
    // Core's other refusals have no words in the catalog yet and show in English, as before;
    // the app's own CommandErrors carry no code and are already in the language showing.
    default: return e.message;
  }
}

/** A license's name, its few words, and what it allows, for someone who has never heard of licenses. */
export function licenseText(license: License): { name: string; short: string; means: string } {
  switch (license) {
    case 'all-rights-reserved': return { name: t('core.licenses.allRightsReserved.name'), short: t('core.licenses.allRightsReserved.short'), means: t('core.licenses.allRightsReserved.means') };
    case 'CC-BY-NC-ND-4.0': return { name: t('core.licenses.ccByNcNd.name'), short: t('core.licenses.ccByNcNd.short'), means: t('core.licenses.ccByNcNd.means') };
    case 'CC-BY-NC-SA-4.0': return { name: t('core.licenses.ccByNcSa.name'), short: t('core.licenses.ccByNcSa.short'), means: t('core.licenses.ccByNcSa.means') };
    case 'CC-BY-SA-4.0': return { name: t('core.licenses.ccBySa.name'), short: t('core.licenses.ccBySa.short'), means: t('core.licenses.ccBySa.means') };
    case 'CC-BY-4.0': return { name: t('core.licenses.ccBy.name'), short: t('core.licenses.ccBy.short'), means: t('core.licenses.ccBy.means') };
    case 'CC0-1.0': return { name: t('core.licenses.cc0.name'), short: t('core.licenses.cc0.short'), means: t('core.licenses.cc0.means') };
  }
}

type BookId = keyof Catalog['books'];

/** A book of the Bible by core's id ("gen", "1co") in the language showing; the id itself if core has no such book. */
export function bookName(itemId: string): string {
  const key = `books.${itemId}` as `books.${BookId}`;
  const name = t(key, { defaultValue: '' });
  return name || itemId;
}
