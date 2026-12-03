import type { EventEnvelope } from './events';
import type { Hlc } from './hlc';
import type { LanguageState } from './state';

/**
 * Key word changes, and the versions they leave behind
 * (docs/decisions/2026-12-02-key-word-change-flags.md).
 *
 * A key word's words only add (materials.ts): a team may say a term two
 * ways in two places ("Add a different way of saying it"). So a new word is
 * not by itself a change. When a person adds a word they say whether it is
 * said instead of an older word. From then on a version published before
 * that, of a passage the key word is in, has a key mark: someone compares
 * the two words with the version, and records again or keeps it.
 *
 * Merges: a replacement is a register per (key word, new word, older word),
 * on or off, so it can be taken back; the later clock wins. A keep is a
 * version's answer to one new word, grow-only by (version, key word, word);
 * the earliest stands. Both live with the whole language, not with a
 * passage: lists of passages read them without the passages' records
 * (decisions.md 143), and they stay few.
 *
 * The API saves a change with the passages whose versions marked the key
 * word; it does not have the team's Bible.
 */

export interface KeyTermChangeEvents {
  /**
   * The word `wordId` of a key word is said instead of the word
   * `replacedWordId` from now on, or no longer is. `unitIds`: the passages
   * whose versions it marks (at most MAX_MARKED_PASSAGES; empty when taken
   * back). Register per (word, replaced word).
   */
  'v1.KeyTermWordReplaced': { termId: string; wordId: string; replacedWordId: string; replaced: boolean; unitIds: string[] };
  /** A version keeps a key word as it says it, though the team said the word `wordId` instead after it was published. Grow-only. */
  'v1.KeyTermUseKept': { takeId: string; termId: string; wordId: string };
}

/** A word said instead of another, on or off, and who last said so. */
export interface KeyTermReplacement {
  termId: string;
  wordId: string;
  replacedWordId: string;
  value: boolean;
  /** The passages whose versions it marks. */
  unitIds: string[];
  actorId: string;
  hlc: Hlc;
  eventId: string;
}

/** A version kept as it is, after the team said `wordId` instead. */
export interface KeyTermKeep {
  takeId: string;
  termId: string;
  wordId: string;
  actorId: string;
  hlc: Hlc;
  eventId: string;
}

/** `LanguageState.keyTermChanges`: absent until the first. */
export interface KeyTermChanges {
  /** replacementKey -> the replacement. */
  replacements: Record<string, KeyTermReplacement>;
  /** keepKey -> the earliest keep. */
  kept: Record<string, KeyTermKeep>;
}

export function emptyKeyTermChanges(): KeyTermChanges {
  return { replacements: {}, kept: {} };
}

/** The most passages one change names: a key word in more is rare, and an event stays under 64 KB. */
export const MAX_MARKED_PASSAGES = 1000;

export const replacementKey = (termId: string, wordId: string, replacedWordId: string): string => `${termId}\n${wordId}\n${replacedWordId}`;
export const keepKey = (takeId: string, termId: string, wordId: string): string => `${takeId}\n${termId}\n${wordId}`;

const later = (current: { hlc: Hlc; eventId: string } | undefined, e: EventEnvelope) =>
  !current || current.hlc < e.hlc || (current.hlc === e.hlc && current.eventId < e.id);
const sooner = (current: { hlc: Hlc; eventId: string } | undefined, e: EventEnvelope) =>
  !current || e.hlc < current.hlc || (e.hlc === current.hlc && e.id < current.eventId);

/** Fold one key word change. Order-independent; the caller guards ids. */
export function applyKeyTermChangeEvent(state: KeyTermChanges, e: EventEnvelope): void {
  if (e.type === 'v1.KeyTermWordReplaced') {
    const p = e.payload as KeyTermChangeEvents['v1.KeyTermWordReplaced'];
    const key = replacementKey(p.termId, p.wordId, p.replacedWordId);
    if (later(state.replacements[key], e)) {
      state.replacements[key] = {
        termId: p.termId, wordId: p.wordId, replacedWordId: p.replacedWordId, value: p.replaced, unitIds: p.unitIds ?? [], actorId: e.actorId, hlc: e.hlc, eventId: e.id
      };
    }
    return;
  }
  if (e.type === 'v1.KeyTermUseKept') {
    const p = e.payload as KeyTermChangeEvents['v1.KeyTermUseKept'];
    const key = keepKey(p.takeId, p.termId, p.wordId);
    if (sooner(state.kept[key], e)) state.kept[key] = { takeId: p.takeId, termId: p.termId, wordId: p.wordId, actorId: e.actorId, hlc: e.hlc, eventId: e.id };
  }
}

// ---- derivations ---------------------------------------------------------

/**
 * The command a word was made by: a written word's rendering, the change
 * made with it and a version's mark (`KeyTermLinked.adjustmentId`) share it
 * (`rendering:<id>`, `adjustment:<id>`).
 */
export const wordCommand = (wordId: string): string => wordId.slice(wordId.indexOf(':') + 1);

/** A key word's words said instead of older ones, newest first. */
export function replacementsOf(state: Pick<LanguageState, 'keyTermChanges'>, termId: string): KeyTermReplacement[] {
  return Object.values(state.keyTermChanges?.replacements ?? {})
    .filter((r) => r.termId === termId && r.value)
    .sort((a, b) => (a.hlc === b.hlc ? (a.eventId < b.eventId ? 1 : -1) : a.hlc < b.hlc ? 1 : -1));
}

/** The key words with at least one word said instead of another. */
export function changedKeyTerms(state: Pick<LanguageState, 'keyTermChanges'>): string[] {
  const out = new Set<string>();
  for (const r of Object.values(state.keyTermChanges?.replacements ?? {})) if (r.value) out.add(r.termId);
  return [...out].sort();
}

/**
 * The words a word stands for: `wordId` and every word said instead of
 * before it, one change after another (c3 instead of c2 instead of c1), as
 * the commands they were made by.
 */
export function wordsBefore(state: Pick<LanguageState, 'keyTermChanges'>, termId: string, wordId: string): Set<string> {
  const out = new Set<string>([wordCommand(wordId)]);
  const reps = replacementsOf(state, termId);
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of reps) {
      if (out.has(wordCommand(r.wordId)) && !out.has(wordCommand(r.replacedWordId))) {
        out.add(wordCommand(r.replacedWordId));
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Whether a version may say the older word: it marked the key word with it,
 * or with a word it stands for, or marked it with no word, or did not mark
 * it. A version that marked another word is left alone.
 */
export function usesWordBefore(
  state: Pick<LanguageState, 'keyTermChanges'>,
  c: { termId: string; replacedWordId: string; mark?: { adjustmentId?: string } | null }
): boolean {
  if (!c.mark?.adjustmentId) return true;
  return wordsBefore(state, c.termId, c.replacedWordId).has(wordCommand(c.mark.adjustmentId));
}

/** A version with a key mark: the team said `wordId` instead of `replacedWordId` after the version was published. */
export interface KeyWordFlag {
  unitId: string;
  termId: string;
  /** The version. */
  takeId: string;
  /** The word said now. */
  wordId: string;
  /** The word said before. */
  replacedWordId: string;
  /** When the team said so. */
  hlc: Hlc;
}

const keptWords = (state: Pick<LanguageState, 'keyTermChanges'>, takeId: string, termId: string) =>
  new Set(Object.values(state.keyTermChanges?.kept ?? {}).filter((k) => k.takeId === takeId && k.termId === termId).map((k) => k.wordId));

/**
 * Whether a passage's newest version needs a look for one key word. It does
 * when a change that names the passage said a word instead of another after
 * the version was published, unless someone kept the version since. The
 * newest such change is the one shown; keeping it answers the older ones.
 */
export function keyWordFlagOf(
  state: Pick<LanguageState, 'keyTermChanges'>,
  c: { unitId: string; termId: string; takeId: string; versionHlc: Hlc }
): KeyWordFlag | null {
  const r = replacementsOf(state, c.termId).find((x) => x.hlc > c.versionHlc && x.unitIds.includes(c.unitId));
  if (!r || keptWords(state, c.takeId, c.termId).has(r.wordId)) return null;
  return { unitId: c.unitId, termId: c.termId, takeId: c.takeId, wordId: r.wordId, replacedWordId: r.replacedWordId, hlc: r.hlc };
}

/**
 * Every key mark of a language, or of the passages `only` names. `latest`
 * gives a passage's newest version (the language's lines keep it for every
 * passage). Sorted by passage, then key word.
 */
export function keyWordFlags(
  state: Pick<LanguageState, 'keyTermChanges'>,
  c: { latest: (unitId: string) => { takeId: string; hlc: Hlc } | undefined; only?: ReadonlySet<string> }
): KeyWordFlag[] {
  const out: KeyWordFlag[] = [];
  for (const termId of changedKeyTerms(state)) {
    const units = new Set<string>();
    for (const r of replacementsOf(state, termId)) for (const u of r.unitIds) if (!c.only || c.only.has(u)) units.add(u);
    for (const unitId of units) {
      const v = c.latest(unitId);
      if (!v) continue;
      const f = keyWordFlagOf(state, { unitId, termId, takeId: v.takeId, versionHlc: v.hlc });
      if (f) out.push(f);
    }
  }
  return out.sort((a, b) => (a.unitId === b.unitId ? (a.termId < b.termId ? -1 : 1) : a.unitId < b.unitId ? -1 : 1));
}

/** The passages with a key mark, each with how many key words. */
export function keyMarkCounts(flags: readonly Pick<KeyWordFlag, 'unitId'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of flags) out.set(f.unitId, (out.get(f.unitId) ?? 0) + 1);
  return out;
}
