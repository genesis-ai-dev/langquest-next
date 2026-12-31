// A dictionary's article, read in full, and any other word looked up
// (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md;
// "What helps here" and a key word's page): the search finds a word in every
// dictionary the team has; the article shows its text, the verses it speaks
// of and who it is from and its licence at the end, as the licence asks. A
// link in the text opens that article. "Add to our key words" makes the word
// one of the team's, keeping its link to the article.
import { sourceLineCredit } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { readableRef } from '../templates/contentTemplatesModel';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { useLibraryDocs } from '../library/useLibrary';
import { articleIn, articleRefs, partFor, searchAll, type DictionaryHere } from '../reference/dictionaryModel';
import { StepPreview } from '../study/ui';
import { VideoPlayer } from '../study/lazyVideoPlayer';
import { GhostBtn, Group, PrimaryBtn, Row, SearchField, SectionLabel, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { LicenceLine } from '../sources/LicenceSheet';
import { DiscussionPlayer } from './DiscussionPlayer';

/** An article to open: its dictionary's item and the article's id. */
export interface ArticleAt { itemId: string; id: string }

/** How many of an article's verses show before "+ N". */
const REFS_SHOWN = 6;

export function DictionarySheet(props: {
  orgId: string; dicts: readonly DictionaryHere[];
  /** The article to open first; null opens the search. */
  start: ArticleAt | null;
  /** What the search holds at first (a key word's spelling). */
  query?: string;
  /** Makes the article's word one of the team's key words; left out for someone who cannot add one. */
  onAddWord?: (a: { dict: DictionaryHere; id: string; headword: string; body: string }) => void;
  onClose: () => void;
}) {
  const [at, setAt] = useState<ArticleAt | null>(props.start);
  const [query, setQuery] = useState(props.query ?? '');
  const dict = at ? props.dicts.find((d) => d.itemId === at.itemId) ?? null : null;
  const part = dict && at ? partFor(dict.dict, at.id) : null;
  const parts = useLibraryDocs(props.orgId, [part], { deps: false });
  const article = part && at ? articleIn(parts.get(part), at.id) : null;
  const found = useMemo(() => searchAll(props.dicts, query), [props.dicts, query]);
  const searching = !!query.trim() || !at;
  const refs = article ? articleRefs(article) : [];
  const open = (next: ArticleAt) => { setAt(next); setQuery(''); };
  const title = !searching && article ? article.headword : t('reference.dictionary.lookUp');
  const sub = !searching && dict ? dict.name : props.dicts.length === 1 ? props.dicts[0]!.name : t('reference.dictionary.inAll', { count: props.dicts.length });
  return (
    <Sheet visible title={title} sub={sub} onClose={props.onClose}
      footer={<>
        {!searching && article && dict && props.onAddWord ? (
          <GhostBtn label={t('reference.dictionary.addWord')} icon="key" help={t('reference.dictionary.addWordHelp')}
            onPress={() => props.onAddWord!({ dict, id: article.id, headword: article.headword, body: article.body })} />
        ) : null}
        <PrimaryBtn label={t('common.done')} icon="check" help={t('help.details.done')} onPress={props.onClose} />
      </>}>
      <SearchField value={query} onChangeText={setQuery} placeholder={at ? t('reference.dictionary.searchAnother') : t('reference.dictionary.searchPlaceholder')}
        help={t('reference.dictionary.searchHelp')} />
      {searching ? (
        !query.trim() ? null : found.length === 0 ? <Text style={txt.smMuted}>{t('common.nothingMatches', { query })}</Text> : (
          <Group>
            {found.map((f, i) => (
              <HelpRow key={`${f.itemId}:${f.word.id}`} of="reference.dictionary.found">
                <Row icon="search" label={f.word.w} sub={f.word.g ? `${f.word.g} · ${f.name}` : f.name} last={i === found.length - 1} help={t('reference.dictionary.openHelp')}
                  onPress={() => open({ itemId: f.itemId, id: f.word.id })} />
              </HelpRow>
            ))}
          </Group>
        )
      ) : !article ? <Text style={txt.smMuted}>{parts.error || t('common.loading')}</Text> : (
        <View style={{ gap: space.md }}>
          {article.video ? <VideoPlayer orgId={props.orgId} film={article.video} title={article.headword} /> : null}
          {article.audio ? <DiscussionPlayer key={article.audio.hash} orgId={props.orgId} file={article.audio} label={article.headword} /> : null}
          {article.body ? <StepPreview text={article.body} onOpenRef={(ref) => { if (dict?.dict.words.some((w) => w.id === ref)) open({ itemId: dict.itemId, id: ref }); }} /> : null}
          {refs.length ? (
            <View style={{ gap: space.xs }}>
              <SectionLabel label={t('reference.dictionary.verses')} />
              <Text style={txt.sm}>
                {[...refs.slice(0, REFS_SHOWN).map(readableRef), ...(refs.length > REFS_SHOWN ? [t('reference.dictionary.more', { count: refs.length - REFS_SHOWN })] : [])].join(' · ')}
              </Text>
            </View>
          ) : null}
          <LicenceLine credit={sourceLineCredit(dict?.dict.source)} {...(dict?.dict.source ? { fallback: dict.dict.source } : {})} />
        </View>
      )}
    </Sheet>
  );
}
