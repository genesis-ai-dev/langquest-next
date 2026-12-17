// The recording screen's Dictionary pill (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
// amended 2026-12-07; demo ADR-036 reference pane): the passage's articles in
// each dictionary the team has, as What helps here shows them, and Look up a
// word. A tap opens the article in the dictionary's sheet. Each book's index
// is fetched only for the passage's book. It loads in a chunk of its own
// (helps/lazyDictionary.tsx).
import { libraryUnitRange, versesInChapter, type TemplateDoc, type VersificationDoc } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { useLibraryDocs } from '../library/useLibrary';
import { articlesHere, dictionaryBooks, wordLabel } from '../reference/dictionaryModel';
import type { ArticleAt } from './DictionarySheet';
import type { Ctx } from '../shell/ctx';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { SmallBtn } from '../ui/kit';
import { space } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { WordChip } from './helps';
import { DictionarySheet } from './lazyDictionary';
import { useDictionaries } from './useDictionaries';

/** How many of a dictionary's articles show before "+ N" (as on What helps here). */
const SHOWN = 8;

export function DictionaryPane(props: { ctx: Ctx; unitId: string }) {
  const { ctx, unitId } = props;
  const dicts = useDictionaries(ctx);
  // The passage's verses in the language's template numbering, as What helps here reads them.
  const sel = ctx.language.state?.template?.value;
  const tdocs = useLibraryDocs(ctx.language.orgId, [sel?.docHash]);
  const template = sel?.docHash ? (tdocs.get(sel.docHash) as TemplateDoc | null) : null;
  const v11n = template?.bible ? ((tdocs.get(template.bible.versification) as VersificationDoc | null) ?? null) : null;
  const range = useMemo(() => libraryUnitRange(unitId, v11n ? (b, c) => versesInChapter(v11n, b, c) : undefined), [unitId, v11n]);
  const vdocs = useLibraryDocs(ctx.language.orgId, dicts.map((d) => d.dict.versification), { deps: false });
  const bookFor = useMemo(() => dictionaryBooks(dicts, range, v11n, vdocs.get), [dicts, range, v11n, vdocs.get]);
  const books = useLibraryDocs(ctx.language.orgId, [...bookFor.values()], { deps: false });
  const [reading, setReading] = useState<{ start: ArticleAt | null } | null>(null);
  const [all, setAll] = useState<string | null>(null);
  return (
    <View style={styles.pane}>
      {dicts.map((d) => {
        const articles = articlesHere(d, bookFor.get(d.itemId), range, v11n, (h) => books.get(h) ?? vdocs.get(h));
        const shown = all === d.itemId ? articles ?? [] : (articles ?? []).slice(0, SHOWN);
        return (
          <HelpRow key={d.itemId} of="reference.dictionary.pane">
          <View style={styles.dict}>
            <Text style={[txt.sm, { fontWeight: '700' }]}>{d.name}</Text>
            {articles === null ? <Text style={txt.smMuted}>{t('common.loading')}</Text>
              : articles.length === 0 ? <Text style={txt.smMuted}>{t('reference.dictionary.none')}</Text> : (
                <View style={styles.words}>
                  {shown.map((a) => (
                    <HelpRow key={a.id} of="reference.dictionary.article">
                      <WordChip label={wordLabel(a, d.dict.kind)} help={t('reference.dictionary.openHelp')} onPress={() => setReading({ start: { itemId: d.itemId, id: a.id } })} />
                    </HelpRow>
                  ))}
                  {all !== d.itemId && articles.length > SHOWN
                    ? <WordChip label={t('reference.dictionary.more', { count: articles.length - SHOWN })} help={t('reference.dictionary.moreHelp')} onPress={() => setAll(d.itemId)} />
                    : null}
                </View>
              )}
          </View>
          </HelpRow>
        );
      })}
      <View style={{ flexDirection: 'row' }}>
        <SmallBtn label={t('reference.dictionary.lookUp')} icon="search" help={t('reference.dictionary.lookUpHelp')} onPress={() => setReading({ start: null })} />
      </View>
      {reading ? <DictionarySheet orgId={ctx.language.orgId} dicts={dicts} start={reading.start} onClose={() => setReading(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { gap: space.lg },
  dict: { gap: space.sm },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }
});
