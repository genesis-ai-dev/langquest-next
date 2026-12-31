/** What the assistant hears of the organization's library as it is now (docs/own-content.md, The assistant). */
import { libraryItems, orgLanguages, type LibraryKind, type OrgState } from '@langquest-next/core';

const KIND: Record<LibraryKind, string> = { template: 'content template', flow: 'review flow', versification: 'verse numbering', names: 'names of Bible books', labels: 'names of items', material: 'reference material' };

const ITEMS = 60;
/** What the organization has in its library now, for the start of an outline. Never who its people are. */
export function whatOrgHas(org: OrgState | null): string[] {
  const all = libraryItems(org?.library ?? {}).filter((i) => !i.archived && i.current);
  if (!all.length) return ['Nothing in its library yet.'];
  const own = all.filter((i) => i.source !== 'subscription'), line = (i: (typeof all)[number]) => `${KIND[i.kind]} ${JSON.stringify(i.name.slice(0, 80))}, ${i.source === 'subscription' ? 'from another organization' : `its own, version ${i.versions.length}`}${i.description ? `: ${i.description.replace(/\s+/g, ' ').slice(0, 80)}` : ''}`;
  const shown = [...own, ...all.filter((i) => i.source === 'subscription')].slice(0, ITEMS);
  return [`Languages: ${orgLanguages(org).length}.`, ...shown.map(line), ...(all.length > shown.length ? [`and ${all.length - shown.length} more`] : [])];
}
