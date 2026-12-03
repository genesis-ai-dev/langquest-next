// Notes sent with a review from outside the app, through the API or a review
// link, each on what it is about (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md):
// a moment or a part of the version heard, with one of its verses or not, a key
// word, a step of the study, or the whole passage. Each becomes the note the app
// writes (v1.NoteAdded), part of the review (`reviewId`, decisions.md 149) and in
// the review's batch, so the translator reads it in "Notes from <check>" as a note
// made in the app; and each note of a review is read back the same way.
import {
  clockMs, derivePartVerses, encodeHlc, libraryUnitRange, noteHelp, notePart, noteReview, partAt, partMarksFor, recordedCard, replyOf,
  type AnyEvent, type LanguageState, type NoteAnchor, type PassageNote, type PassageState, type Version
} from '@langquest-next/core';
import { parseVoiceNote, type VoiceNote } from './voice';

/** What a note is on, as a caller says it. */
export type NoteOnInput =
  /** A moment (`atMs`, from the start of the version, as a voice note's) or a part (`part`, from 1), with one of its verses ("15:20") or not. */
  | { kind: 'part'; part?: number; atMs?: number; verse?: string }
  | { kind: 'keyWord'; termId: string }
  | { kind: 'studyStep'; guideId: string; stepId: string }
  | { kind: 'passage' };

export interface NoteInput { on: NoteOnInput; text?: string; voiceNote?: VoiceNote }

/** Notes one review may carry, as many as a careful reviewer writes. */
export const MAX_NOTES = 20;
const VERSE = /^\d{1,3}:\d{1,3}$/;

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const whole = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;

function parseOn(v: unknown): NoteOnInput | null {
  const o = (v ?? {}) as Record<string, unknown>;
  switch (o['kind']) {
    case 'part': {
      const part = o['part'], atMs = o['atMs'], verse = o['verse'];
      if (part === undefined && atMs === undefined) return null;
      if ((part !== undefined && !whole(part, 1)) || (atMs !== undefined && !whole(atMs, 0)) || (part !== undefined && atMs !== undefined)) return null;
      if (verse !== undefined && !(typeof verse === 'string' && VERSE.test(verse))) return null;
      return { kind: 'part', ...(part !== undefined ? { part } : {}), ...(atMs !== undefined ? { atMs } : {}), ...(verse !== undefined ? { verse } : {}) };
    }
    case 'keyWord': return str(o['termId'], 200) ? { kind: 'keyWord', termId: o['termId'] } : null;
    case 'studyStep': return str(o['guideId'], 200) && str(o['stepId'], 200) ? { kind: 'studyStep', guideId: o['guideId'], stepId: o['stepId'] } : null;
    case 'passage': return { kind: 'passage' };
    default: return null;
  }
}

/** A review's `notes`: undefined when none; the reason in words when one is malformed. */
export function parseNotes(v: unknown): NoteInput[] | string | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > MAX_NOTES) return `notes is a list of at most ${MAX_NOTES}.`;
  const out: NoteInput[] = [];
  for (const [i, raw] of v.entries()) {
    const n = (raw ?? {}) as Record<string, unknown>;
    const on = parseOn(n['on']);
    if (!on) return `notes[${i}].on must be {kind: "part", part or atMs, verse?}, {kind: "keyWord", termId}, {kind: "studyStep", guideId, stepId} or {kind: "passage"}.`;
    if (n['text'] !== undefined && !str(n['text'], 4000)) return `notes[${i}].text must be non-empty text of at most 4000 characters.`;
    const voiceNote = n['voiceNote'] === undefined ? undefined : parseVoiceNote(n['voiceNote']);
    if (voiceNote === null || voiceNote?.atMs !== undefined) return `notes[${i}].voiceNote must be what PUT …/voice-notes returned, without atMs (the note's on says where).`;
    if (n['text'] === undefined && !voiceNote) return `notes[${i}] needs text or a voiceNote.`;
    out.push({ on, ...(n['text'] !== undefined ? { text: (n['text'] as string).trim() } : {}), ...(voiceNote ? { voiceNote } : {}) });
  }
  return out;
}

/** The anchor a note goes on in the version heard, or what is wrong with it. */
export function noteAnchorOf(state: LanguageState, version: Pick<Version, 'takeId' | 'cardHashes'>, on: NoteOnInput): NoteAnchor | string {
  switch (on.kind) {
    case 'part': {
      const lengths = version.cardHashes.map((h) => recordedCard(state, h)?.durationMs ?? 0);
      const at = on.atMs !== undefined ? partAt(lengths, on.atMs) : null;
      const index = at ? at.index : on.part! - 1;
      const part = version.cardHashes[index];
      if (!part) return `That version has ${version.cardHashes.length} parts.`;
      return { kind: 'version', takeId: version.takeId, part, ...(at ? { at: clockMs(at.atMs) } : {}), ...(on.verse ? { verse: on.verse } : {}) };
    }
    case 'keyWord': return state.keyTerms[on.termId] ? { kind: 'term', termId: on.termId } : 'That termId is not a key word of this language.';
    case 'studyStep': return { kind: 'study', guideId: on.guideId, stepId: on.stepId };
    case 'passage': return { kind: 'passage' };
  }
}

/**
 * The verses each part of a version holds ("15:20"), for the review page's chips under a voice clip. Only when the
 * passage's id says its verses within one chapter (`<item>/LUK.15.11-32`): those read the same under any verse
 * numbering, as the app counts them (recording/verseModel.ts). Otherwise, and for a part with no verses, none.
 */
export function partVersesOf(state: LanguageState, unitId: string, cardHashes: readonly string[]): string[][] {
  const r = libraryUnitRange(unitId);
  if (!r || r.start.chapter !== r.end.chapter || r.end.verse >= 999 || r.end.verse < r.start.verse) return cardHashes.map(() => []);
  const keys: string[] = [];
  for (let v = r.start.verse; v <= r.end.verse; v++) keys.push(`${r.start.chapter}:${v}`);
  return derivePartVerses(partMarksFor(state, unitId, cardHashes, keys), keys.length).labels
    .map((l) => (l && l.s >= 0 && l.e < keys.length && l.s <= l.e ? keys.slice(l.s, l.e + 1) : []));
}

/** The voice notes a review and its notes carry, for the check that each is new. */
export function voiceNotesOf(voiceNotes: VoiceNote[] | undefined, notes: NoteInput[] | undefined): VoiceNote[] {
  return [...(voiceNotes ?? []), ...(notes ?? []).flatMap((n) => (n.voiceNote ? [n.voiceNote] : []))];
}

/**
 * The events of a review's notes, after the review's own: each note, its id
 * from the review's, so a retry of the review records them once; and a WAV
 * voice note's format, since phones play a note's file as m4a unless told.
 * Each event has its own place in the batch's time.
 */
export function noteEvents(o: {
  state: LanguageState; version: Pick<Version, 'takeId' | 'cardHashes'>; notes: NoteInput[]; unitId: string; kindId: string; reviewId: string;
  orgId: string; languageId: string; actorId: string; deviceId: string; now: number;
}): AnyEvent[] | string {
  const out: AnyEvent[] = [];
  let counter = 1;
  const event = (type: AnyEvent['type'], id: string, payload: unknown) =>
    ({ id, type, orgId: o.orgId, streamId: o.languageId, actorId: o.actorId, deviceId: o.deviceId, hlc: encodeHlc(o.now, counter++, o.deviceId), payload }) as AnyEvent;
  for (const [i, n] of o.notes.entries()) {
    const anchor = noteAnchorOf(o.state, o.version, n.on);
    if (typeof anchor === 'string') return `notes[${i}]: ${anchor}`;
    const noteId = `api-${o.reviewId}-note-${i + 1}`;
    if (n.voiceNote?.format === 'wav') out.push(event('v1.AudioFormatSet', `${noteId}-format`, { hash: n.voiceNote.hash, format: 'wav' }));
    out.push(event('v1.NoteAdded', noteId, {
      noteId, unitId: o.unitId, anchor, ...(n.text ? { text: n.text } : {}), ...(n.voiceNote ? { blobHash: n.voiceNote.hash } : {}),
      ...(anchor.kind === 'study' ? {} : { onTakeId: o.version.takeId }), kindId: o.kindId, reviewId: o.reviewId
    }));
  }
  return out;
}

/** What a note is on, as GET …/passages answers it. */
export type NoteOnOut =
  | { kind: 'part'; takeId: string; part: number | null; at?: string; verse?: string }
  | { kind: 'version'; takeId: string }
  | { kind: 'keyWord'; termId: string; term: string | null }
  | { kind: 'studyStep'; guideId: string; stepId: string }
  | { kind: 'help'; help: string }
  | { kind: 'bibleVerse'; verse: string; translation?: string }
  | { kind: 'passage' };

export interface NoteOut {
  noteId: string;
  on: NoteOnOut;
  /** The note it answers, when it is a reply. */
  replyTo?: string;
  text?: string;
  /** The note said aloud: the file's hash and format, for the caller to link like the review's other voice notes. */
  voiceNote?: { hash: string; format: string };
}

export function noteOnOut(state: LanguageState, p: Pick<PassageState, 'versions'>, anchor: NoteAnchor): NoteOnOut {
  const part = notePart(anchor);
  if (part) {
    const at = p.versions.find((v) => v.takeId === part.takeId)?.cardHashes.indexOf(part.part) ?? -1;
    return { kind: 'part', takeId: part.takeId, part: at >= 0 ? at + 1 : null, ...(part.at ? { at: part.at } : {}), ...(part.verse ? { verse: part.verse } : {}) };
  }
  const help = noteHelp(anchor);
  if (help) return { kind: 'help', help };
  switch (anchor.kind) {
    case 'version': return { kind: 'version', takeId: anchor.takeId };
    case 'term': return { kind: 'keyWord', termId: anchor.termId, term: state.keyTerms[anchor.termId]?.term ?? null };
    case 'study': return { kind: 'studyStep', guideId: anchor.guideId, stepId: anchor.stepId };
    case 'verse': return { kind: 'bibleVerse', verse: anchor.verse, ...(anchor.translation ? { translation: anchor.translation } : {}) };
    case 'passage': return { kind: 'passage' };
  }
}

/** A review's notes, replies among them, oldest first, as GET …/passages answers them; taken-back notes are not among them. */
export function reviewNotesOut(state: LanguageState, p: PassageState, reviewId: string): NoteOut[] {
  return p.notes.filter((n) => noteReview(n) === reviewId).map((n: PassageNote) => {
    const reply = replyOf(n.anchor);
    return {
      noteId: n.id, on: noteOnOut(state, p, n.anchor), ...(reply ? { replyTo: reply } : {}),
      ...(n.text ? { text: n.text } : {}), ...(n.blobHash ? { voiceNote: { hash: n.blobHash, format: state.audioFormats[n.blobHash]?.value ?? 'm4a' } } : {})
    };
  });
}
