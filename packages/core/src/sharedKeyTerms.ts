import type { EventEnvelope } from './events';
import type { Hlc } from './hlc';
import type { Register } from './state';

/**
 * The organization's shared key words, and links to them
 * (docs/decisions/2026-11-30-shared-key-words.md).
 *
 * A shared word belongs to the organization, not to a language: the English
 * list the organization works from and the Nepali words several of its
 * languages use. It lives in the organization stream, which every phone
 * pulls whole, with the links between two shared words in two languages and
 * the notes on those links. A language links its own key words to shared
 * words in its own stream, with the notes on those links (text or a voice
 * note). So a language's log names only its own work and the organization's
 * (invariant 6), and two team languages never link to each other directly:
 * a shared word between them only suggests one.
 *
 * A link joins exactly two words in two languages (Caleb, 2026-11-28). It is
 * never inferred: English to Nepali and Nepali to Tamang do not make English
 * to Tamang. Such a chain is only a suggestion, which a person accepts by
 * making the link. Suggestions are worked out at read time, never stored.
 *
 * Rows (Caleb, 2026-12-07; docs/decisions/2026-12-07-key-words-in-rows.md):
 * since then the app does not write pairs. Each word joins a row, and every
 * word in a row means the same thing: a row is one thing of its own, not a
 * set of pairs, so a word in two rows ("Emuuma" for both vow and oath) makes
 * no chain. A shared word joins a row in the organization stream; a
 * language's own word, or a shared word as that language sees it, joins in
 * the language's stream. A pair that was linked before is a row of its two
 * words (`pairRowId`), so a third word can join it.
 *
 * Merges: a shared word's language is set once (earliest wins); its word,
 * its meaning and whether it is put away are registers. A link is a register
 * per pair of words, on or off, with who set it. A note on a link is kept
 * whole by its id (grow-only; the earliest stands); `v1.Redacted` removes one.
 */

export interface SharedKeyTermOrgEvents {
  /**
   * A word the organization shares, in a language named by its code ("eng", "npi"). Language set once; word and meaning are registers.
   * The word is empty for a word that is only said, in a language with no writing (its v1.OrgKeyTermRecordingSet).
   */
  'v1.OrgKeyTermDefined': { termId: string; language: string; term: string; gloss: string };
  /** Put a shared word away, or bring it back. Register per word. */
  'v1.OrgKeyTermArchived': { termId: string; archived: boolean };
  /** Link two shared words in two languages, or take the link off. Register per pair. */
  'v1.OrgKeyTermLinked': { termId: string; otherTermId: string; linked: boolean };
  /** A written note on the link between two shared words. Grow-only by note id. */
  'v1.OrgKeyTermLinkNoted': { noteId: string; termId: string; otherTermId: string; text: string };
  /**
   * A shared word said aloud: its recording, kept in the organization's files
   * (`<org>/_org/<hash>.<ext>`), or none (`blobHash` empty). Register per word
   * (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
   */
  'v1.OrgKeyTermRecordingSet': { termId: string; blobHash: string; format: SharedRecordingFormat; durationMs: number };
  /**
   * What the organization calls a shared words' language: one picked from the
   * language list, or one typed in that has a code of its own ("x-…").
   * Register per code (docs/decisions/2026-12-03-shared-words-in-any-language.md).
   */
  'v1.OrgKeyTermLanguageNamed': { language: string; name: string };
  /** A shared word joins a row, or leaves it. Register per (row, word). */
  'v1.OrgKeyTermRowJoined': { rowId: string; termId: string; joined: boolean };
  /** A written note on a row. Grow-only by note id. */
  'v1.OrgKeyTermRowNoted': { noteId: string; rowId: string; text: string };
}

/** The formats the app's recorder makes: m4a on a phone, wav where a browser cannot make m4a. */
export type SharedRecordingFormat = 'm4a' | 'wav';
export const SHARED_RECORDING_FORMATS: readonly SharedRecordingFormat[] = ['m4a', 'wav'];
/** The longest a shared word's recording may be, as a team word's (`MAX_KEY_TERM_AUDIO_MS`). */
export const MAX_SHARED_RECORDING_MS = 30_000;

/** A shared word's recording. */
export interface SharedKeyTermRecording {
  blobHash: string;
  format: SharedRecordingFormat;
  durationMs: number;
}

export interface SharedKeyTermWorkEvents {
  /** Link one of the language's own key words to a shared word, or take the link off. Register per pair. */
  'v1.KeyTermSharedLinked': { termId: string; sharedTermId: string; linked: boolean };
  /** A note on that link, written or spoken (a voice note). Grow-only by note id. */
  'v1.KeyTermLinkNoted': { noteId: string; termId: string; sharedTermId: string; text: string; blobHash?: string };
  /** One of the language's words, or a shared word as the language sees it, joins a row or leaves it. Register per (row, word). */
  'v1.KeyTermRowJoined': { rowId: string; termId: string; joined: boolean };
  /** A note on a row, written or spoken (a voice note). Grow-only by note id. */
  'v1.KeyTermRowNoted': { noteId: string; rowId: string; text: string; blobHash?: string };
}

/** A language code as reference material writes it (`v1.ReferenceLanguageSet`). */
export const SHARED_LANGUAGE_CODE = /^[a-z0-9-]{2,40}$/;

export interface SharedKeyTermDef {
  /** Set once: the earliest definition's. */
  language: { value: string; hlc: Hlc; eventId: string };
  term: Register<string>;
  gloss: Register<string>;
  archived?: Register<boolean>;
  /** Its recording; a value with an empty hash means it was taken off. */
  recording?: Register<SharedKeyTermRecording>;
}

/** A link, on or off, and who last set it. `a` and `b` are its two words. */
export interface KeyTermLinkState extends Register<boolean> {
  a: string;
  b: string;
  actorId: string;
}

/** A note on a link between `a` and `b`. */
export interface KeyTermLinkNote {
  a: string;
  b: string;
  text: string;
  blobHash?: string;
  actorId: string;
  hlc: Hlc;
  eventId: string;
}

/** A word in a row, or out of it, and who last set it. */
export interface RowMemberState extends Register<boolean> {
  rowId: string;
  termId: string;
  actorId: string;
}

/** A note on a row. */
export interface KeyTermRowNote {
  rowId: string;
  text: string;
  blobHash?: string;
  actorId: string;
  hlc: Hlc;
  eventId: string;
}

/** `OrgState.sharedKeyTerms`: the shared words, the links between them, and the notes on those links. */
export interface OrgSharedKeyTerms {
  terms: Record<string, SharedKeyTermDef>;
  /** pairKey(a, b) -> the link. */
  links: Record<string, KeyTermLinkState>;
  /** noteId -> the note. */
  notes: Record<string, KeyTermLinkNote>;
  /** language code -> the name the organization gave it (`v1.OrgKeyTermLanguageNamed`). Absent in states folded before it. */
  names?: Record<string, Register<string>>;
  /** rowMemberKey(row, word) -> in the row or not (`v1.OrgKeyTermRowJoined`). Absent in states folded before it. */
  rows?: Record<string, RowMemberState>;
  /** noteId -> a note on a row. */
  rowNotes?: Record<string, KeyTermRowNote>;
}

/** `LanguageState.sharedLinks`: the language's links from its words to shared words, and the notes on them. `a` is its word, `b` the shared one. */
export interface LanguageSharedLinks {
  links: Record<string, KeyTermLinkState>;
  notes: Record<string, KeyTermLinkNote>;
  /** rowMemberKey(row, word) -> in the row or not, as the language sees it (`v1.KeyTermRowJoined`). */
  rows?: Record<string, RowMemberState>;
  /** noteId -> a note on a row. */
  rowNotes?: Record<string, KeyTermRowNote>;
}

export function emptyOrgSharedKeyTerms(): OrgSharedKeyTerms {
  return { terms: {}, links: {}, notes: {} };
}

export function emptyLanguageSharedLinks(): LanguageSharedLinks {
  return { links: {}, notes: {} };
}

/** One key for a link between two shared words, whichever is named first. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}\n${b}` : `${b}\n${a}`;
}

/** The key for one word in one row. */
export function rowMemberKey(rowId: string, termId: string): string {
  return `${rowId}\n${termId}`;
}

/** The row a pair linked before rows (2026-12-07) is: its two words, whichever is named first. */
export function pairRowId(a: string, b: string): string {
  return a < b ? `pair:${a}|${b}` : `pair:${b}|${a}`;
}

/** The key for a link from a language's word to a shared word. */
export function sharedLinkKey(termId: string, sharedTermId: string): string {
  return `${termId}\n${sharedTermId}`;
}

const NONE = { hlc: '', eventId: '' };
const replaces = (current: { hlc: Hlc; eventId: string } | undefined, e: EventEnvelope) =>
  !current || current.hlc === '' || current.hlc < e.hlc || (current.hlc === e.hlc && current.eventId < e.id);
const comesBefore = (current: { hlc: Hlc; eventId: string } | undefined, e: EventEnvelope) =>
  !current || current.hlc === '' || e.hlc < current.hlc || (e.hlc === current.hlc && e.id < current.eventId);

function applyLink(links: Record<string, KeyTermLinkState>, key: string, a: string, b: string, linked: boolean, e: EventEnvelope): void {
  if (replaces(links[key], e)) links[key] = { value: linked, hlc: e.hlc, eventId: e.id, a, b, actorId: e.actorId };
}

function applyNote(notes: Record<string, KeyTermLinkNote>, noteId: string, note: Omit<KeyTermLinkNote, 'actorId' | 'hlc' | 'eventId'>, e: EventEnvelope): void {
  if (comesBefore(notes[noteId], e)) notes[noteId] = { ...note, actorId: e.actorId, hlc: e.hlc, eventId: e.id };
}

function applyRowMember(rows: Record<string, RowMemberState>, rowId: string, termId: string, joined: boolean, e: EventEnvelope): void {
  const key = rowMemberKey(rowId, termId);
  if (replaces(rows[key], e)) rows[key] = { value: joined, hlc: e.hlc, eventId: e.id, rowId, termId, actorId: e.actorId };
}

function applyRowNote(notes: Record<string, KeyTermRowNote>, noteId: string, note: Pick<KeyTermRowNote, 'rowId' | 'text' | 'blobHash'>, e: EventEnvelope): void {
  if (comesBefore(notes[noteId], e)) notes[noteId] = { rowId: note.rowId, text: note.text, ...(note.blobHash ? { blobHash: note.blobHash } : {}), actorId: e.actorId, hlc: e.hlc, eventId: e.id };
}

/** Fold one organization-stream shared-word event. Order-independent; the caller guards ids. */
export function applyOrgSharedKeyTermEvent(state: OrgSharedKeyTerms, e: EventEnvelope): void {
  const p = e.payload as Record<string, unknown>;
  switch (e.type) {
    case 'v1.OrgKeyTermDefined': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermDefined'];
      const t = (state.terms[q.termId] ??= { language: { value: '', ...NONE }, term: { value: '', ...NONE }, gloss: { value: '', ...NONE } });
      if (comesBefore(t.language, e)) t.language = { value: q.language, hlc: e.hlc, eventId: e.id };
      if (replaces(t.term, e)) t.term = { value: q.term, hlc: e.hlc, eventId: e.id };
      if (replaces(t.gloss, e)) t.gloss = { value: q.gloss, hlc: e.hlc, eventId: e.id };
      return;
    }
    case 'v1.OrgKeyTermArchived': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermArchived'];
      const t = (state.terms[q.termId] ??= { language: { value: '', ...NONE }, term: { value: '', ...NONE }, gloss: { value: '', ...NONE } });
      if (replaces(t.archived, e)) t.archived = { value: q.archived, hlc: e.hlc, eventId: e.id };
      return;
    }
    case 'v1.OrgKeyTermLinked': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermLinked'];
      const [a, b] = q.termId < q.otherTermId ? [q.termId, q.otherTermId] : [q.otherTermId, q.termId];
      applyLink(state.links, pairKey(a, b), a, b, q.linked, e);
      return;
    }
    case 'v1.OrgKeyTermLinkNoted': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermLinkNoted'];
      const [a, b] = q.termId < q.otherTermId ? [q.termId, q.otherTermId] : [q.otherTermId, q.termId];
      applyNote(state.notes, q.noteId, { a, b, text: q.text }, e);
      return;
    }
    case 'v1.OrgKeyTermRecordingSet': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermRecordingSet'];
      const t = (state.terms[q.termId] ??= { language: { value: '', ...NONE }, term: { value: '', ...NONE }, gloss: { value: '', ...NONE } });
      if (replaces(t.recording, e)) t.recording = { value: { blobHash: q.blobHash, format: q.format, durationMs: q.durationMs }, hlc: e.hlc, eventId: e.id };
      return;
    }
    case 'v1.OrgKeyTermLanguageNamed': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermLanguageNamed'];
      const names = (state.names ??= {});
      if (replaces(names[q.language], e)) names[q.language] = { value: q.name, hlc: e.hlc, eventId: e.id };
      return;
    }
    case 'v1.OrgKeyTermRowJoined': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermRowJoined'];
      applyRowMember((state.rows ??= {}), q.rowId, q.termId, q.joined, e);
      return;
    }
    case 'v1.OrgKeyTermRowNoted': {
      const q = p as SharedKeyTermOrgEvents['v1.OrgKeyTermRowNoted'];
      applyRowNote((state.rowNotes ??= {}), q.noteId, { rowId: q.rowId, text: q.text }, e);
      return;
    }
  }
}

/** Fold one language-stream link to a shared word, or a note on one. */
export function applyLanguageSharedLinkEvent(state: LanguageSharedLinks, e: EventEnvelope): void {
  if (e.type === 'v1.KeyTermRowJoined') {
    const q = e.payload as SharedKeyTermWorkEvents['v1.KeyTermRowJoined'];
    applyRowMember((state.rows ??= {}), q.rowId, q.termId, q.joined, e);
    return;
  }
  if (e.type === 'v1.KeyTermRowNoted') {
    const q = e.payload as SharedKeyTermWorkEvents['v1.KeyTermRowNoted'];
    applyRowNote((state.rowNotes ??= {}), q.noteId, { rowId: q.rowId, text: q.text, ...(q.blobHash ? { blobHash: q.blobHash } : {}) }, e);
    return;
  }
  if (e.type === 'v1.KeyTermSharedLinked') {
    const q = e.payload as SharedKeyTermWorkEvents['v1.KeyTermSharedLinked'];
    applyLink(state.links, sharedLinkKey(q.termId, q.sharedTermId), q.termId, q.sharedTermId, q.linked, e);
    return;
  }
  const q = e.payload as SharedKeyTermWorkEvents['v1.KeyTermLinkNoted'];
  applyNote(state.notes, q.noteId, { a: q.termId, b: q.sharedTermId, text: q.text, ...(q.blobHash ? { blobHash: q.blobHash } : {}) }, e);
}

// ---- derivations ----------------------------------------------------------------

export interface SharedKeyTerm {
  termId: string;
  /** Its language's code ("eng"). */
  language: string;
  /** The word as typed; empty when it is only said (`recording`). */
  term: string;
  /** What it means, as the organization wrote it. */
  gloss: string;
  archived: boolean;
  /** The word said aloud, when someone recorded it. */
  recording?: SharedKeyTermRecording;
}

/** A word's recording as the derivations give it: absent when none, or when it was taken off. */
function recordingOf(t: SharedKeyTermDef): { recording?: SharedKeyTermRecording } {
  const r = t.recording?.value;
  return r && r.blobHash !== '' ? { recording: { ...r } } : {};
}

/**
 * The shared words' recordings a phone should still send: each a word has
 * now that the server has not said it keeps (`files`, `OrgState.files`) and
 * whose file is on the phone (`here`). One made on another phone is that
 * phone's to send (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
 */
export function sharedRecordingsToSend(state: OrgSharedKeyTerms | undefined, files: Record<string, Register<boolean>> | undefined, here: (hash: string) => boolean): { hash: string; format: SharedRecordingFormat }[] {
  const out = new Map<string, SharedRecordingFormat>();
  for (const r of sharedRecordings(state)) if (files?.[r.blobHash]?.value !== true && here(r.blobHash)) out.set(r.blobHash, r.format);
  return [...out].map(([hash, format]) => ({ hash, format }));
}

/** Every recording the shared words have now: the files the organization keeps for them (`<org>/_org/<hash>.<ext>`). */
export function sharedRecordings(state: OrgSharedKeyTerms | undefined): (SharedKeyTermRecording & { termId: string })[] {
  return Object.entries(state?.terms ?? {}).flatMap(([termId, t]) => {
    const r = t.recording;
    return r && r.value.blobHash !== '' ? [{ ...r.value, termId }] : [];
  });
}

/** One link of a word: the word at its other end, and who made it when. */
export interface KeyTermLinkView {
  termId: string;
  actorId: string;
  hlc: Hlc;
}

/** A suggested link: a word two links away, and the words between. */
export interface KeyTermLinkSuggestion {
  termId: string;
  /** The shared words that lead to it, in id order. */
  via: string[];
}

const byClock = <T extends { hlc: Hlc; eventId?: string }>(a: T, b: T) =>
  a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : (a.eventId ?? '') < (b.eventId ?? '') ? -1 : 1;

/**
 * A word is defined when it has a language and is typed or said: a word in a
 * language with no writing has only its recording (an empty `term`). An older
 * app does not show such a word.
 */
const shown = (t: SharedKeyTermDef) => t.language.value !== '' && (t.term.value !== '' || recordingOf(t).recording !== undefined);

/** Every shared word that has been defined, put away or not, in language then word order. */
export function sharedKeyTerms(state: OrgSharedKeyTerms | undefined): SharedKeyTerm[] {
  return Object.entries(state?.terms ?? {})
    .filter(([, t]) => shown(t))
    .map(([termId, t]) => ({ termId, language: t.language.value, term: t.term.value, gloss: t.gloss.value, archived: t.archived?.value === true, ...recordingOf(t) }))
    .sort((a, b) => (a.language < b.language ? -1 : a.language > b.language ? 1 : a.term < b.term ? -1 : a.term > b.term ? 1 : a.termId < b.termId ? -1 : 1));
}

/** The name the organization gave a shared words' language, or null when it gave none (then the app names the code). */
export function sharedLanguageName(state: OrgSharedKeyTerms | undefined, code: string): string | null {
  return state?.names?.[code]?.value || null;
}

/** One shared word, or null when nobody defined it. */
export function sharedKeyTerm(state: OrgSharedKeyTerms | undefined, termId: string): SharedKeyTerm | null {
  const t = state?.terms[termId];
  if (!t || !shown(t)) return null;
  return { termId, language: t.language.value, term: t.term.value, gloss: t.gloss.value, archived: t.archived?.value === true, ...recordingOf(t) };
}

/** The shared words a shared word is linked to, oldest link first. */
export function sharedLinksOf(state: OrgSharedKeyTerms | undefined, termId: string): KeyTermLinkView[] {
  return Object.values(state?.links ?? {})
    .filter((l) => l.value && (l.a === termId || l.b === termId))
    .sort(byClock)
    .map((l) => ({ termId: l.a === termId ? l.b : l.a, actorId: l.actorId, hlc: l.hlc }));
}

/** The shared words a language's word is linked to, oldest link first. */
export function languageLinksOf(state: LanguageSharedLinks | undefined, termId: string): KeyTermLinkView[] {
  return Object.values(state?.links ?? {})
    .filter((l) => l.value && l.a === termId)
    .sort(byClock)
    .map((l) => ({ termId: l.b, actorId: l.actorId, hlc: l.hlc }));
}

/** The language's words linked to a shared word, oldest link first. */
export function languageWordsLinkedTo(state: LanguageSharedLinks | undefined, sharedTermId: string): KeyTermLinkView[] {
  return Object.values(state?.links ?? {})
    .filter((l) => l.value && l.b === sharedTermId)
    .sort(byClock)
    .map((l) => ({ termId: l.a, actorId: l.actorId, hlc: l.hlc }));
}

/**
 * Shared words one more link away from `from` (the shared words a word is
 * linked to), which the word is not linked to: each a suggestion a person
 * may accept. `except` are the word itself and its own links; `skip` says
 * which shared words cannot be suggested (a word put away, or one in the
 * word's own language).
 */
export function suggestedSharedLinks(state: OrgSharedKeyTerms | undefined, from: readonly string[], except: readonly string[], skip: (termId: string) => boolean = () => false): KeyTermLinkSuggestion[] {
  const out = new Map<string, Set<string>>();
  for (const via of from) {
    for (const l of sharedLinksOf(state, via)) {
      if (except.includes(l.termId) || from.includes(l.termId) || skip(l.termId)) continue;
      const set = out.get(l.termId) ?? new Set<string>();
      set.add(via);
      out.set(l.termId, set);
    }
  }
  return [...out.entries()].map(([termId, via]) => ({ termId, via: [...via].sort() })).sort((a, b) => (a.termId < b.termId ? -1 : 1));
}

/** The notes on the link between `a` and `b` (in either order), oldest first. */
export function linkNotesOf(notes: Record<string, KeyTermLinkNote> | undefined, a: string, b: string): (KeyTermLinkNote & { noteId: string })[] {
  return Object.entries(notes ?? {})
    .filter(([, n]) => (n.a === a && n.b === b) || (n.a === b && n.b === a))
    .map(([noteId, n]) => ({ ...n, noteId }))
    .sort(byClock);
}

// ---- rows ------------------------------------------------------------------------
// (docs/decisions/2026-12-07-key-words-in-rows.md)

/** A row: the words in it now, the earliest to join first. */
export interface KeyTermRow {
  rowId: string;
  termIds: string[];
}

interface Member { rowId: string; termId: string; value: boolean; hlc: Hlc; eventId: string }

const later = (a: { hlc: Hlc; eventId: string }, b: { hlc: Hlc; eventId: string }) => a.hlc > b.hlc || (a.hlc === b.hlc && a.eventId > b.eventId);

function addMembers(into: Map<string, Member>, links: Record<string, KeyTermLinkState> | undefined, rows: Record<string, RowMemberState> | undefined): void {
  const put = (m: Member) => {
    const key = rowMemberKey(m.rowId, m.termId);
    const was = into.get(key);
    if (!was || later(m, was)) into.set(key, m);
  };
  // A pair linked before rows is a row of its two words.
  for (const l of Object.values(links ?? {})) {
    const rowId = pairRowId(l.a, l.b);
    put({ rowId, termId: l.a, value: l.value, hlc: l.hlc, eventId: l.eventId });
    put({ rowId, termId: l.b, value: l.value, hlc: l.hlc, eventId: l.eventId });
  }
  for (const r of Object.values(rows ?? {})) put({ rowId: r.rowId, termId: r.termId, value: r.value, hlc: r.hlc, eventId: r.eventId });
}

/**
 * Every row with a word in it: the organization's, and, with a language
 * open, as that language sees them (its own words in them, and the shared
 * words it put in or took out). For one word in one row, the later clock of
 * the two streams wins. Rows in the order their first word joined.
 */
export function keyTermRows(org: OrgSharedKeyTerms | undefined, language?: LanguageSharedLinks | null): KeyTermRow[] {
  const members = new Map<string, Member>();
  addMembers(members, org?.links, org?.rows);
  if (language) addMembers(members, language.links, language.rows);
  const by = new Map<string, Member[]>();
  for (const m of members.values()) {
    if (!m.value) continue;
    const list = by.get(m.rowId) ?? [];
    list.push(m);
    by.set(m.rowId, list);
  }
  return [...by.entries()]
    .map(([rowId, list]) => ({ rowId, list: list.sort((a, b) => (later(a, b) ? 1 : later(b, a) ? -1 : a.termId < b.termId ? -1 : 1)) }))
    .sort((a, b) => (later(a.list[0]!, b.list[0]!) ? 1 : later(b.list[0]!, a.list[0]!) ? -1 : a.rowId < b.rowId ? -1 : 1))
    .map(({ rowId, list }) => ({ rowId, termIds: list.map((m) => m.termId) }));
}

/** Is this word in this row, as the organization alone sees it? Then only the organization can take it out for every language. */
export function inOrgRow(org: OrgSharedKeyTerms | undefined, rowId: string, termId: string): boolean {
  const members = new Map<string, Member>();
  addMembers(members, org?.links, org?.rows);
  return members.get(rowMemberKey(rowId, termId))?.value === true;
}

/** A note on a row as the screens show it. */
export interface RowNoteView {
  noteId: string;
  text: string;
  blobHash?: string;
  actorId: string;
  hlc: Hlc;
  eventId: string;
  /** The organization's note, else the open language's. */
  org: boolean;
}

/** The notes on a row, oldest first: the organization's, and the open language's; a note on a pair linked before rows is a note on its row. */
export function rowNotesOf(org: OrgSharedKeyTerms | undefined, language: LanguageSharedLinks | null | undefined, rowId: string): RowNoteView[] {
  const out: RowNoteView[] = [];
  const from = (notes: Record<string, KeyTermRowNote> | undefined, pairs: Record<string, KeyTermLinkNote> | undefined, isOrg: boolean) => {
    for (const [noteId, n] of Object.entries(notes ?? {})) if (n.rowId === rowId) out.push({ noteId, text: n.text, ...(n.blobHash ? { blobHash: n.blobHash } : {}), actorId: n.actorId, hlc: n.hlc, eventId: n.eventId, org: isOrg });
    for (const [noteId, n] of Object.entries(pairs ?? {})) if (pairRowId(n.a, n.b) === rowId) out.push({ noteId, text: n.text, ...(n.blobHash ? { blobHash: n.blobHash } : {}), actorId: n.actorId, hlc: n.hlc, eventId: n.eventId, org: isOrg });
  };
  from(org?.rowNotes, org?.notes, true);
  if (language) from(language.rowNotes, language.notes, false);
  return out.sort(byClock);
}
