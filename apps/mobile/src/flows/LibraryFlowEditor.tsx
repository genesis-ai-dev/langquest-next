// A library flow in the flow editor (screens/config.tsx FlowEditor; FLOW-1..3).
import type { FlowDoc, KindDef } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useMemo, useState } from 'react';
import { Text } from '../ui/text';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Banner, Card, EmptyState, Field, Group, Header, IconBtn, KindIcon, PrimaryBtn, Row, Screen, Sheet, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { cachedDoc } from '../library/docStore';
import { sourceLine, usesItem } from '../library/model';
import { useLibrary, useLibraryDocs, useLibraryUpdates } from '../library/useLibrary';
import { LanguageField } from '../reference/LanguageField';
import { readerLanguage } from '../reference/languages';
import { draftKey } from '../drafts/draftModel';
import { draftBehind, editorDraft, isFlowDraft, NO_FLOW_EDITS, type FlowDraft, type FlowEdits } from '../drafts/editorDrafts';
import { useDraft } from '../drafts/useDraft';
import { C, space, TINT } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { CheckSteps } from '../checks/checkSteps';
import { IntoSheet } from '../checks/IntoSheet';
import { orgChoices, sameAsSaved, stepLanguageOf, withStepLanguage } from '../checks/stepLanguageModel';
import { HelpRow } from '../helpMode/helpBadge';
import { addPickedKind, flowEditorBase, flowEditorSeed, flowEditorStatus, knownKinds, newKindDef, usuallyFor, withAddedKinds, flowDocFrom, moveStep, type DraftStep } from './model';
import { stepTitle } from './kindsModel';
import { openLanguageName, orgName } from '../config/screenHelpers';
import { libraryAct } from '../library/libraryAct';
import { LibraryItemSettings } from '../library/LibraryItemSettings';

/**
 * What else a step can do, from a tap on its card: the checks it holds (one
 * removed, one added alongside), and moving or removing it.
 */
function StepSheet(props: {
  step: DraftStep | null; i: number; count: number; kinds: KindDef[]; title: string;
  onClose: () => void; onChange: (s: DraftStep) => void; onAdd: () => void; onMove: (dir: -1 | 1) => void; onRemove: () => void;
  /** A check that makes something (back translation): the language it is made in (decisions.md 146). */
  onInto: (kind: KindDef) => void;
}) {
  const st = props.step;
  const name = (id: string) => props.kinds.find((k) => k.id === id)?.name ?? id;
  return (
    <Sheet visible={!!st} title={props.title} sub={t('config.flowEditor.stepOf', { step: props.i + 1, total: props.count })} onClose={props.onClose}>
      {st ? (
        <>
          <Group>
            {st.kindIds.map((id, j) => (
              <HelpRow key={id} of="flowEditor.stepCheck">
                <Row leading={<KindIcon kindId={id} size={40} />} label={name(id)} last={j === st.kindIds.length - 1}
                  right={st.kindIds.length > 1 ? <IconBtn name="close" label={t('config.flowEditor.removeCheck', { name: name(id) })} help={t('config.flowEditor.removeCheckHelp')} onPress={() => props.onChange({ ...st, kindIds: st.kindIds.filter((k) => k !== id) })} bg={C.light} color={C.primary} /> : undefined} />
              </HelpRow>
            ))}
          </Group>
          {/* help-each: each is a different check's language */}
          {st.kindIds.map((id) => props.kinds.find((k) => k.id === id)).filter((k): k is KindDef => !!k?.produces).map((k) => (
            <Group key={`into-${k.id}`}>
              <Row icon="globe" label={t('checks.into.row')} sub={`${name(k.id)} · ${k.produces!.into}`} help={t('checks.into.rowHelp')} onPress={() => props.onInto(k)} last />
            </Group>
          ))}
          <Group>
            <Row icon="plus" label={t('config.flowEditor.addAlongside')} sub={t('config.flowEditor.addAlongsideSub')} onPress={props.onAdd} />
            {props.i > 0 ? <Row icon="up" label={t('config.flowEditor.moveUp')} help={t('config.flowEditor.moveUpHelp')} onPress={() => props.onMove(-1)} /> : null}
            {props.i < props.count - 1 ? <Row icon="down" label={t('config.flowEditor.moveDown')} help={t('config.flowEditor.moveDownHelp')} onPress={() => props.onMove(1)} /> : null}
            <Row icon="trash" label={t('config.flowEditor.removeStep')} iconColor={TINT.redText} iconBg={TINT.red} help={t('config.flowEditor.removeStepHelp')} onPress={props.onRemove} last />
          </Group>
        </>
      ) : null}
    </Sheet>
  );
}

export function LibraryFlowEditor({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  const requested = ctx.params['itemId'] ?? 'new';
  const isNew = requested === 'new';
  const it = isNew ? null : lib.item(requested);
  const docs = useLibraryDocs(lib.orgId, [it?.current]);
  const doc = docs.get<FlowDoc>(it?.current);
  const { updates } = useLibraryUpdates(lib.orgId);
  // A new flow may start from the language's own steps (made a library flow), or from another
  // flow's steps under a name given (New language's "I'll choose the steps", `from` and `name`).
  const [seed] = useState(() => flowEditorSeed(state, isNew, { languageId: ctx.params['languageId'], name: ctx.params['name'] }, isNew ? cachedDoc(ctx.params['from']) : null));
  const base = useMemo(() => flowEditorBase(isNew, seed, doc), [isNew, seed, doc]);
  // What is changed is kept on this phone as it changes, there when the editor opens again (decision 127); Done publishes it.
  // A new flow's draft is the one begun from the same start (`languageId`, `from`).
  const draft = useDraft<FlowDraft | null>(
    draftKey('editor', ctx.session.actorId, lib.orgId, 'flow', requested, ...(isNew ? [ctx.params['languageId'], ctx.params['from']] : [])), null, isFlowDraft);
  const { name, description, steps: edited, added, language: editedLanguage } = draft.value?.form ?? NO_FLOW_EDITS;
  const edit = (patch: Partial<FlowEdits>) => draft.set((prev) => editorDraft({ ...(prev?.form ?? NO_FLOW_EDITS), ...patch }, NO_FLOW_EDITS, prev?.basis ?? it?.current ?? null));
  const [open, setOpen] = useState<number | null>(null);
  const [pickFor, setPickFor] = useState<number | 'new' | null>(null);
  // A back translation's language, from a step's sheet (decisions.md 146).
  const [intoFor, setIntoFor] = useState<KindDef | null>(null);
  const [newKind, setNewKind] = useState('');
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => knownKinds(state ? deriveKinds(state) : [], doc?.kinds ?? [], seed.kinds), [state, doc, seed]);
  const kinds = useMemo(() => withAddedKinds(known, added), [known, added]);
  // A library flow is the organization's: saving publishes a version (organization scope, `mayWriteLibrary`).
  const canManage = lib.canWrite('flow');
  const followed = it?.source === 'subscription';
  const readOnly = !canManage || followed;
  const steps = edited ?? base?.steps ?? [];
  const label = name ?? base?.name ?? '';
  const desc = description ?? base?.description ?? '';
  // What its words are in (decision 84): a new flow starts in the writer's app language.
  const writtenIn = editedLanguage ?? base?.language ?? (isNew ? readerLanguage() : null);
  const { canSave } = flowEditorStatus({ readOnly, isNew, base, label, desc, steps, added, language: writtenIn });
  // Done publishes what changed, or with nothing changed just closes.
  const canFinish = !readOnly && base !== null && draft.loaded && !!label.trim();
  const newer = draftBehind(draft.value, it?.current);
  const language = openLanguageName(ctx);
  const usedHere = !!it && !!language && usesItem(state, it.itemId);

  if (!state || (!isNew && !it)) {
    return (
      <Screen header={<Header title={t('config.flowEditor.reviewFlow')} onBack={ctx.back} />}>
        <EmptyState icon="flow" title={state && ctx.org.state ? t('config.flowEditor.gone') : t('common.loading')} />
      </Screen>
    );
  }

  const change = (next: DraftStep[]) => edit({ steps: next });
  const title = (i: number) => stepTitle(steps[i]?.kindIds ?? [], kinds);
  const picking = typeof pickFor === 'number' ? steps[pickFor] : undefined;
  const pick = (id: string) => {
    if (pickFor !== null) change(addPickedKind(steps, pickFor, id, Crypto.randomUUID()));
    setPickFor(null);
  };

  /** Done publishes a new version; languages using the flow move to it by themselves (follow.ts). */
  async function done() {
    if (!canFinish || busy) return;
    if (!canSave) {
      void draft.clear();
      ctx.back();
      return;
    }
    const flowDoc = flowDocFrom({ name: label, description: desc, language: writtenIn, steps, kinds });
    setBusy(true);
    const saved = await libraryAct(ctx, 'save flow', // i18n-ignore: log label
      () => lib.publish({ kind: 'flow', ...(it ? { itemId: it.itemId } : {}), name: flowDoc.name, description: flowDoc.description, doc: flowDoc }),
      usedHere ? t('config.flowEditor.savedMoves', { name: flowDoc.name, language }) : t('config.flowEditor.saved', { name: flowDoc.name }));
    if (!saved) { setBusy(false); return; }
    await draft.clear();
    ctx.back();
  }

  return (
    <Screen
      header={<Header title={label || (isNew ? t('config.flowEditor.newWayToCheck') : t('config.flowEditor.whoChecks'))} sub={it ? sourceLine(it) : t('config.flowEditor.newSub')}
        onBack={ctx.back} action={readOnly ? undefined : <SavedMark status={draft.status} help={t('saved.draftHelp')} />} />}
      footer={readOnly ? undefined : <PrimaryBtn label={t('common.done')} icon="check" help={t('config.flowEditor.saveHelp')} onPress={() => void done()} disabled={!canFinish} busy={busy} />}>
      {/* Only what was changed here replaces theirs: the rest is the newer version's. */}
      {newer && !readOnly && !busy ? <Banner icon="history" tone="amber" title={t('guides.editor.newer')} /> : null}
      {followed ? (
        <Banner icon="link" title={t('config.library.follows', { org: it!.subscription!.sourceOrgName })} body={t('config.library.followsBody')} />
      ) : !canManage ? <Banner icon="lock" title={t('common.viewOnly')} body={t('config.flowEditor.noPermission')} /> : null}
      {!base || !draft.loaded ? <Card><Text style={txt.smMuted}>{t('common.loading')}</Text></Card> : (
        <>
          {readOnly ? (desc ? <Text style={[txt.sm, { paddingHorizontal: space.xs }]}>{desc}</Text> : null) : (
            <>
              <Field help={t('help.stock.itsName')} label={t('config.flowEditor.nameLabel')} value={label} onChangeText={(v) => edit({ name: v })} placeholder={t('config.flowEditor.namePlaceholder')} autoCapitalize="words" />
              <Field help={t('help.stock.itsPurpose')} label={t('config.flowEditor.descriptionLabel')} value={desc} onChangeText={(v) => edit({ description: v })} placeholder={t('config.flowEditor.descriptionPlaceholder')} autoCapitalize="sentences" multiline />
              <LanguageField label={t('reference.language.writtenIn')} value={writtenIn} onChange={(code) => edit({ language: code })} />
            </>
          )}
          <CheckSteps steps={steps} kinds={kinds} readOnly={readOnly} usually={usuallyFor(state, kinds, ctx.name)} onChange={change}
            onAdd={() => setPickFor('new')} onOpen={(i) => { if (!readOnly) setOpen(i); }} />
          {!readOnly && steps.length > 0 ? (
            <SmallBtn label={t('config.flowEditor.noChecks')} help={t('config.flowEditor.noChecksHelp')} onPress={() => change([])} />
          ) : null}
          <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>
            {usedHere ? t('config.flowEditor.usedHere', { language }) : t('config.flowEditor.usedNote')}
          </Text>
        </>
      )}
      {it ? (
        <LibraryItemSettings ctx={ctx} lib={lib} it={it} canManage={canManage} {...(updates[it.itemId] ? { update: updates[it.itemId] } : {})} onCopied={ctx.back} />
      ) : null}

      <StepSheet step={open !== null ? steps[open] ?? null : null} i={open ?? 0} count={steps.length} kinds={kinds} title={open !== null ? title(open) : ''}
        onClose={() => setOpen(null)}
        onChange={(st) => open !== null && change(steps.map((s, j) => (j === open ? st : s)))}
        onAdd={() => { const i = open; setOpen(null); setPickFor(i); }}
        onMove={(dir) => { if (open === null) return; change(moveStep(steps, open, dir)); setOpen(open + dir); }}
        onRemove={() => { if (open === null) return; change(steps.filter((_, j) => j !== open)); setOpen(null); }}
        onInto={(k) => { setOpen(null); setIntoFor(k); }} />
      {intoFor?.produces ? (
        <IntoSheet visible check={intoFor.name} current={stepLanguageOf(intoFor.produces)} languages={[readerLanguage(), 'eng']}
          org={orgChoices(ctx.org.state)} orgName={orgName(ctx)}
          onClose={() => setIntoFor(null)}
          onPick={(into) => {
            const k = intoFor;
            setIntoFor(null);
            if (k.produces && !sameAsSaved(into, stepLanguageOf(k.produces))) edit({ added: [...added.filter((a) => a.id !== k.id), { ...k, produces: withStepLanguage(k.produces, into) }] });
          }} />
      ) : null}
      <Sheet visible={pickFor !== null} title={pickFor === 'new' ? t('config.flowEditor.addStep') : t('config.flowEditor.addAlongside')} sub={t('config.flowEditor.kindsSub')} onClose={() => setPickFor(null)}>
        <Group>
          {kinds.filter((k) => !(picking?.kindIds ?? []).includes(k.id)).map((k, i, a) => (
            <HelpRow key={k.id} of="flowEditor.kind">
              <Row leading={<KindIcon kindId={k.id} size={40} />} label={k.name} sub={k.description || k.usualReviewer || undefined}
                help={pickFor === 'new' ? t('config.flowEditor.pickNewHelp') : t('config.flowEditor.pickAlongsideHelp')}
                onPress={() => pick(k.id)} last={i === a.length - 1} />
            </HelpRow>
          ))}
        </Group>
        <Field label={t('config.flowEditor.newKindLabel')} value={newKind} onChangeText={setNewKind} placeholder={t('config.flowEditor.newKindPlaceholder')} autoCapitalize="words"
          help={t('config.flowEditor.newKindHelp')} />
        <SmallBtn label={t('config.flowEditor.addThisKind')} icon="plus" tone="primary" disabled={!newKind.trim()} help={t('config.flowEditor.addThisKindHelp')} onPress={() => {
          if (!newKind.trim()) return;
          const k = newKindDef(newKind, kinds);
          edit({ added: [...added, k] });
          setNewKind('');
          pick(k.id);
        }} />
      </Sheet>

    </Screen>
  );
}
