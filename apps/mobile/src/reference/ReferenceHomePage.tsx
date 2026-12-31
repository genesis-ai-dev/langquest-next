// Reference material (ORG-8): the screen's body (screens/config.tsx ReferenceHome).
import {
  keyTermFieldsFor, keyTermsFor, languageName, sharedKeyTerms, recommendedFor, type LibraryDoc, type LibraryItemView, type MaterialView
} from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { Text } from '../ui/text';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { EmptyState, Group, Header, PrimaryBtn, Row, Screen, SectionLabel, Sheet, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useOpenDetail } from '../ui/useLayout';
import { ImportRows } from '../imports/ImportRows';
import { MoveOffers } from '../moves/MoveOffers';
import { sourceLine } from '../library/model';
import { useLibrary, useLibraryDocs, useLibraryUpdates, useSharedItems } from '../library/useLibrary';
import { materialScopeName, sortQuestionSets } from './materialModel';
import { joinAnd } from '../i18n/format';
import { listedMedia } from './openMediaModel';
import { languageLabel } from './languages';
import { fieldsShownLine, libraryMaterialLine, questionCount, questionCountLabel, referenceKindName, referenceView, setKindName } from './model';
import { openLanguageName, orgName, versificationNameOf, withCount } from '../config/screenHelpers';
import { Capped, Intro } from '../config/configParts';
import { SharedItems } from '../library/SharedItems';
import { ContentTypesRow } from './ContentTypesRow';
import { OpenMediaRow } from './OpenMediaRow';
import { orgLevelCan } from './model';

export function ReferenceHomePage({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const beside = useOpenDetail();
  const lib = useLibrary(ctx);
  // From a language's Home it is that language's view; from Organization Home, the organization's: its library and recommendations.
  const languageView = !!ctx.params['languageId'];
  const languageId = ctx.language.languageId || null;
  const language = openLanguageName(ctx);
  const view = useMemo(() => (state ? referenceView(state) : null), [state]);
  const kinds = useMemo(() => (state ? deriveKinds(state) : []), [state]);
  const canManage = ctx.session.can('manage_reference');
  const materials = lib.items('material');
  const shared = useSharedItems('material', lib.orgId);
  const { updates } = useLibraryUpdates(lib.orgId);
  const docs = useLibraryDocs(lib.orgId, [...materials.map((m) => m.current), ...shared.rows.filter(s => !listedMedia(s)).map((s) => s.latest_hash)]);
  const termCount = useMemo(() => (state && languageId ? keyTermsFor(state).length : 0), [state, languageId]);
  // What translators are offered at this level (screens/reference.tsx).
  const offered = useMemo(() => recommendedFor(ctx.org.state?.recommendations, languageView ? state : null), [ctx.org.state, state, languageView]);
  const [adding, setAdding] = useState(false);
  const wordFields = useMemo(() => keyTermFieldsFor(ctx.org.state?.keyTermFields, languageView ? state?.keyTermFields : null), [ctx.org.state, state, languageView]);
  // The organization's shared key words, by the languages they are in (docs/decisions/2026-11-30-shared-key-words.md).
  const sharedWords = useMemo(() => sharedKeyTerms(ctx.org.state?.sharedKeyTerms).filter((w) => !w.archived), [ctx.org.state]);
  const sharedCount = sharedWords.length;
  const sharedLanguages = joinAnd([...new Set(sharedWords.map((w) => w.language))].map(languageLabel));
  if (!state || !view) return <Screen header={<Header title={t('config.reference.title')} onBack={ctx.back} />}><EmptyState title={t('common.loading')} /></Screen>;

  const own = languageView && language ? language : null;
  const params: Record<string, string> = own && languageId ? { languageId } : {};
  const open = (m: MaterialView) => (canManage ? () => ctx.go('material_editor', { materialId: m.materialId, ...params }) : undefined);
  // In help mode: it opens; a Locked badge says who may change it.
  const openHelp = (m: MaterialView) => (m.locked ? t('config.reference.openLockedHelp') : t('config.reference.openMaterialHelp'));
  const generalRow = (m: MaterialView, last: boolean) => (
    <Row key={m.materialId} icon="book" label={m.title} last={last} badge={m.locked ? t('config.reference.locked') : undefined}
      current={beside?.screen === 'material_editor' && beside.params['materialId'] === m.materialId}
      sub={`${referenceKindName(m.kind)} · ${materialScopeName(state, m, own ?? '')}${m.blanks > 0 ? ` · ${t('config.reference.blanks', { count: m.blanks })}` : ''}`} onPress={open(m)}
      help={openHelp(m)} />
  );
  const sets = sortQuestionSets(view.questionSets, kinds);
  const libraryRow = (m: LibraryItemView, last: boolean) => {
    const doc = docs.get(m.current);
    const what = libraryMaterialLine(doc, versificationNameOf(docs, doc), kinds);
    return (
      <Row key={m.itemId} icon={what?.type === 'study' ? 'sparkle' : what?.type === 'questions' ? 'chat' : 'book'} label={m.name} last={last}
        sub={`${what?.line ?? t('common.loading')} · ${sourceLine(m)}`} muted={m.archived}
        current={beside?.screen === 'material_editor' && beside.params['itemId'] === m.itemId}
        badge={m.archived ? t('config.library.archivedBadge') : updates[m.itemId] ? t('config.library.updateBadge') : undefined} badgeTone={updates[m.itemId] && !m.archived ? 'amber' : undefined}
        help={updates[m.itemId] && !m.archived ? t('config.library.openUpdateHelp') : t('config.reference.libraryItemHelp')}
        onPress={canManage ? () => ctx.go('material_editor', { itemId: m.itemId, ...params }) : undefined} />
    );
  };

  // One way to make something (UI audit, finding 59): Add material, then which kind when there is more than one.
  const mayWrite = canManage && lib.canWrite('material');
  const addChoices: { key: string; icon: IconName; label: string; sub: string; go: () => void }[] = [
    { key: 'here', icon: 'note', label: t('config.reference.add.here'), sub: t('config.reference.add.hereSub'), go: () => ctx.go('material_editor', params) },
    ...(mayWrite ? [
      { key: 'guide', icon: 'sparkle' as const, label: t('config.reference.writeGuide'), sub: t('config.reference.writeGuideSub'), go: () => ctx.go('guide_editor', params) },
      { key: 'verses', icon: 'book' as const, label: t('config.reference.add.byVerses'), sub: t('config.reference.add.byVersesSub'), go: () => ctx.go('material_editor', { itemId: 'new', ...params }) }
    ] : [])
  ];
  const add = () => (addChoices.length === 1 ? addChoices[0]!.go() : setAdding(true));

  return (
    <Screen header={<Header title={t('config.reference.title')} sub={own ?? orgName(ctx)} onBack={ctx.back} />}
      footer={canManage ? <PrimaryBtn label={t('config.reference.addMaterial')} icon="plus" help={t('config.reference.addMaterialHelp')} onPress={add} /> : undefined}>
      <Intro>{own ? t('config.reference.introLanguage', { language: own }) : t('config.reference.introOrg')}</Intro>

      <SectionLabel label={t('config.reference.offered')} />
      {!languageView ? <OpenMediaRow ctx={ctx} /> : null}
      <OfferedRows ctx={ctx} languageId={own ? languageId : null} offered={offered} materials={materials} get={docs.get} />

      {/* Which types of it phones may download: the organization limits, a language narrows (docs/offline-content-plan.md section 4). */}
      <SectionLabel label={t('contentTypes.section')} />
      <Group>
        <ContentTypesRow ctx={ctx} level={own ? 'language' : 'org'} may={own ? canManage : orgLevelCan(ctx.org.state, ctx.session.actorId, 'manage_reference')} />
      </Group>

      <SectionLabel label={t('config.reference.keyTermsSection')} />
      <Group>
        <Row icon="book" label={t('config.reference.keyTermsRow')}
          sub={languageId && language ? `${t('config.reference.concepts', { count: termCount })} · ${t('config.languageRenderings', { language })}` : t('config.reference.addLanguageFirst')}
          help={t('config.reference.keyTermsHelp')}
          onPress={languageId ? () => ctx.go('key_terms', { languageId }) : undefined} />
        {canManage ? (
          <Row testID="key-word-fields" icon="sliders" label={t('screens.key_word_fields')}
            sub={fieldsShownLine(wordFields)}
            help={own ? t('keyWordFields.row.helpLanguage', { language: own }) : t('keyWordFields.row.helpOrg')}
            current={beside?.screen === 'key_word_fields'} onPress={() => ctx.go('key_word_fields', params)} />
        ) : null}
        {/* The organization's shared key words, which each language links its own words to (docs/decisions/2026-11-30-shared-key-words.md). */}
        <Row testID="shared-key-words" icon="globe" label={t('screens.shared_key_words')} last
          sub={sharedCount ? t('sharedWords.row.sub', { languages: sharedLanguages }) : t('sharedWords.row.none')}
          help={t('sharedWords.row.help')} current={beside?.screen === 'shared_key_words' || beside?.screen === 'shared_key_word'}
          onPress={() => ctx.go('shared_key_words', params)} />
      </Group>

      <SectionLabel label={withCount(t('config.reference.libraryOrg'), materials.length)} />
      <Capped items={materials} render={libraryRow}
        empty={t('config.reference.libraryEmpty')} />
      {mayWrite && !own ? (
        <Group>
          <Row testID="own-content" icon="upload" label={t('screens.own_content')} sub={t('ownContent.row.sub')} help={t('ownContent.row.help')} last onPress={() => ctx.go('own_content')} />
        </Group>
      ) : null}
      <ImportRows ctx={ctx} canManage={mayWrite} orgName={orgName(ctx)} />
      <MoveOffers ctx={ctx} kinds={['material']} canManage={mayWrite} />
      <SharedItems ctx={ctx} lib={lib} shared={shared} canManage={mayWrite}
        detail={(s) => {
          if (listedMedia(s)) return <Text style={txt.xs}>{s.description}</Text>;
          const doc = docs.get(s.latest_hash);
          const what = libraryMaterialLine(doc, versificationNameOf(docs, doc), kinds);
          return <Text style={txt.xs}>{what?.line ?? t('common.loading')}</Text>;
        }} />

      {own ? (
        <>
          <SectionLabel label={withCount(t('config.reference.studyMaterial'), view.study.length)} />
          <Capped items={view.study} empty={t('config.reference.noStudy')} render={(m, last) => (
            <Row key={m.materialId} icon="sparkle" label={m.title} last={last} badge={m.locked ? t('config.reference.locked') : undefined}
              sub={`${t('config.libraryLine.studyGuide')} · ${materialScopeName(state, m, own)}${m.blanks > 0 ? ` · ${t('config.reference.blanks', { count: m.blanks })}` : ''}`} onPress={open(m)}
              help={openHelp(m)} />
          )} />

          <SectionLabel label={withCount(t('config.reference.reviewQuestions'), sets.length)} />
          <Capped items={sets} empty={t('config.reference.noSets')} render={(m, last) => (
            <Row key={m.materialId} icon="chat" label={m.title} last={last} badge={m.locked ? t('config.reference.locked') : undefined}
              sub={`${setKindName(kinds, m) ?? t('config.libraryLine.notTiedToKind')} · ${questionCountLabel(questionCount(m))} · ${materialScopeName(state, m, own)}`}
              onPress={open(m)} help={openHelp(m)} />
          )} />
          <Intro>{t('config.reference.setsAddUp')}</Intro>

          <SectionLabel label={withCount(`${t('config.reference.general')} · ${own}`, view.general.length)} />
          <Capped items={view.general} empty={t('config.reference.noGeneral')} render={generalRow} />
        </>
      ) : null}
      <Sheet visible={adding} title={t('config.reference.addMaterial')} onClose={() => setAdding(false)}>
        <Group>
          {/* help-each: each row makes a different kind */}
          {addChoices.map((c, i) => (
            <Row key={c.key} icon={c.icon} label={c.label} sub={c.sub} last={i === addChoices.length - 1} help={c.sub} onPress={() => { setAdding(false); c.go(); }} />
          ))}
        </Group>
      </Sheet>
    </Screen>
  );
}

/**
 * Bibles, guides and notes at this level, and coverage against a language's
 * passages, each one tap away (screens/reference.tsx).
 */
function OfferedRows(props: { ctx: Ctx; languageId: string | null; offered: Map<string, string>; materials: LibraryItemView[]; get: (h: string | null | undefined) => LibraryDoc | null }) {
  const { ctx, languageId, offered, materials, get } = props;
  const params: Record<string, string> = languageId ? { languageId } : {};
  const count = (formats: string[], kind?: string) => materials.filter((m) => {
    const doc = get(m.current);
    return offered.has(m.itemId) && !!doc && formats.includes(doc.format) && (!kind || (doc.format === 'material@1' && doc.kind === kind));
  }).length;
  const bibles = count(['source@1']);
  const guides = count(['study@1', 'study@2', 'collection@1']);
  const notes = count(['material@1'], 'note') + count(['helps@1', 'dictionary@1']);
  const open = ctx.language.languageId || null;
  return (
    <Group>
      <Row icon="book" label={t('config.reference.bibles')} sub={t('config.reference.biblesSub', { count: bibles })} help={t('config.reference.biblesHelp')} onPress={() => ctx.go('reference_bibles', params)} />
      <Row icon="sparkle" label={t('config.reference.guidesNotes')} sub={`${t('config.reference.guidesRecommended', { count: guides })} · ${t('config.reference.notes', { count: notes })}`}
        help={t('config.reference.guidesNotesHelp')} onPress={() => ctx.go('reference_guides', params)} last={!open} />
      {open ? <Row icon="map" label={t('config.reference.coverage')} sub={t('config.reference.coverageSub', { language: languageName(ctx.org.state, open) })}
        onPress={() => ctx.go('reference_coverage', { languageId: open })} last /> : null}
    </Group>
  );
}
