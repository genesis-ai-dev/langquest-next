// What a reviewer's note on a part is on (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): the whole
// part, or one of its verses. A hold on a part, or the player's Note on the part playing, opens a sheet about
// that part only, with a chip for the whole part and one for each verse it holds. Everything else a note can
// be on (a key word, a study step, what changed, a help) has its own row and its own sheet. Pure.
import { notePart, type NoteAnchor, type PartLabel } from '@langquest-next/core';
import { t } from '../i18n';
import { formatNumber, formatStoredClock } from '../i18n/format';
import { verseName } from '../recording/verseModel';
import { summaryLine } from './capture';

/** The part a note is on, with the moment the player's Note was tapped at (if any) and the verses it holds. */
export interface PartChoices {
  takeId: string;
  part: string;
  /** Where in the part the player's Note was tapped ("0:13"); none for a hold on the part. */
  at?: string;
  partN: number;
  /** The verses the part holds, in order ("15:20"), each with the name its chip shows ("20"). */
  verses: { key: string; label: string }[];
}

/** The anchor of the pick: the part (at its moment, if any), narrowed to a verse it holds; a verse it does not hold is the whole part. */
export function pickedAnchor(c: PartChoices, verse: string | null): NoteAnchor {
  const on = { kind: 'version' as const, takeId: c.takeId, part: c.part, ...(c.at ? { at: c.at } : {}) };
  return verse && c.verses.some((v) => v.key === verse) ? { ...on, verse } : on;
}

/** The words that say where the note goes: "Part 3", "Part 3 · 0:13 · Verse 20". */
export function pickedLabel(c: PartChoices, verse: string | null): string {
  const v = c.verses.find((x) => x.key === verse);
  return summaryLine([t('recording.parts.part', { n: formatNumber(c.partN) }), c.at && formatStoredClock(c.at), v && t('review.capture.anchor.verse', { verse: v.label })]);
}

/** The pick a part's sheet opens on: the whole part, or its verse when it holds only one. */
export function firstVerse(c: PartChoices): string | null {
  return c.verses.length === 1 ? c.verses[0]!.key : null;
}

/** A tap on a chip: the whole part, or a verse; a second tap on the verse picked goes back to the whole part. */
export function tapVerse(picked: string | null, tapped: string | null): string | null {
  return tapped !== null && picked === tapped ? null : tapped;
}

/** The verses a part holds, each with its chip's name ("20", or "2:3" in a later chapter); none when the part has no verses. */
export function partVerseChoices(keys: readonly string[], label: PartLabel | null | undefined): { key: string; label: string }[] {
  if (!label || label.s < 0 || label.e >= keys.length || label.e < label.s) return [];
  const out: { key: string; label: string }[] = [];
  for (let i = label.s; i <= label.e; i++) out.push({ key: keys[i]!, label: verseName(keys, i) });
  return out;
}

/** A verse key's name in the passage ("20"), or undefined when the passage does not hold it. */
export function verseLabel(keys: readonly string[], key: string): string | undefined {
  const i = keys.indexOf(key);
  return i >= 0 ? verseName(keys, i) : undefined;
}

/** What a sent note's Open goes to: the part to record over, the key word, or the study step; null for the rest. */
type NoteOpen = { kind: 'part'; takeId: string; part: string } | { kind: 'term'; termId: string } | { kind: 'study'; guideId: string; stepId: string };

export function noteOpen(anchor: NoteAnchor): NoteOpen | null {
  if (anchor.replyTo) return null;
  const part = notePart(anchor);
  if (part) return { kind: 'part', takeId: part.takeId, part: part.part };
  if (anchor.kind === 'term') return { kind: 'term', termId: anchor.termId };
  if (anchor.kind === 'study') return { kind: 'study', guideId: anchor.guideId, stepId: anchor.stepId };
  return null;
}
