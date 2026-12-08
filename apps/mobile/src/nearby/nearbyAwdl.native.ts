import { getStore } from '../storage/store';

/**
 * Whether Apple's direct Wi-Fi (`awdl`) has come up on this iPhone, so the switch's room may use it
 * between two iPhones (docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md,
 * `radiosFor`'s `quiet`). iOS asks its Local Network question the first time a link comes up, and
 * a link comes up only after a yes, so one that did says a next one asks nothing. The switch's room
 * never asks, so until a link has come up, here on Share nearby or under the switch once answered,
 * two iPhones move only events while LangQuest is open, as before. A flag of this phone's own: no
 * time, no teammate. A phone that is reinstalled forgets it, as iOS forgets the answer.
 */

const AWDL_KEY = 'nearbyAwdl';

/** Whether a link over Apple's direct Wi-Fi has come up on this phone before. */
export async function awdlAnswered(): Promise<boolean> {
  return (await (await getStore()).meta(AWDL_KEY)) === 'true';
}

/** A session's link was Apple's direct Wi-Fi: kept, once. */
export async function noteAwdlLink(linkKind: string | null): Promise<void> {
  if (linkKind !== 'awdl') return;
  const store = await getStore();
  if ((await store.meta(AWDL_KEY)) !== 'true') await store.setMeta(AWDL_KEY, 'true');
}
