// The language a step that makes something makes it in, as an organization's
// language is kept (decision 78): its name, and its languoid in the language
// list when the list has it; a name typed, or picked offline, is linked later
// (docs/decisions/2026-12-08-a-steps-language-links-to-the-language-list.md).
// The Language sheet offers the organization's own languages first, then the
// team's reference languages, then a search. Pure, so it is tested.
import { languageRemoval, orgLanguages, type LanguageInfo, type LanguoidRef, type OrgState, type ProducesSpec } from '@langquest-next/core';
import { sameLanguage } from '../reference/languageCodesModel';

/** A language a step can be made in: its name, and its languoid when it is linked. */
export interface StepLanguage {
  name: string;
  languoid?: LanguoidRef;
}

/** One language the sheet offers. `code` is what it is known by when it is not linked yet (a reference language's code). */
export interface StepLanguageChoice extends StepLanguage {
  key: string;
  code?: string;
}

/** The language a step makes something in now. */
export function stepLanguageOf(produces: Pick<ProducesSpec, 'into' | 'languoid'>): StepLanguage {
  return { name: produces.into, ...(produces.languoid ? { languoid: produces.languoid } : {}) };
}

/** The step's `produces` made in another language: the name, and the link or none. */
export function withStepLanguage(produces: ProducesSpec, language: StepLanguage): ProducesSpec {
  const { languoid: _was, ...rest } = produces;
  return { ...rest, into: language.name, ...(language.languoid ? { languoid: language.languoid } : {}) };
}

/** Lower case, without accents: how names are compared. */
const fold = (s: string) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const codeOf = (l: StepLanguage & { code?: string }) => l.languoid?.code ?? l.code;

/**
 * Are two the same language? By their codes when both have one ("Anglais"
 * and "English" are both eng), else by name.
 */
export function sameStepLanguage(a: StepLanguage & { code?: string }, b: StepLanguage & { code?: string }): boolean {
  const x = codeOf(a), y = codeOf(b);
  if (x && y) return sameLanguage(x, y);
  return fold(a.name) === fold(b.name);
}

/** Is it the same language and kept the same way: same name, same link? Picking it again changes nothing. */
export function sameAsSaved(a: StepLanguage, b: StepLanguage): boolean {
  return a.name === b.name && (a.languoid?.id ?? null) === (b.languoid?.id ?? null) && (a.languoid?.code ?? null) === (b.languoid?.code ?? null);
}

/** An organization's language as a step's language: linked when it is. */
export function orgChoice(l: Pick<LanguageInfo, 'languageId' | 'name' | 'code' | 'languoidId'>): StepLanguageChoice {
  return { key: `org:${l.languageId}`, name: l.name, ...(l.languoidId ? { languoid: { id: l.languoidId, code: l.code.toLowerCase() } } : {}) };
}

/** A reference language, by its code ("swh"), named as the app names it, linked when the list answered for it. */
export function referenceChoice(code: string, name: string, links: Readonly<Record<string, LanguoidRef>>): StepLanguageChoice {
  const languoid = links[code];
  return { key: `ref:${code}`, name, code, ...(languoid ? { languoid } : {}) };
}

/**
 * What the sheet offers, in order: the organization's languages (not the
 * one the step belongs to), then the reference languages that are not one
 * of them, then the language it is in now when it is neither.
 */
export function stepLanguageChoices(opts: {
  current: StepLanguage;
  org: readonly StepLanguageChoice[];
  reference: readonly StepLanguageChoice[];
}): { org: StepLanguageChoice[]; reference: StepLanguageChoice[] } {
  const org = dedupe(opts.org);
  const reference = dedupe(opts.reference).filter((r) => !org.some((o) => sameStepLanguage(o, r)));
  const shown = [...org, ...reference];
  const current = opts.current.name && !shown.some((c) => sameStepLanguage(c, opts.current))
    ? [{ key: 'current', ...opts.current }] : [];
  return { org, reference: [...reference, ...current] };
}

function dedupe(list: readonly StepLanguageChoice[]): StepLanguageChoice[] {
  return list.filter((c, i) => list.findIndex((x) => sameStepLanguage(x, c)) === i);
}

/**
 * The language a new step that makes something is made in: a reference
 * language no other step makes something in yet, else the first, else the
 * language of the version.
 */
export function firstFreeLanguage(reference: readonly StepLanguageChoice[], used: readonly StepLanguage[], fallback: string): StepLanguage {
  const free = reference.find((r) => !used.some((u) => sameStepLanguage(u, r))) ?? reference[0];
  return free ? { name: free.name, ...(free.languoid ? { languoid: free.languoid } : {}) } : { name: fallback };
}

/** The organization's languages a step may be made in: all but removed ones and the one the step belongs to, by name. */
export function orgChoices(org: OrgState | null, except?: string | null): StepLanguageChoice[] {
  return orgLanguages(org).filter((l) => l.languageId !== except && !languageRemoval(org, l.languageId)).map(orgChoice);
}
