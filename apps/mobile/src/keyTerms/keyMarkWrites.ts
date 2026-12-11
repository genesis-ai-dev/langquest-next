// How the key word screens write. A key word change or a keep
// (keyTermChanges.ts): build the events against the fold and apply them. A
// command the fold refuses says why in a toast; anything else is a fault,
// reported with an id the person can read out. A failed write was already
// shown by ctx.act. The shared words' rows (sharedWrites.ts) and a word's
// fields (fieldWrites.ts) append to the open language's log (inLanguage) or
// the organization's (inOrg), each saying what it did in a toast, or "Not
// saved" and why. Here, in the first visit already, so the two chunks that
// use them do not pull a module of theirs into it (decision 123).
import { CommandError, commands, type Commands, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { commandErrorText } from '../i18n/coreText';
import { indexesFor } from '../sync/indexes';
import { failureMessage, noteExpected, reportError } from '../diagnostics/report';

/** A new command id's random part. */
export const newId = (): string => Crypto.randomUUID();

/** Build and apply; true when it was written. */
export async function writeKeyWordChange(ctx: Ctx, build: (c: Commands) => EventSpec[], message: string): Promise<boolean> {
  const state = ctx.language.state;
  if (!state) return false;
  let specs: EventSpec[];
  try {
    specs = build(commands(state, indexesFor(state)));
  } catch (e) {
    if (e instanceof CommandError) ctx.toast(commandErrorText(e), 'problem');
    else ctx.toast(t('common.somethingWentWrong', { code: reportError('key marks: build command', e) }), 'problem');
    return false;
  }
  if (!specs.length) return true;
  try {
    await ctx.act(specs, message);
    return true;
  } catch (e) {
    noteExpected('key marks: write', e);
    return false;
  }
}

/** Build a write of the open language's log and apply it, with `message` in a toast; a fault says why instead. */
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

/** Append to the organization's log, then say `message` (none for ''); a fault says "Not saved" and why. */
export async function inOrg(ctx: Ctx, where: string, write: () => Promise<void>, message: string): Promise<boolean> {
  try {
    await write();
  } catch (e) {
    ctx.toast(t('common.notSaved', { reason: failureMessage(where, e) }), 'problem');
    return false;
  }
  if (message) ctx.toast(message);
  return true;
}
