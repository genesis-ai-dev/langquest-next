// Find a shared words' language (Caleb, 2026-12-03; docs/decisions/2026-12-03-shared-words-in-any-language.md):
// type to narrow the languages already in use, find any other in the
// language list (online, as New language does), or add the typed name as a
// language of its own. Used by the list in two columns (WordColumns.tsx) and
// by a new shared word (SharedWordSheet.tsx).
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { LanguoidPicker } from '../org/languoidPicker';
import { useLanguoidSearch } from '../org/useLanguoids';
import { Group, Row, SearchField } from '../ui/kit';
import { space } from '../ui/theme';
import { rememberLanguageName } from './sharedLanguageNames';
import { languageNameMatches, sameNamedLanguage, typedLanguageCode } from './sharedModel';

export function SharedLanguageSearch(props: {
  /** The languages already in use, shown first and narrowed by what is typed. */
  choices: readonly string[];
  selected: string | null;
  name: (code: string) => string;
  onPick: (code: string) => void;
  /** Row ids: `${testID}-${code}`. */
  testID: string;
}) {
  const [q, setQ] = useState('');
  const typed = q.trim();
  const search = useLanguoidSearch(q, typed.length >= 2);
  const shown = props.choices.filter((c) => languageNameMatches(props.name(c), q) || c === typed.toLowerCase());
  // A name typed that is already here picks that language; else it may be a language of its own.
  const same = sameNamedLanguage(props.choices, props.name, typed);
  const pick = (code: string, name?: string) => {
    if (name) rememberLanguageName(code, name);
    props.onPick(code);
  };
  return (
    <View style={{ gap: space.sm }}>
      <SearchField testID={`${props.testID}-find`} value={q} onChangeText={setQ} placeholder={t('sharedWords.language.find')} help={t('sharedWords.language.findHelp')} />
      {shown.length ? (
        <Group>
          {/* help-each: each row is another language */}
          {shown.map((code, i) => (
            <Row key={code} testID={`${props.testID}-${code}`} label={props.name(code)} role="radio" selected={props.selected === code} last={i === shown.length - 1}
              highlight={typed || undefined} help={t('wordColumns.languageHelp', { language: props.name(code) })} onPress={() => pick(code)} />
          ))}
        </Group>
      ) : null}
      {typed.length >= 2 ? (
        <LanguoidPicker search={search} picked={null} onPick={(h) => { if (h) pick(h.code, h.name); }}
          unlisted={t('sharedWords.language.unlisted')} unreachable={t('sharedWords.language.unreachable')} />
      ) : null}
      {typed && !same ? (
        <Group>
          <Row testID={`${props.testID}-typed`} icon="plus" label={t('sharedWords.language.addTyped', { name: typed })} last
            help={t('sharedWords.language.addTypedHelp')} onPress={() => pick(typedLanguageCode(typed), typed)} />
        </Group>
      ) : null}
    </View>
  );
}
