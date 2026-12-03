// The writes the key word screens share (docs/decisions/2026-11-30-shared-key-words.md):
// who may change the organization's shared words, link a language's word to
// a shared word, and append to the organization's or the open language's
// log, each saying what it did in a toast, or "Not saved" and why.
import { randomUUID } from 'expo-crypto';
import { commands, newCommandId, privilegesFor, type EventSpec, type SharedKeyTerm } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { failureMessage } from '../diagnostics/report';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { languageNameToWrite } from './sharedLanguageNames';

/** May this person change the organization's shared words: fill_reference at org scope, in a session that may change things. */
export function mayEditShared(ctx: Ctx): boolean {
  return !!ctx.org.state && privilegesFor(ctx.org.state, ctx.session.actorId).has('fill_reference') && ctx.session.canChange('fill_reference');
}

/** Link the open language's word to a shared word, or take the link off. */
export function linkOwn(ctx: Ctx, termId: string, shared: SharedKeyTerm | null, linked: boolean): Promise<boolean> {
  const own = ctx.language.state?.keyTerms[termId]?.term ?? '';
  return inLanguage(ctx, 'link key word', () => commands(ctx.language.state!, indexesFor(ctx.language.state!)).linkSharedKeyTerm({ // i18n-ignore: log label
    commandId: newCommandId(ctx.session.actorId, randomUUID()), termId, sharedTermId: shared?.termId ?? '', linked
  }), linked ? t('sharedWords.toast.linked', { a: own, b: shared?.term ?? '' }) : t('sharedWords.toast.unlinked'));
}

export async function inLanguage(ctx: Ctx, where: string, build: () => EventSpec[], message: string): Promise<boolean> {
  let specs: EventSpec[];
  try {
    if (!ctx.language.state) throw new Error('no language open'); // i18n-ignore: a fault, not a refusal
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

export async function inOrg(ctx: Ctx, where: string, write: () => Promise<void>, message: string): Promise<boolean> {
  try {
    await write();
  } catch (e) {
    ctx.toast(t('common.notSaved', { reason: failureMessage(where, e) }), 'problem');
    return false;
  }
  ctx.toast(message);
  return true;
}

/**
 * Add or change a shared word in the organization's log. A word in a
 * language picked from the language list or typed in names that language
 * first, so every phone reads its name, offline too.
 */
export async function defineShared(ctx: Ctx, payload: { termId: string; language: string; term: string; gloss: string }): Promise<void> {
  const name = languageNameToWrite(ctx.org.state, payload.language);
  if (name) await ctx.org.append('v1.OrgKeyTermLanguageNamed', { language: payload.language, name });
  await ctx.org.append('v1.OrgKeyTermDefined', payload);
}
