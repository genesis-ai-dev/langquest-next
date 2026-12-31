import type { OrgState } from '@langquest-next/core';
import { certRequestText, checkChain, nearbyBytes, parseRevocationList, passText, signedBy } from '@langquest-next/core/nearby';
import { ensureDeviceId } from '@langquest-next/sync';
import * as Crypto from 'expo-crypto';
import { noteExpected } from '../diagnostics/report';
import { requestCertificate } from '../server/nearby';
import { ensureInstallKey, installKey, replaceInstallKey, type InstallKey } from '../server/nearbyKey';
import { keepFindKeys } from '../server/lock';
import { readFindKeys } from '../server/nearbySecrets';
import { getStore } from '../storage/store';
import { keepHoldChoice } from './holdChoice';
import { nobleSha256, nobleVerify, signWith } from './nearbyCryptoModel';
import { nearbyFlag } from './nearbyFlag';
import {
  askReason, certificateAnswerOf, chainsForOrgs, findKeysAfterAnswer, findKeysForOrgs, holdChoiceOf, languagesToName, membershipMarkOf, nearbyOpenOrgsOf, nearbyOrgsOf,
  openSwitchOf, parseAskRecord, parseFindKeys, parseOpenOrgs, passesForOrgs, type AskRecord, type FindKeys, type HeldChains, type HeldPass
} from './nearbyModel';
import { forgetAllChains, keepChains, keepPasses, keepRevoked, readChains, readPasses, readRevoked, ROOT_KEYS } from './nearbyPhone.native';

/**
 * A phone's nearby identity, kept current after each organization pull (docs/nearby-sync-plan.md
 * 5.5, 5.10, 5.12; `useNearbyIdentity`). With the flag `get_user_state` gave this run it drops,
 * with no call, the person's chains and discovery keys of any organization no longer on. While
 * one is on it makes the install key if there is none, and asks the Worker for a certificate when
 * `askReason` says (once a day, a membership change, a newer revocation list, an organization on
 * with no chain, the first time a language opens with no key). What comes back is checked against
 * the Worker's public keys before anything is kept. It also keeps which organizations share while
 * LangQuest is open (15.6), since that mode runs only offline, where the flag is not heard.
 * Nothing here logs a key.
 */

export interface IdentityInput {
  actorId: string;
  orgId: string;
  org: OrgState | null;
  languageId: string | null;
}

const askKey = (profileId: string) => `nearbyCertAsked:${profileId}`;
const openOrgsKey = (profileId: string) => `nearbyOpenOrgs:${profileId}`;
const OPEN_KEY = 'nearbyOpen';

/**
 * Reasons answered this run, or being asked, so an answer that cannot settle them does not ask again at every check. A
 * call that got no answer takes its reasons out again (`refresh`), or a language whose key it missed had none until the
 * app started again, while Share nearby said to connect once (Carl, 2026-12-21).
 */
const askedThisRun = new Set<string>();

/** Each tag above is `<reason>:<actorId>:...`. */
function forgetAskedBy(actorId: string): void {
  for (const tag of askedThisRun) if (tag.split(':')[1] === actorId) askedThisRun.delete(tag);
}

let turn: Promise<void> = Promise.resolve();

/**
 * People whose certificate the server would not sign this run because they set up too many new
 * phones today (a 429 saying `limited`), so Sync's row says so rather than vanishing (Carl,
 * 2026-11-19, `nearbyRowShown`). Not kept on the device: the next answer settles it either way.
 */
const limitedNow = new Set<string>();
const heldListeners = new Set<() => void>();
const heldChanged = () => { for (const hear of heldListeners) hear(); };

export function certificateLimited(actorId: string): boolean {
  return limitedNow.has(actorId);
}

/** Be told when what this phone holds for nearby sync may have changed, or the limit did. Returns the unsubscribe. */
export function onNearbyHeld(hear: () => void): () => void {
  heldListeners.add(hear);
  return () => { heldListeners.delete(hear); };
}

function noteLimited(actorId: string, limited: boolean): void {
  if (limited === limitedNow.has(actorId)) return;
  if (limited) limitedNow.add(actorId);
  else limitedNow.delete(actorId);
}

/**
 * One refresh at a time; a failure is noted and costs nothing but the call. Each one ends by telling who listens. False
 * when it asked and got no answer, so it is worth asking again.
 */
export function refreshNearbyIdentity(input: IdentityInput): Promise<boolean> {
  const run = turn.then(() => refresh(input)).catch((e: unknown) => { noteExpected('nearby identity', e); return false; }).finally(heldChanged);
  turn = run.then(() => undefined);
  return run;
}

/** Whether this phone holds teammates' recordings, by its cover alone (`holdChoiceOf`), where `openLanguage` reads it (5.6). Async as it was. */
export async function refreshHoldChoice(worn: boolean): Promise<void> {
  keepHoldChoice(holdChoiceOf(worn));
}

/**
 * The organizations where this person's phone shares while LangQuest is open (15.6), the ones with
 * `nearby` on as the server last said: kept on the phone, since the mode runs only offline. A
 * turn-off reaches it the next time the phone is online. A certificate held counts too: until the
 * server's next answer, the list a phone kept before there was one feature names only the
 * organizations that had `nearby_open`, and the server takes back an organization's certificates
 * when it turns `nearby` off there (`refresh`, docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md).
 */
export async function nearbyOpenOrgs(actorId: string): Promise<Set<string>> {
  const [kept, chains] = await Promise.all([getStore().then((store) => store.meta(openOrgsKey(actorId))), readChains(actorId)]);
  return new Set([...parseOpenOrgs(kept), ...Object.keys(chains)]);
}

/**
 * A newcomer's organizations that share while LangQuest is open, from the inviter's grant (14.1,
 * Carl 2026-11-24): added to what the phone keeps, until the server's first answer replaces it
 * (`refresh`).
 */
export async function keepOpenOrgsFromJoin(profileId: string, orgIds: readonly string[]): Promise<void> {
  const store = await getStore();
  const kept = parseOpenOrgs(await store.meta(openOrgsKey(profileId)));
  const next = JSON.stringify([...new Set([...kept, ...orgIds])].sort());
  if (await store.meta(openOrgsKey(profileId)) !== next) await store.setMeta(openOrgsKey(profileId), next);
  heldChanged();
}

/** The Share nearby switch, as pressed on this phone; off until pressed (`openSwitchOf`). */
export async function nearbyOpenSwitch(): Promise<boolean> {
  return openSwitchOf(await (await getStore()).meta(OPEN_KEY));
}

/** The row pressed: written as pressed, and whoever listens is told, so the mode stops or starts at once. */
export async function pressOpenSwitch(on: boolean): Promise<void> {
  await (await getStore()).setMeta(OPEN_KEY, on ? 'true' : 'false');
  heldChanged();
}

const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

/** The languages of the organization open here that this phone has opened: a cursor here says it pulled them (decision 37). */
async function openedLanguages(input: IdentityInput): Promise<string[]> {
  const store = await getStore();
  const out = new Set<string>(input.languageId ? [input.languageId] : []);
  for (const languageId of Object.keys(input.org?.languages ?? {})) {
    if (await store.cursor(input.orgId, languageId) > 0) out.add(languageId);
  }
  return [...out];
}

/** False when a call was due and the Worker did not answer it. */
async function refresh(input: IdentityInput): Promise<boolean> {
  const { actorId, orgId } = input;
  const flag = nearbyFlag(actorId);
  // The server has not said this run: keep everything, and ask nothing.
  if (!flag.features) return true;
  const orgsOn = nearbyOrgsOf(flag.features);
  const openOrgs = JSON.stringify(nearbyOpenOrgsOf(flag.features));
  const kept = await getStore();
  if (await kept.meta(openOrgsKey(actorId)) !== openOrgs) await kept.setMeta(openOrgsKey(actorId), openOrgs);

  const heldChains = await readChains(actorId);
  const chains = chainsForOrgs(heldChains, orgsOn);
  if (!same(chains, heldChains)) await keepChains(actorId, chains);
  const heldPasses = await readPasses(actorId);
  const passes = passesForOrgs(heldPasses, orgsOn);
  if (passes.length !== heldPasses.length) await keepPasses(actorId, passes);
  const heldFind = parseFindKeys(await readFindKeys(actorId));
  const find = findKeysForOrgs(heldFind, orgsOn);
  if (!same(find, heldFind)) await keepFindKeys(actorId, Object.keys(find).length > 0 ? JSON.stringify(find) : null);
  if (orgsOn.size === 0) return true;

  const key = await ensureInstallKey();
  if (!key) return true;
  const store = await getStore();
  const last = parseAskRecord(await store.meta(askKey(actorId)));
  const membership = membershipMarkOf(input.org, actorId);
  const heldRevokedSeqs: Record<string, number> = {};
  for (const org of orgsOn) heldRevokedSeqs[org] = (await readRevoked(org))?.list.seq ?? 0;
  const where = input.languageId ? `${orgId}/${input.languageId}` : null;
  const languageTag = where ? `language:${actorId}:${where}` : null;
  const noChainTag = (org: string) => `noChain:${actorId}:${org}`;
  const revokedTag = (org: string, seq: number) => `revoked:${actorId}:${org}:${seq}`;
  const reason = askReason({
    now: Date.now(), last, orgId, membership, orgsOn,
    // An organization asked for once this run counts as held, so an answer with no chain for it does not ask at every check.
    chainOrgs: new Set([...Object.keys(chains), ...[...orgsOn].filter((org) => askedThisRun.has(noChainTag(org)))]),
    revokedSeqs: Object.fromEntries(Object.entries(flag.revokedSeqs).filter(([org, seq]) => !askedThisRun.has(revokedTag(org, seq)))),
    heldRevokedSeqs,
    languageWithoutKey: !!languageTag && orgsOn.has(orgId) && !find[where!] && !askedThisRun.has(languageTag)
  });
  if (!reason) return true;
  // Whatever the answer says, these were asked for this run; with no answer they were not.
  const asking = [
    ...[...orgsOn].filter((org) => !chains[org]).map(noChainTag),
    ...Object.entries(flag.revokedSeqs).map(([org, seq]) => revokedTag(org, seq)),
    ...(languageTag ? [languageTag] : [])
  ].filter((tag) => !askedThisRun.has(tag));
  for (const tag of asking) askedThisRun.add(tag);
  let answered = false;
  try {
    const languages = languagesToName(find, orgId, await openedLanguages(input), orgsOn);
    answered = await ask(input, key, languages, find, last, membership, false);
  } finally {
    if (!answered) for (const tag of asking) askedThisRun.delete(tag);
  }
  return answered;
}

/**
 * First contact's certificate call (docs/nearby-sync-plan.md 14.1, 6 "The session"): straight
 * after a newcomer's session is adopted, whatever the flag says, because the facts behind the
 * answer are what record the key's first session, and that ends key sign-in (Carl's answer 10).
 * It names the language the newcomer was let into. True once the Worker answered, whatever it
 * said; false for 429 or 503 or an answer it would not send, when it is asked again. Throws
 * `OfflineError` with no connection. It never makes a key: the newcomer's is the one their
 * account names.
 */
export function firstCertificate(input: IdentityInput): Promise<boolean> {
  const run = turn.then(async () => {
    const key = await installKey();
    // i18n-ignore: for diagnostics; no screen shows it
    if (!key) throw new Error('no install key for first contact');
    const store = await getStore();
    const last = parseAskRecord(await store.meta(askKey(input.actorId)));
    const find = parseFindKeys(await readFindKeys(input.actorId));
    const languages = input.languageId ? [`${input.orgId}/${input.languageId}`] : [];
    return ask(input, key, languages, find, last, membershipMarkOf(input.org, input.actorId), false);
  });
  turn = run.then(() => undefined, () => undefined).finally(heldChanged);
  return run;
}

async function ask(input: IdentityInput, key: InstallKey, languages: string[], find: FindKeys, last: AskRecord | null, membership: string, again: boolean): Promise<boolean> {
  const { actorId, orgId } = input;
  const store = await getStore();
  const deviceId = await ensureDeviceId(store, () => Crypto.randomUUID());
  // Proof that this phone holds the key, over a text with no time in it: field clocks are wrong.
  const proof = signWith(key.seed, nearbyBytes('certRequest', certRequestText({ profileId: actorId, deviceId, publicKey: key.publicKey })));
  const call = await requestCertificate({ publicKey: key.publicKey, deviceId, languages, proof });
  // 429 or 503: keep what is held, and ask again at the next check. A 503 is a Worker with no
  // signing key, which never mends by itself, so it is noted: otherwise nearby sync fails silently.
  if (call.kind === 'later') {
    // Each cause its own fixed code, so they arrive apart rather than all as `nearby certificate / Error` (2026-12-04).
    if (call.status === 503) noteExpected('nearby certificate', new Error('the Worker cannot sign certificates yet (503)'), 'http503');
    if (call.limited) noteLimited(actorId, true);
    return false;
  }
  const answer = certificateAnswerOf(call.body);
  if (!answer) { noteExpected('nearby certificate', new Error('an answer the Worker would not send'), 'answer'); return false; }
  noteLimited(actorId, false);

  if (answer.revoked) {
    // This person's key was revoked (a phone marked lost): a new key, and every chain naming the old one goes (5.12).
    if (again) return true;
    const fresh = await replaceInstallKey();
    await forgetAllChains();
    return fresh ? ask(input, fresh, languages, find, last, membership, true) : true;
  }

  // `now: null`: Hello checks expiry against its own clock; a phone's wrong date must not drop a fresh certificate here.
  const usable = async (chain: unknown[], org: string): Promise<string | null> => {
    const verdict = await checkChain(chain, { rootKeys: ROOT_KEYS, orgId: org, now: null, verify: nobleVerify, sha256: nobleSha256, maxLinks: 1 });
    if (!verdict.ok) return verdict.reason;
    // i18n-ignore: for diagnostics; no screen shows it
    return verdict.holder.installKey === key.publicKey && verdict.holder.profileId === actorId ? null : 'a chain for another key or person';
  };
  const held = await readChains(actorId);
  const chains: HeldChains = {};
  // Organizations whose new chain this build cannot check, most often because the Worker's key rotated past
  // it (scripts/nearby-signing-key.sh): as after a 429 or 503, the chain and discovery keys held stay while
  // the held chain still checks. An organization the answer does not name at all goes, as before.
  const keptOrgs = new Set<string>();
  for (const { orgId: org, chain } of answer.chains) {
    const refused = await usable(chain, org);
    if (refused === null) { chains[org] = chain; continue; }
    noteExpected('nearby certificate', new Error(refused), 'chain');
    const before = held[org];
    if (before && await usable(before, org) === null) { chains[org] = before; keptOrgs.add(org); }
  }
  await keepChains(actorId, chains);
  const chainOrgs = new Set(Object.keys(chains));
  // Passes for this person and key, under a root key, in an organization whose chain is held: replaced whole (14.1, 1).
  const passes: HeldPass[] = [];
  for (const held of answer.passes) {
    const { pass } = held;
    const root = ROOT_KEYS.get(pass.kid);
    const mine = pass.body.inviter === actorId && pass.body.inviterKey === key.publicKey;
    if (mine && chainOrgs.has(held.orgId) && !keptOrgs.has(held.orgId) && root && await signedBy(nobleVerify, root, nearbyBytes('pass', passText(pass)), pass.sig)) {
      passes.push(held);
      continue;
    }
    if (!keptOrgs.has(held.orgId)) noteExpected('nearby certificate', new Error('a pass not for this person and key, or not signed by the Worker'), 'pass');
  }
  // An organization whose new chain could not be checked keeps the passes it held, as it keeps its chain.
  for (const held of await readPasses(actorId)) if (keptOrgs.has(held.orgId)) passes.push(held);
  await keepPasses(actorId, passes);
  const nextFind = findKeysAfterAnswer(find, languages, answer.discoveryKeys, chainOrgs, keptOrgs);
  // Dropped if they signed out while the call was out (lock.ts): sign-out sealed what was here then. The answer
  // then settles nothing, so the first check once they are back asks again.
  if (!await keepFindKeys(actorId, Object.keys(nextFind).length > 0 ? JSON.stringify(nextFind) : null)) {
    forgetAskedBy(actorId);
    return true;
  }

  for (const signed of answer.revocations) {
    const root = ROOT_KEYS.get(signed.kid);
    const list = parseRevocationList(signed.text, { orgId: signed.orgId, kid: signed.kid });
    if (!root || !list || !await signedBy(nobleVerify, root, nearbyBytes('revoked', signed.text), signed.sig)) {
      noteExpected('nearby certificate', new Error('a revocation list not signed by the Worker'), 'revocations');
      continue;
    }
    // The highest seq wins: a list only grows.
    if (list.seq > ((await readRevoked(signed.orgId))?.list.seq ?? 0)) await keepRevoked(signed);
  }

  const record: AskRecord = { at: Date.now(), memberships: { ...(last?.memberships ?? {}), [orgId]: membership } };
  await store.setMeta(askKey(actorId), JSON.stringify(record));
  return true;
}
