import { emptyReferenceState, type ReferenceState } from './references';
import type { Card } from './events';
import type { Hlc } from './hlc';
import { emptyRecordState, type RecordState } from './record';
import type { KeyTermFieldChange, LanguageKeyTermFields } from './keyTermFields';
import type { LanguageSharedLinks } from './sharedKeyTerms';
import type { KeyTermChanges } from './keyTermChanges';

/**
 * Projected state of one language's stream. Plain JSON so it can be
 * snapshotted and compared structurally. Nothing here is written directly;
 * only the reducer produces it. Who works in the language is not here: it
 * comes from the organization's memberships (`languagePeople`, org.ts).
 */

/** A last-writer-wins register: the value plus the clock that set it. */
/** A part's verse mark (v1.CardVerseSet without its unit and hash); `none` is stored as no mark. */
export interface CardVerseMark { mark: 'next' | 'join' | 'set' | 'none'; from?: string; to?: string }

/**
 * Clean up's note on a part (v1.CardCleanUpSet without its unit and hash),
 * with who wrote it; the register's clock says when. `none` reads as no
 * note (`cleanUpOf`, decisions.md 176).
 */
export interface CardCleanUp {
  use: 'cleaned' | 'original' | 'none';
  cleanedHash?: string;
  cleanedFormat?: 'wav' | 'm4a';
  tool?: string;
  limitDb?: number;
  actorId: string;
  /**
   * Every cleaned file any note on the part named, with its format, kept
   * whichever note wins: a take that holds one still plays it, and the
   * phone that made it still uploads it (reducer `keptCleanUp`).
   */
  files: Record<string, 'wav' | 'm4a'>;
}

export interface Register<V> {
  value: V;
  hlc: Hlc;
  eventId: string;
}

/** A third-party app's value under one key (v1.ExternalValueSet), with who wrote it: a person, through a token's device (`api-<tokenId>`). */
interface ExternalValue {
  data: Record<string, unknown> | null;
  actorId: string;
  deviceId: string;
}

interface Unit {
  parentUnitId: string | null;
  kind: string;
  label: string;
  order: string;
  /** Clock of the UnitAdded that stands: the earliest (reducer `earlier`). */
  hlc: Hlc;
}

interface Recording {
  unitId: string;
  kind: 'source' | 'target';
  cards: Card[];
  actorId: string;
  hlc: Hlc;
}

interface Take {
  unitId: string;
  cardHashes: string[];
  parentTakeId: string | null;
  actorId: string;
  hlc: Hlc;
  archived: boolean;
  /** The first archive of it (earliest clock, then actor): for a version, who deleted it and when (LAN-83). */
  archivedAt?: { hlc: Hlc; by: string };
}

interface Submission {
  takeId: string;
  actorId: string;
  hlc: Hlc;
  questionSetIds: string[];
}

export interface ReviewTeam {
  name: Register<string>;
  /** profileId -> in the team (register) */
  members: Record<string, Register<boolean>>;
  /** The kind it usually reviews (v1.ReviewTeamKindSet); absent or null = any. */
  kindId?: Register<string | null>;
}

export interface Material {
  kind: string;
  title: string;
  scope: { unitId?: string; stepId?: string };
  templateRef?: string;
  createdBy: string;
  hlc: Hlc;
  /** fieldId -> content register */
  fields: Record<string, Register<{ text?: string; blobHash?: string }>>;
  locked: Register<boolean>;
}

interface KeyTerm {
  term: string;
  gloss: string;
  unitScope: string[];
  /** Clock of the KeyTermDefined that stands (the earliest), or '' for a placeholder left by an early rendering. */
  hlc: Hlc;
  renderings: Record<string, { rendering: string; context: string; hlc: Hlc }>;
  /** Absent in a state saved before decision 207. */
  audioRenderings?: Record<string, { blobHash: string; durationMs: number; actorId: string; wayId: string; duringTakeId?: string; hlc: Hlc }>;
  adjustments: Record<string, { note: string; blobHash?: string; duringTakeId?: string; actorId: string; hlc: Hlc }>;
  /** eventId -> one change to a field's value (keyTermFields.ts); absent until the first. */
  fieldChanges?: Record<string, KeyTermFieldChange>;
}

/** The template a language uses (v1.TemplateSelected). */
interface TemplateSelection {
  itemId: string;
  docHash: string;
  /** What its units' ids start with (`${unitPrefix}/${node}`). */
  unitPrefix: string;
  /** The books the language covers; absent means every book. */
  books?: string[];
}

/** The book names a language uses (v1.BookNamesSelected): a library item's version and the names it holds. */
interface BookNamesSelection {
  itemId: string;
  docHash: string;
  /** ISO 639-3 code of the language the names are in. */
  language: string;
  /** USFM code -> name. */
  names: Record<string, string>;
}

/** The flow a language uses (v1.FlowSelected); `flowId` is its steps' prefix. */
export interface FlowSelection {
  flowId: string;
  itemId?: string;
  docHash?: string;
  name?: string;
}

export interface LanguageState extends RecordState, ReferenceState {
  units: Record<string, Unit>;
  recordings: Record<string, Recording>;
  takes: Record<string, Take>;
  /** takeId -> submission (grow-only; first submission is the one that counts) */
  submissions: Record<string, Submission>;
  /**
   * hash -> latest server verdict (LWW by clock): stored with this size, or
   * invalidated. Only the server writes these events.
   */
  blobs: Record<string, { size: number; hlc: Hlc; eventId: string; stored: boolean }>;
  /** hash -> a voice note's format, when it is not m4a (v1.AudioFormatSet; earliest wins). */
  audioFormats: Record<string, Register<'wav' | 'm4a'>>;
  /** unitId -> card hash -> what verses the part holds (v1.CardVerseSet; verses.ts reads it). */
  cardVerses: Record<string, Record<string, Register<CardVerseMark>>>;
  /** unitId -> card hash as recorded -> Clean up's note on the part (v1.CardCleanUpSet; cards.ts and blobs.ts read it). */
  cardCleanUps: Record<string, Record<string, Register<CardCleanUp>>>;
  /** Idempotency guard. Compacted away when a snapshot is taken. */
  appliedEventIds: Record<string, true>;
  /** eventId -> reason. Malformed events are skipped, never thrown on. */
  invalidEvents: Record<string, string>;
  /** eventId -> true. Targets of v1.Redacted; never applied. */
  redactions: Record<string, true>;
  template: Register<TemplateSelection> | null;
  /**
   * Every template version the language has used (docHash -> its unit
   * prefix and when it was first chosen), so work on sections that have
   * since expired can be read in the numbering it was made in (decision
   * 80). Grow-only; absent in older snapshots.
   */
  templateHistory?: Record<string, { unitPrefix: string; hlc: Hlc; eventId: string }>;
  /** unitId -> hidden (TPL-7): parts the template's current version no longer has. */
  hiddenUnits: Record<string, Register<boolean>>;
  /** USFM book -> what this language calls it (v1.BookNameSet, decision 74); absent in older snapshots. */
  bookNames?: Record<string, Register<string>>;
  /** Unit id -> the label a later template version gave it (v1.UnitRenamed); absent in older snapshots. */
  unitLabels?: Record<string, Register<string>>;
  /** Unit id -> where a later template version put it (v1.UnitPlaced); absent in older snapshots. */
  unitPlaces?: Record<string, Register<{ parentUnitId: string | null; order: string }>>;
  /** Unit id -> its title in the team's language (v1.UnitTitleSet), '' when taken off; absent in older snapshots. */
  unitTitles?: Record<string, Register<string>>;
  /** Unit id -> that title said aloud (v1.UnitTitleRecordingSet), no `blobHash` when taken off; absent in older snapshots. */
  unitTitleRecordings?: Record<string, Register<{ blobHash: string; durationMs: number }>>;
  /** The library book names the language uses (v1.BookNamesSelected, decision 193); absent in older snapshots. */
  bookNamesFrom?: Register<BookNamesSelection> | null;
  flow: Register<FlowSelection> | null;
  teams: Record<string, ReviewTeam>;
  /** kindId -> help key (`item:<id>` or `material:<id>`) -> linked (v1.CheckHelpSet); absent in older snapshots. */
  checkHelps?: Record<string, Record<string, Register<boolean>>>;
  /** kindId (or `record`) -> what -> shown (v1.CheckShowsSet); absent in older snapshots. */
  checkShows?: Record<string, Record<string, Register<boolean>>>;
  /** stepId -> may it be reviewed by a shared link (v1.FlowStepLinksSet). */
  stepLinks: Record<string, Register<boolean>>;
  /** takeId -> channel -> live there (v1.VersionReleased). */
  releases: Record<string, Record<string, Register<{ live: boolean; url?: string; by: string }>>>;
  /** key -> a third-party app's value (v1.ExternalValueSet); never read by anything else in core. */
  externalValues: Record<string, Register<ExternalValue>>;
  /** takeId -> the translator's response that produced it */
  responses: Record<string, { respondsToTakeId: string; note?: string; blobHash?: string; actorId: string; hlc: Hlc }>;
  materials: Record<string, Material>;
  keyTerms: Record<string, KeyTerm>;
  /** The language's own key-word fields and its say on which show (keyTermFields.ts); absent until one is set. */
  keyTermFields?: LanguageKeyTermFields;
  /** Links from the language's words to the organization's shared words, and notes on them (sharedKeyTerms.ts); absent until the first. */
  sharedLinks?: LanguageSharedLinks;
  /** Words said instead of older ones, and versions kept after (keyTermChanges.ts); absent until the first. */
  keyTermChanges?: KeyTermChanges;
  /** takeId -> termId -> link */
  keyTermLinks: Record<string, Record<string, { note?: string; adjustmentId?: string; actorId: string; hlc: Hlc }>>;
}

export function emptyLanguageState(): LanguageState {
  return {
    units: {},
    recordings: {},
    takes: {},
    submissions: {},
    blobs: {},
    audioFormats: {},
    cardVerses: {},
    cardCleanUps: {},
    appliedEventIds: {},
    invalidEvents: {},
    redactions: {},
    template: null,
    hiddenUnits: {},
    flow: null,
    teams: {},
    stepLinks: {},
    releases: {},
    externalValues: {},
    responses: {},
    materials: {},
    keyTerms: {},
    keyTermLinks: {},
    ...emptyRecordState(),
    ...emptyReferenceState()
  };
}

