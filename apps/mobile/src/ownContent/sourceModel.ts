// The page of an organization's website, app or API (docs/own-content.md):
// which lists are chosen and what a saved address is waiting for. Pure, so
// it is tested with no browser (test/sourceModel.test.ts).
import type { SourceList } from '@langquest-next/own-content';

/** An address the organization keeps, as the database gives it (content_sources_for). */
export interface ContentSource {
  id: string;
  address: string;
  lists: SourceList[];
  daily: boolean;
  /** The saved rules that published its content. */
  rulesId: string | null;
  hasKey: boolean;
  /** Until when the link for the person who has the key works, while it is not used. */
  linkUntil: string | null;
  /** When the look each day saw something new since the last upload. */
  newAt: string | null;
  createdAt: string;
}

/** The same list on another day, whatever it holds now. */
export const listKey = (l: Pick<SourceList, 'kind' | 'url' | 'at' | 'under'>): string => [l.kind, l.url, l.at ?? '', l.under ?? ''].join(' ');

/** What is ticked when an address is looked at: what was chosen last time and is still there; one list alone is the choice. */
export function firstChoice(found: readonly SourceList[], last: readonly SourceList[]): ReadonlySet<string> {
  const before = new Set(last.map(listKey));
  const still = found.map(listKey).filter((k) => before.has(k));
  return new Set(still.length ? still : found.length === 1 ? found.map(listKey) : []);
}

export type SourceState = 'new' | 'key' | 'waiting' | 'plain';

/** The one thing to say about a kept address. */
export function stateOf(s: ContentSource, now: number): SourceState {
  if (s.newAt) return 'new';
  if (s.lists.length) return 'plain';
  if (s.hasKey) return 'key';
  return s.linkUntil && Date.parse(s.linkUntil) > now ? 'waiting' : 'plain';
}

/** The addresses worth a row: one that was only tried is not kept in front of the admin. */
export const shownSources = (all: readonly ContentSource[], now: number): ContentSource[] => all.filter((s) => s.lists.length > 0 || stateOf(s, now) !== 'plain');

export const sameSite = (a: string, b: string): boolean => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };
