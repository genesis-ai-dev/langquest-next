// Finding a language for reference material: the search the reference
// language page (ReferenceLanguagePage.tsx) and the Resource languages pills'
// sheet (ResourceLanguages.tsx) share; LanguageFinder.tsx draws it. Each language says what is there to
// read in it, and any language in the language list (Glottolog) is found by
// typing it (online; Caleb, 2026-12-09). Its Bibles are every one the team
// could add: the library's and Bible Brain's (`biblesFor`), as Add a Bible
// lists them.
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { useBibleBrainBibles } from '../sources/useBibleBrainBibles';
import { useBibleBrainLanguages } from '../sources/useBibleBrainLanguages';
import { offeredBibleLanguages } from './biblesModel';
import { guideShortName } from './guideSets';
import { biblesFor, type LanguageChoice } from './languageChoices';
import { knownLanguageLabel, sameCodes, sameLanguage } from './languages';
import { namesOf } from './offeredLanguagesModel';
import { useListNames } from './useListNames';
import { useOfferedLanguageSearch } from './useOfferedLanguageSearch';

/** "FIA guides for 294 passages · FIA key words (302 words) · 21 Bibles", or that nothing is in it yet. */
function whatIsThere(c: LanguageChoice, bibles: number): string {
  const parts = [
    ...c.sets.map((s) => t('referenceLanguage.setPassages', { name: guideShortName(s.name), count: s.passages })),
    ...c.words.map((w) => t('referenceLanguage.setWords', { name: w.name, count: w.words })),
    ...(bibles ? [t('referenceLanguage.bibles', { count: bibles })] : []),
    ...(c.other ? [t('referenceLanguage.otherGuides', { count: c.other })] : []),
    ...(c.names ? [t('referenceLanguage.bookNames')] : [])
  ];
  return parts.length ? parts.join(' · ') : t('referenceLanguage.nothing');
}

/** The search's state: `choices` are the languages with something in them, `listed` those the screen lists, `nameOf` a name it already has. */
export function useLanguageFinder(input: { choices: readonly LanguageChoice[]; listed: readonly LanguageChoice[]; nameOf?: (code: string) => string | undefined }) {
  const { choices, listed, nameOf } = input;
  const names = useListNames();
  const [q, setQ] = useState('');
  const searching = q.trim().length >= 2;
  // Typing finds the languages listed here and every one Bible Brain has Bibles in by their own names too, offline as well.
  const bibleLanguages = useBibleBrainLanguages(searching);
  const offered = useMemo(() => [
    // Names to find them by: only the listed ones' are asked for, not every one of the library's thousand.
    ...choices.map((c) => ({ code: c.language, names: namesOf(nameOf?.(c.language) ?? knownLanguageLabel(c.language)) })),
    ...(bibleLanguages ? offeredBibleLanguages(bibleLanguages).filter((l) => !choices.some((c) => sameLanguage(c.language, l.code))) : [])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the choices' languages, Bible Brain's list and the list's names say when it changes
  ], [choices.map((c) => c.language).join(), bibleLanguages, names]);
  // Every language in the list is found, not only those with something in them (Caleb, 2026-12-09).
  const search = useOfferedLanguageSearch(q, offered, searching, true);
  // Bible Brain is asked about the languages listed, and apart, about the first matches typed, so their counts do not
  // wait behind the library's hundreds of other languages.
  const inList = useBibleBrainBibles(listed.flatMap((c) => sameCodes(c.language)));
  const typed = useBibleBrainBibles(search.hits.slice(0, 20).flatMap((h) => sameCodes(h.code)));
  const bibleBrain = useMemo(() => new Map([...inList, ...typed]), [inList, typed]);
  /** What a listed language has. */
  const line = (c: LanguageChoice) => whatIsThere(c, biblesFor(c, bibleBrain));
  /** What a language found by typing has: a listed one's line, else its Bibles once Bible Brain says (nothing, when none). */
  const has = (code: string) => {
    const c = choices.find((x) => sameLanguage(x.language, code));
    if (c) return line(c);
    const n = bibleBrain.get(code)?.length;
    return n === undefined ? null : n ? t('referenceLanguage.bibles', { count: n }) : t('referenceLanguage.nothing');
  };
  return { q, setQ, searching, search, line, has };
}
