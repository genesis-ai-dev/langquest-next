import type { OrgState, Privilege } from '@langquest-next/core';
import type { LetInCopyReady } from './letInModel';

/**
 * What a phone keeps of its nearby identity, and when it asks for more
 * (docs/nearby-sync-plan.md 5.5, 5.10, 5.12 "The store", "Generations" and
 * the paragraph on `useNearbyIdentity`). Pure: the server's answers come in
 * as plain values and what to store goes out as plain values, so every rule
 * is tested without a phone. Nothing here reads, logs or sends a key.
 */

/** The flag a feature is granted under (`org_features`, decision 53 as amended). */
export const NEARBY_FEATURE = 'nearby';

/** A certificate refreshes once a day (5.5). */
export const ASK_EVERY_MS = 86_400_000;

/** The Worker takes at most this many languages in one call. */
export const MAX_LANGUAGES = 500;

// ---- the flag, from get_user_state: nearbyFlagModel.ts, apart, so every client need not load the rest ----

export { orgFeaturesOf, revokedSeqsOf } from './nearbyFlagModel';

/** The organizations of mine with nearby sync on. */
export function nearbyOrgsOf(features: Readonly<Record<string, readonly string[]>>): Set<string> {
  return new Set(Object.entries(features).filter(([, f]) => f.includes(NEARBY_FEATURE)).map(([org]) => org));
}

/**
 * The organizations of mine whose phones share while LangQuest is open: every one with `nearby` on
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md); the `nearby_open` the server once
 * granted apart is read no more. Letting someone in offline also needs `nearby_join` (letInModel.ts,
 * docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md).
 */
export function nearbyOpenOrgsOf(features: Readonly<Record<string, readonly string[]>>): string[] {
  return Object.entries(features).filter(([, f]) => f.includes(NEARBY_FEATURE)).map(([org]) => org).sort();
}

/**
 * `nearbyOpenOrgs:<profileId>` as kept: the organizations `nearbyOpenOrgsOf` named when the server
 * last said. Kept on the phone, unlike the flag, because the mode runs only offline. Anything
 * unreadable is none, so a damaged value turns the mode off, never on.
 */
export function parseOpenOrgs(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((o): o is string => typeof o === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * The Share nearby switch as pressed (`nearbyOpen`), else off: a phone starts off until someone
 * turns it on, or until a teammate lets its person in offline, which turns it on
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md). Before that decision the key held
 * "Share while LangQuest is open", which counted as on until pressed off: only a phone where
 * someone pressed it on stays on.
 */
export function openSwitchOf(pressed: string | null | undefined): boolean {
  return pressed === 'true';
}

// ---- the Worker's public keys --------------------------------------------------------

const KID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY32 = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** A 32-byte value in canonical base64url, as core's `isBase64url` reads it. */
export const isKey32 = (v: unknown): v is string => typeof v === 'string' && KEY32.test(v);

/**
 * `EXPO_PUBLIC_NEARBY_CERT_KEYS`, `kid:base64url,...`, read as the Worker reads `NEARBY_CERT_KEYS`
 * (`parseCertKeys` in apps/web/worker/nearbyKeys.ts): any entry that is not a kid and a 32-byte
 * key empties the whole list, so a typo refuses every chain rather than trusting part of a list.
 */
export function parseCertKeys(text: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of (text ?? '').split(',').map((e) => e.trim()).filter(Boolean)) {
    const at = entry.indexOf(':');
    const kid = entry.slice(0, at);
    const key = entry.slice(at + 1);
    if (at < 1 || !KID.test(kid) || !isKey32(key) || out.has(kid)) return new Map();
    out.set(kid, key);
  }
  return out;
}

// ---- discovery keys --------------------------------------------------------------------

/** One language's discovery key, as `nearbyFindKeys:<profileId>` holds it (5.12, Generations). */
export interface FindKey {
  gen: number;
  /** Base64url, 32 bytes. */
  key: string;
  /** The oldest generation this phone scans down to; it moves only when the server says. */
  floor: number;
  /** From the server, so it may be handed on once (5.12, the hand-on). */
  direct: boolean;
}

/** `"<orgId>/<languageId>"` to that language's key. */
export type FindKeys = Record<string, FindKey>;

const isGen = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;

function findKeyOf(v: unknown): FindKey | null {
  const k = v as Partial<FindKey> | null;
  if (typeof k !== 'object' || k === null || !isGen(k.gen) || !isGen(k.floor) || k.floor > k.gen || !isKey32(k.key) || typeof k.direct !== 'boolean') return null;
  return { gen: k.gen, key: k.key, floor: k.floor, direct: k.direct };
}

/** What is stored, with anything unreadable left out: a missing key is asked for again. */
export function parseFindKeys(raw: string | null): FindKeys {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: FindKeys = {};
    for (const [where, v] of Object.entries(parsed)) {
      const key = findKeyOf(v);
      if (key && where.includes('/')) out[where] = key;
    }
    return out;
  } catch {
    return {};
  }
}

const orgOf = (where: string) => where.slice(0, where.indexOf('/'));

/** Keys of organizations no longer on go, with no call (5.12). */
export function findKeysForOrgs(held: FindKeys, orgsOn: ReadonlySet<string>): FindKeys {
  return Object.fromEntries(Object.entries(held).filter(([where]) => orgsOn.has(orgOf(where))));
}

/** One discovery key in a certificate answer. */
export interface AnsweredFindKey {
  orgId: string;
  languageId: string;
  gen: number;
  floor: number;
  key: string;
}

/**
 * After a certificate answer: each language it answered is replaced with `direct: true`; a
 * language this phone named and it did not answer goes, since this person may no longer read
 * it or its organization is off; and keys of organizations it holds no chain for go. A key
 * named by nobody stays as it was. `keptOrgs`, organizations whose new chain could not be
 * checked while the one held still checks (the Worker's key rotated past this build), are as
 * after a 429 or 503: their keys stay as held, and what the answer said of them is not taken.
 */
export function findKeysAfterAnswer(
  held: FindKeys, named: readonly string[], answered: readonly AnsweredFindKey[], chainOrgs: ReadonlySet<string>, keptOrgs: ReadonlySet<string> = new Set()
): FindKeys {
  const out: FindKeys = { ...held };
  for (const where of named) if (!keptOrgs.has(orgOf(where))) delete out[where];
  for (const a of answered) {
    if (!chainOrgs.has(a.orgId) || keptOrgs.has(a.orgId)) continue;
    out[`${a.orgId}/${a.languageId}`] = { gen: a.gen, key: a.key, floor: a.floor, direct: true };
  }
  return findKeysForOrgs(out, chainOrgs);
}

// ---- the certificate answer --------------------------------------------------------------

export interface SignedText {
  orgId: string;
  text: string;
  kid: string;
  sig: string;
}

export type CertificateAnswer =
  | { revoked: true }
  | { revoked: false; chains: { orgId: string; chain: unknown[] }[]; discoveryKeys: AnsweredFindKey[]; revocations: SignedText[]; passes: HeldPass[] };

/**
 * A join pass as the Worker signs it (core's `JoinPass`, docs/nearby-sync-plan.md 5.12 and 14.1),
 * written out here because only a phone's own files (`.native`, `.android`, `.ios`) import the
 * nearby entry.
 */
export interface PassShape {
  kind: 'pass@1';
  kid: string;
  body: {
    passId: string; orgId: string; languageId: string; inviter: string; inviterKey: string;
    roles: { roleId: string; privileges: Privilege[] }[]; maxUses: number; expiresAt: number;
  };
  sig: string;
}

/** One language's pass, as the certificate answer lists it and `nearbyPasses:<profileId>` keeps it. */
export interface HeldPass {
  orgId: string;
  languageId: string;
  pass: PassShape;
}

const isId = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 256;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The Worker's 200 answer, shape checked; null for anything it would not send, which the phone
 * treats as no answer and keeps what it holds. The chains and lists are checked against the
 * Worker's keys by the caller before anything is kept.
 */
export function certificateAnswerOf(body: unknown): CertificateAnswer | null {
  if (!isObject(body)) return null;
  if (body['revoked'] === true) return { revoked: true };
  const { chains, discoveryKeys, revocations } = body;
  // Absent from a Worker before passes came, which reads as none.
  const passes = body['passes'] ?? [];
  if (!Array.isArray(chains) || !Array.isArray(discoveryKeys) || !Array.isArray(revocations) || !Array.isArray(passes)) return null;
  const out: CertificateAnswer = { revoked: false, chains: [], discoveryKeys: [], revocations: [], passes: [] };
  for (const c of chains as unknown[]) {
    if (!isObject(c) || !isId(c['orgId']) || !Array.isArray(c['chain'])) return null;
    out.chains.push({ orgId: c['orgId'], chain: c['chain'] as unknown[] });
  }
  for (const k of discoveryKeys as unknown[]) {
    if (!isObject(k) || !isId(k['orgId']) || !isId(k['languageId']) || !isGen(k['gen']) || !isGen(k['floor']) || k['floor'] > k['gen'] || !isKey32(k['key'])) return null;
    out.discoveryKeys.push({ orgId: k['orgId'], languageId: k['languageId'], gen: k['gen'], floor: k['floor'], key: k['key'] });
  }
  for (const r of revocations as unknown[]) {
    if (!isObject(r) || !isId(r['orgId']) || typeof r['text'] !== 'string' || !isId(r['kid']) || typeof r['sig'] !== 'string') return null;
    out.revocations.push({ orgId: r['orgId'], text: r['text'], kid: r['kid'], sig: r['sig'] });
  }
  for (const p of passes as unknown[]) {
    const held = heldPassOf(p);
    if (!held) return null;
    out.passes.push(held);
  }
  return out;
}

// ---- chains as stored ------------------------------------------------------------------

/** `nearbyChain:<profileId>`: organization id to that organization's chain, replaced whole by each answer. */
export type HeldChains = Record<string, unknown[]>;

export function parseChains(raw: string | null | undefined): HeldChains {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isObject(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, unknown[]] => Array.isArray(e[1])));
  } catch {
    return {};
  }
}

/** Chains of organizations no longer on go, with no call. */
export function chainsForOrgs(held: HeldChains, orgsOn: ReadonlySet<string>): HeldChains {
  return Object.fromEntries(Object.entries(held).filter(([org]) => orgsOn.has(org)));
}

// ---- join passes as stored ---------------------------------------------------------------

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** A pass's shape, as core's `isJoinPass` reads it; the signature is the caller's to check. */
export function passShapeOf(v: unknown): PassShape | null {
  if (!isObject(v) || v['kind'] !== 'pass@1' || !isId(v['kid']) || typeof v['sig'] !== 'string' || !isObject(v['body'])) return null;
  const { passId, orgId, languageId, inviter, inviterKey, roles, maxUses, expiresAt } = v['body'];
  if (!isId(passId) || !isId(orgId) || !isId(languageId) || !isId(inviter) || !isKey32(inviterKey) || !isTime(maxUses) || !isTime(expiresAt)) return null;
  if (!Array.isArray(roles) || !roles.every((r: unknown) => isObject(r) && isId(r['roleId']) && isTexts(r['privileges']))) return null;
  return v as unknown as PassShape;
}

function heldPassOf(v: unknown): HeldPass | null {
  if (!isObject(v) || !isId(v['orgId']) || !isId(v['languageId'])) return null;
  const pass = passShapeOf(v['pass']);
  // The entry says which language it is for, and so does the signed body: they must agree.
  if (!pass || pass.body.orgId !== v['orgId'] || pass.body.languageId !== v['languageId']) return null;
  return { orgId: v['orgId'], languageId: v['languageId'], pass };
}

/** `nearbyPasses:<profileId>`: that person's passes, replaced whole by each answer, as chains are (5.12, "The store"). */
export function parsePasses(raw: string | null | undefined): HeldPass[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(heldPassOf).filter((p): p is HeldPass => p !== null);
  } catch {
    return [];
  }
}

/** Passes of organizations no longer on, or with no chain held, go: Let someone in needs both (14.1, 3). */
export function passesForOrgs(held: readonly HeldPass[], orgs: ReadonlySet<string>): HeldPass[] {
  return held.filter((p) => orgs.has(p.orgId));
}

/**
 * This person's passes for one language, in the answer's order. From 2026-11-24 an answer in a
 * window's last 30 days holds the next window's pass too, after this one's (core `passWindowTimes`).
 */
export function passesFor(held: readonly HeldPass[], orgId: string, languageId: string): PassShape[] {
  return held.filter((p) => p.orgId === orgId && p.languageId === languageId).map((p) => p.pass);
}

/**
 * The organization's other languages this person holds a pass for, besides the open one, each once.
 * Let someone in lets the new person into the open language only, so with any of these it says how
 * to choose another (2026-12-11).
 */
export function passLanguagesBesides(held: readonly HeldPass[], orgId: string, languageId: string): string[] {
  return [...new Set(held.filter((p) => p.orgId === orgId && p.languageId !== languageId).map((p) => p.languageId))];
}

/**
 * The pass Let someone in offers at `now` (14.1, 3), or null with none held: of those not past their
 * expiry the one that ends soonest, so this window's uses go first; with none still good, the last to
 * expire, so the screen says it ran out. `now` is the clock Hello checks with (`nearbyHelloNow`).
 * `used` says how many people this phone let in under a pass (`nearbyLetIn`, 2026-11-24, review
 * item 7): a pass that has let in its `maxUses` is passed over for one with room, and offered only
 * when none has any, so the screen says it is used up.
 */
export function passInEffect(passes: readonly PassShape[], now: number, used: (passId: string) => number = () => 0): PassShape | null {
  const good = passes.filter((p) => now <= p.body.expiresAt);
  const open = good.filter((p) => used(p.body.passId) < p.body.maxUses);
  const pick = (from: readonly PassShape[], soonest: boolean) =>
    from.reduce<PassShape | null>((best, p) => (!best || (soonest ? p.body.expiresAt < best.body.expiresAt : p.body.expiresAt > best.body.expiresAt) ? p : best), null);
  return open.length > 0 ? pick(open, true) : good.length > 0 ? pick(good, true) : pick(passes, false);
}

/** When this phone can no longer let anyone in to the language without the server: the last of its passes' expiries, or null with none. */
export function passesUntil(passes: readonly PassShape[]): number | null {
  return passes.length > 0 ? Math.max(...passes.map((p) => p.body.expiresAt)) : null;
}

/** Under this many days left, Let someone in warns that this phone needs the internet again (Carl, 2026-11-24). */
export const LET_IN_WARN_DAYS = 30;

/**
 * How long this phone can still let people in to the language without the server: whole days,
 * rounded up, until the last of its passes expires (`passesUntil`), and whether to warn, under
 * `LET_IN_WARN_DAYS`. Null with no pass, or once they have all run out (`letInWhyNot` says so).
 * `now` is the clock Hello checks with, which setting the date back does not move. Only who may
 * be let in ends then: anyone let in is accepted for 90 days from their tap (decision 240 as
 * amended), and online the phone holds the next window's pass from 30 days before the end.
 * Here, not in `letInModel.ts`, since only a phone's own files read it and the web need not
 * carry it (apps/mobile/scripts/export-web.mjs).
 */
export function letInDaysLeft(until: number | null, now: number): { days: number; warn: boolean } | null {
  if (until === null || !(now <= until)) return null;
  const days = Math.max(1, Math.ceil((until - now) / ASK_EVERY_MS));
  return { days, warn: days < LET_IN_WARN_DAYS };
}

/**
 * Whether this phone can give a whole starting copy, from both streams' `canGiveCopy` answers
 * (2026-11-24, review item 5): not while either cannot, and the language's fill, which says how
 * far it has come, before anything else; null until both are read. Here, not in `letInModel.ts`,
 * since only a phone's own files read it.
 */
export function copyReadyOf(language: LetInCopyReady | null, org: LetInCopyReady | null): LetInCopyReady | null {
  if (!language || !org) return null;
  return language.ok ? org : language;
}

/** How often Let someone in reads `canGiveCopy` again while the copy is not known ready (`copyReadAgain`). */
export const LET_IN_COPY_READ_MS = 3_000;

/**
 * Both streams' `canGiveCopy`, read from the sessions open now (2026-11-24, review item 5), or
 * `undefined` while either is not open: nothing is said against the copy then, as before the
 * check, and it is read again once both are (`copyReadAgain`), rather than the screen saying
 * "Checking this phone" until the person leaves and comes back.
 */
export async function readCopyReady(
  language: { canGiveCopy(): Promise<LetInCopyReady> } | null, org: { canGiveCopy(): Promise<LetInCopyReady> } | null
): Promise<LetInCopyReady | null | undefined> {
  if (!language || !org) return undefined;
  const [l, o] = await Promise.all([language.canGiveCopy(), org.canGiveCopy()]);
  return copyReadyOf(l, o);
}

/**
 * Whether Let someone in reads the copy again, every `LET_IN_COPY_READ_MS` while in view: until it
 * is known ready, since a session opening, or a fill or download running on this phone, changes
 * the answer, and "filled N of M" moves with it. Once ready, nothing on the phone makes it less so.
 */
export function copyReadAgain(copy: LetInCopyReady | null | undefined): boolean {
  return copy?.ok !== true;
}

/** This person's pass for one language at `now`, or null: what Let someone in offers (14.1, 3). */
export function passFor(held: readonly HeldPass[], orgId: string, languageId: string, now: number): PassShape | null {
  return passInEffect(passesFor(held, orgId, languageId), now);
}

// ---- when to ask -----------------------------------------------------------------------

/** `nearbyCertAsked:<profileId>`: when this person last had an answer, and their membership then in each organization. */
export interface AskRecord {
  at: number;
  memberships: Record<string, string>;
}

export function parseAskRecord(raw: string | null | undefined): AskRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<AskRecord>;
    if (typeof v?.at !== 'number' || !isObject(v.memberships)) return null;
    return { at: v.at, memberships: Object.fromEntries(Object.entries(v.memberships).filter((e): e is [string, string] => typeof e[1] === 'string')) };
  } catch {
    return null;
  }
}

/**
 * This person's live memberships in one organization's fold, with each role's privileges, as
 * one string: a change in it is a membership change, which asks for a new certificate (5.5).
 */
export function membershipMarkOf(org: Pick<OrgState, 'members' | 'roles'> | null, profileId: string): string {
  const mine = org?.members[profileId] ?? {};
  return Object.keys(mine).sort().flatMap((scope) => {
    const m = mine[scope]!;
    if (m.removed.value) return [];
    const role = org?.roles[m.roleId.value];
    return [`${scope}=${m.roleId.value}:${role && !role.retired ? [...role.privileges.value].sort().join('+') : ''}`];
  }).join(',');
}

export interface AskFacts {
  now: number;
  last: AskRecord | null;
  /** The organization open here and this person's membership in its fold. */
  orgId: string;
  membership: string;
  /** Organizations of mine with nearby on, from the server this run. */
  orgsOn: ReadonlySet<string>;
  /** Organizations a chain is held for, for this person and this install key. */
  chainOrgs: ReadonlySet<string>;
  /** `nearbyRevokedSeq`, and the `seq` of each list held. */
  revokedSeqs: Readonly<Record<string, number>>;
  heldRevokedSeqs: Readonly<Record<string, number>>;
  /** A language open here with no discovery key, not yet asked for this run. */
  languageWithoutKey: boolean;
}

export type AskReason = 'first' | 'day' | 'membership' | 'revoked' | 'noChain' | 'language';

/**
 * Whether to ask for a certificate now, and why (5.12): only while an organization of theirs
 * is on; then the first time, once a day (a clock set back counts as a day gone, and the
 * answer's time puts it right), when their membership here changed, when a newer revocation
 * list waits, when an organization on has no chain held, or the first time a language opens
 * with no key.
 */
export function askReason(f: AskFacts): AskReason | null {
  if (f.orgsOn.size === 0) return null;
  if (!f.last) return 'first';
  if (f.now < f.last.at || f.now - f.last.at >= ASK_EVERY_MS) return 'day';
  if (f.orgsOn.has(f.orgId) && f.last.memberships[f.orgId] !== f.membership) return 'membership';
  if (Object.entries(f.revokedSeqs).some(([org, seq]) => f.orgsOn.has(org) && seq > (f.heldRevokedSeqs[org] ?? 0))) return 'revoked';
  if ([...f.orgsOn].some((org) => !f.chainOrgs.has(org))) return 'noChain';
  if (f.languageWithoutKey) return 'language';
  return null;
}

/**
 * The languages to name, `<orgId>/<languageId>`: those this phone holds a key for, and those of
 * the organization open here that this phone has opened (decision 37), of organizations on.
 */
export function languagesToName(held: FindKeys, orgId: string, opened: readonly string[], orgsOn: ReadonlySet<string>): string[] {
  const out = new Set(Object.keys(held).filter((where) => orgsOn.has(orgOf(where))));
  if (orgsOn.has(orgId)) for (const languageId of opened) if (languageId) out.add(`${orgId}/${languageId}`);
  return [...out].sort().slice(0, MAX_LANGUAGES);
}

// ---- what a phone holds for teammates ---------------------------------------------------

/** core's `HoldChoice`, written out here because only a phone's own files import the nearby entries. */
export type HoldChoice = { hold: true } | { hold: false; reviewWindow: number };

/** Open-for-review passages a phone with the row off takes, as a starting guess (5.6). */
export const REVIEW_WINDOW = 5;

/**
 * Whether this phone holds teammates' recordings: always, unless it wears a cover
 * (docs/decisions/2026-11-30-share-nearby-in-every-header.md). There is no row to turn it off: the Share nearby switch
 * is that choice, since a phone that shares holds its teammates' work. A phone with a cover still shares after a press
 * (decision 231) and holds what it needs, as decision 227 chose by default for it. A `nearbyHold` pressed before is no
 * longer read (decision 227, superseded in part).
 */
export function holdsTeammates(worn: boolean): boolean {
  return !worn;
}

/** What a language's nearby files hold by (`holdsTeammates`): under a cover, its needed files and a few passages open for review, no backups. */
export function holdChoiceOf(worn: boolean, reviewWindow = REVIEW_WINDOW): HoldChoice {
  return holdsTeammates(worn) ? { hold: true } : { hold: false, reviewWindow };
}

// ---- whether the radios may run (docs/nearby-sync-plan.md 5.8) ----------------------------

/** What the one gate reads. `covered` and `worn` come from `useAppCovered`, so this file names no cover. */
export interface RadiosGate {
  /** Share nearby is the focused screen: a `blur` closes the gate, since frozen screens never draw one. */
  focused: boolean;
  /** The app is in front, not in the background. */
  onScreen: boolean;
  /** Something stands in front of the app now. */
  covered: boolean;
  /** This phone wears one at all: then it waits for a press. */
  worn: boolean;
  /** "Start sharing" was pressed since the last lock. */
  pressed: boolean;
  /** A stop that latched: idle, the run limit, "Up to date" on a worn phone, leaving the app. */
  stopped: boolean;
}

/** Every start path asks this, and asks again after any await (5.8). */
export function radiosMayRun(g: RadiosGate): boolean {
  return g.focused && g.onScreen && !g.covered && !g.stopped && (!g.worn || g.pressed);
}

// ---- sharing while LangQuest is open (docs/nearby-sync-plan.md 15.6) -------------------------

/** What the quiet mode's gate reads. `worn` comes from `useAppCovered`, so this file names no cover. */
export interface OpenGate {
  /** The organization has `nearby` on, as the phone last heard. */
  feature: boolean;
  /** The Share nearby switch is on. */
  switchOn: boolean;
  /** Every permission Share nearby needs was already granted: the mode never asks. */
  granted: boolean;
  /** Bluetooth, Wi-Fi and (where it counts) Location are on: the mode never asks for those either. */
  radiosOn: boolean;
  /** Share nearby could run here: a certificate, the language's discovery key, a phone that can, someone who may write. */
  offered: boolean;
  /** The phone wears a cover: then the mode never runs (Carl's answer 15). */
  worn: boolean;
  /** The app lock shows (decision 253): every screen keeps running behind it, and the mode waits. */
  locked: boolean;
  /** LangQuest is in front with the screen on (`AppState` is `active`). */
  active: boolean;
  /**
   * The language is offline (unknown is not offline), or the room already running may go on a
   * while online (`offlineForSharing`): a moment of signal at a meetup does not cut a session.
   */
  offline: boolean;
  /**
   * Recording or playing with no room running: the mode waits to start. A room already running is
   * held instead and finds again after a quiet spell (2026-11-24 review, P2), so this is false then.
   */
  busy: boolean;
  /** A screen that runs the radios is open (Share nearby, Let someone in, …): it owns them then. */
  screenOpen: boolean;
  /** Resting after a Hello the door refused, or after the room stopped by itself. */
  resting: boolean;
  /** The organization's and the language's folds are loaded. */
  ready: boolean;
}

/** Whether the radios run quietly for the open language now. Every start asks it again after each await. */
export function openMayRun(g: OpenGate): boolean {
  return g.feature && g.switchOn && g.granted && g.radiosOn && g.offered && !g.worn && !g.locked && g.active && g.offline && !g.busy && !g.screenOpen && !g.resting && g.ready;
}

/**
 * How long a room already running goes on after the language comes online: a phone with one bar
 * of signal at a meetup flips between online and offline, and a session under way finishes
 * whatever the time (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md). Online nothing
 * new starts: the switch shares only while the phone has no internet.
 */
export const NEARBY_ONLINE_GRACE_MS = 60_000;

/**
 * Whether the quiet room's radio timing carries on from one run to the next (2026-11-30,
 * docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md as amended): while the switch stays on
 * and the language offline, a run stopped because LangQuest went to the background, the screen
 * locked, a screen took the radios or a rest began leaves its timing for the next, so a person who
 * flips in and out of the app does not scan all the time each time they come back. The switch
 * turned off, or the language online (by its own reading, not the minute's grace), drops it, so
 * turning the switch on or losing the internet begins a meetup.
 */
export function timingCarriesOn(f: { switchOn: boolean; offline: boolean }): boolean {
  return f.switchOn && f.offline;
}

/**
 * Whether the quiet room's gate reads the language as offline (`OpenGate.offline`): while it is,
 * and online only for a room already running, during a session or within
 * `NEARBY_ONLINE_GRACE_MS` of coming online. `onlineForMs` is null while offline.
 */
export function offlineForSharing(f: { running: boolean; session: boolean; onlineForMs: number | null }): boolean {
  if (f.onlineForMs === null) return true;
  return f.running && (f.session || f.onlineForMs < NEARBY_ONLINE_GRACE_MS);
}

/**
 * Whether Share nearby notes the day it meets each teammate (`nearbyMet`, 15.8, decision 230 as
 * amended): only where this phone may share while LangQuest is open, the only thing that reads
 * those days. A phone with a cover never runs the mode, so it keeps none.
 */
export function notesMetOf(g: Pick<OpenGate, 'feature' | 'switchOn' | 'worn'>): boolean {
  return g.feature && g.switchOn && !g.worn;
}
