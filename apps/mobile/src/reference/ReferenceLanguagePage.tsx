// The language a team's Bibles and study guides are in, on a page of its own
// (decision 84): New language asks it right after the language's name, as
// the languages its translators use (decision 193), and What will help them
// asks it first. Each language says what is there to read in it (a guide
// set's passages, Bibles, other guides), so the admin sees the gaps before
// choosing. The ten with the most to read are listed, with those chosen;
// any other is found by typing it (LanguageFinder.tsx). Above the material
// itself the chosen languages are pills (ResourceLanguages.tsx).
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { Question, RadioRow } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { TOP_LANGUAGES, type LanguageChoice } from './languageChoices';
import { LanguageFinder } from './LanguageFinder';
import { useLanguageFinder } from './useLanguageFinder';
import { readerLanguage, sameLanguage, languageLabel } from './languages';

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
  // Those chosen when the page opened, and those found by typing, stay listed under the ten, ticked or not.
  const [kept, setKept] = useState<string[]>(() => [...props.value]);
  // A language found by search keeps the list's name for it, for codes the app has no name for.
  const [found, setFound] = useState<Record<string, string>>({});
  const label = (code: string) => found[code] ?? languageLabel(code);
  const choiceOf = (code: string): LanguageChoice => props.choices.find((c) => sameLanguage(c.language, code))
    ?? { language: code, sets: [], words: [], bibles: 0, bibleIds: [], other: 0 };
  const lead = props.first ? props.choices.filter((c) => props.first!.some((f) => sameLanguage(c.language, f))) : [];
  const ordered: LanguageChoice[] = [];
  for (const c of [...lead, ...props.choices.slice(0, TOP_LANGUAGES), ...kept.map(choiceOf)]) {
    if (!ordered.some((o) => sameLanguage(o.language, c.language))) ordered.push(c);
  }
  const finder = useLanguageFinder({ choices: props.choices, listed: ordered, nameOf: (code) => found[code] });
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
            sub={[finder.line(c), sameLanguage(c.language, reader) ? t('reference.setLanguage.yours') : ''].filter(Boolean).join(' · ')} />
        </HelpRow>
      ))}
      {props.loading ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('common.loading')}</Text> : null}
      <LanguageFinder finder={finder} onPick={(code, name) => {
        if (name) setFound({ ...found, [code]: name });
        if (!kept.some((k) => sameLanguage(k, code))) setKept([...kept, code]);
        if (!on(code)) props.onChange([...props.value, code]);
      }} />
      {props.children}
    </View>
  );
}
