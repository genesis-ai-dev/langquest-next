import { certificateSignedAt } from '@langquest-next/core/nearby';
import { LanguageFiles } from '@langquest-next/sync';
import { nearbyFirstDayWithin, nearbyKeepOf } from '@langquest-next/sync/nearby';
import { installKey } from '../server/nearbyKey';
import { getStore } from '../storage/store';
import type { NearbyLanguage } from '../sync/useLanguage';
import { readChains } from './nearbyPhone.native';
import { nearbyNamesOf } from './nearbyRun.native';
import { NEARBY_OPEN_FRESH_MS } from './nearbyRunModel';
import { lastSessionKey, lastSessionsAfter, lastSessionsKept, parseLastSessions, sessionOutcomeOf, type LastSession, type SessionEndLike } from './lastSessionModel';
import type { QuietFacts } from './quietUntilModel';
import { onlyOnThisPhone, wallOf, type CarryFacts } from './readyToCarryModel';

/**
 * What Ready to carry reads from the open language's store (docs/nearby-sync-plan.md 5.8): the
 * vector's signers, the holdings, the batches held with their authors and clocks, `nearbyNames`,
 * whether pulled rows wait for the Worker to vouch for them, and the clock of the newest row this
 * phone has from the server. Read only while Share nearby is open: on opening, after each session,
 * and at "Up to date". Nothing here is written.
 */
export type StoredCarryFacts = Pick<CarryFacts, 'myKey' | 'names' | 'vectorKeys' | 'holdings' | 'batches' | 'pulledUnshared' | 'lastOnlineMs' | 'onServer'>;

export async function carryFactsOf(language: NearbyLanguage, orgId: string, languageId: string): Promise<StoredCarryFacts> {
  const { client } = language;
  const store = await getStore();
  const keep = nearbyKeepOf(client, { orgId, streamId: languageId });
  const [key, names, holdings, have, batches, attested, inspection] = await Promise.all([
    installKey(), nearbyNamesOf(language, orgId), keep.holdings(), client.nearbyHave(), store.batchKeys(orgId, languageId),
    client.nearbyMeta(`nearbyAttested:${orgId}/${languageId}`), client.inspect()
  ]);
  const vouched = Math.max(Number(attested ?? 0) || 0, inspection.checkpointSeq ?? 0);
  // A holdings entry is what a phone last said; a file the server has stored since needs no carrying (5.6).
  const named = [...new Set([...holdings.values()].flatMap((e) => e.files))];
  const plan = named.length ? await new LanguageFiles(client, store, orgId, languageId).plan({ hashes: named }) : null;
  const onServer = plan ? named.filter((h) => plan.verdict(h)?.stored === true) : [];
  const [newest] = have.cursor > 0 ? await store.confirmedAfter(orgId, languageId, have.cursor - 1, 1) : [];
  return {
    myKey: key?.publicKey ?? null,
    names,
    vectorKeys: [...have.vector.keys()],
    holdings,
    batches,
    pulledUnshared: have.cursor > vouched,
    onServer: new Set(onServer),
    lastOnlineMs: wallOf(newest?.event.hlc ?? null)
  };
}

/**
 * Me's reminder on Sync and offline's row (docs/nearby-sync-plan.md 15.5): how many of this
 * person's recordings waiting to upload no other phone said it holds. Read only while offline,
 * from the holdings and the session's own unsent list; nothing is written and no radio runs.
 */
export async function onlyHereOf(language: NearbyLanguage, orgId: string, languageId: string, unsent: () => Promise<readonly { hash: string }[]>): Promise<number> {
  const keep = nearbyKeepOf(language.client, { orgId, streamId: languageId });
  const [key, holdings, mine] = await Promise.all([installKey(), keep.holdings(), unsent()]);
  return onlyOnThisPhone(mine.map((ref) => ref.hash), holdings, key?.publicKey ?? null);
}

/**
 * Notes how a session with a teammate ended (`nearbyLast`, docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md):
 * on Share nearby and while LangQuest is open, never on a phone with a cover, which the caller checks.
 * A teammate busy with someone else, or one this phone never learned, notes nothing.
 */
export async function noteLastSession(language: NearbyLanguage, orgId: string, languageId: string, report: SessionEndLike, nowMs = Date.now()): Promise<void> {
  const outcome = sessionOutcomeOf(report);
  if (!outcome) return;
  const key = lastSessionKey(orgId, languageId);
  const next = lastSessionsAfter(parseLastSessions(await language.client.nearbyMeta(key)), outcome, nowMs);
  await language.client.writeNearbyMeta({ [key]: JSON.stringify(next) });
}

/** Each teammate's last session, by person, with every time older than 14 days forgotten here and in the store. */
export async function lastSessionsOf(language: NearbyLanguage, orgId: string, languageId: string, nowMs = Date.now()): Promise<ReadonlyMap<string, LastSession>> {
  const key = lastSessionKey(orgId, languageId);
  const all = parseLastSessions(await language.client.nearbyMeta(key));
  const kept = lastSessionsKept(all, nowMs);
  if (JSON.stringify(kept) !== JSON.stringify(all)) await language.client.writeNearbyMeta({ [key]: JSON.stringify(kept) });
  return new Map(kept.map((e) => [e.profileId, e]));
}

/** Whose certificate a holdings entry carries: its first link's person, as the door checked it on the way in. */
function holderOf(chain: readonly unknown[]): string | null {
  const first = chain[0] as { kind?: unknown; body?: { profileId?: unknown } } | undefined;
  return first?.kind === 'worker@1' && typeof first.body?.profileId === 'string' ? first.body.profileId : null;
}

/**
 * Share nearby's Teammates list's dates while LangQuest is open (docs/nearby-sync-plan.md 15.8,
 * `quietUntilOf`): this person's certificate for the organization, each teammate's as their
 * holdings entry carries it, and the days met on Share nearby. Reading the days forgets any past
 * the window, as Hello would; nothing else is written.
 */
export async function quietFactsOf(language: NearbyLanguage, actorId: string, orgId: string, languageId: string): Promise<QuietFacts> {
  const keep = nearbyKeepOf(language.client, { orgId, streamId: languageId });
  const now = language.client.nearbyHelloNow;
  const [chains, holdings, met] = await Promise.all([readChains(actorId), keep.holdings(), keep.met(nearbyFirstDayWithin(now, NEARBY_OPEN_FRESH_MS))]);
  const mine = chains[orgId];
  const theirs: { profileId: string; signedAt: number }[] = [];
  for (const entry of holdings.values()) {
    const profileId = holderOf(entry.chain);
    const signedAt = certificateSignedAt(entry.chain);
    if (profileId !== null && signedAt !== null) theirs.push({ profileId, signedAt });
  }
  return { windowMs: NEARBY_OPEN_FRESH_MS, mySignedAt: mine ? certificateSignedAt(mine) : null, theirs, met };
}
