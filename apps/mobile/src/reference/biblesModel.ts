// What the Bibles screen and its Add a Bible sheet decide (screens/reference.tsx;
// docs/reference-material.md): which Bibles sit under Recommended, Hidden and
// Not recommended, which of LangQuest's ready sources can still be added, how
// a Bible Brain search result reads, and the languages Bible Brain offers.
// Pure: no React, so it is tested.
import type { LanguageState, LibraryDoc, LibraryItemView, Register } from '@langquest-next/core';
import { t } from '../i18n';
import type { BibleLanguage, BibleSummary } from '../sources/bibleBrain';
import type { SharedItem } from '../library/model';
import { recState, type Level, type RefKind } from './model';
import { namesOf, type OfferedLanguage } from './offeredLanguagesModel';
import { knownLanguageLabel, languageLabel } from '../admin/adminModel';
import { sameLanguage } from './languageCodesModel';

/** A list of short things ("GEN, EXO"), with the language's separator. */
export const list = (items: string[]) => items.join(t('reference.listSeparator'));

/** Where a source comes from, for its line: Bible Brain or the library. */
export const providerName = (kind: 'library' | 'biblebrain') => (kind === 'biblebrain' ? t('reference.provider.bibleBrain') : t('reference.provider.library'));

interface SourceRow { it: { itemId: string; archived: boolean }; doc: LibraryDoc | null; kind: RefKind | null }

/**
 * The Bibles under their three headings at this level: recommended (the
 * organization's or the language's say counts), hidden for this language, and
 * the rest. `loading` is true while any row's document has not arrived.
 */
export function splitBibles<R extends SourceRow>(
  rows: R[], orgRecs: Record<string, Register<boolean>> | undefined, state: LanguageState | null, level: Level
) {
  const sources = rows.filter((r) => r.kind === 'source' && !r.it.archived);
  const withRec = sources.map((r) => ({ r, s: recState(orgRecs, state, level, r.it.itemId) }));
  return {
    loading: rows.some((r) => r.doc === null),
    on: withRec.filter((x) => x.s.effective),
    hidden: withRec.filter((x) => !x.s.effective && x.s.language === 'hidden'),
    off: withRec.filter((x) => !x.s.effective && x.s.language !== 'hidden')
  };
}

/** The Bible Brain edition a document is, as a list of none or one id. */
const bibleBrainIdOf = (d: LibraryDoc | null): string[] => (d?.format === 'source@1' && d.provider.kind === 'biblebrain' ? [d.provider.bibleId] : []);

/** The Bible Brain ids among these rows, sorted and comma-joined: a stable key for asking each one's detail once. */
export function bibleBrainIds(rows: { doc: LibraryDoc | null }[]): string {
  return rows.flatMap((r) => bibleBrainIdOf(r.doc)).sort().join(',');
}

/** The Bible Brain editions these documents are, by id (Get ready's help items, a new language's offers). */
export function bibleBrainIdsOf(docs: readonly (LibraryDoc | null)[]): Set<string> {
  return new Set(docs.flatMap(bibleBrainIdOf));
}

/**
 * LangQuest's ready sources this library has not followed yet (an active
 * subscription hides one): those in the team's languages first, in their
 * order, then the rest by language and name, since LangQuest has dozens.
 */
export function readySources(
  shared: SharedItem[], docs: { get(hash: string): LibraryDoc | null | undefined },
  followed: readonly Pick<LibraryItemView, 'subscription'>[], languages: readonly string[] = []
): SharedItem[] {
  const languageOf = (s: SharedItem) => { const d = docs.get(s.latest_hash); return d?.format === 'source@1' ? d.language ?? '' : ''; };
  const rank = (s: SharedItem) => { const i = languages.findIndex((l) => sameLanguage(l, languageOf(s))); return i < 0 ? languages.length : i; };
  return shared.filter((s) => docs.get(s.latest_hash)?.format === 'source@1')
    .filter((s) => !followed.some((it) => it.subscription?.sourceItemId === s.item_id && it.subscription.sourceOrgId === s.org_id && it.subscription.active))
    .sort((a, b) => rank(a) - rank(b) || languageLabel(languageOf(a)).localeCompare(languageLabel(languageOf(b))) || a.name.localeCompare(b.name));
}

/** Ready sources whose name, language or language code has what was typed. */
export function findReady(ready: SharedItem[], docs: { get(hash: string): LibraryDoc | null | undefined }, typed: string): SharedItem[] {
  const q = typed.trim().toLowerCase();
  if (!q) return ready;
  return ready.filter((s) => {
    const d = docs.get(s.latest_hash);
    const code = d?.format === 'source@1' ? d.language ?? '' : '';
    return [s.name, code, languageLabel(code)].some((x) => x.toLowerCase().includes(q));
  });
}

/**
 * Bible Brain's languages as a language list offers them (offeredLanguagesModel.ts):
 * shown by the app's name for each when it has one, and found by Bible
 * Brain's own ("English: USA") and the language's name for itself too.
 */
export function offeredBibleLanguages(languages: readonly BibleLanguage[]): OfferedLanguage[] {
  return languages.map((l) => {
    const label = knownLanguageLabel(l.code);
    return { code: l.code, names: namesOf(label.toLowerCase() === l.code ? null : label, l.name, l.autonym) };
  });
}

/** The description a Bible Brain source is published with, stored in the organization's library (its event log), not shown through `t`. */
export function bibleBrainDescription(languageName: string): string {
  // i18n-ignore: the item's description is stored in the organization's library (its event log)
  return `Bible Brain · ${languageName}`;
}

/** "Text OT NT · audio NT · FCBH timings" for a search result. */
export function bibleLine(b: BibleSummary): string {
  const text = b.text.OT && b.text.NT ? t('reference.media.textOTNT') : b.text.OT ? t('reference.media.textOT') : b.text.NT ? t('reference.media.textNT') : t('reference.media.noText');
  const hasAudio = !!(b.audio.OT || b.audio.NT);
  const audio = b.audio.OT && b.audio.NT ? t('reference.media.audioOTNT') : b.audio.OT ? t('reference.media.audioOT') : b.audio.NT ? t('reference.media.audioNT') : t('reference.media.noAudio');
  const timed = (b.timestamps.OT && b.audio.OT) || (b.timestamps.NT && b.audio.NT);
  return [text, audio, hasAudio ? (timed ? t('reference.media.fcbhTimings') : t('reference.media.noTimings')) : ''].filter(Boolean).join(' · ');
}
