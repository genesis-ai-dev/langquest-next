// The writes of key-word fields (docs/decisions/2026-11-30-key-word-fields.md):
// a field's switch, a new field and its choices, at the organization (its
// stream) or in a language (core's commands); and a word's values. Each says
// what it did in a toast, or "Not saved" and why.
import { randomUUID } from 'expo-crypto';
import { commands, newCommandId, type EventSpec, type KeyTermField, type KeyTermFieldKind } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { failureMessage } from '../diagnostics/report';
import { fieldName, shownWrite, type ChoiceDraft } from './fieldsModel';

export const newFieldId = (): string => `f-${randomUUID()}`;
export const newChoiceId = (): string => `o-${randomUUID()}`;

async function inLanguage(ctx: Ctx, where: string, build: () => EventSpec[], message: string): Promise<boolean> {
  let specs: EventSpec[];
  try {
    specs = build();
  } catch (e) {
    ctx.toast(failureMessage(where, e), 'problem');
    return false;
  }
  if (specs.length === 0) return true;
  try {
    await ctx.act(specs, message);
    return true;
  } catch {
    // ctx.act has already said "Not saved" and why.
    return false;
  }
}

async function inOrg(ctx: Ctx, where: string, writes: () => Promise<void>, message: string): Promise<boolean> {
  try {
    await writes();
  } catch (e) {
    ctx.toast(t('common.notSaved', { reason: failureMessage(where, e) }), 'problem');
    return false;
  }
  if (message) ctx.toast(message);
  return true;
}

const state = (ctx: Ctx) => {
  const s = ctx.language.state;
  if (!s) throw new Error('no language open'); // i18n-ignore: a fault, not a refusal
  return s;
};

/** Turn a field on or off: for every language at the organization, or for this language. */
export function toggleField(ctx: Ctx, f: KeyTermField, languageView: boolean): Promise<boolean> {
  const w = shownWrite(f, languageView);
  const name = fieldName(f);
  const message = f.shown ? t('keyWordFields.toast.hidden', { name }) : t('keyWordFields.toast.shown', { name });
  if (w.to === 'org') return inOrg(ctx, 'show key word field', () => ctx.org.append('v1.OrgKeyTermFieldShown', w.payload), message); // i18n-ignore: log label
  const commandId = newCommandId(ctx.session.actorId, randomUUID());
  return inLanguage(ctx, 'show key word field', () => commands(state(ctx), indexesFor(state(ctx))).showKeyTermField({ commandId, ...w.payload }), message); // i18n-ignore: log label
}

/** A new field with its first choices. */
export function addField(ctx: Ctx, languageView: boolean, c: { name: string; kind: KeyTermFieldKind; choices: readonly ChoiceDraft[] }): Promise<boolean> {
  const fieldId = newFieldId();
  const name = c.name.trim();
  const choices = c.kind === 'choice' || c.kind === 'choices' ? c.choices.filter((o) => o.label.trim()) : [];
  const message = t('keyWordFields.toast.added', { name });
  if (!languageView) {
    return inOrg(ctx, 'add key word field', async () => { // i18n-ignore: log label
      await ctx.org.append('v1.OrgKeyTermFieldDefined', { fieldId, name, kind: c.kind });
      for (const o of choices) await ctx.org.append('v1.OrgKeyTermFieldOptionSet', { fieldId, optionId: o.optionId, label: o.label.trim(), removed: false });
    }, message);
  }
  const commandId = newCommandId(ctx.session.actorId, randomUUID());
  return inLanguage(ctx, 'add key word field', () => commands(state(ctx), indexesFor(state(ctx))).defineKeyTermField({ // i18n-ignore: log label
    commandId, fieldId, name, kind: c.kind, options: choices.map((o) => ({ optionId: o.optionId, label: o.label }))
  }), message);
}

/** Rename a field, and add, rename or take off its choices, where it was made. */
export function saveField(ctx: Ctx, f: KeyTermField, languageView: boolean, c: { name: string; choices: readonly ChoiceDraft[] }): Promise<boolean> {
  const name = c.name.trim();
  const before = new Map(f.options.map((o) => [o.optionId, o.label]));
  const kept = c.choices.filter((o) => o.label.trim());
  const changed = kept.filter((o) => before.get(o.optionId) !== o.label.trim());
  const removed = f.options.filter((o) => !kept.some((k) => k.optionId === o.optionId));
  const message = t('keyWordFields.toast.saved', { name });
  if (!languageView) {
    return inOrg(ctx, 'save key word field', async () => { // i18n-ignore: log label
      if (name && name !== f.name) await ctx.org.append('v1.OrgKeyTermFieldDefined', { fieldId: f.fieldId, name, kind: f.kind as KeyTermFieldKind });
      for (const o of changed) await ctx.org.append('v1.OrgKeyTermFieldOptionSet', { fieldId: f.fieldId, optionId: o.optionId, label: o.label.trim(), removed: false });
      for (const o of removed) await ctx.org.append('v1.OrgKeyTermFieldOptionSet', { fieldId: f.fieldId, optionId: o.optionId, label: o.label, removed: true });
    }, message);
  }
  return inLanguage(ctx, 'save key word field', () => { // i18n-ignore: log label
    const c2 = commands(state(ctx), indexesFor(state(ctx)));
    const commandId = newCommandId(ctx.session.actorId, randomUUID());
    // One command id for the save, and one suffix for each change in it.
    return [
      ...(name && name !== f.name ? c2.renameKeyTermField({ commandId: `${commandId}:name`, fieldId: f.fieldId, name }) : []),
      ...changed.flatMap((o) => c2.setKeyTermFieldOption({ commandId: `${commandId}:${o.optionId}`, fieldId: f.fieldId, optionId: o.optionId, label: o.label, removed: false })),
      ...removed.flatMap((o) => c2.setKeyTermFieldOption({ commandId: `${commandId}:${o.optionId}`, fieldId: f.fieldId, optionId: o.optionId, label: o.label, removed: true }))
    ];
  }, message);
}

/** A word's value for a field that holds one; '' clears it. */
export function setWordValue(ctx: Ctx, termId: string, f: KeyTermField, value: string): Promise<boolean> {
  const commandId = newCommandId(ctx.session.actorId, randomUUID());
  return inLanguage(ctx, 'set key word value', () => commands(state(ctx), indexesFor(state(ctx))).setKeyTermValue({ commandId, termId, fieldId: f.fieldId, value }), // i18n-ignore: log label
    t('keyWordFields.toast.saved', { name: fieldName(f) }));
}

/** Put one item on a word's field, or take it off. */
export function setWordItem(ctx: Ctx, termId: string, f: KeyTermField, item: string, on: boolean): Promise<boolean> {
  const commandId = newCommandId(ctx.session.actorId, randomUUID());
  return inLanguage(ctx, 'set key word item', () => commands(state(ctx), indexesFor(state(ctx))).setKeyTermItem({ commandId, termId, fieldId: f.fieldId, item, on }), // i18n-ignore: log label
    t('keyWordFields.toast.saved', { name: fieldName(f) }));
}
