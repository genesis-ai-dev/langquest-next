// What the configuration screens (screens/config.tsx and the parts it draws: flows/, library/, reference/,
// keyTerms/) share: how long lists grow, how a failure is said, and the names and counts they show.
import { languageName, type EventSpec, type LibraryDoc, type VersificationDoc } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import type { useLibraryDocs } from '../library/useLibrary';
import { failureMessage } from '../diagnostics/report';

/** Long lists grow 25 at a time (ADR-009). */
export const STEP = 25;

/**
 * What to say when something fails (error-tracking): a command's own reason,
 * or, for a fault, a code a tester can read out, having reported it.
 */
export const failure = failureMessage;

/**
 * Build a core command's events and hand them to `ctx.act`. A command that
 * refuses (CommandError) is said in a toast; ctx.act says "Not saved" and
 * why by itself, so nothing is said twice. True when it was saved.
 */
export async function actCommand(ctx: Ctx, where: string, build: () => EventSpec[], message: string): Promise<boolean> {
  let specs: EventSpec[];
  try {
    specs = build();
  } catch (e) {
    ctx.toast(failure(where, e), 'problem');
    return false;
  }
  try {
    await ctx.act(specs, message);
    return true;
  } catch {
    // ctx.act has already said "Not saved" and why.
    return false;
  }
}

/** A section's name and how many it holds: "Questions · 3". */
export function withCount(label: string, n: number): string {
  return `${label} · ${formatNumber(n)}`;
}

/** Names in a run ("Luke 15, Ruth 1"), with the separator of the language showing. */
export function listOf(items: string[]): string {
  return items.join(t('config.listJoin'));
}

/** What a view without a language covers: the organization, which holds its languages directly (decision 63). */
export function orgName(ctx: Ctx): string {
  return ctx.org.state?.org?.value.name ?? t('config.unnamedOrg');
}

/** The open language's name, or null when the organization has none yet. */
export function openLanguageName(ctx: Ctx): string | null {
  const id = ctx.language.languageId;
  return id ? languageName(ctx.org.state, id) : null;
}

/** The versification a study or material document names, by name, once loaded. */
export function versificationNameOf(docs: ReturnType<typeof useLibraryDocs>, doc: LibraryDoc | null): string | null {
  const hash = doc && 'versification' in doc && typeof doc.versification === 'string' ? doc.versification : null;
  return hash ? docs.get<VersificationDoc>(hash)?.name ?? null : null;
}
