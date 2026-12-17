// What the review-flow screens decide (FLOW-1..4): which flow a language
// uses, the flow editor's starting point and its draft steps, the kinds it
// knows, whether Save is enabled, how a pick adds to the steps, the flow@1
// document a save publishes, who usually does a step, and the events that
// using a flow for a language writes. Flows are library items
// (docs/library.md). Pure: no React, so it is tested (test/flowsModel.test.ts,
// test/configModel.test.ts). It loads with the configuration screens; what
// every screen says about a flow's checks is kindsModel.ts.
import {
  commands, CUSTOM_FLOW, deriveFlow, flowTemplate, teamMembers,
  type EventSpec, type FlowDoc, type FlowStep, type KindDef, type LanguageState, type LibraryDoc, type LibraryItemView
} from '@langquest-next/core';
import { localKind } from '../i18n/coreText';
import { currentLocale, t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { indexesFor } from '../sync/indexes';
import { sourceLine } from '../library/model';
import { stepWho } from './kindsModel';
import { fieldLabel, nextFieldId, newKindId } from '../reference/model';

/** What the editor starts from, before anything is changed. */
/** A flow as the editor starts from it; `language` is what its words are in, when it says (decision 84). */
interface FlowBase { name: string; description: string; steps: DraftStep[]; language?: string | null }

/**
 * Where a new flow starts: the language's own steps (made a library flow), or
 * another flow's steps under a name given (New language's "I'll choose the
 * steps", `from` and `name`), or empty. `from` is that other flow's document,
 * when it is known here.
 */
export function flowEditorSeed(
  state: LanguageState | null, isNew: boolean, params: { languageId?: string; name?: string }, from: LibraryDoc | null
): FlowBase & { kinds: KindDef[] } {
  if (isNew && params.languageId && state?.flow) return { name: flowName(state), description: '', steps: draftFromLanguage(state), kinds: [] };
  const start = from?.format === 'flow@1' ? (from as FlowDoc) : null;
  return { name: isNew ? params.name ?? '' : '', description: '', steps: start ? draftFromDoc(start) : [] as DraftStep[], kinds: start?.kinds ?? [] };
}

/** What a flow already stored starts the editor from; null while its document loads. */
export function flowEditorBase(isNew: boolean, seed: FlowBase, doc: FlowDoc | null): FlowBase | null {
  return isNew ? seed : doc ? { name: doc.name, description: doc.description, steps: draftFromDoc(doc), language: doc.language ?? null } : null;
}

/** The kinds known here: the language's, then those the flow and its seed carry (the first of an id wins). */
export function knownKinds(languageKinds: KindDef[], docKinds: KindDef[], seedKinds: KindDef[]): KindDef[] {
  const out = new Map<string, KindDef>();
  for (const k of [...languageKinds, ...[...docKinds, ...seedKinds].map(localKind)]) if (!out.has(k.id)) out.set(k.id, k);
  return [...out.values()];
}

/** The known kinds and those made or changed in this session (a back translation's language, decisions.md 146): a changed one in its place. */
export function withAddedKinds(known: KindDef[], added: KindDef[]): KindDef[] {
  return [...known.map((k) => added.find((a) => a.id === k.id) ?? k), ...added.filter((k) => !known.some((x) => x.id === k.id))];
}

/** What Save may do: `dirty` when the form differs from where it started, `canSave` when Save is enabled. */
export function flowEditorStatus(c: {
  readOnly: boolean; isNew: boolean; base: FlowBase | null; label: string; desc: string; steps: DraftStep[]; added: KindDef[]; language?: string | null;
}): { dirty: boolean; canSave: boolean } {
  const { base } = c;
  const dirty = !c.readOnly && base !== null
    && (c.label.trim() !== base.name || c.desc.trim() !== base.description || draftChanged(base.steps, c.steps) || c.added.length > 0
      || (c.language ?? null) !== (base.language ?? null));
  // A new flow can be saved as it starts: it is not in the library yet.
  return { dirty, canSave: !c.readOnly && !!c.label.trim() && (dirty || (c.isNew && base !== null)) };
}

/** A kind picked for a new step (`'new'`), or alongside the kinds of the step at that index. */
export function addPickedKind(steps: DraftStep[], pickFor: number | 'new' | null, kindId: string, newKey: string): DraftStep[] {
  if (pickFor === 'new') return [...steps, { key: newKey, kindIds: [kindId], checkpoint: false }];
  if (typeof pickFor === 'number') return steps.map((s, j) => (j === pickFor ? { ...s, kindIds: [...s.kindIds, kindId] } : s));
  return steps;
}

/** A kind the admin names in the picker: its id comes from the name, the rest from the app's wording. */
export function newKindDef(name: string, kinds: KindDef[]): KindDef {
  return { id: newKindId(name, kinds.map((x) => x.id)), name: name.trim(), description: t('config.flowEditor.newKindDescription'), usualReviewer: t('config.flowEditor.newKindReviewer') };
}

/**
 * Who usually does a step: for each of its kinds, the review group that
 * usually takes it (by name, or its one member's), else who usually does
 * that kind. Checks made at the same time are each named, as the step's
 * title names them (decision 91): "Another translator and a bilingual speaker".
 */
export function usuallyFor(state: LanguageState, kinds: KindDef[], nameOf: (profileId: string) => string) {
  const locale = currentLocale();
  return (kindIds: string[]) => joinAnd(kindIds.map((id, i) => {
    const usual = kinds.find((k) => k.id === id)?.usualReviewer || stepWho([id], kinds);
    // Later in the line, as stepWho says it; a group's own name keeps its capitals.
    const who = i === 0 ? usual : usual.charAt(0).toLocaleLowerCase(locale) + usual.slice(1);
    const team = Object.entries(state.teams).find(([, tm]) => tm.kindId?.value === id);
    if (!team) return who;
    const [teamId, tm] = team;
    const people = teamMembers(state, teamId);
    return people.length === 1 ? `${who} · ${nameOf(people[0]!)}` : tm.name.value || who;
  })) || t('config.flowEditor.anyoneTeamAsks');
}

/**
 * The events that using a flow writes for a language: its checks copied in,
 * the language's own from then on (decision 91). Throws a CommandError when
 * the command refuses.
 */
export function copyFlowSpecs(state: LanguageState, c: { commandId: string; name: string; doc: FlowDoc; kinds: KindDef[] }): EventSpec[] {
  return commands(state, indexesFor(state)).copyFlow({ commandId: c.commandId, name: c.name, kinds: [...c.doc.kinds, ...c.kinds], steps: c.doc.steps });
}

/** "Version 2 · Moving to the newest version · Made here": what to say under the flow a language uses, when it is a library item. */
export function currentFlowLine(
  item: LibraryItemView, current: { docHash: string | null | undefined }
): string {
  const n = item.versions.find((v) => v.docHash === current.docHash)?.n;
  return [n ? t('config.flows.version', { n }) : '', item.current && item.current !== current.docHash ? t('config.flows.movingToNewest') : '', sourceLine(item)]
    .filter(Boolean).join(' · ');
}

// ---- review flows (FLOW-1..4) --------------------------------------------------------
// Flows are library items (docs/library.md): a language uses one version of
// one, or steps of its own (a custom flow, core `saveFlowSteps`).

interface FlowUse {
  /** What its flow is called (`deriveFlow(...).name`). */
  flowName: string;
  /** The library item and version it uses; null for its own steps or none. */
  itemId: string | null;
  docHash: string | null;
  steps: FlowStep[];
  /** The language chose a flow (or saved its own steps). */
  chosen: boolean;
}

/** The flow the language uses (FLOW-4). */
export function flowUse(state: LanguageState): FlowUse {
  const flow = deriveFlow(state);
  return { flowName: flowName(state), itemId: flow.itemId, docHash: flow.docHash, steps: flow.steps, chosen: !!state.flow };
}

/**
 * Core's `deriveFlow(...).name` in the language showing: a library flow by
 * its own name (the organization's words), and core's English names for a
 * language's own steps, no flow, and a flow without a name, as the app says them.
 */
export function flowName(state: LanguageState): string {
  const selection = state.flow?.value;
  if (!selection) return t('config.flows.noReviewFlow');
  if (selection.flowId === CUSTOM_FLOW) return t('config.flows.customFlow');
  return selection.name ?? flowTemplate(selection.flowId)?.name ?? t('config.flows.reviewFlow');
}

/** What a language's flow is called: its flow's name, or none yet. */
export function flowLabel(use: Pick<FlowUse, 'flowName' | 'chosen'>): string {
  return use.chosen ? use.flowName : t('config.flows.noneChosen');
}

/** A step in the flow editor; `key` is only for the list, `stepId` is kept from the version it was opened at. */
export interface DraftStep {
  key: string;
  stepId?: string;
  kindIds: string[];
  checkpoint: boolean;
}

/** The editor's starting point: a version's steps. */
export function draftFromDoc(doc: FlowDoc): DraftStep[] {
  return doc.steps.map((s, i) => ({ key: `${s.stepId}#${i}`, stepId: s.stepId, kindIds: [...s.kindIds], checkpoint: !!s.checkpoint }));
}

/** A new flow started from the language's steps as they read now (its own steps made a library flow). */
export function draftFromLanguage(state: LanguageState): DraftStep[] {
  return deriveFlow(state).steps.map((s, i) => ({ key: `${s.id}#${i}`, kindIds: [...s.kindIds], checkpoint: s.checkpoint }));
}

const STEP_ID = /^[^/@\s]+$/;

/**
 * The flow document a draft publishes: empty steps dropped (demo `save`),
 * step ids kept where they were valid and unique, new ones `step1`,
 * `step2`, ...; and every kind its steps use, from the kinds known here, so
 * the flow travels whole (docs/library.md).
 */
export function flowDocFrom(c: { name: string; description: string; language?: string | null; steps: DraftStep[]; kinds: KindDef[] }): FlowDoc {
  const steps = c.steps.filter((s) => s.kindIds.length > 0);
  const taken = new Set<string>();
  const kept = steps.map((s) => {
    const ok = s.stepId !== undefined && STEP_ID.test(s.stepId) && !taken.has(s.stepId);
    if (ok) taken.add(s.stepId!);
    return ok ? s.stepId! : undefined;
  });
  const ids = kept.map((id) => {
    if (id) return id;
    const fresh = nextFieldId(taken, 'step');
    taken.add(fresh);
    return fresh;
  });
  const used = [...new Set(steps.flatMap((s) => s.kindIds))];
  const kinds = used.map((id): KindDef => {
    const k = c.kinds.find((x) => x.id === id) ?? { id, name: fieldLabel(id), description: '', usualReviewer: '' };
    return {
      id: k.id, name: k.name, description: k.description ?? '', usualReviewer: k.usualReviewer ?? '',
      ...(k.withholdsContext ? { withholdsContext: true } : {}), ...(k.produces ? { produces: k.produces } : {})
    };
  });
  return {
    format: 'flow@1', name: c.name.trim(), description: c.description.trim(), ...(c.language ? { language: c.language } : {}), kinds,
    steps: steps.map((s, i) => ({ stepId: ids[i]!, kindIds: [...s.kindIds], ...(s.checkpoint ? { checkpoint: true } : {}) })),
    deps: []
  };
}

export function draftChanged(before: DraftStep[], after: DraftStep[]): boolean {
  const shape = (d: DraftStep[]) => d.map((s) => ({ kindIds: s.kindIds, checkpoint: s.checkpoint }));
  const a = shape(before), b = shape(after);
  return a.length !== b.length || a.some((s, i) => s.checkpoint !== b[i]!.checkpoint || s.kindIds.join('|') !== b[i]!.kindIds.join('|'));
}

export function moveStep<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
