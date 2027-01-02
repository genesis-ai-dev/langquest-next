import type { EventSpec } from '@langquest-next/core';
import { noteExpected } from '../diagnostics/report';
import { storedLanguage } from './storedLanguage';

/**
 * Write events into a language's stream this phone does not have open: a
 * new language's own stream (docs/decisions.md 37, 63), started from the
 * organization before anyone opens it. The events go into this phone's log
 * like any others and are sent now if the phone is connected; otherwise the
 * language's own sync sends them when it is opened.
 */
export async function appendToLanguage(c: { orgId: string; languageId: string; actorId: string; specs: EventSpec[] }): Promise<void> {
  const client = await storedLanguage(c);
  await client.load();
  await client.appendMany(c.specs);
  // The passages' lines are written now, not after the language may have been opened.
  await client.settleLines();
  // Best effort: offline is fine, the events are kept.
  await client.push().catch((e: unknown) => noteExpected('new language push', e));
}
