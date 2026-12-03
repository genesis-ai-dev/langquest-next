// What a reviewer's note at a moment can be on (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): the
// part that played, or one of its verses, or another thing the check shows: a key word tied to the version,
// a step of the team's study, one of the check's helps, or the whole passage. The player's Note opens the
// sheet on the part that played; a tap on another choice moves the note there. Pure.
import { notePart, type NoteAnchor, type PartLabel } from '@langquest-next/core';
import { t } from '../i18n';
import { verseName } from '../recording/verseModel';
import { summaryLine } from './capture';

export type NoteOnKind = 'part' | 'term' | 'study' | 'help' | 'passage';

/** One thing a note can be on, with the words its chip shows. */
export interface NoteOnChoice { key: string; kind: NoteOnKind; label: string; anchor: NoteAnchor }

/** The part that played, with its verses, then everything else the note can be on, in the order the chips show. */
export interface NoteOnChoices {
  part: NoteOnChoice & { verses: { key: string; label: string }[] };
  others: NoteOnChoice[];
}

/** What is picked: a choice's key, and for the part one of its verses or none. */
export interface NoteOnPick { key: string; verse: string | null }

export function noteOnChoices(input: {
  /** The moment the player's Note was tapped at, as the part it fell in. */
  moment: { takeId: string; part: string; at: string; partN: number };
  /** The verses that part holds, in order ("15:20"), each with the name its chip shows ("20"). */
  verses: readonly { key: string; label: string }[];
  /** Key words tied to the version being checked. */
  terms: readonly { termId: string; term: string }[];
  /** Steps of the team's study the team answered or noted. */
  study: readonly { guideId: string; stepId: string; title: string }[];
  /** The check's helps. */
  helps: readonly { help: string; name: string }[];
}): NoteOnChoices {
  const { moment } = input;
  const part: NoteOnChoices['part'] = {
    key: 'part', kind: 'part', label: summaryLine([t('recording.parts.part', { n: String(moment.partN) }), moment.at]),
    anchor: { kind: 'version', takeId: moment.takeId, part: moment.part, at: moment.at }, verses: [...input.verses]
  };
  const others: NoteOnChoice[] = [
    ...input.terms.map((x): NoteOnChoice => ({ key: `term:${x.termId}`, kind: 'term', label: x.term, anchor: { kind: 'term', termId: x.termId } })),
    ...input.study.map((x): NoteOnChoice => ({
      key: `study:${x.guideId}:${x.stepId}`, kind: 'study', label: x.title,
      anchor: { kind: 'study', guideId: x.guideId, stepId: x.stepId }
    })),
    ...input.helps.map((x): NoteOnChoice => ({ key: `help:${x.help}`, kind: 'help', label: x.name, anchor: { kind: 'passage', help: x.help } })),
    { key: 'passage', kind: 'passage', label: t('review.capture.anchor.passage'), anchor: { kind: 'passage' } }
  ];
  return { part, others };
}

/** The pick the sheet opens on: the part that played, and its verse when it holds only one. */
export function firstPick(c: NoteOnChoices): NoteOnPick {
  return { key: 'part', verse: c.part.verses.length === 1 ? c.part.verses[0]!.key : null };
}

/** The anchor of what is picked: a verse narrows the part; a pick that is no longer offered falls back to the part. */
export function pickedAnchor(c: NoteOnChoices, pick: NoteOnPick): NoteAnchor {
  if (pick.key === 'part') {
    const verse = pick.verse && c.part.verses.some((v) => v.key === pick.verse) ? pick.verse : null;
    return verse ? { ...c.part.anchor, verse } as NoteAnchor : c.part.anchor;
  }
  return c.others.find((o) => o.key === pick.key)?.anchor ?? c.part.anchor;
}

/** The words that say where the note goes: "Part 3 · 0:13 · Verse 20", "Key word · compassion". */
export function pickedLabel(c: NoteOnChoices, pick: NoteOnPick): string {
  if (pick.key === 'part') {
    const verse = c.part.verses.find((v) => v.key === pick.verse);
    return summaryLine([c.part.label, verse && t('review.capture.anchor.verse', { verse: verse.label })]);
  }
  const o = c.others.find((x) => x.key === pick.key);
  if (!o) return c.part.label;
  if (o.kind === 'term') return t('review.capture.anchor.term', { term: o.label });
  if (o.kind === 'help') return t('review.capture.anchor.help', { help: o.label });
  if (o.kind === 'study') return t('review.capture.anchor.studyStep', { step: o.label });
  return o.label;
}

/** A tap on a chip: a verse picks the part and that verse, a second tap on the verse leaves the whole part. */
export function tapChoice(pick: NoteOnPick, key: string, verse?: string): NoteOnPick {
  if (verse !== undefined) return { key: 'part', verse: pick.key === 'part' && pick.verse === verse ? null : verse };
  return { key, verse: null };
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
export type NoteOpen = { kind: 'part'; takeId: string; part: string } | { kind: 'term'; termId: string } | { kind: 'study'; guideId: string; stepId: string };

export function noteOpen(anchor: NoteAnchor): NoteOpen | null {
  if (anchor.replyTo) return null;
  const part = notePart(anchor);
  if (part) return { kind: 'part', takeId: part.takeId, part: part.part };
  if (anchor.kind === 'term') return { kind: 'term', termId: anchor.termId };
  if (anchor.kind === 'study') return { kind: 'study', guideId: anchor.guideId, stepId: anchor.stepId };
  return null;
}
