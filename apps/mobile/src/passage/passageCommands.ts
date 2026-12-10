// How the passage's screens run a core command (screens/passage.tsx and the parts in passage/).
import { CommandError, commands, type Commands, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { commandErrorText } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { edgeFor, type ScreenId } from '../shell/flow';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { noteExpected, reportError } from '../diagnostics/report';
import { edgeAllowed } from '../shell/session';

export const newId = () => Crypto.randomUUID();

/** May this session take the edge from one of these screens to `to` (flow.ts gate)? */
export function canGo(ctx: Ctx, from: ScreenId, to: ScreenId): boolean {
  const edge = edgeFor(from, to);
  return !!edge && edgeAllowed(edge, ctx.session);
}

/**
 * Build a command's events against the fold and apply them. A command the
 * fold refuses says why in a toast instead of throwing; anything else is a
 * fault, reported with an id the person can read out. A failed write was
 * already shown by ctx.act. The toast offers no Undo (decision 134): what is
 * done here is taken back from the record's History (Undo, Withdraw).
 */
export async function perform(ctx: Ctx, build: (c: Commands) => EventSpec[], message: string): Promise<boolean> {
  const state = ctx.language.state;
  if (!state) return false;
  let specs: EventSpec[];
  try {
    specs = build(commands(state, indexesFor(state)));
  } catch (e) {
    if (e instanceof CommandError) ctx.toast(commandErrorText(e), 'problem');
    else ctx.toast(t('common.somethingWentWrong', { code: reportError('passage: build command', e) }), 'problem');
    return false;
  }
  try {
    await ctx.act(specs, message);
    return true;
  } catch (e) {
    // ctx.act already said "Not saved"; only the caller's busy state is left to reset.
    noteExpected('passage: write', e);
    return false;
  }
}
