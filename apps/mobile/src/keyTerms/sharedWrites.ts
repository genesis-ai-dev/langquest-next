// The writes the key word screens share (docs/decisions/2026-11-30-shared-key-words.md):
// who may change the organization's shared words, put words in a row of
// words that mean the same thing or take them out, and append to the organization's or the open language's
// log, each saying what it did in a toast, or "Not saved" and why.
import { randomUUID } from 'expo-crypto';
import { commands, inOrgRow, newCommandId, pairRowId, privilegesFor, rowMemberKey, type EventSpec } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { failureMessage } from '../diagnostics/report';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';

/** May this person change the organization's shared words: fill_reference at org scope, in a session that may change things. */
export function mayEditShared(ctx: Ctx): boolean {
  return !!ctx.org.state && privilegesFor(ctx.org.state, ctx.session.actorId).has('fill_reference') && ctx.session.canChange('fill_reference');
}

/** A word put in a row or taken out: a team word is the open language's; any other is a shared word. */
export interface RowWord {
  termId: string;
  team: boolean;
}

/** A new row's id. */
export const newRowId = (): string => `row-${randomUUID()}`;

/**
 * The events that put words in a row, or take them out
 * (docs/decisions/2026-12-07-key-words-in-rows.md). A team word is the
 * open language's to write. A shared word goes in the organization's log
 * for whoever may change the shared words, so every language sees it; else
 * in the open language's, as that language sees it. Shared words put in a
 * row with a team word in the same write, or from a team word's page
 * (`languageOnly`), are the language's too. Taking a shared word
 * out writes where it is in: the organization's log (for whoever may), and
 * the language's when it put the word in, or when the person may not change
 * the organization's.
 */
export function rowWrites(ctx: Ctx, rowId: string, words: readonly RowWord[], joined: boolean, languageOpen: boolean, languageOnly = false): { org: { termId: string }[]; language: string[] } {
  const org = ctx.org.state?.sharedKeyTerms;
  const lang = languageOpen && ctx.language.state ? ctx.language.state.sharedLinks ?? {} as NonNullable<typeof ctx.language.state.sharedLinks> : null;
  const canOrg = mayEditShared(ctx);
  const out = { org: [] as { termId: string }[], language: [] as string[] };
  // Joined with one of the language's own words: the row means something only to that language, so it is all the language's.
  const withTeam = joined && !!lang && (languageOnly || words.some((w) => w.team));
  for (const w of words) {
    if (w.team) { out.language.push(w.termId); continue; }
    if (joined) {
      if ((canOrg || !lang) && !withTeam) out.org.push({ termId: w.termId });
      else out.language.push(w.termId);
      continue;
    }
    const inOrg = inOrgRow(org, rowId, w.termId);
    if (inOrg && canOrg) out.org.push({ termId: w.termId });
    const ownSay = lang?.rows?.[rowMemberKey(rowId, w.termId)]?.value === true || Object.values(lang?.links ?? {}).some((l) => l.value && pairRowId(l.a, l.b) === rowId);
    if (lang && (ownSay || (inOrg && !canOrg))) out.language.push(w.termId);
  }
  return out;
}

/** Put words in a row, or take them out, with what it did in a toast. `languageOpen`: the screen shows the open language's words. `extra` are events of the open language written with them (a new team word). */
export async function setInRow(ctx: Ctx, rowId: string, words: readonly RowWord[], joined: boolean, languageOpen: boolean, message: string, extra: EventSpec[] = [], languageOnly = false): Promise<boolean> {
  const w = rowWrites(ctx, rowId, words, joined, languageOpen, languageOnly);
  if (w.org.length) {
    const done = await inOrg(ctx, 'set key word row', async () => { // i18n-ignore: log label
      for (const x of w.org) await ctx.org.append('v1.OrgKeyTermRowJoined', { rowId, termId: x.termId, joined });
    }, w.language.length || extra.length ? '' : message);
    if (!done) return false;
  }
  if (w.language.length || extra.length) {
    return inLanguage(ctx, 'set key word row', () => [ // i18n-ignore: log label
      ...extra,
      ...(w.language.length ? commands(ctx.language.state!, indexesFor(ctx.language.state!)).joinKeyTermRow({ commandId: newCommandId(ctx.session.actorId, randomUUID()), rowId, termIds: w.language, joined }) : [])
    ], message);
  }
  return true;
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
  if (message) ctx.toast(message);
  return true;
}

