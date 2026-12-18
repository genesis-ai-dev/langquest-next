import type { Card, EventPayloads, EventType } from './events';
import { buildIndexes, type Indexes } from './indexes';
import { MAX_KEY_TERM_AUDIO_MS, TG_MATERIAL_ID } from './materials';
import type { FlowSelection, LanguageState } from './state';
import { canDeleteVersion, derivePassage, latestDraftBy, type PassageState } from './passage';
import { withdrawnBy } from './passageIndexes';
import type { UsedReference } from './references';
import { languageLinksOf, rowMemberKey } from './sharedKeyTerms';
import { keepKey, MAX_MARKED_PASSAGES, replacementKey } from './keyTermChanges';
import { KEY_TERM_FIELD_ID, RESERVED_KEY_TERM_FIELD_IDS, keyTermFieldValues, type KeyTermFieldKind, type KeyTermFieldLanguageSay } from './keyTermFields';
import { cardVerseEvents, type PartMark } from './verses';
import { keyTermMediaByFile, keyTermMediaOf, type KeyTermMediaWorkEvents } from './keyTermMedia';
import { cleanUpOf, mayCleanUp } from './cards';
import { CUSTOM_FLOW, flowStepId, flowStepPrefix, type DepartureType, type KindDef, type NoteAnchor, type QuestionSpec, type RecordEvents, type ReviewOutcome, type ReviewVia } from './record';

/**
 * Commands: the business operations a screen may ask for, each turned into
 * the events that implement it. Pure: a command reads the fold and returns
 * event specs; the client appends them. Screens no longer decide which
 * events "keep a take" means, so that meaning cannot drift between screens.
 *
 * Every event gets a stable id derived from the command id, so a retried
 * command (the app died between the tap and the ack) appends the same
 * events again and the log's idempotency by id absorbs the repeat.
 */
export interface EventSpec<T extends EventType = EventType> {
  id: string;
  type: T;
  payload: EventPayloads[T];
}

/**
 * The one way to mint a `commandId`: `by:<actorId>:<unique>`. Event ids
 * (`<commandId>:<n>`) and the ids a create makes (`take:`, `review:`, `note:`,
 * `req:`, `dep:`, `rendering:`, `adjustment:`) inherit it, so each names its
 * author (`idAuthor`) and a teammate holding it before the server does cannot
 * take it first (docs/nearby-sync-plan.md 5.4). Core has no randomness, so the
 * caller passes `unique`: a fresh random id, or a stable key where a retry must
 * land on the same ids.
 */
export function newCommandId(actorId: string, unique: string): string {
  return `by:${actorId}:${unique}`;
}

/**
 * An id without the author `newCommandId` put in front. The recorder's journal
 * holds a recording's id before anyone is named on it, and recovery may run for
 * someone else, so "is this recording here" compares this.
 */
export function unboundId(id: string): string {
  return id.replace(/^by:[^:]+:/, '');
}

/**
 * Why a command refused, by a code that does not change: the app says it in
 * the language showing (i18n/coreText.ts), and the English here is for logs,
 * the admin API and tests. A new refusal adds a code; a code is never
 * reworded into another meaning.
 */
export const COMMAND_REFUSALS = {
  nothingToKeep: 'Nothing to keep.',
  recordBeforePublishing: 'Record something before publishing.',
  nothingChanged: 'Nothing changed since the last version.',
  sayWhatChanged: 'Say what changed.',
  pickVersionHeard: 'Pick the version that was heard.',
  onlyPublishedReviewed: 'Only a published version can be reviewed.',
  sayWhatToChange: 'Say what to change.',
  recordBeforeSaving: 'Record something before saving.',
  onlyPublishedBackTranslated: 'Only a published version can be back-translated.',
  sayWhy: 'Say why.',
  pickWhoToAsk: 'Pick who to ask.',
  teamOrPerson: 'Ask a team or a person, not both.',
  requestNamesKind: 'A review request names its kind.',
  noteNeedsContent: 'A note needs words, a voice note or a photo.',
  nameKind: 'Name the kind of review.',
  stepNeedsKind: 'Every step needs a kind of review.',
  nameTerm: 'Name the term.',
  giveTitle: 'Give it a title.',
  versionOrReview: 'Name the version or the review, not both.',
  draftGone: 'That draft is already gone.',
  draftNotYours: 'Only whoever recorded a draft can delete it.',
  draftNotHere: 'That draft is not on this passage.',
  versionNotYours: 'Only whoever published a version, or an admin, can delete it.',
  onlyPublishedAsked: 'Only a published version of this passage can be asked about.',
  onlyCheckAsked: 'Only a check is asked about a version.',
  backTranslationNotOnRecord: 'That back translation is not on the record.',
  sourceNotOnRecord: 'What it is made from is not on the record.',
  soundAlreadyPart: 'That sound is already a part of this draft.',
  partNotInDraft: 'That part is not in this draft.',
  partCleaned: 'That part was cleaned already.',
  sayOrTypeNote: 'Say or type the note.',
  termNotHere: 'That key term is not here.',
  recordTermBeforeSaving: 'Record the term before saving.',
  termTooLong: 'Keep a term to a few seconds.',
  sayWhichWay: 'Say which way of saying it this is.',
  sayWhatToAdd: 'Say what to add.',
  wordInsteadOfItself: 'A word cannot be said instead of itself.',
  chooseSharedWord: 'Choose a shared word.',
  chooseRow: 'Choose a row.',
  fieldNotHere: 'That field is not here.',
  nameField: 'Name the field.',
  badFieldId: 'That field id cannot be used.',
  badChoiceId: 'That choice id cannot be used.',
  nameChoice: 'Name the choice.',
  followsAnother: 'This follows another organization; copy it to change it.'
} as const;
export type CommandErrorCode = keyof typeof COMMAND_REFUSALS;

/** The intent is not valid against the current fold; nothing was appended. */
export class CommandError extends Error {
  override name = 'CommandError';
  /**
   * Core's refusals carry their code. A CommandError the app makes itself is
   * already in the language showing and carries none.
   */
  readonly code: CommandErrorCode | undefined;
  constructor(message: string, code?: CommandErrorCode) {
    super(message);
    this.code = code;
  }
}

/** Core's refusal by its code, with its English message. */
export const refusal = (code: CommandErrorCode): CommandError => new CommandError(COMMAND_REFUSALS[code], code);

export interface Commands {
  /** Save one recorded card against a passage. Idempotent by recordingId. */
  addRecording(c: { commandId: string; unitId: string; recordingId: string; kind: 'source' | 'target'; card: Card }): EventSpec[];
  /**
   * Compose cards into a draft of a passage. A person may keep several drafts
   * (decisions.md 83): `parentTakeId` is the take this one continues, the
   * draft being changed (its take is retired), a version to start from, or
   * null for a draft started empty. A draft already set aside continues as
   * it was (the Undo of deleting it). Left out, it continues the person's
   * latest draft, else the latest version. A teammate's draft is never
   * retired (archiving is add-wins).
   */
  keepTake(c: { commandId: string; unitId: string; cardHashes: string[]; actorId: string; parentTakeId?: string | null }): EventSpec[];
  /** Set one of the person's drafts aside (decisions.md 83). Undo is `keepTake` with its cards and the draft as parent. */
  deleteDraft(c: { commandId: string; unitId: string; takeId: string; actorId: string }): EventSpec[];
  /**
   * Delete a version its publisher no longer wants, or any version for an
   * admin of the language (`admin`, decisions.md 124 amended; `canDeleteVersion`):
   * a tombstone; its number and its checks stay on the record.
   */
  deleteVersion(c: { commandId: string; unitId: string; takeId: string; actorId: string; admin?: boolean }): EventSpec[];
  /**
   * Which verses each part holds (decisions.md 82): one 'v1.CardVerseSet'
   * per card whose mark changed, from the marks of a whole list of cards.
   */
  setCardVerses(c: { commandId: string; unitId: string; cards: readonly string[]; marks: readonly PartMark[]; verses: readonly string[] }): EventSpec[];
  /**
   * Clean up's choice for one part of the person's draft (decisions.md 176).
   * `cleaned`: the note naming the cleaned file, a draft with that file in
   * the part's place (as `keepTake`, from `cardHashes`, the parts as the
   * person sees them), and the part's verse mark on the file, so the verses
   * read as before. `original`: the note alone. Refused for a part not in the
   * list, or one that may not be cleaned (`mayCleanUp`).
   */
  cleanUpPart(c: {
    commandId: string; unitId: string; actorId: string; cardHashes: string[]; hash: string; tool: string; limitDb?: number; parentTakeId?: string | null;
  } & ({ use: 'original' } | { use: 'cleaned'; cleaned: { hash: string; format: 'wav' | 'm4a' } })): EventSpec[];
  /**
   * Clean up's choices for several parts at once, made with one setting
   * (decisions.md 176): a note on each, and when any part is cleaned, one
   * draft with every cleaned file in its part's place and each part's verse
   * mark on its file. Refused as `cleanUpPart` refuses, for any of them.
   */
  cleanUpParts(c: {
    commandId: string; unitId: string; actorId: string; cardHashes: string[]; tool: string; limitDb?: number; parentTakeId?: string | null; parts: readonly CleanUpChoice[];
  }): EventSpec[];
  /**
   * Undo of Clean up's choice (decisions.md 176): the note taken away and,
   * when the cleaned sound is in the draft, a draft with the part as
   * recorded back in its place, with the verse mark the cleaned sound has
   * now. Nothing when the part has no note.
   */
  undoCleanUp(c: { commandId: string; unitId: string; actorId: string; cardHashes: string[]; hash: string; parentTakeId?: string | null }): EventSpec[];
  /** Record a deliberate discard of pending cards so recovery never resurrects them. `parentTakeId`: the draft they were dropped from. */
  discardCards(c: { commandId: string; unitId: string; cardHashes: string[]; parentTakeId?: string | null }): EventSpec[];
  /** Set a passage note in the language's translation guidelines, defining the material on first use. */
  savePassageNote(c: { commandId: string; unitId: string; text: string; card?: Card; recordingId?: string; blobHash?: string }): EventSpec[];

  // ---- the passage record (record.ts, passage.ts) ----

  /**
   * Publish a new version (REC-W3, REC-W4): compose the cards in order,
   * submit the take, and say what changed. A version exists only when content
   * changes, so the same cards as the latest version refuse.
   */
  publishVersion(c: { commandId: string; unitId: string; cardHashes: string[]; note?: string; noteBlobHash?: string;
    /** The publisher: only their own draft is replaced, never a teammate's (archiving is add-wins). */
    actorId?: string;
    /** The draft being published, or the version it was started from (decisions.md 83). Left out: the publisher's latest draft. */
    parentTakeId?: string | null }): EventSpec[];
  /** A review of a version for one kind; one per passage when a session covered several (REV-6). */
  recordReview(c: {
    commandId: string; takeIds: string[]; kindId: string; outcome: Exclude<ReviewOutcome, 'recorded'>; via: ReviewVia;
    comment?: string; commentBlobHash?: string; answers?: Record<string, string>; skipped?: Record<string, string>;
    people?: number; place?: string; givenBy?: string; requestId?: string; artifacts?: Card[];
    /** Feedback on a back translation, not on the version: its review id (record.ts `of`). */
    of?: string;
  }): EventSpec[];
  /**
   * Save what a producing kind made (a back translation, REV-5): its cards,
   * in the blob store and named only here (decision 30), recorded against
   * the version they came from. Content, not a verdict, and never a version.
   */
  produceContent(c: {
    commandId: string; fromTakeId: string; kindId: string; cards: Card[]; via?: ReviewVia; note?: string; noteBlobHash?: string;
    givenBy?: string; people?: number; place?: string; answers?: Record<string, string>; skipped?: Record<string, string>; requestId?: string;
    /**
     * Made from another step's content (a back translation of a back translation): its review id
     * (record.ts `of`). `fromTakeId` is then the version that content was made from.
     */
    of?: string;
  }): EventSpec[];
  /** Comply or explain: set a step aside, move past a checkpoint, keep a version despite feedback. */
  depart(c: { commandId: string; unitId: string; type: DepartureType; kindId?: string; stepId?: string; reviewId?: string; reason: string; reasonBlobHash?: string }): EventSpec[];
  undoDeparture(c: { commandId: string; departureId: string }): EventSpec[];
  /**
   * Ask someone (ASK-1..5): a teammate, a guest by link, or a review team (ADR-029).
   * With `takeId`, about that version (v2.RequestMade): its check hears it, not the latest.
   */
  ask(c: Omit<RecordEvents['v1.RequestMade'], 'requestId'> & { commandId: string; takeId?: string }): EventSpec[];
  withdrawRequest(c: { commandId: string; requestId: string }): EventSpec[];
  /** Take back reviews you recorded (decisions.md 111): one Undo can take back a check logged on several passages, and the notes sent with them (149). */
  withdrawReviews(c: { commandId: string; reviewIds: string[] }): EventSpec[];
  /** Take back a note you added (decisions.md 111). */
  withdrawNote(c: { commandId: string; noteId: string }): EventSpec[];
  /** `kindId`: the step it is written at (`record` or a check, decisions.md 130). */
  /** `reviewId`: the review it is sent with (decisions.md 149). */
  addNote(c: { commandId: string; unitId: string; anchor: NoteAnchor; text?: string; blobHash?: string; photoHash?: string; kindId?: string; reviewId?: string }): EventSpec[];
  markStudyStep(c: { commandId: string; unitId: string; guideId: string; stepId: string; done: boolean }): EventSpec[];
  defineKind(c: RecordEvents['v1.ReviewKindDefined'] & { commandId: string }): EventSpec[];
  /** Tie key terms to a take (TERM-4): the draft being recorded, or a version as it is published. */
  /** Record a spoken example of a term (decision 207); the Key Term screen asks for two or three. */
  addKeyTermAudio(c: { commandId: string; termId: string; blobHash: string; durationMs: number; wayId: string; duringTakeId?: string }): EventSpec[];
  linkKeyTerms(c: { commandId: string; takeId: string; termIds: string[]; note?: string; adjustmentId?: string }): EventSpec[];
  /** A new term (TERM-6): the term, its first rendering, and why, as its first adjustment. */
  defineKeyTerm(c: { commandId: string; termId: string; term: string; gloss: string; unitScope: string[];
    rendering?: string; context?: string; note: string; blobHash?: string; duringTakeId?: string }): EventSpec[];
  /** Adjust a term or add a rendering (TERM-5): a why is required; the rendering is optional; ties to the draft when given. */
  adjustKeyTermRendering(c: { commandId: string; termId: string; rendering?: string; context?: string; note: string; blobHash?: string;
    duringTakeId?: string; tieToTakeId?: string;
    /** The older word the new one is said instead of (keyTermChanges.ts); left out, the new word is said as well. */
    replacesWordId?: string;
    /** With `replacesWordId`: the passages whose versions it marks (`usesWordBefore`). */
    unitIds?: readonly string[] }): EventSpec[];
  /** Say a key word's word instead of an older one from now on, or no longer (keyTermChanges.ts). Nothing when it is so already. */
  replaceKeyWord(c: { commandId: string; termId: string; wordId: string; replacedWordId: string; replaced: boolean; unitIds?: readonly string[] }): EventSpec[];
  /** Keep a version as it says a key word, though the team said `wordId` instead after it was published (keyTermChanges.ts). */
  keepKeyWordUse(c: { commandId: string; takeId: string; termId: string; wordId: string }): EventSpec[];
  /** A word's value for a field that holds one (text, a choice, yes or no); '' clears it. Nothing when it already holds that value. */
  setKeyTermValue(c: { commandId: string; termId: string; fieldId: string; value: string }): EventSpec[];
  /** Put one item on a word's field that holds several (choices, linked words, other forms), or take it off. Nothing when it is already so. */
  setKeyTermItem(c: { commandId: string; termId: string; fieldId: string; item: string; on: boolean }): EventSpec[];
  /**
   * Put a picture or a video on a word, or take it off (`shown` false), as keyTermMedia.ts keeps them. Nothing when
   * the word already shows it so. A picture's file is put on a word once: a second time, it is the same picture.
   */
  setKeyTermMedia(c: { commandId: string; termId: string; media: Omit<KeyTermMediaWorkEvents['v1.KeyTermMediaSet'], 'termId'> }): EventSpec[];
  /** Link one of the language's words to a shared word of the organization, or take the link off (docs/decisions/2026-11-30-shared-key-words.md). Nothing when it is already so. */
  linkSharedKeyTerm(c: { commandId: string; termId: string; sharedTermId: string; linked: boolean }): EventSpec[];
  /** A note on the link between one of the language's words and a shared word: words, a voice note, or both. */
  noteKeyTermLink(c: { commandId: string; termId: string; sharedTermId: string; text: string; blobHash?: string }): EventSpec[];
  /**
   * Put words in a row, or take them out, as the language sees it: its own
   * words, or shared words (docs/decisions/2026-12-07-key-words-in-rows.md).
   * Nothing for a word the language already has so.
   */
  joinKeyTermRow(c: { commandId: string; rowId: string; termIds: readonly string[]; joined: boolean }): EventSpec[];
  /** A note on a row: words, a voice note, or both. */
  noteKeyTermRow(c: { commandId: string; rowId: string; text: string; blobHash?: string }): EventSpec[];
  /** A field the language adds to its own key words, with its first choices (decision 2026-11-30-key-word-fields). */
  defineKeyTermField(c: { commandId: string; fieldId: string; name: string; kind: KeyTermFieldKind; options?: { optionId: string; label: string }[] }): EventSpec[];
  /** Rename one of the language's own fields. */
  renameKeyTermField(c: { commandId: string; fieldId: string; name: string }): EventSpec[];
  /** Add, rename or take off one choice of the language's own field. */
  setKeyTermFieldOption(c: { commandId: string; fieldId: string; optionId: string; label: string; removed: boolean }): EventSpec[];
  /** The language's say on a field: show it, hide it, or follow the organization. */
  showKeyTermField(c: { commandId: string; fieldId: string; state: KeyTermFieldLanguageSay }): EventSpec[];
  /** A new reference material with its first fields; an empty scope is the whole language. */
  defineMaterial(c: { commandId: string; materialId: string; kind: string; title: string; scope: { unitId?: string; stepId?: string };
    templateRef?: string; fields?: { fieldId: string; text: string }[] }): EventSpec[];
  /** Set fields of a material (each field is its own register, decision 26). */
  setMaterialFields(c: { commandId: string; materialId: string; fields: { fieldId: string; text?: string; blobHash?: string }[] }): EventSpec[];
  lockMaterial(c: { commandId: string; materialId: string; locked: boolean }): EventSpec[];
  /** Save the language's steps from the flow editor (FLOW-3). The language then owns its steps, as a custom flow. */
  saveFlowSteps(c: { commandId: string; steps: { stepId?: string; kindIds: string[]; checkpoint: boolean }[]; name?: string }): EventSpec[];
  /**
   * Start a language's checks from a ready-made flow (decisions.md 91): its
   * kinds the language lacks, then its steps as the language's own (the
   * `custom` prefix), so later edits stay with the language and nothing
   * follows the flow's new versions. `name` says where they came from.
   */
  copyFlow(c: { commandId: string; name: string; kinds: readonly KindDef[]; steps: readonly { kindIds: readonly string[]; checkpoint?: boolean }[] }): EventSpec[];
  /**
   * Put the language's flow back as it was (the Undo of choosing a flow or
   * saving steps): the flow it had chosen, whose steps were never removed
   * (decision 32), else its steps as a custom flow.
   */
  restoreFlow(c: { commandId: string; previous: { flow: FlowSelection | null; steps: { id: string; kindIds: string[]; checkpoint: boolean }[] } }): EventSpec[];

  // ---- reference material (references.ts) ----

  /**
   * What was in front of the person for a version (`takeId`) or a review
   * (`reviewId`), appended in the same batch as the publish or review it
   * describes. One item per material: `opened` once anything says so, the
   * first description otherwise. Nothing offered, no event.
   */
  referencesUsed(c: { commandId: string; unitId: string; takeId?: string; reviewId?: string; items: UsedReference[] }): EventSpec[];
}

/** The most items one `v1.ReferencesUsed` carries (validate.ts). */
export const MAX_USED_ITEMS = 200;

export type { QuestionSpec };

/** One part's pick in Clean up (decisions.md 176): kept as recorded, or its cleaned file in its place. */
export type CleanUpChoice = { hash: string; use: 'original' } | { hash: string; use: 'cleaned'; cleaned: { hash: string; format: 'wav' | 'm4a' } };

/** The passages a key word change marks: each once, in the caller's order, the first MAX_MARKED_PASSAGES (keyTermChanges.ts). */
const markedPassages = (unitIds: readonly string[] | undefined): string[] => [...new Set((unitIds ?? []).filter((u) => u))].slice(0, MAX_MARKED_PASSAGES);
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function commands(state: LanguageState, idx: Indexes = buildIndexes(state)): Commands {
  /**
   * What a new take of a draft continues (decisions.md 83), and the take it
   * retires: the person's own open draft it replaces, never a teammate's.
   */
  const continuing = (passage: PassageState, c: { unitId: string; actorId: string; parentTakeId?: string | null }) => {
    if (c.parentTakeId === undefined) {
      const mine = latestDraftBy(passage, c.actorId);
      return { parent: mine?.takeId ?? passage.latest?.takeId ?? null, retire: mine?.takeId };
    }
    if (c.parentTakeId === null) return { parent: null, retire: undefined };
    if (state.takes[c.parentTakeId]?.unitId !== c.unitId) throw refusal('draftNotHere');
    const open = passage.drafts.find((d) => d.takeId === c.parentTakeId && d.by === c.actorId);
    return { parent: c.parentTakeId, retire: open?.takeId };
  };

  const ids = (commandId: string) => {
    let n = 0;
    return () => `${commandId}:${n++}`;
  };
  const cardEvent = (id: string, c: { recordingId: string; unitId: string; kind: 'source' | 'target'; card: Card }): EventSpec<'v1.RecordingAdded'> => ({
    id,
    type: 'v1.RecordingAdded',
    payload: { recordingId: c.recordingId, unitId: c.unitId, kind: c.kind, cards: [{ hash: c.card.hash, durationMs: c.card.durationMs, ...(c.card.format ? { format: c.card.format } : {}) }] }
  });

  const keepTake: Commands['keepTake'] = (c) => {
    if (c.cardHashes.length === 0) throw refusal('nothingToKeep');
    const next = ids(c.commandId);
    const takeId = `take:${c.commandId}`;
    const passage = derivePassage(state, c.unitId, idx);
    const { parent, retire } = continuing(passage, c);
    const out: EventSpec[] = [
      { id: next(), type: 'v1.TakeComposed', payload: { takeId, unitId: c.unitId, cardHashes: c.cardHashes, parentTakeId: parent } }
    ];
    if (retire) out.push({ id: next(), type: 'v1.TakeArchived', payload: { takeId: retire } });
    return out;
  };

  const cleanUpParts: Commands['cleanUpParts'] = (c) => {
    const next = ids(c.commandId);
    const how = { tool: c.tool, ...(c.limitDb === undefined ? {} : { limitDb: c.limitDb }) };
    const notes: EventSpec[] = [];
    const marks: EventSpec[] = [];
    const swap = new Map<string, string>();
    for (const part of c.parts) {
      if (!c.cardHashes.includes(part.hash)) throw refusal('partNotInDraft');
      if (!mayCleanUp(state, c.unitId, part.hash) || notes.some((n) => (n.payload as { hash: string }).hash === part.hash)) throw refusal('partCleaned');
      if (part.use === 'original') {
        notes.push({ id: next(), type: 'v1.CardCleanUpSet', payload: { unitId: c.unitId, hash: part.hash, use: 'original', ...how } });
        continue;
      }
      const cleaned = part.cleaned.hash;
      if (cleaned === part.hash || c.cardHashes.includes(cleaned) || [...swap.values()].includes(cleaned)) throw refusal('soundAlreadyPart');
      notes.push({ id: next(), type: 'v1.CardCleanUpSet', payload: { unitId: c.unitId, hash: part.hash, use: 'cleaned', cleanedHash: cleaned, cleanedFormat: part.cleaned.format, ...how } });
      swap.set(part.hash, cleaned);
    }
    if (swap.size === 0) return notes;
    for (const [hash, cleaned] of swap) {
      const mark = state.cardVerses?.[c.unitId]?.[hash]?.value;
      if (mark && mark.mark !== 'none') marks.push({ id: next(), type: 'v1.CardVerseSet', payload: { unitId: c.unitId, hash: cleaned, ...mark } });
    }
    return [
      ...notes,
      ...keepTake({
        commandId: `${c.commandId}:take`, unitId: c.unitId, actorId: c.actorId,
        cardHashes: c.cardHashes.map((h) => swap.get(h) ?? h),
        ...(c.parentTakeId === undefined ? {} : { parentTakeId: c.parentTakeId })
      }),
      ...marks
    ];
  };

  return {
    addRecording(c) {
      if (state.recordings[c.recordingId]) return [];
      return [cardEvent(ids(c.commandId)(), c)];
    },

    keepTake,

    deleteDraft(c) {
      const draft = derivePassage(state, c.unitId, idx).drafts.find((d) => d.takeId === c.takeId);
      if (!draft) throw refusal('draftGone');
      if (draft.by !== c.actorId) throw refusal('draftNotYours');
      return [{ id: ids(c.commandId)(), type: 'v1.TakeArchived', payload: { takeId: c.takeId } }];
    },

    deleteVersion(c) {
      const passage = derivePassage(state, c.unitId, idx);
      if (!canDeleteVersion(passage, c.takeId, c.actorId, c.admin)) throw refusal('versionNotYours');
      return [{ id: ids(c.commandId)(), type: 'v1.TakeArchived', payload: { takeId: c.takeId } }];
    },

    setCardVerses(c) {
      return cardVerseEvents(state, c) satisfies EventSpec<'v1.CardVerseSet'>[];
    },

    cleanUpPart(c) {
      const { hash, use, ...rest } = c;
      return cleanUpParts({ ...rest, parts: [c.use === 'cleaned' ? { hash, use, cleaned: c.cleaned } : { hash, use: 'original' }] });
    },

    cleanUpParts,

    undoCleanUp(c) {
      const note = cleanUpOf(state, c.unitId, c.hash);
      if (!note) return [];
      const next = ids(c.commandId);
      const out: EventSpec[] = [{ id: next(), type: 'v1.CardCleanUpSet', payload: { unitId: c.unitId, hash: c.hash, use: 'none' } }];
      const cleaned = note.value.use === 'cleaned' ? note.value.cleanedHash : undefined;
      if (!cleaned || !c.cardHashes.includes(cleaned)) return out;
      out.push(...keepTake({
        commandId: `${c.commandId}:take`, unitId: c.unitId, actorId: c.actorId,
        cardHashes: c.cardHashes.map((h) => (h === cleaned ? c.hash : h)),
        ...(c.parentTakeId === undefined ? {} : { parentTakeId: c.parentTakeId })
      }));
      const marks = state.cardVerses?.[c.unitId];
      const mark = marks?.[cleaned]?.value;
      if (mark && JSON.stringify(mark) !== JSON.stringify(marks?.[c.hash]?.value ?? { mark: 'none' })) {
        out.push({ id: next(), type: 'v1.CardVerseSet', payload: { unitId: c.unitId, hash: c.hash, ...mark } });
      }
      return out;
    },

    discardCards(c) {
      if (c.cardHashes.length === 0) return [];
      const next = ids(c.commandId);
      const takeId = `take:${c.commandId}`;
      const passage = derivePassage(state, c.unitId, idx);
      const parent = c.parentTakeId !== undefined ? c.parentTakeId : passage.draftTakeId ?? passage.latest?.takeId ?? null;
      return [
        { id: next(), type: 'v1.TakeComposed', payload: { takeId, unitId: c.unitId, cardHashes: c.cardHashes, parentTakeId: parent } },
        { id: next(), type: 'v1.TakeArchived', payload: { takeId } }
      ];
    },

    savePassageNote(c) {
      const next = ids(c.commandId);
      const out: EventSpec[] = [];
      if (!state.materials[TG_MATERIAL_ID]) {
        out.push({ id: next(), type: 'v1.MaterialDefined', payload: { materialId: TG_MATERIAL_ID, kind: 'tg', title: 'Translation Guidelines', scope: {} } });
      }
      let blobHash = c.blobHash;
      if (c.card && c.recordingId) {
        out.push(cardEvent(next(), { recordingId: c.recordingId, unitId: c.unitId, kind: 'source', card: c.card }));
        blobHash = c.card.hash;
      }
      out.push({ id: next(), type: 'v1.MaterialFieldSet', payload: { materialId: TG_MATERIAL_ID, fieldId: c.unitId, text: c.text.trim(), ...(blobHash ? { blobHash } : {}) } });
      return out;
    },

    publishVersion(c) {
      if (c.cardHashes.length === 0) throw refusal('recordBeforePublishing');
      const passage = derivePassage(state, c.unitId, idx);
      const latest = passage.latest;
      if (latest && same(latest.cardHashes, c.cardHashes)) throw refusal('nothingChanged');
      const note = c.note?.trim();
      if (latest && !note && !c.noteBlobHash) throw refusal('sayWhatChanged');
      const next = ids(c.commandId);
      const takeId = `take:${c.commandId}`;
      const { parent, retire } = c.actorId === undefined && c.parentTakeId === undefined
        ? { parent: passage.draftTakeId ?? latest?.takeId ?? null, retire: passage.draftTakeId }
        : continuing(passage, { unitId: c.unitId, actorId: c.actorId ?? '', ...(c.parentTakeId !== undefined ? { parentTakeId: c.parentTakeId } : {}) });
      const out: EventSpec[] = [
        { id: next(), type: 'v1.TakeComposed', payload: { takeId, unitId: c.unitId, cardHashes: [...c.cardHashes], parentTakeId: parent } }
      ];
      if (retire) out.push({ id: next(), type: 'v1.TakeArchived', payload: { takeId: retire } });
      out.push({ id: next(), type: 'v1.TakeSubmitted', payload: { takeId, questionSetIds: [] } });
      if (latest) {
        out.push({ id: next(), type: 'v1.ResponseRecorded', payload: { takeId, respondsToTakeId: latest.takeId, ...(note ? { note } : {}), ...(c.noteBlobHash ? { blobHash: c.noteBlobHash } : {}) } });
      } else if (note || c.noteBlobHash) {
        out.push({ id: next(), type: 'v1.NoteAdded', payload: { noteId: `note:${c.commandId}`, unitId: c.unitId, anchor: { kind: 'version', takeId, role: 'change' }, ...(note ? { text: note } : {}), ...(c.noteBlobHash ? { blobHash: c.noteBlobHash } : {}) } });
      }
      return out;
    },

    recordReview(c) {
      if (c.takeIds.length === 0) throw refusal('pickVersionHeard');
      for (const t of c.takeIds) if (!state.submissions[t]) throw refusal('onlyPublishedReviewed');
      if (c.outcome === 'needs_changes' && !c.comment?.trim() && !c.commentBlobHash) throw refusal('sayWhatToChange');
      if (c.of !== undefined) {
        const content = state.kindReviews[c.of];
        if (c.outcome !== 'needs_changes' || c.takeIds.length !== 1 || !content || content.outcome !== 'recorded'
          || content.takeId !== c.takeIds[0] || withdrawnBy(state.withdrawnReviews, c.of, content)) {
          throw refusal('backTranslationNotOnRecord');
        }
      }
      const next = ids(c.commandId);
      const { commandId: _c, takeIds, ...rest } = c;
      return takeIds.map((takeId, i) => ({
        id: next(),
        type: 'v1.ReviewRecorded' as const,
        payload: { reviewId: `review:${c.commandId}:${i}`, takeId, ...clean(rest), ...(rest.comment ? { comment: rest.comment.trim() } : {}) }
      }));
    },

    produceContent(c) {
      if (c.cards.length === 0) throw refusal('recordBeforeSaving');
      if (!state.submissions[c.fromTakeId]) throw refusal('onlyPublishedBackTranslated');
      if (c.of !== undefined) {
        const source = state.kindReviews[c.of];
        if (!source || source.outcome !== 'recorded' || source.takeId !== c.fromTakeId || withdrawnBy(state.withdrawnReviews, c.of, source)) {
          throw refusal('sourceNotOnRecord');
        }
      }
      const note = c.note?.trim();
      return [{
        id: ids(c.commandId)(), type: 'v1.ReviewRecorded', payload: {
          reviewId: `review:${c.commandId}`, takeId: c.fromTakeId, kindId: c.kindId, outcome: 'recorded', via: c.via ?? 'app',
          artifacts: c.cards.map((x) => ({ hash: x.hash, durationMs: x.durationMs, ...(x.format ? { format: x.format } : {}), ...(x.atMs !== undefined ? { atMs: Math.max(0, Math.round(x.atMs)) } : {}) })),
          ...(note ? { comment: note } : {}), ...(c.noteBlobHash ? { commentBlobHash: c.noteBlobHash } : {}),
          ...clean({ givenBy: c.givenBy, people: c.people, place: c.place, answers: c.answers, skipped: c.skipped, requestId: c.requestId, of: c.of })
        }
      }];
    },

    depart(c) {
      const reason = c.reason.trim();
      if (!reason && !c.reasonBlobHash) throw refusal('sayWhy');
      const { commandId, ...rest } = c;
      return [{ id: ids(commandId)(), type: 'v1.DepartureRecorded', payload: { ...clean(rest), reason: reason || 'Voice note', departureId: `dep:${commandId}` } }];
    },

    undoDeparture(c) {
      return [{ id: ids(c.commandId)(), type: 'v1.DepartureUndone', payload: { departureId: c.departureId } }];
    },

    ask(c) {
      if (!c.profileId && !c.guest && !c.teamId) throw refusal('pickWhoToAsk');
      if (c.teamId && (c.profileId || c.guest)) throw refusal('teamOrPerson');
      if (c.what === 'review' && !c.kindId) throw refusal('requestNamesKind');
      const { commandId, takeId, ...rest } = c;
      const note = rest.note?.trim();
      const payload = { ...clean(rest), ...(note ? { note } : {}), requestId: `req:${commandId}` };
      // About the latest version, a v1 request says the same thing, and every build shows it.
      if (takeId === undefined || derivePassage(state, c.unitId, idx).latest?.takeId === takeId) return [{ id: ids(commandId)(), type: 'v1.RequestMade', payload }];
      const take = state.takes[takeId];
      if (!take || take.unitId !== c.unitId || !state.submissions[takeId] || take.archived) throw refusal('onlyPublishedAsked');
      if (c.what !== 'review') throw refusal('onlyCheckAsked');
      return [{ id: ids(commandId)(), type: 'v2.RequestMade', payload: { ...payload, takeId } }];
    },

    withdrawRequest(c) {
      return [{ id: ids(c.commandId)(), type: 'v1.RequestWithdrawn', payload: { requestId: c.requestId } }];
    },

    withdrawReviews(c) {
      const next = ids(c.commandId);
      const taken = new Set(c.reviewIds);
      // The notes that went with them go too (decisions.md 149).
      const notes = Object.values(state.notes ?? {}).filter((n) => typeof n.reviewId === 'string' && taken.has(n.reviewId) && !state.withdrawnNotes?.[n.id]);
      return [
        ...c.reviewIds.map((reviewId) => ({ id: next(), type: 'v1.ReviewWithdrawn' as const, payload: { reviewId } })),
        ...notes.map((n) => ({ id: next(), type: 'v1.NoteWithdrawn' as const, payload: { noteId: n.id } }))
      ];
    },

    withdrawNote(c) {
      return [{ id: ids(c.commandId)(), type: 'v1.NoteWithdrawn', payload: { noteId: c.noteId } }];
    },

    addNote(c) {
      const text = c.text?.trim();
      if (!text && !c.blobHash && !c.photoHash) throw refusal('noteNeedsContent');
      const latest = derivePassage(state, c.unitId, idx).latest;
      const onTake = c.anchor.kind === 'study' ? undefined : latest?.takeId;
      return [{
        id: ids(c.commandId)(),
        type: 'v1.NoteAdded',
        payload: {
          noteId: `note:${c.commandId}`, unitId: c.unitId, anchor: c.anchor,
          ...(text ? { text } : {}), ...(c.blobHash ? { blobHash: c.blobHash } : {}), ...(c.photoHash ? { photoHash: c.photoHash } : {}),
          ...(onTake ? { onTakeId: onTake } : {}), ...(c.kindId ? { kindId: c.kindId } : {}), ...(c.reviewId ? { reviewId: c.reviewId } : {})
        }
      }];
    },

    markStudyStep(c) {
      const { commandId, ...payload } = c;
      return [{ id: ids(commandId)(), type: 'v1.StudyStepMarked', payload }];
    },

    defineKind(c) {
      const { commandId, ...payload } = c;
      if (!payload.name.trim()) throw refusal('nameKind');
      return [{ id: ids(commandId)(), type: 'v1.ReviewKindDefined', payload: clean(payload) as RecordEvents['v1.ReviewKindDefined'] }];
    },

    copyFlow(c) {
      const defined = c.kinds.filter((k) => !state.reviewKinds[k.id] && c.steps.some((st) => st.kindIds.includes(k.id))).map((k, i): EventSpec => ({
        id: `${c.commandId}:kind:${i}`, type: 'v1.ReviewKindDefined',
        payload: clean({
          kindId: k.id, name: k.name, description: k.description, usualReviewer: k.usualReviewer,
          ...(k.withholdsContext ? { withholdsContext: true } : {}), ...(k.produces ? { produces: k.produces } : {})
        }) as RecordEvents['v1.ReviewKindDefined']
      }));
      return [
        ...defined,
        ...this.saveFlowSteps({ commandId: c.commandId, name: c.name, steps: c.steps.map((st) => ({ kindIds: [...st.kindIds], checkpoint: !!st.checkpoint })) })
      ];
    },

    saveFlowSteps(c) {
      const next = ids(c.commandId);
      const prefix = flowStepPrefix(CUSTOM_FLOW);
      // Steps already under the custom prefix keep their ids (and what the
      // record says about them); anything else becomes a new step.
      const steps = c.steps.map((s, i) => ({
        stepId: s.stepId?.startsWith(prefix) ? s.stepId : flowStepId(CUSTOM_FLOW, `${c.commandId}-${i}`),
        order: `s${String(i).padStart(2, '0')}`,
        kindIds: [...s.kindIds],
        checkpoint: s.checkpoint
      }));
      if (steps.some((s) => s.kindIds.length === 0)) throw refusal('stepNeedsKind');
      const name = c.name;
      const keep = new Set(steps.map((s) => s.stepId));
      const dropped = Object.keys(state.flowSteps).filter((id) => id.startsWith(prefix) && !state.removedSteps[id] && !keep.has(id)).sort();
      return [
        ...dropped.map((stepId) => ({ id: next(), type: 'v1.FlowStepRemoved' as const, payload: { stepId } })),
        { id: next(), type: 'v1.FlowSelected', payload: { flowId: CUSTOM_FLOW, ...(name ? { name } : {}) } },
        ...steps.map((payload) => ({ id: next(), type: 'v1.FlowStepSet' as const, payload }))
      ];
    },

    addKeyTermAudio(c) {
      if (!state.keyTerms[c.termId]?.term) throw refusal('termNotHere');
      const durationMs = Math.round(c.durationMs);
      if (!c.wayId) throw refusal('sayWhichWay');
      if (!(durationMs > 0)) throw refusal('recordTermBeforeSaving');
      if (durationMs > MAX_KEY_TERM_AUDIO_MS) throw refusal('termTooLong');
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermAudioRenderingAdded', payload: { termId: c.termId, renderingId: `audio:${c.commandId}`, blobHash: c.blobHash, durationMs, wayId: c.wayId, ...(c.duringTakeId ? { duringTakeId: c.duringTakeId } : {}) } }];
    },

    linkKeyTerms(c) {
      const next = ids(c.commandId);
      return c.termIds.filter((termId) => !state.keyTermLinks[c.takeId]?.[termId]).map((termId) => ({
        id: next(), type: 'v1.KeyTermLinked' as const,
        payload: { takeId: c.takeId, termId, ...(c.note?.trim() ? { note: c.note.trim() } : {}), ...(c.adjustmentId ? { adjustmentId: c.adjustmentId } : {}) }
      }));
    },

    defineKeyTerm(c) {
      if (!c.term.trim()) throw refusal('nameTerm');
      if (!c.note.trim() && !c.blobHash) throw refusal('sayWhy');
      const next = ids(c.commandId);
      const out: EventSpec[] = [{ id: next(), type: 'v1.KeyTermDefined', payload: { termId: c.termId, term: c.term.trim(), gloss: c.gloss.trim(), unitScope: [...c.unitScope] } }];
      if (c.rendering?.trim()) out.push({ id: next(), type: 'v1.KeyTermRenderingAdded', payload: { termId: c.termId, renderingId: `rendering:${c.commandId}`, rendering: c.rendering.trim(), context: c.context?.trim() ?? '' } });
      out.push({ id: next(), type: 'v1.KeyTermAdjusted', payload: {
        termId: c.termId, adjustmentId: `adjustment:${c.commandId}`, note: c.note.trim(),
        ...(c.blobHash ? { blobHash: c.blobHash } : {}), ...(c.duringTakeId ? { duringTakeId: c.duringTakeId } : {})
      } });
      return out;
    },

    adjustKeyTermRendering(c) {
      if (!c.note.trim() && !c.blobHash) throw refusal('sayWhy');
      const next = ids(c.commandId);
      const adjustmentId = `adjustment:${c.commandId}`;
      const out: EventSpec[] = [];
      if (c.rendering?.trim()) out.push({ id: next(), type: 'v1.KeyTermRenderingAdded', payload: { termId: c.termId, renderingId: `rendering:${c.commandId}`, rendering: c.rendering.trim(), context: c.context?.trim() ?? '' } });
      out.push({ id: next(), type: 'v1.KeyTermAdjusted', payload: {
        termId: c.termId, adjustmentId, note: c.note.trim() || 'Explained in a voice note.',
        ...(c.blobHash ? { blobHash: c.blobHash } : {}), ...(c.duringTakeId ? { duringTakeId: c.duringTakeId } : {})
      } });
      if (c.tieToTakeId && !state.keyTermLinks[c.tieToTakeId]?.[c.termId]) {
        out.push({ id: next(), type: 'v1.KeyTermLinked', payload: { takeId: c.tieToTakeId, termId: c.termId, adjustmentId } });
      }
      // A new word, written or only said, may be said instead of an older one.
      const wordId = c.rendering?.trim() ? `rendering:${c.commandId}` : c.blobHash ? adjustmentId : null;
      if (c.replacesWordId && wordId && c.replacesWordId !== wordId) {
        out.push({ id: next(), type: 'v1.KeyTermWordReplaced', payload: { termId: c.termId, wordId, replacedWordId: c.replacesWordId, replaced: true, unitIds: markedPassages(c.unitIds) } });
      }
      return out;
    },

    replaceKeyWord(c) {
      if (!state.keyTerms[c.termId]?.term) throw refusal('termNotHere');
      if (c.wordId === c.replacedWordId) throw refusal('wordInsteadOfItself');
      const now = state.keyTermChanges?.replacements[replacementKey(c.termId, c.wordId, c.replacedWordId)];
      const unitIds = c.replaced ? markedPassages(c.unitIds) : [];
      if ((now?.value ?? false) === c.replaced && (!c.replaced || sameSet(now?.unitIds ?? [], unitIds))) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermWordReplaced', payload: { termId: c.termId, wordId: c.wordId, replacedWordId: c.replacedWordId, replaced: c.replaced, unitIds } }];
    },

    keepKeyWordUse(c) {
      if (!state.keyTerms[c.termId]?.term) throw refusal('termNotHere');
      if (state.keyTermChanges?.kept[keepKey(c.takeId, c.termId, c.wordId)]) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermUseKept', payload: { takeId: c.takeId, termId: c.termId, wordId: c.wordId } }];
    },

    setKeyTermValue(c) {
      const term = state.keyTerms[c.termId];
      if (!term?.term) throw refusal('termNotHere');
      if (!KEY_TERM_FIELD_ID.test(c.fieldId)) throw refusal('fieldNotHere');
      const value = c.value.trim();
      const now = keyTermFieldValues(term.fieldChanges).values[c.fieldId]?.value ?? '';
      if (value === now) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermValueSet', payload: { termId: c.termId, fieldId: c.fieldId, value } }];
    },

    setKeyTermItem(c) {
      const term = state.keyTerms[c.termId];
      if (!term?.term) throw refusal('termNotHere');
      if (!KEY_TERM_FIELD_ID.test(c.fieldId)) throw refusal('fieldNotHere');
      const item = c.item.trim();
      if (!item) throw refusal('sayWhatToAdd');
      const on = (keyTermFieldValues(term.fieldChanges).items[c.fieldId] ?? []).includes(item);
      if (on === c.on) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermItemSet', payload: { termId: c.termId, fieldId: c.fieldId, item, on: c.on } }];
    },

    setKeyTermMedia(c) {
      const term = state.keyTerms[c.termId];
      if (!term?.term) throw refusal('termNotHere');
      const on = keyTermMediaOf(term.media);
      const same = keyTermMediaByFile(on, c.media.hash);
      // The same file again is the picture already on the word: it is not put on twice.
      const mediaId = c.media.shown && same ? same.mediaId : c.media.mediaId;
      const now = term.media?.[mediaId]?.value;
      const payload = { ...c.media, termId: c.termId, mediaId };
      if (!payload.shown ? !now?.shown : now?.shown && now.hash === payload.hash) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermMediaSet', payload }];
    },

    linkSharedKeyTerm(c) {
      if (!state.keyTerms[c.termId]?.term) throw refusal('termNotHere');
      if (!c.sharedTermId) throw refusal('chooseSharedWord');
      const on = languageLinksOf(state.sharedLinks, c.termId).some((l) => l.termId === c.sharedTermId);
      if (on === c.linked) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermSharedLinked', payload: { termId: c.termId, sharedTermId: c.sharedTermId, linked: c.linked } }];
    },

    noteKeyTermLink(c) {
      if (!state.keyTerms[c.termId]?.term) throw refusal('termNotHere');
      if (!c.sharedTermId) throw refusal('chooseSharedWord');
      const text = c.text.trim();
      if (!text && !c.blobHash) throw refusal('sayOrTypeNote');
      const next = ids(c.commandId);
      return [{ id: next(), type: 'v1.KeyTermLinkNoted', payload: { noteId: c.commandId, termId: c.termId, sharedTermId: c.sharedTermId, text, ...(c.blobHash ? { blobHash: c.blobHash } : {}) } }];
    },

    joinKeyTermRow(c) {
      if (!c.rowId) throw refusal('chooseRow');
      const next = ids(c.commandId);
      const rows = state.sharedLinks?.rows ?? {};
      return c.termIds.filter((termId, i) => termId && c.termIds.indexOf(termId) === i && rows[rowMemberKey(c.rowId, termId)]?.value !== c.joined)
        .map((termId) => ({ id: next(), type: 'v1.KeyTermRowJoined' as const, payload: { rowId: c.rowId, termId, joined: c.joined } }));
    },

    noteKeyTermRow(c) {
      if (!c.rowId) throw refusal('chooseRow');
      const text = c.text.trim();
      if (!text && !c.blobHash) throw refusal('sayOrTypeNote');
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermRowNoted', payload: { noteId: c.commandId, rowId: c.rowId, text, ...(c.blobHash ? { blobHash: c.blobHash } : {}) } }];
    },

    defineKeyTermField(c) {
      const name = c.name.trim();
      if (!name) throw refusal('nameField');
      if (!KEY_TERM_FIELD_ID.test(c.fieldId) || RESERVED_KEY_TERM_FIELD_IDS.includes(c.fieldId)) throw refusal('badFieldId');
      const next = ids(c.commandId);
      const options = (c.kind === 'choice' || c.kind === 'choices' ? c.options ?? [] : []).filter((o) => o.label.trim());
      return [
        { id: next(), type: 'v1.KeyTermFieldDefined', payload: { fieldId: c.fieldId, name, kind: c.kind } },
        ...options.map((o) => ({ id: next(), type: 'v1.KeyTermFieldOptionSet' as const, payload: { fieldId: c.fieldId, optionId: o.optionId, label: o.label.trim(), removed: false } }))
      ];
    },

    renameKeyTermField(c) {
      const d = state.keyTermFields?.defs[c.fieldId];
      if (!d || d.kind.value === '') throw refusal('fieldNotHere');
      const name = c.name.trim();
      if (!name) throw refusal('nameField');
      if (name === d.name.value) return [];
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermFieldDefined', payload: { fieldId: c.fieldId, name, kind: d.kind.value } }];
    },

    setKeyTermFieldOption(c) {
      if (!state.keyTermFields?.defs[c.fieldId]?.kind.value) throw refusal('fieldNotHere');
      if (!KEY_TERM_FIELD_ID.test(c.optionId)) throw refusal('badChoiceId');
      const label = c.label.trim();
      if (!label) throw refusal('nameChoice');
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermFieldOptionSet', payload: { fieldId: c.fieldId, optionId: c.optionId, label, removed: c.removed } }];
    },

    showKeyTermField(c) {
      if (!KEY_TERM_FIELD_ID.test(c.fieldId)) throw refusal('fieldNotHere');
      return [{ id: ids(c.commandId)(), type: 'v1.KeyTermFieldShown', payload: { fieldId: c.fieldId, state: c.state } }];
    },

    defineMaterial(c) {
      if (!c.title.trim()) throw refusal('giveTitle');
      const next = ids(c.commandId);
      return [
        { id: next(), type: 'v1.MaterialDefined', payload: { materialId: c.materialId, kind: c.kind, title: c.title.trim(), scope: { ...c.scope }, ...(c.templateRef ? { templateRef: c.templateRef } : {}) } },
        ...(c.fields ?? []).filter((f) => f.text.trim()).map((f) => ({ id: next(), type: 'v1.MaterialFieldSet' as const, payload: { materialId: c.materialId, fieldId: f.fieldId, text: f.text.trim() } }))
      ];
    },

    setMaterialFields(c) {
      const next = ids(c.commandId);
      return c.fields.map((f) => ({
        id: next(), type: 'v1.MaterialFieldSet' as const,
        payload: { materialId: c.materialId, fieldId: f.fieldId, ...(f.text !== undefined ? { text: f.text } : {}), ...(f.blobHash ? { blobHash: f.blobHash } : {}) }
      }));
    },

    lockMaterial(c) {
      return [{ id: ids(c.commandId)(), type: 'v1.MaterialLocked', payload: { materialId: c.materialId, locked: c.locked } }];
    },

    referencesUsed(c) {
      if (!!c.takeId === !!c.reviewId) throw refusal('versionOrReview');
      const byId = new Map<string, UsedReference>();
      for (const item of c.items) {
        if (!item.itemId || !item.name) continue;
        const prior = byId.get(item.itemId);
        byId.set(item.itemId, prior ? { ...prior, opened: prior.opened || item.opened } : clean({ ...item }));
      }
      // Opened first, so a capped list keeps what was actually used.
      const items = [...byId.values()].sort((a, b) => Number(b.opened) - Number(a.opened)).slice(0, MAX_USED_ITEMS);
      if (items.length === 0) return [];
      const subject = c.takeId ? { takeId: c.takeId } : { reviewId: c.reviewId! };
      return [{
        id: `${c.commandId}:refs:${c.takeId ?? c.reviewId}`,
        type: 'v1.ReferencesUsed',
        payload: { unitId: c.unitId, ...subject, items }
      }];
    },

    restoreFlow(c) {
      const { flow, steps } = c.previous;
      if (flow && flow.flowId !== CUSTOM_FLOW) return [{ id: ids(c.commandId)(), type: 'v1.FlowSelected', payload: { ...flow } }];
      return this.saveFlowSteps({ commandId: c.commandId, steps: steps.map((s) => ({ stepId: s.id, kindIds: s.kindIds, checkpoint: s.checkpoint })) });
    }
  };
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Drop undefined and empty-string optional fields so payloads stay minimal and valid. */
function clean<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
}

