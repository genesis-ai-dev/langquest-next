// Takes kept passages' notes and dictionaries along
// (docs/offline-content-plan.md section 8): the books of each set of notes,
// questions and pictures the passages are in, each dictionary's index of
// their books and the articles on their verses, the lists of key words, and
// Bible Brain's text where FCBH lets phones keep it. Before this a book of
// notes came only when a passage opened it, so a download left them behind.
// A document read is kept on the phone (library/docStore.ts), so fetching
// them is reading them; Bible Brain's text is kept once read
// (sources/store.ts). Each passage takes what its own choice includes
// (sync/contentChoice.ts). Waits while offline and while the microphone is
// open, as every transfer does.
import { choiceIncludes, choiceOfUnit, contentTypeOffered, unitsByChoice, type LibraryDoc, type SourceDoc } from '@langquest-next/core';
import { noteExpected } from '../diagnostics/report';
import { heldDoc, loadDocs } from '../library/docStore';
import { isRecording } from '../recording/recorderState';
import type { Session } from '../shell/session';
import { bibleBrain, myKey, readMine, textKept } from '../sources/store';
import { chaptersOf, filesetsFor, unitCoordinates, type SourceOption } from '../sources/model';
import { bibleBrainTextKey, offlineOptions, sourceHashes, textAheadOptions } from '../sources/offlineModel';
import { BibleError } from '../sources/bibleBrain';
import { bibleTextArrived, bibleTextComes, bibleTextFailed, bibleTextState } from '../sync/bibleTextCounts';
import { readContentChoices } from '../sync/contentChoice';
import { readAskedItems } from '../study/contentList';
import { referenceUnits } from '../sync/offlineModel';
import type { LanguageHandle } from '../sync/useLanguage';
import type { OrgHandle } from '../sync/useOrg';

/** Documents asked for in one call. */
const DOCS_AT_ONCE = 40;
/** Chapters of Bible Brain text read in one pass; the next pass carries on. */
const CHAPTERS_PER_PASS = 60;

/** One pass. Answers whether more is left for the next (Bible Brain chapters past this pass's share). */
export async function helpsAheadPass(language: LanguageHandle, org: OrgHandle, session: Session): Promise<boolean> {
  // What the pass before left for this one is still coming, until this one ends with nothing left, however it ends: a
  // recording, a lost connection or a failed read may stop it before it comes to the text.
  let more = false;
  try { return more = await onePass(language, org, session); } finally { if (!more) bibleTextComes([]); }
}

async function onePass(language: LanguageHandle, org: OrgHandle, session: Session): Promise<boolean> {
  const state = language.state;
  const languageId = language.languageId;
  if (!state || !languageId || language.online === false || isRecording()) return false;
  const orgId = language.orgId;
  const scope = referenceUnits(language.blobs);
  if (scope.size === 0) return false;
  const choices = await readContentChoices(orgId, languageId);
  const groups = unitsByChoice(scope, (unitId) => choiceOfUnit(choices.kept, choices.choice, unitId));

  // Notes and dictionaries: the documents each group's passages need, of the items its choice includes.
  if (contentTypeOffered(org.state, state, 'helps')) {
    const want = new Set<string>();
    for (const g of groups) {
      if (!choiceIncludes(g.choice, 'helps')) {
        // The type is off for these passages unless an item of it has its own switch on.
        if (!Object.entries(g.choice.items ?? {}).some(([k, on]) => on && k.startsWith('helps/'))) continue;
      }
      const items = await readAskedItems({ org: org.state, media: org.media, state, unitIds: g.unitIds, bibles: [], guides: new Map() }, { orgId, online: true });
      for (const item of items) {
        if (item.kind === 'helps' && choiceIncludes(g.choice, 'helps', item.itemId)) for (const d of item.docs) want.add(d.hash);
      }
    }
    const missing: string[] = [];
    for (const h of want) if (!(await heldDoc(h).catch(() => null))) missing.push(h);
    for (let i = 0; i < missing.length; i += DOCS_AT_ONCE) {
      if (isRecording()) return false;
      try { await loadDocs(orgId, missing.slice(i, i + DOCS_AT_ONCE), { deps: false }); }
      catch (e) { noteExpected('helps ahead: read', e); return false; }
    }
  }

  // Bible Brain's text that FCBH lets phones keep: of LangQuest's editions from Bible Brain the language is offered,
  // and of the Bibles this person chose for themself.
  if (!bibleBrain || !contentTypeOffered(org.state, state, 'bible-text')) return false;
  const mine = await readMine(myKey(session.actorId, orgId, languageId));
  // The language's Bibles could not all be read: the person's picks still come.
  const sources = await loadDocs(orgId, [...sourceHashes(org.state, state, mine)], { deps: false })
    .catch((e: unknown) => { noteExpected('helps ahead: bibles', e); return new Map<string, LibraryDoc>(); });
  const library = offlineOptions(org.state, state, mine, (h) => (sources.get(h) as SourceDoc | undefined) ?? null);
  const picks: SourceOption[] = [];
  for (const m of mine) {
    if (m.kind !== 'biblebrain' || !m.bibleId) continue;
    const bible = await bibleBrain.keptBible(m.bibleId).catch(() => null);
    if (bible) picks.push({ itemId: m.itemId, kind: 'biblebrain', from: 'mine', name: m.name, abbreviation: m.abbreviation, language: m.language, bible });
  }
  // What is still to read, a chapter that several passages share once: worked out before the first is asked for, so
  // that its passages say they are downloading (sync/bibleTextCounts.ts).
  const toRead = new Map<string, { fileset: string; book: string; chapter: number }>();
  for (const option of textAheadOptions(library, picks)) {
    for (const g of groups) {
      if (!choiceIncludes(g.choice, 'bible-text', option.itemId)) continue;
      for (const unitId of g.unitIds) {
        const range = unitCoordinates(unitId);
        const fileset = range ? filesetsFor(option, range.book).text : null;
        if (!range || !fileset) continue;
        for (const chapter of chaptersOf(range)) {
          const key = bibleBrainTextKey(fileset, range.book, chapter);
          // One Bible Brain would not send is not asked again until the language opens anew.
          if (!textKept(fileset, range.book, chapter) && !bibleTextState().failed.has(key)) toRead.set(key, { fileset, book: range.book, chapter });
        }
      }
    }
  }
  bibleTextComes(toRead.keys());
  let read = 0;
  for (const [key, { fileset, book, chapter }] of toRead) {
    if (read >= CHAPTERS_PER_PASS) return true;
    if (isRecording()) return false;
    try {
      await bibleBrain.text(fileset, book, chapter);
      // Read, but this device could not keep it (it is full): the next would fare the same, and be fetched for nothing.
      if (!textKept(fileset, book, chapter)) return false;
      read++;
      bibleTextArrived([key]);
    }
    catch (e) {
      // A chapter Bible Brain says it has not, or will not send now: its passages name it rather than wait for it
      // (sync/bibleTextCounts.ts), as for its audio. A dropped connection is tried again.
      if (e instanceof BibleError && e.kind !== 'offline' && e.kind !== 'failed') bibleTextFailed(key);
      noteExpected('helps ahead: bible text', e);
      return false;
    }
  }
  return false;
}
