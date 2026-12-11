import { CUSTOM_FLOW, DEFAULT_KINDS, flowStepPrefix, flowTemplate, type KindDef } from './record';
import type { LanguageState } from './state';

/**
 * A language's vocabulary and flow (UX demo `domain/record.ts`, ADR-004):
 * the kinds of check it speaks and the steps of the flow in force, read
 * from the fold. Pure.
 */

/**
 * Every kind this language speaks: the shipped vocabulary, overridden or
 * extended by `v1.ReviewKindDefined` (its flow brings the kinds it uses).
 */
export function deriveKinds(state: LanguageState): KindDef[] {
  const out = new Map<string, KindDef>(DEFAULT_KINDS.map((k) => [k.id, k]));
  // Shipped kinds keep their order; the language's own follow by id, so the
  // list never depends on the order events arrived in.
  for (const id of Object.keys(state.reviewKinds).sort()) out.set(id, state.reviewKinds[id]!.value);
  return [...out.values()];
}

export function kindOf(state: LanguageState, kindId: string): KindDef {
  return deriveKinds(state).find((k) => k.id === kindId) ?? { id: kindId, name: humanize(kindId), description: '', usualReviewer: '' };
}

/** A step that makes content (a back translation), by id; none for any other. */
function maker(kinds: readonly KindDef[], id: unknown): KindDef | undefined {
  if (typeof id !== 'string' || id === '') return undefined;
  const k = kinds.find((x) => x.id === id);
  return k?.produces ? k : undefined;
}

/**
 * The step whose newest content this step makes from (record.ts
 * ProducesSpec `from`): a back translation of a back translation, Kabwa to
 * Swahili to English (docs/decisions/2026-12-04-back-translation-in-stages.md).
 * None: it makes from the version. Read only when it names another step that
 * makes content and following the steps never comes back to this one, so a
 * loop reads as made from the version.
 */
export function madeFromStep(kinds: readonly KindDef[], kindId: string): string | undefined {
  const from = maker(kinds, kindId)?.produces?.from;
  if (!maker(kinds, from)) return undefined;
  const seen = new Set<string>([kindId]);
  for (let at: string | undefined = from; at; at = maker(kinds, maker(kinds, at)?.produces?.from)?.id) {
    if (seen.has(at)) return undefined;
    seen.add(at);
  }
  return from;
}

function humanize(id: string): string {
  const s = id.replace(/[_-]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : id;
}

export interface FlowStep {
  id: string;
  kindIds: string[];
  checkpoint: boolean;
}

export interface LanguageFlow {
  /** The flow the language chose: a library flow's version, or `custom`; null when none is chosen. */
  flowId: string | null;
  /** The library flow and version it uses (decision 36). */
  itemId: string | null;
  docHash: string | null;
  name: string;
  steps: FlowStep[];
}

/**
 * The flow in force: the steps under the chosen flow's prefix that were not
 * removed. A language that chose no flow has no steps, so a recorded
 * passage is done ("Collect only" means the same, by choice).
 */
export function deriveFlow(state: LanguageState): LanguageFlow {
  const selection = state.flow?.value ?? null;
  if (!selection) return { flowId: null, itemId: null, docHash: null, name: 'No review flow', steps: [] };
  const prefix = flowStepPrefix(selection.flowId);
  const steps = Object.values(state.flowSteps)
    .map((r) => r.value)
    .filter((d) => d.stepId.startsWith(prefix) && !state.removedSteps[d.stepId])
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : a.stepId < b.stepId ? -1 : 1))
    .map((d) => ({ id: d.stepId, kindIds: [...d.kindIds], checkpoint: d.checkpoint }));
  const name = selection.flowId === CUSTOM_FLOW ? selection.name ?? 'Custom flow' : selection.name ?? flowTemplate(selection.flowId)?.name ?? 'Review flow';
  return { flowId: selection.flowId, itemId: selection.itemId ?? null, docHash: selection.docHash ?? null, name, steps };
}

export function stepName(kinds: KindDef[], step: FlowStep): string {
  return step.kindIds.map((id) => kinds.find((k) => k.id === id)?.name ?? humanize(id)).join(' + ');
}
