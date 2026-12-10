// The organization's own material in the app, in the material editor (screens/config.tsx MaterialEditor).
import { materialView, privilegesFor, unitTitle, type MaterialView } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import {
  Badge, Banner, Card, Chip, ChipRow, ChipWrap, EmptyState, Field, GhostBtn, Group, Header, Ico, KindIcon, PrimaryBtn, Row, Screen,
  SectionLabel, ShowMore, SmallBtn, Toggle
} from '../ui/kit';
import { txt } from '../ui/textStyles';
import { sourceLine } from '../library/model';
import { useLibrary } from '../library/useLibrary';
import { LanguageField } from './LanguageField';
import { readerLanguage } from './languages';
import { draftKey } from '../drafts/draftModel';
import { editorDraft, isMaterialDraft, NO_MATERIAL_EDITS, type MaterialDraft, type MaterialEdits } from '../drafts/editorDrafts';
import { useDraft } from '../drafts/useDraft';
import { C, space } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { HelpRow } from '../helpMode/helpBadge';
import { fieldWrites, materialChanges, materialFieldIds, materialReady, materialScopeName, questionTypes } from './materialModel';
import { defineMaterialEvents, lockMaterialEvents, newMaterialId, setMaterialFieldsEvents, recommendReference } from '../config/configCommands';
import { fieldLabel, materialDocFrom, materialItemId, nextFieldId, questionDrafts, referenceKinds, referenceKindName, setKindName, type QuestionDraft } from './model';
import { newKindId } from '../flows/kindsModel';
import { STEP, actCommand, openLanguageName, orgName, withCount } from '../config/screenHelpers';
import { libraryAct } from '../library/libraryAct';

/** How reviewers answer a question of this type, as help mode says it. */
function questionTypeHelp(type: string): string {
  return type === 'yesno' ? t('config.material.typeYesNoHelp') : type === 'rating' ? t('config.material.typeRatingHelp') : t('config.material.typeTextHelp');
}

/** A material's fields with the changes made in the editor, as they will be once written. */
function withFieldChanges(fields: MaterialView['fields'], changes: { fieldId: string; text: string }[]): MaterialView['fields'] {
  const changed = new Map(changes.map((c) => [c.fieldId, c.text]));
  return [
    ...fields.map((f) => (changed.has(f.fieldId) ? { ...f, text: changed.get(f.fieldId)! } : f)),
    ...changes.filter((c) => !fields.some((f) => f.fieldId === c.fieldId)).map((c) => ({ fieldId: c.fieldId, text: c.text }))
  ];
}

export function AppMaterialEditor({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  const materialId = ctx.params['materialId'];
  const isNew = !materialId;
  const language = openLanguageName(ctx);
  // Material for every language is a library item the organization recommends, which needs manage_reference at org scope.
  const mayRecommend = !!ctx.org.state && privilegesFor(ctx.org.state, ctx.session.actorId).has('manage_reference');
  const existing = useMemo(() => (state && materialId ? materialView(state, materialId) : null), [state, materialId]);
  const kinds = useMemo(() => (state ? deriveKinds(state) : []), [state]);
  const canManage = ctx.session.can('manage_reference');
  // What is changed is kept on this phone as it changes, there when the editor opens again (decision 127); Done writes it.
  const draft = useDraft<MaterialDraft | null>(
    draftKey('editor', ctx.session.actorId, lib.orgId, 'material', ctx.language.languageId, materialId ?? 'new', ...(isNew ? [ctx.params['languageId'] ? 'language' : 'org'] : [])),
    null, isMaterialDraft);
  const edits = draft.value?.form ?? NO_MATERIAL_EDITS;
  const edit = (patch: Partial<MaterialEdits>) => draft.set((prev) => editorDraft({ ...(prev?.form ?? NO_MATERIAL_EDITS), ...patch }, NO_MATERIAL_EDITS, null));
  // A new material: what it is, where it applies, and which review its questions are for.
  const kind = edits.kind ?? (canManage ? 'tg' : 'questions');
  const title = edits.title;
  const forLanguage = edits.forLanguage ?? (!!ctx.params['languageId'] || !mayRecommend);
  const reviewKind = edits.reviewKind ?? 'peer';
  // What it goes to the library in (decision 84): the writer's own language unless they say another.
  const libraryLanguage = edits.libraryLanguage ?? readerLanguage();
  // Edits: only touched fields are written (each field is its own register, so two people filling different blanks both land).
  const { texts, extraFields, questions } = edits;
  const [newField, setNewField] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(STEP);
  const baseQuestions = useMemo(() => questionDrafts(existing), [existing]);

  if (!state || !draft.loaded || (!isNew && !existing)) {
    return <Screen header={<Header title={t('config.material.editTitle')} onBack={ctx.back} />}><EmptyState icon="book" title={state && draft.loaded ? t('config.material.gone') : t('common.loading')} /></Screen>;
  }

  const materialKind = existing?.kind ?? kind;
  const isQuestions = materialKind === 'questions';
  const locked = !!existing?.locked;
  const canFill = canManage || (ctx.session.can('fill_reference') && !locked && (existing !== null || isQuestions));
  // Question sets stay in the language: reviewers read the language's sets (core `questionsForKind`).
  const toLibrary = isNew && !isQuestions && mayRecommend && (!forLanguage || !language);
  const qs = questions ?? (isNew ? [{ fieldId: 'q1', text: '', type: 'text' as const, required: false }] : baseQuestions);
  const before = (fieldId: string) => existing?.fields.find((f) => f.fieldId === fieldId)?.text ?? '';
  // A new FIA study follows its template (summary, key ideas, scenes, discussion); other new material starts with one section.
  const fieldIds = materialFieldIds({ existing, isNew, materialKind, extraFields });
  const valueOf = (fieldId: string) => texts[fieldId] ?? before(fieldId);

  // What Done would write.
  const changes = materialChanges({ isQuestions, questions: qs, baseQuestions, fieldIds, texts, before });
  const ready = materialReady({ isNew, title, isQuestions, changes, toLibrary, hasLanguage: !!language });

  /** Done: new material is added; changes to material there are written (with Undo); with none, it just closes. */
  async function done() {
    if (!canFill || busy) return;
    if (!isNew && changes.length === 0) {
      void draft.clear();
      ctx.back();
      return;
    }
    if (!ready) return;
    if (toLibrary) return saveToLibrary();
    const s = state!;
    const id = existing?.materialId ?? newMaterialId(materialKind);
    const fields = fieldWrites(changes);
    setBusy(true);
    const saved = await actCommand(ctx, 'save material', () => (isNew // i18n-ignore: log label
      ? defineMaterialEvents(s, ctx.session.actorId, { materialId: id, materialKind, title, changes, isQuestions, reviewKind })
      : setMaterialFieldsEvents(s, ctx.session.actorId, id, fields)),
    isNew ? t('config.material.added', { title: title.trim() }) : t('config.material.saved'));
    if (!saved) { setBusy(false); return; }
    await draft.clear();
    ctx.back();
  }

  /** New material for every language: a library item, recommended to every language (decision 63). */
  async function saveToLibrary() {
    const name = title.trim();
    const doc = { ...materialDocFrom({ kind: materialKind, title: name, scope: {}, fields: fieldWrites(changes) }, fieldTitle), language: libraryLanguage };
    setBusy(true);
    const saved = await libraryAct(ctx, 'save material', async () => { // i18n-ignore: log label
      const { itemId } = await lib.publish({ kind: 'material', name, description: referenceKindName(materialKind), doc });
      await recommendReference(ctx.org, itemId);
    }, t('config.material.inLibraryRecommended', { name }));
    if (!saved) { setBusy(false); return; }
    await draft.clear();
    ctx.back();
  }

  function toggleLock() {
    if (!existing || !canManage) return;
    const to = !locked;
    void actCommand(ctx, 'lock material', () => lockMaterialEvents(state!, ctx.session.actorId, existing.materialId, to), // i18n-ignore: log label
      to ? t('config.material.lockedToast') : t('config.material.unlockedToast'));
  }

  const setQuestions = (next: QuestionDraft[]) => edit({ questions: next });
  const setQuestion = (i: number, p: Partial<QuestionDraft>) => setQuestions(qs.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const kindOfSet = existing ? setKindName(kinds, existing) : null;
  const fieldTitle = (fieldId: string) => (state.units[fieldId] ? unitTitle(state, fieldId) : fieldLabel(fieldId));
  const published = existing ? lib.item(materialItemId(existing.materialId)) : null;

  /**
   * Publish to library: the material as it is on the screen becomes a new
   * version of the item made from it (the same item every time). Changes
   * not yet in the material are written to it first, as Done writes them.
   */
  async function publishToLibrary() {
    if (!existing || !canManage || busy) return;
    setBusy(true);
    if (changes.length) {
      const written = await actCommand(ctx, 'save material', // i18n-ignore: log label
        () => setMaterialFieldsEvents(state!, ctx.session.actorId, existing.materialId, fieldWrites(changes)), t('config.material.saved'));
      if (!written) { setBusy(false); return; }
      draft.set(null);
      await draft.clear();
    }
    const fields = withFieldChanges(existing.fields, changes);
    await libraryAct(ctx, 'publish material', // i18n-ignore: log label
      () => lib.publish({
        kind: 'material', itemId: materialItemId(existing.materialId), name: existing.title,
        description: published?.description || referenceKindName(existing.kind), doc: { ...materialDocFrom({ ...existing, fields }, fieldTitle), language: libraryLanguage }
      }),
      published ? t('config.material.publishedVersion', { title: existing.title }) : t('config.material.inLibraryShare', { title: existing.title }));
    setBusy(false);
  }

  return (
    <Screen
      header={<Header title={existing?.title ?? t('config.material.newMaterial')} sub={existing ? materialScopeName(state, existing, language ?? '') : toLibrary ? orgName(ctx) : language ?? orgName(ctx)} onBack={ctx.back}
        action={<>
          {canFill ? <SavedMark status={draft.status} help={t('saved.draftHelp')} /> : null}
          {existing && canManage ? <SmallBtn label={locked ? t('config.material.locked') : t('config.material.unlocked')} icon="lock" tone={locked ? 'dark' : undefined}
            help={locked ? t('config.material.lockedHelp') : t('config.material.unlockedHelp')} onPress={toggleLock} />
            : existing && locked ? <Badge label={t('config.material.locked')} tone="red" /> : null}
        </>} />}
      footer={canFill ? <PrimaryBtn label={isNew ? t('config.reference.addMaterial') : t('common.done')}
        help={isNew ? t('config.material.saveNewHelp') : t('config.material.doneHelp')} onPress={() => void done()} disabled={isNew && !ready} busy={busy} /> : undefined}>
      {existing ? (
        <Text style={txt.xs}>
          {[referenceKindName(existing.kind), t('config.material.byWhom', { name: ctx.name(existing.createdBy) }), ...(kindOfSet ? [t('config.material.questionsFor', { kind: kindOfSet })] : [])].join(' · ')}
        </Text>
      ) : null}
      {existing && existing.blanks > 0 ? <Banner icon="edit" tone="amber" title={t('config.material.unfilledBlanks', { count: existing.blanks })} /> : null}
      {existing && locked && !canFill ? <Banner icon="lock" title={t('config.material.locked')} body={t('config.material.lockedBody')} /> : null}

      {isNew ? (
        <>
          <SectionLabel label={t('config.material.whatKind')} />
          <Group>
            {referenceKinds().filter((k) => k.id !== 'key_terms' && (canManage || k.id === 'questions')).map((k, i, a) => (
              <HelpRow key={k.id} of="material.kind">
                <Row label={k.name} sub={k.code} help={t('config.material.kindHelp')} onPress={() => edit({ kind: k.id })} last={i === a.length - 1}
                  role="radio" selected={kind === k.id}
                  right={kind === k.id ? <Ico name="check" size={22} color={C.primary} /> : <View style={{ width: 22 }} />} />
              </HelpRow>
            ))}
          </Group>
          <Field label={t('config.material.titleLabel')} value={title} onChangeText={(v) => edit({ title: v })} placeholder={isQuestions ? t('config.material.questionsTitlePlaceholder') : t('config.material.titlePlaceholder')} autoCapitalize="sentences" />
          {language && mayRecommend && !isQuestions ? (
            <>
              <SectionLabel label={t('config.material.whereItApplies')} />
              <ChipRow>
                <Chip label={language} icon="globe" on={forLanguage} help={t('config.material.forLanguageHelp')} onPress={() => edit({ forLanguage: true })} />
                <Chip label={t('config.material.allLanguages')} icon="folder" on={!forLanguage} help={t('config.material.allLanguagesHelp')} onPress={() => edit({ forLanguage: false })} />
              </ChipRow>
            </>
          ) : null}
          {toLibrary ? (
            <>
              <LanguageField label={t('reference.language.writtenIn')} value={libraryLanguage} onChange={(code) => edit({ libraryLanguage: code })} />
              <Text style={txt.xs}>{t('config.material.toLibraryNote')}</Text>
            </>
          ) : null}
          {!language && !toLibrary ? <Text style={txt.smMuted}>{isQuestions ? t('config.material.setsNeedLanguage') : t('config.material.addLanguageFirst')}</Text> : null}
          {isQuestions ? (
            <>
              <SectionLabel label={t('config.material.forWhichKind')} />
              <Group>
                {kinds.map((k, i) => (
                  <HelpRow key={k.id} of="material.reviewKind">
                    <Row leading={<KindIcon kindId={k.id} size={40} />} label={k.name} help={t('config.material.reviewKindHelp')} onPress={() => edit({ reviewKind: k.id })} last={i === kinds.length - 1}
                      role="radio" selected={reviewKind === k.id}
                      right={reviewKind === k.id ? <Ico name="check" size={22} color={C.primary} /> : <View style={{ width: 22 }} />} />
                  </HelpRow>
                ))}
              </Group>
            </>
          ) : null}
        </>
      ) : null}

      {isQuestions ? (
        <>
          <SectionLabel label={withCount(t('config.material.questions'), qs.filter((q) => q.text.trim()).length)} />
          {qs.map((q, i) => (
            <HelpRow key={q.fieldId} of="material.question">
              <Card>
                {canFill ? (
                  <>
                    <Field value={q.text} onChangeText={(v) => setQuestion(i, { text: v })} placeholder={t('config.material.questionPlaceholder')} multiline
                      help={t('config.material.questionHelp')} />
                    <ChipWrap>
                      {/* help-each: each type asks in a different way */}
                      {questionTypes().map((type) => <Chip key={type.id} label={type.label} on={q.type === type.id} help={questionTypeHelp(type.id)} onPress={() => setQuestion(i, { type: type.id })} />)}
                    </ChipWrap>
                    <View style={styles.checkpoint}>
                      <View style={{ flex: 1 }}>
                        <Text style={[txt.sm, { fontWeight: '700' }]}>{q.required ? t('common.required') : t('config.material.suggested')}</Text>
                        <Text style={txt.xs}>{q.required ? t('config.material.requiredHelp') : t('config.material.suggestedHelp')}</Text>
                      </View>
                      <Toggle testID="toggle-required" on={q.required} label={t('common.required')} help={t('config.material.requiredSwitchHelp')} onToggle={() => setQuestion(i, { required: !q.required })} />
                    </View>
                    <SmallBtn label={t('config.material.removeQuestion')} icon="trash" help={t('config.material.removeQuestionHelp')} onPress={() => setQuestions(qs.filter((_, j) => j !== i))} />
                  </>
                ) : (
                  <>
                    <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                      <Text style={txt.label}>{questionTypes().find((type) => type.id === q.type)?.label}</Text>
                      {q.required ? <Badge label={t('common.required')} tone="brand" /> : null}
                    </View>
                    <Text style={txt.body}>{q.text}</Text>
                  </>
                )}
              </Card>
            </HelpRow>
          ))}
          {qs.length === 0 && !canFill ? <Card><Text style={txt.smMuted}>{t('config.material.noQuestions')}</Text></Card> : null}
          {canFill ? <GhostBtn label={t('config.material.addQuestion')} icon="plus" help={t('config.material.addQuestionHelp')} onPress={() => setQuestions([...qs, { fieldId: nextFieldId([...qs.map((x) => x.fieldId), ...(existing?.fields.map((f) => f.fieldId) ?? [])]), text: '', type: 'text', required: false }])} /> : null}
        </>
      ) : (
        <>
          <SectionLabel label={withCount(t('config.material.sections'), fieldIds.length)} />
          {fieldIds.slice(0, shown).map((fieldId) => (
            <HelpRow key={fieldId} of="material.section">
              <Card>
                <Text style={txt.h3}>{fieldTitle(fieldId)}</Text>
                {canFill
                  ? <Field value={valueOf(fieldId)} onChangeText={(v) => edit({ texts: { ...texts, [fieldId]: v } })} placeholder={t('config.material.guidanceFor', { section: fieldTitle(fieldId) })} multiline
                    help={t('config.material.sectionHelp')} />
                  : <Text style={valueOf(fieldId) ? txt.body : txt.bodyMuted}>{valueOf(fieldId) || t('config.material.notFilled')}</Text>}
              </Card>
            </HelpRow>
          ))}
          <ShowMore remaining={fieldIds.length - shown} step={STEP} onMore={() => setShown(shown + STEP)} />
          {canFill ? (
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Field label={t('config.material.addSection')} value={newField} onChangeText={setNewField} placeholder={t('config.material.addSectionPlaceholder')} autoCapitalize="sentences"
                  help={t('config.material.sectionNameHelp')} />
              </View>
              <SmallBtn label={t('config.material.add')} icon="plus" disabled={!newField.trim()} help={t('config.material.addSectionHelp')} onPress={() => {
                const id = newKindId(newField, fieldIds);
                edit({ extraFields: [...extraFields, id] });
                setNewField('');
              }} />
            </View>
          ) : null}
        </>
      )}

      {existing && canManage && lib.canWrite('material') ? (
        <>
          <SectionLabel label={t('config.library.sectionTitle')} />
          <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>
            {published ? t('config.material.inLibrary', { source: sourceLine(published) }) : t('config.material.notInLibrary')}
          </Text>
          <LanguageField label={t('reference.language.writtenIn')} value={libraryLanguage} onChange={(code) => edit({ libraryLanguage: code })} disabled={busy} />
          <GhostBtn label={published ? t('config.material.publishNewVersion') : t('config.material.publishToLibrary')} icon="share" disabled={busy}
            help={published ? t('config.material.publishVersionHelp') : t('config.material.publishHelp')} onPress={() => void publishToLibrary()} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  checkpoint: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border }
});
