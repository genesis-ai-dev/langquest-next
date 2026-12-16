// One check's writes (screens/checks.tsx, OneCheck; decisions.md 91, 130, 146,
// docs/decisions/2026-12-04-back-translation-in-stages.md): a help linked or
// taken off, a note written as a help, who checks what a step makes, the
// language it makes it in, what it makes it from and what a check hears.
// Imported by the checks screen only, so it stays in its lazy web chunk;
// checkActions.ts is also the first visit's, through the list of checks.
import { newCommandId, checkHelpSpecs, commands, kindOf, madeFromStep, type CheckHelp, type EventSpec, type KindDef, type LanguageState, type ProducesSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { failureMessage } from '../diagnostics/report';
import { checkName } from '../flows/kindsModel';
import { newKindId } from '../reference/model';
import { checkedBy, groupOf, nextChecker, type CheckRow } from './model';
import { saveRows } from './checkActions';
import { made, reviewLabel } from './stepNames';
import { sameAsSaved, stepLanguageOf, withStepLanguage, type StepLanguage } from './stepLanguageModel';

/** The check a page is about: its id and definition, every kind, the list's rows and its place there, its name and the language's. */
export interface OneCheck { kindId: string; kind: KindDef; known: KindDef[]; rows: CheckRow[]; i: number; name: string; language: string }

/** What one check's page writes, each saved as it is made. */
export function oneCheckActions(ctx: Ctx, one: OneCheck) {
  const { kindId, kind, known, rows, i, name, language } = one;

  async function setHelp(help: CheckHelp, linked: boolean, before: EventSpec[] = []) {
    const s = ctx.language.state;
    if (!s) return;
    const commandId = newCommandId(ctx.session.actorId, Crypto.randomUUID());
    const specs = [...before, ...checkHelpSpecs(s, { commandId, kindId, help, linked })];
    if (!specs.length) return;
    // No Undo: the help is put back from Add a help (no timed undo toasts, Caleb 2026-10-16).
    await ctx.act(specs, linked ? t('checks.helpAdded', { check: name }) : t('checks.helpRemoved', { check: name })).catch(() => {});
  }

  async function writeNote(w: { title: string; text: string }) {
    const s = ctx.language.state;
    if (!s) return;
    const materialId = `note-${Crypto.randomUUID()}`;
    let define: EventSpec[];
    try {
      define = commands(s, indexesFor(s)).defineMaterial({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), materialId, kind: 'note', title: w.title, scope: {}, fields: [{ fieldId: 'body', text: w.text }] });
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: failureMessage('write note', e) }), 'problem'); // i18n-ignore: log label
      return;
    }
    await setHelp({ materialId }, true, define);
  }

  /** Who listens to what this check makes: another check, or a new check of its own right after it. */
  function setCheckedBy(target: string | 'own') {
    const s = ctx.language.state;
    if (!s || !kind.produces) return;
    const c = commands(s, indexesFor(s));
    const ownName = reviewLabel(made(known, kindId, language));
    const own = target === 'own' ? { id: newKindId(ownName, known.map((k) => k.id)), name: ownName } : null;
    const checkedBy = own ? own.id : target;
    const before = [
      ...(own ? c.defineKind({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId: own.id, name: own.name, description: '', usualReviewer: '' }) : []),
      ...c.defineKind({
        commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId, name: kind.name, description: kind.description, usualReviewer: kind.usualReviewer,
        ...(kind.withholdsContext ? { withholdsContext: true } : {}), produces: { ...kind.produces, checkedBy }
      })
    ];
    // A check of its own goes right after this check's step.
    const group = groupOf(rows, i);
    const next = own ? [...rows.slice(0, group.at(-1)! + 1), { kindId: own.id, together: false, checkpoint: false }, ...rows.slice(group.at(-1)! + 1)] : rows;
    void saveRows(ctx, next, t('checks.saved', { language }), before);
  }
  /** The language a step that makes something makes it in (decisions.md 146): a back translation's. */
  function setInto(into: StepLanguage) {
    const s = ctx.language.state;
    if (!s || !kind.produces || sameAsSaved(into, stepLanguageOf(kind.produces))) return;
    const c = commands(s, indexesFor(s));
    const produces = withStepLanguage(kind.produces, into);
    const specs = [...c.defineKind({
      commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId, name: kind.name, description: kind.description, usualReviewer: kind.usualReviewer,
      ...(kind.withholdsContext ? { withholdsContext: true } : {}), produces
    }), ...renameOwnCheck(s, produces)];
    void ctx.act(specs, t('checks.into.saved', { check: name, language: into.name })).catch(() => {});
  }
  /**
   * Its check's name follows its languages while it is still the name the app gave it ("Review Swahili to English
   * back translation" becomes "Review Swahili to French back translation"); a name someone typed stays.
   */
  function renameOwnCheck(s: LanguageState, produces: ProducesSpec): EventSpec[] {
    const by = kindOf(s, kind.produces!.checkedBy);
    const was = reviewLabel(made(known, kindId, language));
    const now = reviewLabel(made(known.map((k) => (k.id === kindId ? { ...k, produces } : k)), kindId, language));
    // Capitals aside: names kept before languages lost theirs in a sentence ("… vers Anglais") are still the app's.
    if (by.name.toLowerCase() !== was.toLowerCase() || now === was) return [];
    return commands(s, indexesFor(s)).defineKind({
      commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId: by.id, name: now, description: by.description, usualReviewer: by.usualReviewer,
      ...(by.withholdsContext ? { withholdsContext: true } : {}), ...(by.produces ? { produces: by.produces } : {})
    });
  }
  /** What this step makes from (docs/decisions/2026-12-04-back-translation-in-stages.md): the version, or the content of a step before it. */
  function setFrom(from: string | null) {
    const s = ctx.language.state;
    if (!s || !kind.produces || (madeFromStep(known, kindId) ?? null) === from) return;
    const { from: _was, ...rest } = kind.produces;
    const produces = from ? { ...rest, from } : rest;
    const specs = [...commands(s, indexesFor(s)).defineKind({
      commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId, name: kind.name, description: kind.description, usualReviewer: kind.usualReviewer,
      ...(kind.withholdsContext ? { withholdsContext: true } : {}), produces
    }), ...renameOwnCheck(s, produces)];
    void ctx.act(specs, from ? t('checks.madeFrom.saved', { check: name, what: checkName(from, known) }) : t('checks.madeFrom.savedVersion', { check: name })).catch(() => {});
  }
  /**
   * What this check hears beside the version (docs/decisions/2026-12-04-back-translation-in-stages.md): what a step
   * that makes something made, or nothing more. A step that makes something always has a check: one this check
   * stops hearing goes to the next check after it, or to a new check of its own right after it.
   */
  function setHears(target: string | null) {
    const s = ctx.language.state;
    if (!s) return;
    const now = checkedBy(known, kindId).map((k) => k.id);
    if (target === null ? now.length === 0 : now.length === 1 && now[0] === target) return;
    const c = commands(s, indexesFor(s));
    const redefine = (id: string, produces: ProducesSpec) => {
      const k = kindOf(s, id);
      return c.defineKind({
        commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId: id, name: k.name, description: k.description, usualReviewer: k.usualReviewer,
        ...(k.withholdsContext ? { withholdsContext: true } : {}), produces
      });
    };
    let next = rows;
    const specs: EventSpec[] = [];
    let taken = known.map((k) => k.id);
    for (const m of now.filter((id) => id !== target)) {
      let to = nextChecker(known, next, m, kindId);
      if (!to) {
        const ownName = reviewLabel(made(known, m, language));
        to = newKindId(ownName, taken);
        taken = [...taken, to];
        specs.push(...c.defineKind({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), kindId: to, name: ownName, description: '', usualReviewer: '' }));
        const group = groupOf(next, next.findIndex((r) => r.kindId === m));
        next = [...next.slice(0, group.at(-1)! + 1), { kindId: to, together: false, checkpoint: false }, ...next.slice(group.at(-1)! + 1)];
      }
      specs.push(...redefine(m, { ...kindOf(s, m).produces!, checkedBy: to }));
    }
    if (target) specs.push(...redefine(target, { ...kindOf(s, target).produces!, checkedBy: kindId }));
    void saveRows(ctx, next, target ? t('checks.hears.saved', { check: name, what: checkName(target, known) }) : t('checks.hears.savedVersion', { check: name }), specs);
  }
  return { setHelp, writeNote, setCheckedBy, setInto, setFrom, setHears };
}
