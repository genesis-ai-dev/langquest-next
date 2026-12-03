// Writing a key word change or a keep (keyTermChanges.ts): build the events
// against the fold and apply them. A command the fold refuses says why in a
// toast; anything else is a fault, reported with an id the person can read
// out. A failed write was already shown by ctx.act.
import { CommandError, commands, type Commands, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { commandErrorText } from '../i18n/coreText';
import { indexesFor } from '../sync/indexes';
import { noteExpected, reportError } from '../diagnostics/report';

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
