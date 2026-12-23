// The search field of a language for reference material, with what it finds
// under it (useLanguageFinder.ts is its state).
import { t } from '../i18n';
import { SearchField } from '../ui/kit';
import { LanguoidPicker } from '../org/languoidPicker';
import { addListNames, listName } from './listNamesModel';
import type { useLanguageFinder } from './useLanguageFinder';

/** `onPick` gets the language's code, and its name when it came from the language list. */
export function LanguageFinder(props: { finder: ReturnType<typeof useLanguageFinder>; onPick: (code: string, name: string | null) => void }) {
  const { q, setQ, search, has } = props.finder;
  return (
    <>
      <SearchField value={q} onChangeText={setQ} placeholder={t('reference.language.searchPlaceholder')} />
      <LanguoidPicker search={search} picked={null} detail={(h) => has(h.code)}
        unlisted={t('reference.language.unlisted')} unreachable={t('reference.language.unreachable')}
        onPick={(h) => {
          if (!h) return;
          // A match from the language list brings its name: every screen names it by it from now on. A listed language
          // found offline by its code keeps the name the app gives it.
          const fromList = !h.id.startsWith('offered:');
          if (fromList && !listName(h.code)) addListNames({ [h.code]: h.name });
          setQ('');
          props.onPick(h.code, fromList ? h.name : null);
        }} />
    </>
  );
}
