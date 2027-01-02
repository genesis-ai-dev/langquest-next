// A library item's material in the material editor (screens/config.tsx MaterialEditor; docs/library.md).
import { followerItemId, unitTitle } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import {
  Badge, Banner, Card, Chip, ChipRow, EmptyState, Field, GhostBtn, Group, Header, IconBtn, PrimaryBtn, Row, Screen, SearchField,
  SectionLabel, Sheet, SmallBtn
} from '../ui/kit';
import { txt } from '../ui/textStyles';
import { sourceLine } from '../library/model';
import { useLibrary, useLibraryDocs, useLibraryUpdates, useSharedItems } from '../library/useLibrary';
import { LanguageField } from './LanguageField';
import { readerLanguage } from './languages';
import { helpsCount, fieldLabel, libraryMaterialLine, libraryQuestions, parseRefLinks, type questionSetToReviews, referenceKindName } from './model';
import { bookNameOf } from '../templates/contentTemplatesModel';
import { draftKey } from '../drafts/draftModel';
import {
  draftBehind, editorDraft, isLibraryMaterialDraft, NO_LIBRARY_MATERIAL_EDITS, type LibraryMaterialDraft, type LibraryMaterialEdits
} from '../drafts/editorDrafts';
import { useDraft } from '../drafts/useDraft';
import { C, space, TINT } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { HelpRow } from '../helpMode/helpBadge';
import {
  addPart, baseVersificationChoice, libraryMaterialDoc, LIBRARY_MATERIAL_KINDS, partOfUnit, questionTypes, templatePartChoices,
  versificationChoices, type VersificationChoice
} from './materialModel';
import { planQuestionSetReviews } from './materialCommands';
import { failure, listOf, versificationNameOf, withCount } from '../config/screenHelpers';
import { Capped } from '../config/configParts';
import { libraryAct } from '../library/libraryAct';
import { LibraryItemSettings } from '../library/LibraryItemSettings';

/** A verse link as the parser reads it (USFM book codes), the same in every language: not words to translate. */
const REF_EXAMPLE = 'RUT 1:1-16';

export function LibraryMaterialEditor({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  const requested = ctx.params['itemId'] ?? 'new';
  const isNew = requested === 'new';
  const it = isNew ? null : lib.item(requested);
  const docs = useLibraryDocs(lib.orgId, [it?.current]);
  const doc = docs.get(it?.current);
  const material = doc?.format === 'material@1' ? doc : null;
  const { updates } = useLibraryUpdates(lib.orgId);
  const kinds = useMemo(() => (state ? deriveKinds(state) : []), [state]);
  // Library material is the organization's: publishing, sharing and following need organization scope (`mayWriteLibrary`).
  const canManage = lib.canWrite('material');
  const editable = canManage && it?.source !== 'subscription' && (isNew || material !== null);
  const sharedV = useSharedItems('versification', lib.orgId, editable);
  // What is changed is kept on this phone as it changes, there when the editor opens again (decision 127); Done publishes it.
  const draft = useDraft<LibraryMaterialDraft | null>(draftKey('editor', ctx.session.actorId, lib.orgId, 'library-material', requested), null, isLibraryMaterialDraft);
  // Null is "as the library has it". The language it is written in (decision 84): a new one starts in the writer's own.
  const { kind, title, body, refsText, parts, v11n, language } = draft.value?.form ?? NO_LIBRARY_MATERIAL_EDITS;
  const edit = (patch: Partial<LibraryMaterialEdits>) =>
    draft.set((prev) => editorDraft({ ...(prev?.form ?? NO_LIBRARY_MATERIAL_EDITS), ...patch }, NO_LIBRARY_MATERIAL_EDITS, prev?.basis ?? it?.current ?? null));
  const setKind = (v: string) => edit({ kind: v });
  const setTitle = (v: string) => edit({ title: v });
  const setBody = (v: string) => edit({ body: v });
  const setRefsText = (v: string) => edit({ refsText: v });
  const setParts = (v: { template: string; node: string }[]) => edit({ parts: v });
  const setV11n = (v: VersificationChoice) => edit({ v11n: v });
  const setLanguage = (v: string) => edit({ language: v });
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  const baseLinks = material?.links ?? [];
  const baseRefs = baseLinks.flatMap((l) => ('ref' in l ? [l.ref] : [])).join('\n');
  const baseParts = baseLinks.flatMap((l) => ('node' in l ? [l] : []));
  const k = kind ?? material?.kind ?? ctx.params['kind'] ?? 'tg';
  const titleText = title ?? material?.title ?? '';
  const b = body ?? material?.body ?? '';
  const refs = parseRefLinks(refsText ?? baseRefs);
  const linked = parts ?? baseParts;
  const lang = language ?? material?.language ?? (isNew ? readerLanguage() : null);
  const own = lib.items('versification').filter((v) => v.current && !v.archived);
  const choices = versificationChoices(own, sharedV.rows, (s) => !!lib.item(followerItemId(ctx.org.state?.library ?? {}, s.org_id, s.item_id))?.subscription?.active);
  const baseChoice = baseVersificationChoice(choices, material?.versification ?? null, versificationNameOf(docs, material));
  const chosen = v11n ?? baseChoice;
  const units = useMemo(() => (state && picking ? templatePartChoices(state, q) : []), [state, picking, q]);
  const dirty = editable && (kind !== null || title !== null || body !== null || refsText !== null || parts !== null || v11n !== null || language !== null);
  // Done publishes what changed (a new one as its first version), or with nothing changed just closes.
  const ready = editable && draft.loaded && titleText.trim() !== '' && !!lang && refs.bad.length === 0;
  const newer = draftBehind(draft.value, it?.current);

  if (!state || (!isNew && !it)) {
    return <Screen header={<Header title={t('config.libraryMaterial.title')} onBack={ctx.back} />}><EmptyState icon="book" title={state && ctx.org.state ? t('config.material.gone') : t('common.loading')} /></Screen>;
  }
  const partLabel = (l: { template: string; node: string }) => {
    const unitId = `${l.template}/${l.node}`;
    return state.units[unitId] ? unitTitle(state, unitId) : l.node;
  };

  /** Done publishes a new version. A verse link's versification from another organization is followed (or copied) first, so it travels with it. */
  async function done() {
    if (!ready || busy) return;
    if (!isNew && !dirty) {
      void draft.clear();
      ctx.back();
      return;
    }
    setBusy(true);
    const saved = await libraryAct(ctx, 'save material', async () => { // i18n-ignore: log label
      let hash = refs.refs.length ? chosen.hash : null;
      if (hash && chosen.shared) {
        const s = chosen.shared;
        await lib.adopt(s);
        hash = s.latest_hash;
      }
      const out = libraryMaterialDoc({ material, kind: k, title: titleText, language: lang, body: b, refs: refs.refs, linked, versification: hash });
      await lib.publish({ kind: 'material', ...(it ? { itemId: it.itemId } : {}), name: out.title, description: it?.description || referenceKindName(k), doc: out });
    }, isNew ? t('config.libraryMaterial.inLibrary', { title: titleText.trim() }) : t('config.libraryMaterial.savedVersion', { title: titleText.trim() }));
    if (!saved) { setBusy(false); return; }
    await draft.clear();
    ctx.back();
  }

  function useInReviews() {
    if (!it || !material || busy) return;
    let plan: ReturnType<typeof questionSetToReviews>;
    try {
      plan = planQuestionSetReviews(state!, ctx.session.actorId, it.itemId, material);
    } catch (e) {
      ctx.toast(failure('use question set', e), 'problem');
      return;
    }
    const kindLabel = kinds.find((x) => x.id === material.reviewKindId)?.name ?? material.reviewKindId;
    void ctx.act(plan.specs, t('config.libraryMaterial.reviewersSee', { kind: kindLabel })).catch(() => {
      // ctx.act has already said "Not saved" and why.
    });
  }

  const questions = material ? libraryQuestions(material) : [];
  const what = libraryMaterialLine(doc, versificationNameOf(docs, doc), kinds);
  return (
    <Screen
      header={<Header title={titleText || (isNew ? t('config.libraryMaterial.newTitle') : it?.name ?? t('config.libraryMaterial.title'))} sub={it ? sourceLine(it) : t('config.libraryMaterial.newSub')} onBack={ctx.back}
        action={editable ? <SavedMark status={draft.status} help={t('saved.draftHelp')} /> : undefined} />}
      footer={editable ? <PrimaryBtn label={t('common.done')}
        help={isNew ? t('config.libraryMaterial.publishHelp') : t('config.libraryMaterial.publishVersionHelp')} onPress={() => void done()} disabled={!ready} busy={busy} /> : undefined}>
      {(!isNew && !doc) || !draft.loaded ? <Card><Text style={txt.smMuted}>{t('common.loading')}</Text></Card> : null}
      {/* Only what was changed here replaces theirs: the rest is the newer version's. */}
      {newer && editable && !busy ? <Banner icon="history" tone="amber" title={t('guides.editor.newer')} /> : null}
      {it?.source === 'subscription' ? (
        <Banner icon="link" title={t('config.library.follows', { org: it.subscription!.sourceOrgName })} body={t('config.library.followsBody')} />
      ) : null}
      {what ? <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{what.line}</Text> : null}

      {doc?.format === 'study@1' ? (
        <Card>
          <Text style={txt.h3}>{doc.title}</Text>
          <Text style={txt.xs}>{`${doc.ref} · ${doc.source} · ${t('config.libraryLine.steps', { count: doc.steps.length })}`}</Text>
          {doc.about ? <Text style={txt.sm}>{doc.about}</Text> : null}
        </Card>
      ) : null}
      {doc?.format === 'collection@1' ? (
        <>
          {doc.description ? <Text style={[txt.sm, { paddingHorizontal: space.xs }]}>{doc.description}</Text> : null}
          <SectionLabel label={withCount(t('config.libraryMaterial.passages'), doc.entries.length)} />
          <Capped items={doc.entries} render={(e, last) => <Row key={`${e.ref}-${e.doc}`} icon="sparkle" label={e.title} sub={e.ref} last={last} />} />
        </>
      ) : null}
      {doc?.format === 'helps@1' ? (
        <>
          {doc.description ? <Text style={[txt.sm, { paddingHorizontal: space.xs }]}>{doc.description}</Text> : null}
          <SectionLabel label={withCount(t('config.libraryMaterial.books'), doc.books.length)} />
          <Capped items={doc.books} render={(b, last) => (
            // A book of pictures has a row for each run of verses a picture shows, so it counts none.
            <Row key={`${b.book}-${b.chapters?.[0] ?? ''}`} icon={doc.kind === 'pictures' ? 'camera' : 'note'} label={b.chapters ? `${bookNameOf(b.book)} ${formatNumber(b.chapters[0])}–${formatNumber(b.chapters[1])}` : bookNameOf(b.book)}
              {...(doc.kind === 'pictures' ? {} : { sub: helpsCount(doc.kind, b.rows) })} last={last} />
          )} />
        </>
      ) : null}

      {isNew || material ? (
        editable ? (!draft.loaded ? null : (
          <>
            <SectionLabel label={t('config.material.whatKind')} />
            <ChipRow>
              {[...new Set([...LIBRARY_MATERIAL_KINDS, k])].map((id) => (
                <HelpRow key={id} of="libraryMaterial.kind">
                  <Chip label={referenceKindName(id)} on={k === id} help={t('config.libraryMaterial.kindHelp')} onPress={() => setKind(id)} />
                </HelpRow>
              ))}
            </ChipRow>
            <Field help={t('help.stock.materialTitle')} label={t('config.material.titleLabel')} value={titleText} onChangeText={setTitle} placeholder={t('config.libraryMaterial.titlePlaceholder')} autoCapitalize="sentences" />
            <LanguageField label={t('reference.language.writtenIn')} value={lang} onChange={setLanguage} />
            <Field label={t('config.libraryMaterial.textLabel')} value={b} onChangeText={setBody} placeholder={t('config.libraryMaterial.textPlaceholder')} autoCapitalize="sentences" multiline
              help={t('config.libraryMaterial.textHelp')} />
            <SectionLabel label={t('config.material.whereItApplies')} />
            <Field label={t('config.libraryMaterial.versesLabel')} value={refsText ?? baseRefs} onChangeText={setRefsText} placeholder={REF_EXAMPLE} autoCapitalize="none" multiline
              help={t('config.libraryMaterial.versesHelp', { example: REF_EXAMPLE })} />
            {refs.bad.length ? <Text style={[txt.sm, { color: TINT.redText }]}>{t('config.libraryMaterial.couldNotRead', { refs: listOf(refs.bad.map((x) => t('config.quoted', { text: x }))), example: REF_EXAMPLE })}</Text> : null}
            {refs.refs.length ? (
              <>
                <Text style={txt.xsStrong}>{t('config.libraryMaterial.numberedAs')}</Text>
                <ChipRow>
                  {[...choices, ...(choices.some((c) => c.key === chosen.key) ? [] : [chosen])].map((c) => (
                    <HelpRow key={c.key} of="libraryMaterial.numbering">
                      <Chip label={c.label} on={c.key === chosen.key} help={t('config.libraryMaterial.numberingHelp')} onPress={() => setV11n(c)} />
                    </HelpRow>
                  ))}
                </ChipRow>
              </>
            ) : null}
            {linked.length ? (
              <Group>
                {linked.map((l, i) => (
                  <HelpRow key={`${l.template}/${l.node}`} of="libraryMaterial.linkedPart">
                    <Row icon="template" label={partLabel(l)} sub={t('config.libraryMaterial.templatePart')} last={i === linked.length - 1}
                      right={<IconBtn name="close" label={t('config.libraryMaterial.removePart', { name: partLabel(l) })} help={t('config.libraryMaterial.removePartHelp')}
                        onPress={() => setParts(linked.filter((_, j) => j !== i))} bg={C.light} color={C.primary} />} />
                  </HelpRow>
                ))}
              </Group>
            ) : null}
            <SmallBtn label={t('config.libraryMaterial.linkPart')} icon="link" help={t('config.libraryMaterial.linkPartHelp')} onPress={() => setPicking(true)} />
          </>
        )) : material ? (
          <>
            {material.body ? <Card><Text style={txt.body}>{material.body}</Text></Card> : null}
            {(material.fields ?? []).filter(() => material.kind !== 'questions').map((f) => (
              <Card key={f.id}><Text style={txt.h3}>{f.label ?? fieldLabel(f.id)}</Text><Text style={txt.body}>{f.text}</Text></Card>
            ))}
            {baseLinks.length ? (
              <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>
                {t('config.libraryMaterial.appliesTo', { places: listOf(baseLinks.map((l) => ('ref' in l ? l.ref : partLabel(l)))) })}
              </Text>
            ) : null}
          </>
        ) : null
      ) : null}

      {material?.kind === 'questions' ? (
        <>
          <SectionLabel label={withCount(t('config.material.questions'), questions.length)} />
          {questions.map((x) => (
            <Card key={x.id}>
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                <Text style={txt.label}>{questionTypes().find((qt) => qt.id === x.type)?.label}</Text>
                {x.required ? <Badge label={t('common.required')} tone="brand" /> : null}
              </View>
              <Text style={txt.body}>{x.text}</Text>
            </Card>
          ))}
          {canManage && material.reviewKindId && questions.length ? (
            <GhostBtn label={t('config.libraryMaterial.useInReviews')} icon="chat" onPress={useInReviews}
              help={t('config.libraryMaterial.useInReviewsHelp', { kind: kinds.find((x) => x.id === material.reviewKindId)?.name ?? material.reviewKindId })} />
          ) : null}
        </>
      ) : null}

      {it ? <LibraryItemSettings ctx={ctx} lib={lib} it={it} canManage={canManage} {...(updates[it.itemId] ? { update: updates[it.itemId] } : {})} onCopied={ctx.back} /> : null}

      <Sheet visible={picking} title={t('config.libraryMaterial.linkPartTitle')} sub={t('config.libraryMaterial.linkPartSub')} onClose={() => setPicking(false)}>
        <SearchField value={q} onChangeText={setQ} placeholder={t('config.libraryMaterial.searchParts')} />
        <Capped items={units} empty={q ? t('common.nothingMatches', { query: q }) : t('config.libraryMaterial.noTemplates')} render={(u, last) => (
          <Row key={u.unitId} icon="template" label={u.label} last={last} help={t('config.libraryMaterial.pickPartHelp')} onPress={() => {
            const next = addPart(linked, partOfUnit(u.unitId));
            if (next !== linked) setParts(next);
            setPicking(false);
          }} />
        )} />
      </Sheet>
    </Screen>
  );
}
