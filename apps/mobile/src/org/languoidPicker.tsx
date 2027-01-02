// Finding a language in the language list (docs/languoids.md), online only:
// phones keep no copy of it. Adding a language offers what matches its name,
// and a language's page links one added unlinked (v1.LanguageCodeSet). Lists
// that offer only some languages (Bibles, guides) use it too, with what each
// has (reference/useOfferedLanguageSearch.ts). A search of the whole list
// ends with "Not found? Ask to add it" (languoidRequestModel.ts): the language
// goes into the list at once, marked pending, and is picked.
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { wholeSentences } from '../i18n/format';
import { HelpRow } from '../helpMode/helpBadge';
import { Banner, Group, LinkBtn, Row, SectionLabel, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { hitLine, type LanguoidHit } from './languoidModel';
import { C, space } from '../ui/theme';
import { LANGUOID_RESULTS } from './languoidModel';
import type { LanguoidSearch } from './useLanguoids';
import { LanguoidAsk } from './lazyLanguoidAsk';

/**
 * The matches to pick from, or the one picked with a way to change it.
 * `unlisted` says what happens when it is not there, `unreachable` when the
 * list cannot be searched (offline): the places differ. `detail` adds what a
 * language has ("20 Bibles") to its line, and `noMatch` says why nothing
 * matched in a list that offers only some languages.
 */
export function LanguoidPicker(props: {
  search: LanguoidSearch; picked: LanguoidHit | null; onPick: (hit: LanguoidHit | null) => void;
  unlisted: string; unreachable: string; noMatch?: string; detail?: (hit: LanguoidHit) => string | null;
}) {
  const { search, picked } = props;
  const [asking, setAsking] = useState(false);
  useEffect(() => { setAsking(false); }, [search.query]);
  const line = (h: LanguoidHit) => [hitLine(h), props.detail?.(h)].filter(Boolean).join(' · ');
  // A language someone asked LangQuest to add, not checked yet: anyone may link to it, marked so.
  const pending = (h: LanguoidHit) => (h.pending ? { badge: t('languoid.pending'), badgeTone: 'amber' as const } : {});
  if (picked) {
    return (
      <View style={{ gap: space.xs }}>
        <SectionLabel label={t('languoid.picker.inList')} />
        <Group>
          <Row icon="globe" label={picked.name} sub={line(picked)} last {...pending(picked)}
            right={<SmallBtn label={t('languoid.picker.change')} help={t('languoid.picker.changeHelp')} onPress={() => props.onPick(null)} />} />
        </Group>
      </View>
    );
  }
  if (asking && search.query.length >= 2) {
    return <LanguoidAsk name={search.query} onCancel={() => setAsking(false)} onSent={(h) => { setAsking(false); props.onPick(h); }} />;
  }
  const ask = search.requestable ? (
    <Group>
      <Row icon="send" label={t('languoid.request.row', { name: search.query })} last help={t('languoid.request.rowHelp')} onPress={() => setAsking(true)} />
    </Group>
  ) : null;
  if (search.status === 'idle') return null;
  if (search.status === 'unreachable') {
    return (
      <View style={{ gap: space.xs }}>
        <Banner icon="cloud" tone="amber" title={t('languoid.picker.cannotSearch')} body={props.unreachable} />
        <LinkBtn label={t('common.tryAgain')} help={t('help.details.tryAgain')} onPress={search.retry} />
      </View>
    );
  }
  if (search.status === 'none') {
    return (
      <View style={{ gap: space.xs }}>
        <Text style={txt.smMuted}>{wholeSentences(props.noMatch ?? t('languoid.picker.noMatch'), props.unlisted)}</Text>
        {ask}
      </View>
    );
  }
  // While a search runs, a card with a spinner leads the list, over the last matches until the new ones come.
  const searching = search.status === 'searching';
  const n = search.hits.length;
  return (
    <View style={{ gap: space.xs }}>
      {n ? <SectionLabel label={t('languoid.picker.oneOfThese')} /> : null}
      <Group>
        <ScrollView style={{ maxHeight: LIST_HEIGHT }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {searching ? (
            <Row leading={<View style={spinnerTile}><ActivityIndicator size="small" color={C.primary} /></View>}
              label={t('languoid.picker.searching')} muted last={n === 0} />
          ) : null}
          {search.hits.map((h, i) => (
            <HelpRow key={h.id} of="languoid.hit">
              <Row icon="globe" label={h.name} sub={line(h)} highlight={search.query} role="radio" selected={false} last={i === n - 1}
                help={t('languoid.picker.pickHelp')} {...pending(h)} onPress={() => props.onPick(h)} />
            </HelpRow>
          ))}
        </ScrollView>
      </Group>
      {!searching && n >= LANGUOID_RESULTS ? <Text style={txt.smMuted}>{t('languoid.picker.closest', { count: LANGUOID_RESULTS })}</Text> : null}
      {n ? <Text style={txt.smMuted}>{props.unlisted}</Text> : null}
      {searching ? null : ask}
    </View>
  );
}

/** About five matches show at once; the rest scroll. */
const LIST_HEIGHT = 380;
/** The size and look of a Row's icon tile (kit.tsx), with a spinner in it. */
const spinnerTile = { width: 44, height: 44, borderRadius: 14, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' } as const;
