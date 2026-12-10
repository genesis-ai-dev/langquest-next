// The guide editor (Write a guide; app-only screen `guide_editor`, reached
// from Reference Material and from a study guide's Edit or Copy to adapt).
// An organization writes study material with everything FIA's has: steps
// to check off, each with text and audio; callouts of each kind in the
// text; pictures, maps and films the text links to; glossary terms with
// audio. It publishes as a `study@2` library document (docs/library.md,
// docs/reference-material.md), read by the study screens like FIA's.
//
// Web first: on a wide window the steps sit beside the step being written,
// and the text beside its preview. On a phone it still works: edit the text
// and record step audio; pictures and films are added in the web app.
//
// Publishing uploads the draft's files to the organization's guide files,
// then useLibrary.publish appends 'v1.LibraryItemDefined' (a new guide) and
// 'v1.LibraryVersionPublished'; verses numbered in another organization's
// versification follow it first ('v1.LibrarySubscribed', 'v1.LibraryPinned').
// Drafts stay on the device (draftStore.ts), the writer's own, until Done
// publishes them; the saved mark in the header shows they are kept
// (decision 127). Undo and Redo beside it take back and put back every
// change, typing in one field joined into one step, kept with the draft
// until it is published; no toast offers Undo (decision 134).
import { followerItemId, orgLicense, type StudyDoc, type StudyDoc2 } from '@langquest-next/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { Badge, Banner, Card, Chip, ChipWrap, EmptyState, Field, Header, HelpInfo, IconBtn, PrimaryBtn, Screen, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useLayout } from '../ui/useLayout';
import { useLibrary, useLibraryDocs, useSharedItems } from '../library/useLibrary';
import { readerLanguage } from '../reference/languages';
import { failureMessage, reportError } from '../diagnostics/report';
import { guideFromDoc } from '../study/guideMatch';
import { C, measure, radius, space, target, TINT } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { UndoRedo, type UndoRedoProps } from '../ui/undoRedo';
import { useUndoHistory } from '../drafts/useUndoHistory';
import { draftWriteFailed } from '../drafts/draftFailure';
import { forgetUndoHistory } from '../drafts/undoHistory';
import { didEdit, redoStep, undoStep } from '../ui/undoModel';
import { useSaveStatus } from '../ui/useSaveStatus';
import type { SaveStatus } from '../ui/savedModel';
import {
  buildDoc, draftFromDoc, draftProblems, draftReducer, newDraft, type DraftAction, type DraftPanel, type DraftProblem, type DraftTerm,
  type GuideDraft
} from './draftModel';
import { draftKey, dropDraft, guideHistoryKey, loadDraft, parseGuideHistory, saveDraft, unownedDraftKey } from './draftStore';
import { editKey } from './draftModel';
import { uploadDraftFiles } from './files';
import { FIA_METHOD, methodFromDoc, type Method } from './methods';
import { DetailsPanel } from './GuideDetailsPanel';
import { AudioSlot, StepsPanel } from './GuideStepsPanel';
import { MediaPanel } from './GuideMediaPanel';

/** A change to the draft; `what` names it for a screen reader ("Step 3 removed") when Undo takes it back. */
export type Dispatch = (a: DraftAction, what?: string) => void;

const PANELS: { id: DraftPanel; icon: 'edit' | 'sparkle' | 'media' | 'book' }[] = [
  { id: 'details', icon: 'edit' },
  { id: 'steps', icon: 'sparkle' },
  { id: 'media', icon: 'media' },
  { id: 'glossary', icon: 'book' }
];

function panelLabel(panel: DraftPanel): string {
  switch (panel) {
    case 'details': return t('guides.editor.panels.details');
    case 'steps': return t('guides.editor.panels.steps');
    case 'media': return t('guides.editor.panels.media');
    case 'glossary': return t('guides.editor.panels.glossary');
  }
}

/** What help mode says a panel's tab shows. */
function panelHelp(panel: DraftPanel): string {
  switch (panel) {
    case 'details': return t('guides.editor.panels.detailsHelp');
    case 'steps': return t('guides.editor.panels.stepsHelp');
    case 'media': return t('guides.editor.panels.mediaHelp');
    case 'glossary': return t('guides.editor.panels.glossaryHelp');
  }
}

const isStudy = (d: unknown): d is StudyDoc | StudyDoc2 => !!d && typeof d === 'object' && ['study@1', 'study@2'].includes((d as { format?: string }).format ?? '');

/** A stand-in while the draft or its source loads, or when this person may not write guides. */
function Waiting(props: { ctx: Ctx; title: string; sub?: string }) {
  return (
    <Screen header={<Header title={t('guides.editor.writeGuide')} onBack={props.ctx.back} />}>
      <EmptyState icon="sparkle" title={props.title} {...(props.sub ? { sub: props.sub } : {})} />
    </Screen>
  );
}

export function GuideEditorScreen({ ctx }: { ctx: Ctx }) {
  const lib = useLibrary(ctx);
  const orgId = lib.orgId;
  const itemId = ctx.params['itemId'];
  const from = ctx.params['from'];
  // A guide is published to the organization's library, which needs organization scope (library/model.ts `mayWriteLibrary`).
  const canManage = lib.canWrite('material');
  const it = itemId ? lib.item(itemId) : null;
  const sourceHash = itemId ? it?.current ?? null : from ?? null;
  const own = useMemo(() => lib.items('material').filter((i) => i.current && !i.archived && i.source !== 'subscription'), [lib]);
  const docs = useLibraryDocs(orgId, [sourceHash, ...own.map((i) => i.current)]);
  const source = docs.get(sourceHash);
  // Written into a new guide's source and credit (the author can change them), so in the language showing.
  const orgName = ctx.org.state?.org?.value.name ?? t('guides.editor.ourOrganization');
  const license = orgLicense(ctx.org.state);
  const which = { ...(itemId ? { itemId } : {}), ...(from ? { from } : {}) };
  const key = draftKey(orgId, ctx.session.actorId, which);
  const unowned = unownedDraftKey(orgId, which);

  const [draft, setDraftState] = useState<GuideDraft | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [looked, setLooked] = useState(false);
  const draftRef = useRef<GuideDraft | null>(null);
  const setDraft = useCallback((d: GuideDraft) => { draftRef.current = d; setDraftState(d); }, []);
  // Undo and Redo (decision 134): every change, kept with the draft on this device until it is published.
  const historyKey = guideHistoryKey(key);
  const undo = useUndoHistory(historyKey, parseGuideHistory);
  const setHistory = undo.set;
  const dispatch = useCallback<Dispatch>((a, what) => {
    const d = draftRef.current;
    if (!d) return;
    const next = draftReducer(d, a);
    if (next === d) return;
    setDraft(next);
    setHistory((h) => didEdit(h, { before: d, after: next, ...(what ? { what } : {}) }, editKey(a), Date.now()));
  }, [setDraft, setHistory]);
  const travel = (which: 'undo' | 'redo') => {
    const step = which === 'undo' ? undoStep(undo.history) : redoStep(undo.history);
    if (!step) return;
    setDraft(step.to);
    setHistory(step.history);
    AccessibilityInfo.announceForAccessibility(step.what ? t(which === 'undo' ? 'common.undoneWhat' : 'common.redoneWhat', { what: step.what })
      : which === 'undo' ? t('common.undone') : t('translate.redone'));
  };
  const lastDone = undo.history.done[undo.history.done.length - 1];
  const lastUndone = undo.history.undone[undo.history.undone.length - 1];

  // This person's draft on this device wins; otherwise start from the guide being edited or adapted, or a new one.
  useEffect(() => {
    let live = true;
    setLooked(false);
    void loadDraft(key, unowned).then((saved) => {
      if (!live) return;
      if (saved) { setDraft(saved.draft); setSavedAt(saved.savedAt); }
      setLooked(true);
    }).catch((e: unknown) => {
      // The editor opens on the guide (or a new one) as if there were no draft: say why in the record.
      reportError('guide draft: read', e);
      if (live) setLooked(true);
    });
    return () => { live = false; };
  }, [key, unowned, setDraft]);
  useEffect(() => {
    if (!looked || draft) return;
    if (!sourceHash) { setDraft(newDraft({ method: FIA_METHOD, orgName, license, language: readerLanguage() })); return; }
    if (isStudy(source)) {
      setDraft(draftFromDoc(source, {
        docHash: sourceHash,
        ...(itemId && it?.source !== 'subscription' ? { itemId } : { adapt: { orgName, license } })
      }));
    }
  }, [looked, draft, sourceHash, source, itemId, it?.source, orgName, license, setDraft]);

  // Kept on the device a moment after each change, and at once on leaving, so a closed tab loses nothing.
  // The saved mark spins while a change waits to be kept and turns into a check once it is.
  const first = useRef(true);
  const pending = useRef<GuideDraft | null>(null);
  const round = useRef(0);
  const [writing, setWriting] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!draft) return;
    if (first.current) { first.current = false; return; }
    const n = ++round.current;
    pending.current = draft;
    setWriting(true);
    const timer = setTimeout(() => {
      if (round.current !== n) return;
      pending.current = null;
      void saveDraft(key, draft).then(
        (at) => { if (round.current === n) { setSavedAt(at); setFailed(false); setWriting(false); } },
        (e: unknown) => { draftWriteFailed('guide draft: save', key, e); if (round.current === n) { setFailed(true); setWriting(false); } } // i18n-ignore: log label
      );
    }, 600);
    return () => clearTimeout(timer);
  }, [draft, key]);
  useEffect(() => () => {
    const left = pending.current;
    pending.current = null;
    if (left) void saveDraft(key, left).catch((e: unknown) => { draftWriteFailed('guide draft: save', key, e); }); // i18n-ignore: log label
  }, [key]);
  const status = useSaveStatus(writing, savedAt !== null, failed);
  /** Published: the draft is forgotten, with any change still waiting to be kept, and its undo history. */
  const finished = useCallback(async () => {
    round.current++;
    pending.current = null;
    await dropDraft(key);
    forgetUndoHistory(historyKey);
  }, [key, historyKey]);

  if (!canManage) return <Waiting ctx={ctx} title={t('guides.editor.notAllowed')} />;
  if (!draft) {
    const gone = looked && sourceHash && docs.get(sourceHash) && !isStudy(source);
    return <Waiting ctx={ctx} title={gone ? t('guides.editor.notAGuide') : t('common.loading')} {...(itemId && !it && ctx.org.state ? { sub: t('guides.editor.gone') } : {})} />;
  }
  return (
    <Editor ctx={ctx} draft={draft} dispatch={dispatch} status={status} finished={finished}
      undo={{ canUndo: !!lastDone && undo.loaded, canRedo: !!lastUndone && undo.loaded, ...(lastDone?.what ? { undoWhat: lastDone.what } : {}),
        ...(lastUndone?.what ? { redoWhat: lastUndone.what } : {}), onUndo: () => travel('undo'), onRedo: () => travel('redo') }}
      own={own.flatMap((i) => { const d = docs.get(i.current); return isStudy(d) && i.current !== sourceHash ? [methodFromDoc(i.itemId, d)] : []; })}
      isNew={!sourceHash} title={itemId ? t('guides.editor.editGuide') : from ? t('guides.editor.adaptGuide') : t('guides.editor.writeGuide')}
      newer={!!(itemId && it?.current && draft.basis?.docHash && draft.basis.docHash !== it.current)} />
  );
}

function Editor(props: {
  ctx: Ctx; draft: GuideDraft; dispatch: Dispatch; undo: UndoRedoProps;
  /** How keeping the draft on this device is going, for the saved mark. */
  status: SaveStatus;
  /** Forgets the draft once it is published. */
  finished: () => Promise<void>;
  own: Method[]; isNew: boolean; title: string;
  /** Someone published a version after this draft began. */
  newer: boolean;
}) {
  const { ctx, draft, dispatch } = props;
  const lib = useLibrary(ctx);
  const layout = useLayout();
  const wide = layout.kind !== 'phone';
  const [panel, setPanel] = useState<DraftPanel>('details');
  const [stepId, setStepId] = useState<string | null>(wide ? draft.steps[0]?.id ?? null : null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const problems = useMemo(() => draftProblems(draft), [draft]);
  const sharedV = useSharedItems('versification', lib.orgId);
  const preview = useMemo(() => guideFromDoc('preview', buildDoc(draft)), [draft]);

  const goTo = (p: DraftProblem) => { setPanel(p.panel); if (p.panel === 'steps' && p.id) setStepId(p.id); };

  /** Make the verse numbering readable here first: follow it, or copy it when its owner does not allow following. */
  async function ensureVersification() {
    const hash = draft.ref.trim() ? draft.versification : null;
    if (!hash || lib.items('versification').some((v) => v.current === hash)) return;
    const s = sharedV.rows.find((r) => r.latest_hash === hash && !lib.item(followerItemId(ctx.org.state?.library ?? {}, r.org_id, r.item_id))?.subscription?.active);
    if (s) await (s.subscribable ? lib.subscribe(s, true) : lib.copy(s));
  }

  async function publish() {
    if (busy) return;
    if (problems.length) {
      setTried(true);
      goTo(problems[0]!);
      ctx.toast(problems.length === 1 ? t('guides.editor.oneToFix') : t('guides.editor.toFix', { count: problems.length }));
      return;
    }
    setBusy(t('guides.editor.publishing'));
    try {
      await ensureVersification();
      await uploadDraftFiles(lib.orgId, draft, (done, total) => { if (total) setBusy(t('guides.editor.uploading', { n: Math.min(done + 1, total), total })); });
      setBusy(t('guides.editor.publishing'));
      const doc = buildDoc(draft);
      await lib.publish({
        kind: 'material', ...(draft.basis?.itemId ? { itemId: draft.basis.itemId } : {}), name: doc.title,
        // The item's description, like its name, is the author's: in the language showing.
        description: doc.pattern ? t('guides.editor.itemDescriptionPattern', { pattern: doc.pattern }) : t('guides.editor.itemDescription'), doc
      });
      await props.finished();
      ctx.toast(t('guides.editor.published', { title: doc.title }));
      ctx.back();
    } catch (e) {
      // The draft stays on the device; publishing again picks up where this stopped.
      ctx.toast(t('guides.editor.notPublished', { reason: failureMessage('publish guide', e) }), 'problem');
      setBusy(null);
    }
  }

  const counts: Record<DraftPanel, number | null> = { details: null, steps: draft.steps.length, media: draft.resources.length, glossary: draft.terms.length };
  return (
    <Screen fixed={false} columnWidth={wide ? measure.report : undefined}
      header={<Header title={draft.title.trim() || props.title} {...(draft.title.trim() ? { sub: props.title } : {})} onBack={ctx.back} columnWidth={wide ? measure.report : undefined}
        action={(
          <View style={s.headerActs}>
            <UndoRedo {...props.undo} help={{ undo: t('guides.editor.undoHelp'), redo: t('common.redoHelp') }} />
            <SavedMark status={props.status} help={t('saved.draftHelp')} />
          </View>
        )} />}
      footer={<PrimaryBtn label={busy ?? t('common.done')} icon="check" onPress={() => void publish()} disabled={!!busy}
        help={t('guides.editor.publishHelp')} />}>
      {/* Forms keep the reading width; only the steps use the whole window, side by side. */}
      <View style={[{ gap: space.md }, panel === 'steps' ? null : s.reading]}>
        {/* Tabs within the screen wrap (kit ChipWrap, decision 139): scrolled sideways, Glossary sat past a phone's edge (UI audit, finding 61). */}
        <View accessibilityRole="tablist">
          <ChipWrap>
            {/* help-each: each tab shows a different part of the guide */}
            {PANELS.map((p) => (
              <Chip key={p.id} icon={p.icon} label={panelLabel(p.id)} on={panel === p.id} onPress={() => setPanel(p.id)} help={panelHelp(p.id)}
                {...(counts[p.id] ? { count: counts[p.id]! } : {})} />
            ))}
          </ChipWrap>
        </View>
        {props.newer ? (
          <Banner icon="history" tone="amber" title={t('guides.editor.newer')} body={t('guides.editor.newerBody')} />
        ) : null}
        {tried && problems.length > 0 ? <Problems problems={problems} current={panel} onPick={goTo} /> : null}
        {tried && problems.length === 0 ? <Banner icon="check" tone="green" title={t('guides.editor.ready')} /> : null}
        {panel === 'details' ? <DetailsPanel ctx={ctx} draft={draft} dispatch={dispatch} isNew={props.isNew} own={props.own} /> : null}
        {panel === 'steps' ? <StepsPanel ctx={ctx} draft={draft} dispatch={dispatch} stepId={stepId} setStepId={setStepId} preview={preview} /> : null}
        {panel === 'media' ? <MediaPanel ctx={ctx} draft={draft} dispatch={dispatch} /> : null}
        {panel === 'glossary' ? <GlossaryPanel ctx={ctx} draft={draft} dispatch={dispatch} /> : null}
      </View>
    </Screen>
  );
}

function Problems(props: { problems: DraftProblem[]; current: DraftPanel; onPick: (p: DraftProblem) => void }) {
  return (
    <View style={s.problems} accessibilityRole="alert">
      <Text style={[txt.sm, { fontWeight: '700', color: TINT.amberText }]}>{t('guides.editor.beforePublishing')}</Text>
      {props.problems.map((p, i) => (
        <HelpRow key={`${p.panel}-${p.id ?? ''}-${i}`} of="guide.problem">
          <ProblemRow problem={p} current={props.current} onPick={props.onPick} />
        </HelpRow>
      ))}
    </View>
  );
}

/** One thing to fix before publishing: tap to go to it. */
function ProblemRow(props: { problem: DraftProblem; current: DraftPanel; onPick: (p: DraftProblem) => void }) {
  const p = props.problem;
  const spot = useHelpSpot(p.text, t('guides.editor.problemHelp'), () => props.onPick(p));
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button"
      style={({ pressed }) => [s.problem, pressed && s.pressed]}>
      <Text style={[txt.sm, { flex: 1 }]}>{p.text}</Text>
      {p.panel !== props.current ? <Text style={[txt.xsStrong, { color: C.primary }]}>{panelLabel(p.panel)}</Text> : null}
      <HelpBadge spot={spot} inset />
    </Pressable>
  );
}

// The panels: Details is GuideDetailsPanel.tsx, Steps (with the audio slot a term shares too)
// GuideStepsPanel.tsx, Media GuideMediaPanel.tsx; the glossary is here.

// ─── Glossary ──────────────────────────────────────────────────────────────────

function GlossaryPanel(props: { ctx: Ctx; draft: GuideDraft; dispatch: Dispatch }) {
  const { ctx, draft, dispatch } = props;
  const remove = (term: DraftTerm) => dispatch({ type: 'deleteTerm', id: term.id }, term.term ? t('guides.editor.removed', { name: term.term }) : t('guides.glossary.removed'));
  return (
    <View style={{ gap: space.md }}>
      {draft.terms.length === 0 ? <Text style={txt.smMuted}>{t('guides.glossary.none')}</Text> : null}
      {draft.terms.map((term) => (
        <HelpRow key={term.id} of="guide.term"><Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <HelpInfo label={`#${term.id}`} detail={t('guides.editor.refHelp')}><Badge label={`#${term.id}`} tone="brand" /></HelpInfo>
            <Text style={[txt.sm, { flex: 1, fontWeight: '700' }]} numberOfLines={1}>{term.term || t('guides.glossary.newTerm')}</Text>
            <IconBtn name="trash" label={term.term ? t('guides.editor.remove', { name: term.term }) : t('guides.glossary.removeThisTerm')} help={t('guides.glossary.removeHelp')} onPress={() => remove(term)} bg="transparent" color={TINT.redText} />
          </View>
          <Field label={t('guides.glossary.term')} value={term.term} onChangeText={(v) => dispatch({ type: 'updateTerm', id: term.id, patch: { term: v } })} placeholder={t('guides.glossary.termPlaceholder')} autoCapitalize="none"
            help={t('guides.glossary.termHelp')} />
          <Field label={t('guides.glossary.hint')} value={term.hint} onChangeText={(v) => dispatch({ type: 'updateTerm', id: term.id, patch: { hint: v } })} placeholder={t('guides.glossary.hintPlaceholder')} autoCapitalize="sentences"
            help={t('guides.glossary.hintHelp')} />
          <Field label={t('guides.glossary.meaning')} value={term.body} onChangeText={(v) => dispatch({ type: 'updateTerm', id: term.id, patch: { body: v } })} placeholder={t('guides.glossary.meaningPlaceholder')} autoCapitalize="sentences" multiline
            help={t('guides.glossary.meaningPlaceholder')} />
          <AudioSlot ctx={ctx} label={t('guides.glossary.audio')} removeLabel={t('guides.glossary.removeAudio')} recordLabel={t('guides.glossary.record')} audio={term.audio}
            onChange={(audio) => dispatch({ type: 'setTermAudio', id: term.id, audio })} />
        </Card></HelpRow>
      ))}
      <SmallBtn label={t('guides.glossary.add')} icon="plus" help={t('guides.glossary.addHelp')} onPress={() => dispatch({ type: 'addTerm' })} />
    </View>
  );
}

const s = StyleSheet.create({
  headerActs: { flexDirection: 'row', alignItems: 'center' },
  pressed: { opacity: 0.7 },
  reading: { width: '100%', maxWidth: measure.column, alignSelf: 'center' },
  problems: { backgroundColor: TINT.amber, borderRadius: radius.lg, padding: space.md, gap: space.xs },
  problem: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min }
});

