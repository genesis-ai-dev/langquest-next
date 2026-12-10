// Me → Languages I know, the sheet (KnownLanguages.tsx opens it): the
// languages this person knows as a list, each with × to take it off, and
// under it the others to add, each a pill with +: the app's language, English,
// the organization's languages and the team's reference languages, and any
// other from the language list (online). A language is in one place only, so
// what is chosen never depends on a colour (Caleb, 2026-12-07). Each tap is
// kept at once. It loads when opened, not with every first visit (decision 123).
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
import { toggleKnown, uniqueCodes } from '../reference/knownModel';
import type { Ctx } from '../shell/ctx';
import { Chip, ChipWrap, Group, IconBtn, PrimaryBtn, Row, SearchField, Sheet } from '../ui/kit';
import { C, space } from '../ui/theme';
import { keepKnown } from './knownLanguagesKept';
import { recordUserSetting } from './accountData';
import { useKnownLanguages } from './useKnownLanguages';

export function KnownSheet(props: { ctx: Ctx; onClose: () => void }) {
  const { ctx } = props;
  const actorId = ctx.session.actorId;
  const { knows } = useKnownLanguages(actorId);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  // A language found by search keeps the name the list gave it, for codes the app has no name for.
  const [found, setFound] = useState<Record<string, string>>({});
  const search = useLanguoidSearch(q, searching);
  const org = ctx.org.state;
  // The languages the organization's reference material is in (decision 84): what a review can show.
  const lib = useLibrary(ctx);
  const material = lib.items('material').filter((i) => !i.archived);
  const docs = useLibraryDocs(lib.orgId, material.map((i) => i.current), { deps: false });
  // The languages to add, in a steady order; a chosen one moves up into the list.
  const offered = uniqueCodes([
    readerLanguage(), 'eng',
    ...material.map((i) => (i.current ? docLanguage(docs.get(i.current)) ?? '' : '')).sort(),
    ...ctx.languages.map((l) => languageInfo(org, l.languageId)?.sourceCode ?? ''),
    ...(ctx.language.state ? teamLanguages(org, ctx.language.state, ctx.language.languageId) : []),
    ...Object.keys(found),
    // Another language: the common languages as one tap each, with the search under them.
    ...(searching ? APP_CONTENT_LANGUAGES : [])
  ]).filter((c) => !knows.some((r) => sameLanguage(r, c)));
  const name = (c: string) => found[c] ?? languageLabel(c);
  // Kept here at once, and sent to the person's own stream when connected.
  const toggle = (code: string) => {
    void keepKnown(actorId, toggleKnown(knows, code)).then((languages) => recordUserSetting(actorId, 'v1.LanguagesKnownSet', { languages }));
  };
  return (
    <Sheet visible title={t('known.row')} onClose={props.onClose} noClose
      footer={<PrimaryBtn label={t('common.done')} help={t('help.details.done')} onPress={props.onClose} />}>
      <View style={{ gap: space.md }}>
        <Group>
          {/* help-each: each row is a different language */}
          {knows.map((c, i) => (
            <HelpRow key={c} of="known.chosen">
              <Row icon="check" iconColor={C.white} iconBg={C.primary} label={name(c)} last={i === knows.length - 1}
                // The last language stays: with none, the app's language stands in, so there is always one.
                right={knows.length > 1 ? <IconBtn name="close" label={t('known.remove', { name: name(c) })} help={t('known.removeHelp')} onPress={() => toggle(c)} bg="transparent" color={C.muted} /> : undefined} />
            </HelpRow>
          ))}
        </Group>
        <ChipWrap>
          {/* help-each: each chip is a different language */}
          {offered.map((c) => (
            <HelpRow key={c} of="known.chip">
              <Chip label={name(c)} icon="plus" on={false} accessibilityLabel={t('known.add', { name: name(c) })} help={t('known.addHelp')} onPress={() => toggle(c)} />
            </HelpRow>
          ))}
          <Chip label={t('reference.language.another')} icon="search" on={searching} help={t('reference.language.anotherHelp')} onPress={() => setSearching(!searching)} />
        </ChipWrap>
        {searching ? (
          <>
            <SearchField value={q} onChangeText={setQ} placeholder={t('reference.language.searchPlaceholder')} />
            <LanguoidPicker search={search} picked={null} unlisted={t('reference.language.unlisted')} unreachable={t('reference.language.unreachable')}
              onPick={(h) => {
                if (!h) return;
                setFound({ ...found, [h.code]: h.name });
                if (!knows.some((r) => sameLanguage(r, h.code))) toggle(h.code);
                setSearching(false);
                setQ('');
              }} />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}
