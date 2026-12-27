// The guide editor's Steps panel, and the audio slot a step and a term share (guides/GuideEditor.tsx).
import type { Dispatch } from './GuideEditor';
import { CALLOUT_KINDS, type CalloutKind, type MediaRef } from '@langquest-next/core';
import { Bold, List, TextQuote, type LucideIcon } from '../ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputSelectionChangeEvent } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { Card, Chip, ChipRow, EmptyState, Field, Group, Ico, IconBtn, LinkBtn, SmallBtn } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { useLayout } from '../ui/useLayout';
import { failureMessage } from '../diagnostics/report';
import type { StudyGuide, StudyResource } from '../study/guides';
import { glossaryEntryOf } from '../study/guideMatch';
import { useStudyFileUri } from '../study/useStudyFileUri';
import { AudioBar, GlossarySheet, MediaSheet, StepPreview } from '../study/ui';
import { CALLOUT_LOOK, calloutLabel, shownClock } from '../study/studyText';
import { useStudyAudio } from '../study/useStudyAudio';
import { C, radius, space, target, TINT, type as T } from '../ui/theme';
import { VoiceNote } from '../recording/voiceNote';
import { boldText, calloutText, linkText, listText, nextId, untitledResource, type DraftStep, type GuideDraft, type Selection } from './draftModel';
import { canPickFiles, FileProblem, keepPicked, pickFile } from './files';
import { a11yState } from '../ui/a11yModel';

export function StepsPanel(props: { ctx: Ctx; draft: GuideDraft; dispatch: Dispatch; stepId: string | null; setStepId: (id: string | null) => void; preview: StudyGuide }) {
  const { ctx, draft, dispatch } = props;
  const layout = useLayout();
  const sideBySide = layout.kind !== 'phone' && layout.contentWidth >= 960;
  const step = draft.steps.find((st) => st.id === props.stepId) ?? null;
  const index = step ? draft.steps.indexOf(step) : -1;
  // On a phone one step is open at a time: Back goes to all the steps, as "All steps" does (decision 137).
  const setStepId = props.setStepId;
  useHardwareBack(!sideBySide && !!step, () => setStepId(null));
  const remove = (st: DraftStep) => {
    dispatch({ type: 'deleteStep', id: st.id }, st.title ? t('guides.editor.removed', { name: st.title }) : t('guides.steps.stepRemoved'));
    if (props.stepId === st.id) props.setStepId(null);
  };
  const add = () => {
    // The reducer names a new step the same way, so it can be opened straight away.
    const id = nextId('s', draft.steps.map((st) => st.id));
    dispatch({ type: 'addStep', ...(step ? { after: step.id } : {}) });
    props.setStepId(id);
  };

  const list = (
    <View style={{ gap: space.sm }}>
      <Group>
        {draft.steps.map((st, i) => (
          <HelpRow key={st.id} of="guide.step">
            <StepRow step={st} index={i} count={draft.steps.length} on={st.id === props.stepId} last={i === draft.steps.length - 1}
              onOpen={() => props.setStepId(st.id)} onMove={(by) => dispatch({ type: 'moveStep', id: st.id, by })} onDelete={() => remove(st)} />
          </HelpRow>
        ))}
      </Group>
      {draft.steps.length === 0 ? <Text style={txt.smMuted}>{t('guides.steps.none')}</Text> : null}
      <SmallBtn label={step ? t('guides.steps.addAfter') : t('guides.steps.add')} icon="plus" help={t('guides.steps.addHelp')} onPress={add} />
    </View>
  );
  if (sideBySide) {
    return (
      <View style={s.split}>
        <View style={s.splitList}>{list}</View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {step ? <StepEditor key={step.id} ctx={ctx} draft={draft} step={step} index={index} dispatch={dispatch} preview={props.preview} />
            : <EmptyState icon="sparkle" title={t('guides.steps.pick')} sub={t('guides.steps.pickSub')} />}
        </View>
      </View>
    );
  }
  if (step) {
    return (
      <View style={{ gap: space.md }}>
        <LinkBtn label={t('guides.steps.all')} help={t('guides.steps.allHelp')} onPress={() => props.setStepId(null)} />
        <StepEditor key={step.id} ctx={ctx} draft={draft} step={step} index={index} dispatch={dispatch} preview={props.preview} />
      </View>
    );
  }
  return list;
}

function StepRow(props: { step: DraftStep; index: number; count: number; on: boolean; last: boolean; onOpen: () => void; onMove: (by: -1 | 1) => void; onDelete: () => void }) {
  const st = props.step;
  const words = st.text.trim() ? st.text.trim().split(/\s+/).length : 0;
  const sub = [st.phase, words ? t('guides.steps.words', { count: words }) : t('guides.steps.noText'), st.audio ? t('guides.steps.hasAudio') : null].filter(Boolean).join(' · ');
  const n = props.index + 1;
  const open = useHelpSpot(st.title || t('guides.steps.untitled'), t('guides.steps.openHelp'), props.onOpen);
  return (
    <View style={[s.stepRow, !props.last && s.rowBorder, props.on && { backgroundColor: C.light }]}>
      <Pressable onPress={open.onPress} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')}
        accessibilityLabel={st.title ? t('guides.steps.rowLabel', { n, title: st.title, details: sub }) : t('guides.steps.rowLabelUntitled', { n, details: sub })}
        style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row }, pressed && s.pressed]}>
        <View style={s.stepNum}><Text style={[txt.sm, { fontWeight: '800', color: C.primary }]}>{formatNumber(n)}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.sm, { fontWeight: '700' }]} numberOfLines={2}>{st.title || t('guides.steps.untitled')}</Text>
          <Text style={txt.xs}>{sub}</Text>
        </View>
        <HelpBadge spot={open} inset />
      </Pressable>
      <IconBtn name="up" label={t('guides.steps.moveUp', { title: st.title })} help={t('guides.steps.moveUpHelp')} onPress={() => props.onMove(-1)} disabled={props.index === 0} bg="transparent" color={C.primary} />
      <IconBtn name="down" label={t('guides.steps.moveDown', { title: st.title })} help={t('guides.steps.moveDownHelp')} onPress={() => props.onMove(1)} disabled={props.index === props.count - 1} bg="transparent" color={C.primary} />
      <IconBtn name="trash" label={t('guides.editor.remove', { name: st.title })} help={t('guides.steps.removeHelp')} onPress={props.onDelete} bg="transparent" color={TINT.redText} />
    </View>
  );
}

function StepEditor(props: { ctx: Ctx; draft: GuideDraft; step: DraftStep; index: number; dispatch: Dispatch; preview: StudyGuide }) {
  const { ctx, draft, step, dispatch } = props;
  const layout = useLayout();
  const sideBySide = layout.kind !== 'phone' && layout.contentWidth >= 1080;
  const [view, setView] = useState<'write' | 'preview'>('write');
  const [opened, setOpened] = useState<StudyResource | null>(null);
  const update = (patch: Partial<Omit<DraftStep, 'id' | 'audio'>>) => dispatch({ type: 'updateStep', id: step.id, patch });
  const phases = [...new Set(draft.steps.map((st) => st.phase.trim()).filter(Boolean))];
  const openRef = (ref: string) => { const r = props.preview.resources.find((x) => x.ref === ref); if (r) setOpened(r); };
  const entry = opened?.kind === 'term' ? glossaryEntryOf(props.preview, opened.ref) : null;

  const editor = <TextEditor draft={draft} text={step.text} onChange={(text) => update({ text })} />;
  const preview = (
    <View style={{ gap: space.sm }}>
      <Text style={txt.xs}>{t('guides.steps.previewHelp')}</Text>
      <StepPreview text={step.text} onOpenRef={openRef} />
    </View>
  );
  return (
    <View style={{ gap: space.md }}>
      <Card>
        <Text style={txt.label}>{t('guides.steps.stepNumber', { n: props.index + 1 })}</Text>
        <Field label={t('guides.steps.title')} value={step.title} onChangeText={(v) => update({ title: v })} placeholder={t('guides.steps.titlePlaceholder')} autoCapitalize="words"
          help={t('guides.steps.titleHelp')} />
        <Field help={t('help.stock.guidePhase')} label={t('guides.steps.phase')} value={step.phase} onChangeText={(v) => update({ phase: v })} placeholder={t('guides.steps.phasePlaceholder')} autoCapitalize="words" />
        {phases.length > 1 ? (
          <ChipRow>
            {phases.map((p) => <HelpRow key={p} of="guide.phase"><Chip label={p} on={step.phase.trim() === p} help={t('guides.steps.phaseHelp')} onPress={() => update({ phase: p })} /></HelpRow>)}
          </ChipRow>
        ) : null}
        <Field help={t('help.stock.guidePurpose')} label={t('guides.steps.purpose')} value={step.purpose} onChangeText={(v) => update({ purpose: v })} placeholder={t('guides.steps.purposePlaceholder')} autoCapitalize="sentences" />
      </Card>
      <AudioSlot ctx={ctx} label={t('guides.steps.audio')} removeLabel={t('guides.steps.removeAudio')} audio={step.audio} recordLabel={t('guides.steps.record')}
        onChange={(audio) => dispatch({ type: 'setStepAudio', id: step.id, audio })} />
      {sideBySide ? (
        <View style={s.split}>
          <View style={{ flex: 1, minWidth: 0 }}>{editor}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{preview}</View>
        </View>
      ) : (
        <>
          <ChipRow>
            <Chip icon="edit" label={t('guides.steps.write')} on={view === 'write'} help={t('guides.steps.showWriteHelp')} onPress={() => setView('write')} />
            <Chip icon="sparkle" label={t('common.preview')} on={view === 'preview'} help={t('guides.steps.showPreviewHelp')} onPress={() => setView('preview')} />
          </ChipRow>
          {view === 'write' ? editor : preview}
        </>
      )}
      {opened && opened.kind !== 'term' ? <MediaSheet resource={opened} source={props.preview.pattern ? t('guides.steps.mediaOf', { pattern: props.preview.pattern }) : t('guides.steps.guideMedia')} orgId={ctx.language.orgId} onClose={() => setOpened(null)} /> : null}
      {opened && entry ? (
        <GlossarySheet entry={entry} source={props.preview.source} orgId={ctx.language.orgId} hasKeyTerm={false} onOpenTerm={() => undefined} onClose={() => setOpened(null)} />
      ) : null}
    </View>
  );
}

/** A toolbar button: an icon and a word, 48pt. `help`: what help mode says it does. */
function ToolBtn(props: { icon: LucideIcon; label: string; onPress: () => void; on?: boolean; help: string }) {
  const Icon = props.icon;
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label} {...a11yState(props.on !== undefined ? { expanded: props.on } : undefined, 'button')}
      style={({ pressed }) => [s.tool, props.on && { backgroundColor: C.light, borderColor: C.primary }, pressed && s.pressed]}>
      <Icon size={18} color={C.primary} strokeWidth={2.4} />
      <Text style={[txt.xsStrong, { color: C.primary }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A field's press while help is on: it explains itself; typing waits until help is off (as kit's Field). */
const TYPE_HERE = () => undefined;

/** The step's markdown, with bold, list, callouts of each kind and links to pictures, maps and terms. */
function TextEditor(props: { draft: GuideDraft; text: string; onChange: (text: string) => void }) {
  const sel = useRef<Selection>({ start: props.text.length, end: props.text.length });
  const [forced, setForced] = useState<Selection | undefined>(undefined);
  const [tray, setTray] = useState<'callout' | 'link' | null>(null);
  const apply = (r: { text: string; selection: Selection }) => {
    props.onChange(r.text);
    sel.current = r.selection;
    setForced(r.selection);
    setTray(null);
  };
  const onSelection = (e: TextInputSelectionChangeEvent) => {
    sel.current = e.nativeEvent.selection;
    if (forced) setForced(undefined);
  };
  const link = useHelpSpot(t('guides.text.link'), t('guides.text.linkHelp'), () => setTray(tray === 'link' ? null : 'link'));
  const area = useHelpSpot(t('guides.text.label'), t('guides.text.areaHelp'), TYPE_HERE);
  const linkables = [
    ...props.draft.resources.map((r) => ({ ref: r.ref, title: r.title || r.media[0]?.title || untitledResource(r.kind), icon: (r.kind === 'map' ? 'map' : 'camera') as 'map' | 'camera' })),
    ...props.draft.terms.map((term) => ({ ref: term.id, title: term.term || t('guides.text.untitledTerm'), icon: 'book' as const }))
  ];
  return (
    <View style={{ gap: space.sm }}>
      <View style={s.toolbar} accessibilityRole="toolbar">
        <ToolBtn icon={Bold} label={t('guides.text.bold')} help={t('guides.text.boldHelp')} onPress={() => apply(boldText(props.text, sel.current))} />
        <ToolBtn icon={List} label={t('guides.text.list')} help={t('guides.text.listHelp')} onPress={() => apply(listText(props.text, sel.current))} />
        <ToolBtn icon={TextQuote} label={t('guides.text.callout')} help={t('guides.text.calloutHelp')} on={tray === 'callout'} onPress={() => setTray(tray === 'callout' ? null : 'callout')} />
        <Pressable onPress={link.onPress} accessibilityRole="button" accessibilityLabel={t('guides.text.linkLabel')}
          {...a11yState({ expanded: tray === 'link' }, 'button')} style={({ pressed }) => [s.tool, tray === 'link' && { backgroundColor: C.light, borderColor: C.primary }, pressed && s.pressed]}>
          <Ico name="link" size={18} color={C.primary} />
          <Text style={[txt.xsStrong, { color: C.primary }]}>{t('guides.text.link')}</Text>
          <HelpBadge spot={link} />
        </Pressable>
      </View>
      {tray === 'callout' ? (
        <View style={s.tray}>
          {CALLOUT_KINDS.map((k) => <HelpRow key={k} of="guide.callout"><CalloutChoice kind={k} onPress={() => apply(calloutText(props.text, sel.current, k))} /></HelpRow>)}
        </View>
      ) : null}
      {tray === 'link' ? (
        <View style={s.tray}>
          {linkables.length === 0 ? <Text style={txt.smMuted}>{t('guides.text.nothingToLink')}</Text> : null}
          {linkables.map((l) => (
            <HelpRow key={l.ref} of="guide.linkable">
              <SmallBtn label={`${l.title} · #${l.ref}`} icon={l.icon} help={t('guides.text.linkToHelp')} onPress={() => apply(linkText(props.text, sel.current, l.ref, l.title))} />
            </HelpRow>
          ))}
        </View>
      ) : null}
      <View>
        <TextInput value={props.text} onChangeText={props.onChange} onSelectionChange={onSelection} {...(forced ? { selection: forced } : {})}
          multiline accessibilityLabel={t('guides.text.label')} placeholder={t('guides.text.placeholder')} editable={!area.id}
          placeholderTextColor={C.faint} autoCapitalize="sentences" style={s.textArea} textAlignVertical="top" />
        {/* While help is on, it takes the tap so the field explains itself instead of opening the keyboard (kit's HelpCover). */}
        {area.id ? (
          <Pressable onPress={area.onPress} accessibilityRole="button" accessibilityLabel={t('guides.text.label')} style={StyleSheet.absoluteFill}>
            <HelpBadge spot={area} />
          </Pressable>
        ) : null}
      </View>
      <Text style={txt.xs}>{t('guides.text.help')}</Text>
    </View>
  );
}

function CalloutChoice(props: { kind: CalloutKind; onPress: () => void }) {
  const look = CALLOUT_LOOK[props.kind];
  const Icon = look.icon;
  const spot = useHelpSpot(calloutLabel(props.kind), t('guides.text.insertCalloutHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('guides.text.insertCallout', { kind: calloutLabel(props.kind) })}
      style={({ pressed }) => [s.calloutChoice, { backgroundColor: look.bg, borderColor: look.edge }, pressed && s.pressed]}>
      <Icon size={16} color={look.ink} strokeWidth={2.4} />
      <Text style={[txt.xsStrong, { color: look.ink }]}>{calloutLabel(props.kind)}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** Play what is there, or record it (any device), or upload a file (web). */
export function AudioSlot(props: { ctx: Ctx; label: string; removeLabel: string; recordLabel: string; audio: MediaRef | undefined; onChange: (a: MediaRef | null) => void }) {
  const { ctx } = props;
  const [error, setError] = useState('');
  const has = !!(props.audio?.hash || props.audio?.url);
  async function upload() {
    setError('');
    try {
      const file = await pickFile('audio');
      if (file) props.onChange(await keepPicked(file, 'audio'));
    } catch (e) {
      setError(e instanceof FileProblem ? e.message : failureMessage('guide audio upload', e));
    }
  }
  return (
    <Card>
      <Text style={txt.label}>{props.label}</Text>
      {has ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}><MediaPlayer orgId={ctx.language.orgId} audio={props.audio!} label={props.label} /></View>
          <IconBtn name="trash" label={props.removeLabel} help={t('guides.audio.removeHelp')} onPress={() => props.onChange(null)} bg="transparent" color={TINT.redText} />
        </View>
      ) : (
        <>
          <VoiceNote ctx={ctx} label={props.recordLabel} hash={null}
            onChange={(hash, card) => { if (hash) props.onChange({ hash, format: card?.format ?? 'm4a', ...(card ? { seconds: Math.round(card.durationMs / 1000) } : {}) }); }} />
          {canPickFiles ? <SmallBtn label={t('guides.audio.upload')} icon="upload" help={t('guides.audio.uploadHelp')} onPress={() => void upload()} /> : null}
        </>
      )}
      {error ? <Text style={txt.error}>{error}</Text> : null}
    </Card>
  );
}

function MediaPlayer(props: { orgId: string; audio: MediaRef; label: string }) {
  const file = props.audio.hash ? { hash: props.audio.hash, format: props.audio.format ?? 'm4a' } : undefined;
  const { uri } = useStudyFileUri(props.orgId, file, props.audio.url);
  const audio = useStudyAudio(uri, props.audio.seconds ?? 30);
  useEffect(() => () => audio.pause(), []); // eslint-disable-line react-hooks/exhaustive-deps -- it reads only refs, so the first draw's copy is enough on unmount
  return <AudioBar audio={audio} label={props.label} sub={props.audio.seconds ? shownClock(props.audio.seconds) : undefined} />;
}

const s = StyleSheet.create({
  pressed: { opacity: 0.7 },
  split: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  splitList: { width: 340, gap: space.sm },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: space.md, paddingRight: space.xs, backgroundColor: C.card },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  stepNum: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tool: { minHeight: target.min, minWidth: target.min, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md,
    borderRadius: radius.md, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card },
  tray: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  calloutChoice: { minHeight: target.min, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, borderRadius: radius.md, borderLeftWidth: 4, borderWidth: 1 },
  textArea: { minHeight: 320, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, padding: space.lg,
    fontSize: T.sm, lineHeight: 24, color: C.dark }
});
