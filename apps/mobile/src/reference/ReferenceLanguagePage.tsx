// The language a team's Bibles and study guides are in, on a page of its own
// (decision 84): New language asks it right after the language's name, as
// the languages its translators use (decision 193), and What will help them
// asks it first. Each language says what is there to read in it (a guide
// set's passages, Bibles, other guides), so the admin sees the gaps before
// choosing. The ten with the most to read are listed, with those chosen;
// any other language in the language list (Glottolog) is found by typing it
// (online), each saying what it has (Caleb, 2026-12-09). Its Bibles are
// every one the team could add: the library's and Bible Brain's
// (`biblesFor`), as Add a Bible lists them.
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { Ico, SearchField } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { LanguoidPicker } from '../org/languoidPicker';
import { Question, RadioRow } from '../admin/admin';
import { guideShortName } from './guideSets';
import { joinAnd } from '../i18n/format';
import { C, radius, space, type as T } from '../ui/theme';
import { useBibleBrainBibles } from '../sources/useBibleBrainBibles';
import { useBibleBrainLanguages } from '../sources/useBibleBrainLanguages';
import { offeredBibleLanguages } from './biblesModel';
import { namesOf } from './offeredLanguagesModel';
import { useOfferedLanguageSearch } from './useOfferedLanguageSearch';
import { biblesFor, type LanguageChoice } from './languageChoices';
import { addListNames, listName } from './listNamesModel';
import { useListNames } from './useListNames';
import { readerLanguage, sameCodes, sameLanguage, knownLanguageLabel, languageLabel } from './languages';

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

/** How many languages are listed before searching: those with the most to read. */
const TOP_LANGUAGES = 10;

export function ReferenceLanguagePage(props: {
  /** The language whose team it is for, by name. */
  team: string;
  choices: readonly LanguageChoice[];
  /** The languages chosen, the main one first (decision 130). */
  value: readonly string[];
  /** Listed first, so the languages chosen when the page opened show without scrolling. */
  first?: readonly string[];
  onChange: (codes: string[]) => void;
  loading?: boolean;
  /** Under the list: what will be offered, in New language. */
  children?: ReactNode;
  /** The question, when it is about more than reference material: New language asks the languages the translators use (decision 193). */
  question?: string;
  /** Whether the language translates a Bible: the question names Bibles only then (LAN-143). */
  bible?: boolean;
}) {
  const reader = readerLanguage();
  const names = useListNames();
  const [q, setQ] = useState('');
  const searching = q.trim().length >= 2;
  // Those chosen when the page opened, and those found by typing, stay listed under the ten, ticked or not.
  const [kept, setKept] = useState<string[]>(() => [...props.value]);
  // A language found by search keeps the list's name for it, for codes the app has no name for.
  const [found, setFound] = useState<Record<string, string>>({});
  const label = (code: string) => found[code] ?? languageLabel(code);
  // Typing finds the languages listed here and every one Bible Brain has Bibles in by their own names too, offline as well.
  const bibleLanguages = useBibleBrainLanguages(searching);
  const offered = useMemo(() => [
    // Names to find them by: only the listed ones' are asked for, not every one of the library's thousand.
    ...props.choices.map((c) => ({ code: c.language, names: namesOf(found[c.language] ?? knownLanguageLabel(c.language)) })),
    ...(bibleLanguages ? offeredBibleLanguages(bibleLanguages).filter((l) => !props.choices.some((c) => sameLanguage(c.language, l.code))) : [])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the choices' languages, Bible Brain's list and the list's names say when it changes
  ], [props.choices.map((c) => c.language).join(), bibleLanguages, names]);
  // Every language in the list is found, not only those with something in them (Caleb, 2026-12-09).
  const search = useOfferedLanguageSearch(q, offered, searching, true);
  const choiceOf = (code: string): LanguageChoice => props.choices.find((c) => sameLanguage(c.language, code))
    ?? { language: code, sets: [], words: [], bibles: 0, bibleIds: [], other: 0 };
  const lead = props.first ? props.choices.filter((c) => props.first!.some((f) => sameLanguage(c.language, f))) : [];
  const ordered: LanguageChoice[] = [];
  for (const c of [...lead, ...props.choices.slice(0, TOP_LANGUAGES), ...kept.map(choiceOf)]) {
    if (!ordered.some((o) => sameLanguage(o.language, c.language))) ordered.push(c);
  }
  // Bible Brain is asked about the languages listed, and apart, about the first matches typed, so their counts do not
  // wait behind the library's hundreds of other languages.
  const listed = useBibleBrainBibles(ordered.flatMap((c) => sameCodes(c.language)));
  const typed = useBibleBrainBibles(search.hits.slice(0, 20).flatMap((h) => sameCodes(h.code)));
  const bibleBrain = useMemo(() => new Map([...listed, ...typed]), [listed, typed]);
  /** What a language found by typing has: a listed one's line, else its Bibles once Bible Brain says (nothing, when none). */
  const has = (code: string) => {
    const c = props.choices.find((x) => sameLanguage(x.language, code));
    if (c) return whatIsThere(c, biblesFor(c, bibleBrain));
    const n = bibleBrain.get(code)?.length;
    return n === undefined ? null : n ? t('referenceLanguage.bibles', { count: n }) : t('referenceLanguage.nothing');
  };
  const on = (code: string) => props.value.some((v) => sameLanguage(v, code));
  // Tick as many as the team reads; the last one cannot go.
  const toggle = (code: string) => {
    if (!on(code)) props.onChange([...props.value, code]);
    else if (props.value.length > 1) props.onChange(props.value.filter((v) => !sameLanguage(v, code)));
  };
  return (
    <View style={{ gap: 14 }}>
      <Question>{props.question ?? t(props.bible === false ? 'referenceLanguage.questionAny' : 'referenceLanguage.question', { language: props.team })}</Question>
      {ordered.map((c) => (
        <HelpRow key={c.language} of="referenceLanguage.language">
          <RadioRow icon="globe" label={label(c.language)} on={on(c.language)} onPress={() => toggle(c.language)} subLines={4} many
            help={t('referenceLanguage.rowHelp')}
            sub={[whatIsThere(c, biblesFor(c, bibleBrain)), sameLanguage(c.language, reader) ? t('reference.setLanguage.yours') : ''].filter(Boolean).join(' · ')} />
        </HelpRow>
      ))}
      {props.loading ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('common.loading')}</Text> : null}
      <SearchField value={q} onChangeText={setQ} placeholder={t('reference.language.searchPlaceholder')} />
      <LanguoidPicker search={search} picked={null} detail={(h) => has(h.code)}
        unlisted={t('reference.language.unlisted')} unreachable={t('reference.language.unreachable')}
        onPick={(h) => {
          if (!h) return;
          // A match from the language list brings its name: this page and every screen name it by it from now on. A
          // listed language found offline by its code keeps the name the app gives it.
          if (!h.id.startsWith('offered:')) {
            setFound({ ...found, [h.code]: h.name });
            if (!listName(h.code)) addListNames({ [h.code]: h.name });
          }
          if (!kept.some((k) => sameLanguage(k, h.code))) setKept([...kept, h.code]);
          if (!on(h.code)) props.onChange([...props.value, h.code]);
          setQ('');
        }} />
      {props.children}
    </View>
  );
}

/** Above What will help them: "Bibles and guides in English and Greek · Change", back to the language page. */
export function ReferenceLanguageChip(props: { languages: readonly string[]; onPress: () => void }) {
  const label = t('referenceLanguage.chip', { language: joinAnd(props.languages.map(languageLabel)) });
  const spot = useHelpSpot(label, t('referenceLanguage.chipHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={`${label}. ${t('referenceLanguage.change')}`}
      style={({ pressed }) => [styles.chip, pressed && { opacity: 0.75 }]}>
      <Ico name="globe" size={18} color={C.primary} />
      <Text style={styles.chipText}>{label}</Text>
      <Text style={styles.chipChange}>{t('referenceLanguage.change')}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, borderRadius: radius.full, backgroundColor: C.light, paddingHorizontal: space.md, alignSelf: 'flex-start' },
  chipText: { flexShrink: 1, fontSize: T.sm, fontWeight: '700', color: C.dark },
  chipChange: { fontSize: T.sm, fontWeight: '800', color: C.primary }
});
