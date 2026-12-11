// How the configuration screens run a library write (docs/library.md) and say what came of it.
import { CommandError } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import type { useLibrary } from './useLibrary';
import { failure } from '../config/screenHelpers';

export type Library = ReturnType<typeof useLibrary>;

/** A library action that needs the server says so plainly when offline, instead of reporting a fault. */
export function libraryFailure(where: string, e: unknown): string {
  if (e instanceof Error && !(e instanceof CommandError) && /network|fetch|offline|timed? ?out/i.test(e.message)) {
    return t('common.notConnected');
  }
  return failure(where, e);
}

/** Run a library write, then say what changed; the same control changes it back. True when it was saved. */
export async function libraryAct(ctx: Ctx, where: string, action: () => Promise<unknown>, message: string): Promise<boolean> {
  try {
    await action();
  } catch (e) {
    ctx.toast(t('common.notSaved', { reason: libraryFailure(where, e) }), 'problem');
    return false;
  }
  ctx.toast(message);
  return true;
}
