// Me → Languages I read, the sheet (ReadingLanguages.tsx opens it): the
// languages this person reads, as one tap each: the app's language, English,
// the organization's languages and the team's reference languages, and any
// other from the language list (online). Each tap is kept at once. It loads
// when opened, not with every first visit (decision 123).
import { useState } from 'react';
import { View } from 'react-native';
import { languageInfo } from '@langquest-next/core';
import { t } from '../i18n';
import { languageLabel } from '../admin/adminModel';
import { HelpRow } from '../helpMode/helpBadge';
import { LanguoidPicker } from '../org/languoidPicker';
import { useLanguoidSearch } from '../org/useLanguoids';
import { APP_CONTENT_LANGUAGES, docLanguage, readerLanguage, sameLanguage, teamLanguages } from '../reference/languages';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import { toggleReading, uniqueCodes } from '../reference/readingModel';
import type { Ctx } from '../shell/ctx';
import { Chip, ChipWrap, PrimaryBtn, SearchField, Sheet } from '../ui/kit';
import { space } from '../ui/theme';
import { keepReading } from './readingLanguages';
import { recordUserSetting } from './accountData';
import { useReadingLanguages } from './useReadingLanguages';

export function ReadingSheet(props: { ctx: Ctx; onClose: () => void }) {
  const { ctx } = props;
  const actorId = ctx.session.actorId;
  const { reads } = useReadingLanguages(actorId);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  // A language found by search keeps the name the list gave it, for codes the app has no name for.
  const [found, setFound] = useState<Record<string, string>>({});
  const search = useLanguoidSearch(q, searching);
  // More languages shows the app's own languages too.
  const [more, setMore] = useState(false);
  const org = ctx.org.state;
  // The languages the organization's reference material is in (decision 84): what a review can show.
  const lib = useLibrary(ctx);
  const material = lib.items('material').filter((i) => !i.archived);
  const docs = useLibraryDocs(lib.orgId, material.map((i) => i.current), { deps: false });
  // A steady order, so a chip never moves under the finger: a chosen language nothing else offers comes last.
  const chips = uniqueCodes([
    readerLanguage(), 'eng',
    ...material.map((i) => (i.current ? docLanguage(docs.get(i.current)) ?? '' : '')).sort(),
    ...ctx.languages.map((l) => languageInfo(org, l.languageId)?.sourceCode ?? ''),
    ...(ctx.language.state ? teamLanguages(org, ctx.language.state, ctx.language.languageId) : []),
    ...Object.keys(found),
    ...(more ? APP_CONTENT_LANGUAGES : []),
    ...reads
  ]);
  // Kept here at once, and sent to the person's own stream when connected.
  const toggle = (code: string) => {
    void keepReading(actorId, toggleReading(reads, code)).then((languages) => recordUserSetting(actorId, 'v1.ReadingLanguagesSet', { languages }));
  };
  return (
    <Sheet visible title={t('reading.row')} onClose={props.onClose} noClose
      footer={<PrimaryBtn label={t('common.done')} help={t('help.details.done')} onPress={props.onClose} />}>
      <View style={{ gap: space.sm }}>
        <ChipWrap>
          {/* help-each: each chip is a different language */}
          {chips.map((c) => (
            <HelpRow key={c} of="reading.chip">
              <Chip label={found[c] ?? languageLabel(c)} on={reads.some((r) => sameLanguage(r, c))} help={t('reading.chipHelp')} onPress={() => toggle(c)} />
            </HelpRow>
          ))}
          {more ? null : <Chip label={t('sharedWords.edit.more')} icon="plus" on={false} help={t('sharedWords.edit.moreHelp')} onPress={() => setMore(true)} />}
          <Chip label={t('reference.language.another')} icon="search" on={searching} help={t('reference.language.anotherHelp')} onPress={() => setSearching(!searching)} />
        </ChipWrap>
        {searching ? (
          <>
            <SearchField value={q} onChangeText={setQ} placeholder={t('reference.language.searchPlaceholder')} />
            <LanguoidPicker search={search} picked={null} unlisted={t('reference.language.unlisted')} unreachable={t('reference.language.unreachable')}
              onPick={(h) => {
                if (!h) return;
                setFound({ ...found, [h.code]: h.name });
                if (!reads.some((r) => sameLanguage(r, h.code))) toggle(h.code);
                setSearching(false);
                setQ('');
              }} />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}
