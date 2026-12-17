// What this person includes in a download on this phone, for a language
// (docs/offline-content-plan.md section 2,
// docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md):
// the choice they made last (`content-choice:<org>/<language>`), which the
// next download's list starts from and their own work follows, and the choice
// kept with each passage they downloaded (`content-kept:<org>/<language>`).
// Kept on the phone, as a phone's own room is its own. The choice itself is
// core's (`contentChoice.ts`); this file only keeps it and tells screens.
import {
  choiceOfUnit, choiceText, forgetUnits, keepUnitsWith, NO_CHOICE, NO_KEPT_CHOICES, readChoice, readKeptChoices, withChoice, type ContentChoice, type KeptChoices
} from '@langquest-next/core';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';

const CHOICE = 'content-choice:';
const KEPT = 'content-kept:';
/** Where the videos switch was kept before the list had a row for each type (study/videoChoice.ts, 2026-12-08). */
const OLD_VIDEOS = 'videos-download:';

/** What is known of one language: null until it has been read from the phone. */
interface Known { choice: ContentChoice; kept: KeptChoices }
const known = new Map<string, Known | null>();
const reading = new Map<string, Promise<Known>>();
/** Languages whose person has made a choice on a list, as far as they are read: a saved choice is on the phone. */
const chosen = new Set<string>();
const listeners = new Set<() => void>();

const keyOf = (orgId: string, languageId: string) => `${orgId}/${languageId}`;
const tell = () => { for (const f of [...listeners]) f(); };

function parse(text: string | null): unknown {
  if (!text) return null;
  try { return JSON.parse(text) as unknown; } catch { return null; }
}

/**
 * A language's choices, read from the phone once. A person who set the
 * videos switch before the list had rows keeps what they set: it becomes the
 * choice's videos switch where the choice has none.
 */
export function readContentChoices(orgId: string, languageId: string): Promise<Known> {
  const k = keyOf(orgId, languageId);
  const have = known.get(k);
  if (have) return Promise.resolve(have);
  let wait = reading.get(k);
  if (!wait) {
    wait = (async (): Promise<Known> => {
      const [choice, kept, videos] = await Promise.all([CHOICE, KEPT, OLD_VIDEOS].map((p) => AsyncStorage.getItem(p + k).catch((e: unknown) => { noteExpected('content choice: read', e); return null; })));
      if (choice) chosen.add(k);
      let read = readChoice(parse(choice ?? null));
      if ((videos === '1' || videos === '0') && read.types?.videos === undefined) read = withChoice(read, 'videos', undefined, videos === '1');
      // Set while it was being read: what the person just chose wins over what was saved.
      const now = known.get(k) ?? { choice: read, kept: readKeptChoices(parse(kept ?? null)) };
      known.set(k, now);
      reading.delete(k);
      tell();
      return now;
    })();
    reading.set(k, wait);
    if (!known.has(k)) known.set(k, null);
  }
  return wait;
}

/** A language's choices as far as they are read: null until they are, and reading them starts. */
export function contentChoices(orgId: string, languageId: string): Known | null {
  const k = keyOf(orgId, languageId);
  const have = known.get(k);
  if (have) return have;
  void readContentChoices(orgId, languageId);
  return null;
}

function save(prefix: string, k: string, value: unknown): void {
  void AsyncStorage.setItem(prefix + k, JSON.stringify(value)).catch((e: unknown) => noteExpected('content choice: write', e));
}

function change(orgId: string, languageId: string, next: (now: Known) => Known): void {
  const k = keyOf(orgId, languageId);
  const now = known.get(k) ?? { choice: NO_CHOICE, kept: NO_KEPT_CHOICES };
  const then = next(now);
  known.set(k, then);
  if (choiceText(then.choice) !== choiceText(now.choice)) save(CHOICE, k, then.choice);
  if (then.kept !== now.kept) save(KEPT, k, then.kept);
  tell();
}

/** The choice the next download starts from, and a person's own work follows. */
export function rememberChoice(orgId: string, languageId: string, choice: ContentChoice): void {
  const k = keyOf(orgId, languageId);
  // The first choice is saved even when it is every type's start, so the phone knows one was made (`hasChosen`).
  if (!chosen.has(k)) save(CHOICE, k, readChoice(choice));
  chosen.add(k);
  change(orgId, languageId, (now) => ({ ...now, choice: readChoice(choice) }));
}

/**
 * Has this person made a choice on a download's list for the language, as far as the phone's choices are read? Until
 * they have, a join offline brings no Bible audio (docs/offline-content-plan.md section 7): it waits for their list.
 */
export function hasChosen(orgId: string, languageId: string): boolean {
  return chosen.has(keyOf(orgId, languageId));
}

/** These passages are kept with this choice: a download's, or a kept book's changed. */
export function keepChoiceFor(orgId: string, languageId: string, unitIds: readonly string[], choice: ContentChoice): void {
  if (unitIds.length) change(orgId, languageId, (now) => ({ ...now, kept: keepUnitsWith(now.kept, unitIds, choice) }));
}

/** These passages are no longer kept by choice. */
export function forgetChoiceFor(orgId: string, languageId: string, unitIds: readonly string[]): void {
  if (unitIds.length) change(orgId, languageId, (now) => ({ ...now, kept: forgetUnits(now.kept, unitIds) }));
}

/** The choice a kept passage downloads by, as far as the phone's choices are read (the start of every type until then). */
export function unitChoice(orgId: string, languageId: string, unitId: string): ContentChoice {
  const now = contentChoices(orgId, languageId);
  return choiceOfUnit(now?.kept, now?.choice, unitId);
}

export function onContentChoice(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/**
 * Languages whose person removed something from what they keep (an item taken out of a kept book's list, a type turned
 * off for their own passages): the sources' next pass that knows every passage's wants frees the Bible recordings no
 * kept passage wants any more (sources/offline.ts). Stop keeping asks nothing: what it lets go stays until the device
 * needs room (Carl, 2026-12-16). Kept here so that what asks (the download
 * buttons) and what frees (the sources) both read it without importing each other.
 */
const freeAsked = new Set<string>();
export function askToFree(orgId: string, languageId: string): void {
  freeAsked.add(keyOf(orgId, languageId));
  tell();
}
/** Was freeing asked for this language? Answered once: asking again asks again. */
export function takeFreeAsked(orgId: string, languageId: string): boolean {
  return freeAsked.delete(keyOf(orgId, languageId));
}
export function freeIsAsked(orgId: string, languageId: string): boolean {
  return freeAsked.has(keyOf(orgId, languageId));
}

/** For tests: forget what was read. */
export function forgetContentChoices(): void {
  freeAsked.clear();
  chosen.clear();
  known.clear();
  reading.clear();
}
