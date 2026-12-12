import { applyOrgEvent, emptyOrgState, type OrgState } from '@langquest-next/core';
import {
  ASK_EVERY_MS, askReason, certificateAnswerOf, chainsForOrgs, findKeysAfterAnswer, findKeysForOrgs, holdChoiceOf, holdsTeammates, isKey32, languagesToName,
  MAX_LANGUAGES, membershipMarkOf, NEARBY_ONLINE_GRACE_MS, nearbyOpenOrgsOf, nearbyOrgsOf, notesMetOf, offlineForSharing, openMayRun, openSwitchOf, timingCarriesOn, orgFeaturesOf, parseOpenOrgs, type OpenGate, parseAskRecord, parseCertKeys, parseChains, parseFindKeys, parsePasses, passesFor, passesForOrgs, passesUntil, passInEffect, passLanguagesBesides, revokedSeqsOf,
  type AskFacts, type FindKeys, type HeldPass
} from '../src/nearby/nearbyModel';

/**
 * What a phone keeps of its nearby identity and when it asks for more
 * (src/nearby/nearbyModel.ts; docs/nearby-sync-plan.md 5.5, 5.10, 5.12).
 */

const K1 = 'iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w';
const K2 = '7UkoxijRwsbq6QM4kFmVYSlZJzpcY_k2NsFGFKyHN9E';

/** This person's pass for one language at `now`, or null: what Let someone in offers (14.1, 3). */
const passFor = (held: readonly HeldPass[], orgId: string, languageId: string, now: number) => passInEffect(passesFor(held, orgId, languageId), now);

describe('the flag, from get_user_state', () => {
  it('reads orgFeatures, and nothing from a server before the field', () => {
    expect(orgFeaturesOf({ orgFeatures: { o1: ['nearby', 'nearby_join'], o2: ['nearby_join', 3], o3: 'x' } })).toEqual({ o1: ['nearby', 'nearby_join'], o2: ['nearby_join'] });
    expect(orgFeaturesOf({ termsVersion: '1' })).toBeNull();
    expect(orgFeaturesOf(null)).toBeNull();
    expect(orgFeaturesOf({ orgFeatures: [] })).toBeNull();
    expect(nearbyOrgsOf({ o1: ['nearby'], o2: ['nearby_join'] })).toEqual(new Set(['o1']));
  });

  it('reads nearbyRevokedSeq, leaving out anything that is not a seq', () => {
    expect(revokedSeqsOf({ nearbyRevokedSeq: { o1: 4, o2: 0, o3: '5', o4: 1.5 } })).toEqual({ o1: 4 });
    expect(revokedSeqsOf({})).toEqual({});
    expect(revokedSeqsOf({ nearbyRevokedSeq: [1] })).toEqual({});
  });
});

describe('the Worker\'s public keys', () => {
  it('reads kid:key pairs, and any bad entry empties the list, as the Worker does', () => {
    expect(parseCertKeys(`k1:${K1}, k2:${K2}`)).toEqual(new Map([['k1', K1], ['k2', K2]]));
    expect(parseCertKeys(undefined)).toEqual(new Map());
    expect(parseCertKeys('')).toEqual(new Map());
    expect(parseCertKeys(`k1:${K1},k2:short`).size).toBe(0);
    expect(parseCertKeys(`k1:${K1},k1:${K2}`).size).toBe(0);
    expect(parseCertKeys(`:${K1}`).size).toBe(0);
    expect(parseCertKeys(`k 1:${K1}`).size).toBe(0);
    // A 43rd character with stray low bits is not a canonical 32-byte key.
    expect(isKey32(K1.slice(0, 42) + 'x')).toBe(false);
    expect(isKey32(K1)).toBe(true);
  });
});

describe('discovery keys', () => {
  const held: FindKeys = {
    'o1/L1': { gen: 3, key: K1, floor: 1, direct: true },
    'o1/L2': { gen: 2, key: K2, floor: 2, direct: false },
    'o2/L9': { gen: 1, key: K1, floor: 1, direct: true }
  };

  it('reads what was stored, leaving out what cannot be read', () => {
    expect(parseFindKeys(JSON.stringify(held))).toEqual(held);
    expect(parseFindKeys(JSON.stringify({ ...held, bad: held['o1/L1'], 'o3/x': { gen: 1, key: K1, floor: 2, direct: true }, 'o3/y': { gen: 1, key: 'k', floor: 1, direct: true } }))).toEqual(held);
    expect(parseFindKeys(null)).toEqual({});
    expect(parseFindKeys('not json')).toEqual({});
    expect(parseFindKeys('[1]')).toEqual({});
  });

  it('drops an organization no longer on, with no call', () => {
    expect(Object.keys(findKeysForOrgs(held, new Set(['o1'])))).toEqual(['o1/L1', 'o1/L2']);
  });

  it('after an answer: replaced as direct, named and unanswered gone, unnamed kept, no chain no key', () => {
    const next = findKeysAfterAnswer(held, ['o1/L1', 'o1/L2', 'o1/L3'], [
      { orgId: 'o1', languageId: 'L1', gen: 4, floor: 2, key: K2 },
      { orgId: 'o1', languageId: 'L3', gen: 1, floor: 1, key: K1 },
      { orgId: 'o4', languageId: 'L1', gen: 1, floor: 1, key: K1 }
    ], new Set(['o1', 'o2']));
    expect(next).toEqual({
      'o1/L1': { gen: 4, key: K2, floor: 2, direct: true },
      'o1/L3': { gen: 1, key: K1, floor: 1, direct: true },
      'o2/L9': held['o2/L9']
    });
    expect(findKeysAfterAnswer(held, [], [], new Set())).toEqual({});
  });

  it('after an answer whose chain for an organization could not be checked: that organization\'s keys stay as held, whatever it answered', () => {
    const next = findKeysAfterAnswer(held, ['o1/L1', 'o1/L2', 'o2/L9'], [
      { orgId: 'o1', languageId: 'L1', gen: 4, floor: 2, key: K2 },
      { orgId: 'o2', languageId: 'L9', gen: 9, floor: 2, key: K2 }
    ], new Set(['o1', 'o2']), new Set(['o2']));
    expect(next).toEqual({ 'o1/L1': { gen: 4, key: K2, floor: 2, direct: true }, 'o2/L9': held['o2/L9'] });
  });

  it('names held languages and the open organization\'s opened ones, of organizations on', () => {
    expect(languagesToName(held, 'o1', ['L5', 'L1', ''], new Set(['o1']))).toEqual(['o1/L1', 'o1/L2', 'o1/L5']);
    expect(languagesToName(held, 'o3', ['L5'], new Set(['o2']))).toEqual(['o2/L9']);
    expect(languagesToName({}, 'o1', Array.from({ length: 600 }, (_, i) => `L${i}`), new Set(['o1'])).length).toBe(MAX_LANGUAGES);
  });
});

describe('the certificate answer', () => {
  const ok = {
    chains: [{ orgId: 'o1', chain: [{ kind: 'worker@1' }] }],
    discoveryKeys: [{ orgId: 'o1', languageId: 'L1', gen: 2, floor: 1, key: K1 }],
    passes: [],
    revocations: [{ orgId: 'o1', text: '{}', kid: 'k1', sig: 's' }]
  };

  it('reads a revoked key, and an issued answer', () => {
    expect(certificateAnswerOf({ revoked: true })).toEqual({ revoked: true });
    expect(certificateAnswerOf(ok)).toEqual({ revoked: false, chains: ok.chains, discoveryKeys: ok.discoveryKeys, revocations: ok.revocations, passes: [] });
    expect(certificateAnswerOf({ chains: [], discoveryKeys: [], passes: [], revocations: [] })).toEqual({ revoked: false, chains: [], discoveryKeys: [], revocations: [], passes: [] });
  });

  const pass = {
    kind: 'pass@1', kid: 'k1', sig: 's',
    body: { passId: 'p1', orgId: 'o1', languageId: 'L1', inviter: 'me', inviterKey: K1, roles: [{ roleId: 'tr', privileges: ['translate'] }], maxUses: 10, expiresAt: 9 }
  };

  it('reads the passes it holds, each for the language its body names', () => {
    expect(certificateAnswerOf({ ...ok, passes: [{ orgId: 'o1', languageId: 'L1', pass }] })).toMatchObject({ passes: [{ orgId: 'o1', languageId: 'L1', pass }] });
    expect(certificateAnswerOf({ ...ok, passes: 'x' })).toBeNull();
    expect(certificateAnswerOf({ ...ok, passes: [{ orgId: 'o1', languageId: 'L2', pass }] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, passes: [{ orgId: 'o1', languageId: 'L1', pass: { ...pass, kind: 'pass@2' } }] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, passes: [{ orgId: 'o1', languageId: 'L1', pass: { ...pass, body: { ...pass.body, inviterKey: 'short' } } }] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, passes: [{ orgId: 'o1', languageId: 'L1', pass: { ...pass, body: { ...pass.body, roles: [{ roleId: 'tr' }] } } }] })).toBeNull();
  });

  it('keeps passes whole, drops those of organizations off, and finds one language\'s', () => {
    const held = [{ orgId: 'o1', languageId: 'L1', pass }, { orgId: 'o2', languageId: 'L1', pass: { ...pass, body: { ...pass.body, orgId: 'o2' } } }];
    expect(parsePasses(JSON.stringify(held))).toEqual(held);
    expect(parsePasses(JSON.stringify([...held, { orgId: 'o3' }]))).toEqual(held);
    expect(parsePasses('{')).toEqual([]);
    expect(parsePasses(null)).toEqual([]);
    expect(parsePasses('{}')).toEqual([]);
    expect(passesForOrgs(held, new Set(['o2']))).toEqual([held[1]]);
    expect(passFor(held, 'o1', 'L1', 5)).toEqual(pass);
    expect(passFor(held, 'o1', 'L2', 5)).toBeNull();
  });

  // Carl, 2026-11-24: in a window's last 30 days an answer holds the next window's pass too, after this one's.
  it('offers the pass in effect: the soonest of those not expired, else the last to expire, so the screen can say it ran out', () => {
    const next = { ...pass, body: { ...pass.body, passId: 'p2', expiresAt: 99 } };
    const held = [{ orgId: 'o1', languageId: 'L1', pass }, { orgId: 'o1', languageId: 'L1', pass: next }, { orgId: 'o1', languageId: 'L2', pass }];
    expect(passesFor(held, 'o1', 'L1')).toEqual([pass, next]);
    expect(passFor(held, 'o1', 'L1', 9)).toEqual(pass);
    expect(passFor(held, 'o1', 'L1', 10)).toEqual(next);
    expect(passFor(held, 'o1', 'L1', 100)).toEqual(next);
    // In whatever order the answer listed them.
    expect(passInEffect([next, pass], 3)).toEqual(pass);
    expect(passInEffect([], 3)).toBeNull();
    expect(passesUntil([pass, next])).toBe(99);
    expect(passesUntil([])).toBeNull();
  });

  // Let someone in lets the new person into the open language only, and says how to choose another (2026-12-11).
  it('names the organization\'s other languages this person holds a pass for, each once', () => {
    const next = { ...pass, body: { ...pass.body, passId: 'p2', expiresAt: 99 } };
    const held = [
      { orgId: 'o1', languageId: 'L1', pass }, { orgId: 'o1', languageId: 'L2', pass }, { orgId: 'o1', languageId: 'L2', pass: next },
      { orgId: 'o1', languageId: 'L3', pass }, { orgId: 'o2', languageId: 'L4', pass: { ...pass, body: { ...pass.body, orgId: 'o2' } } }
    ];
    expect(passLanguagesBesides(held, 'o1', 'L1')).toEqual(['L2', 'L3']);
    expect(passLanguagesBesides(held, 'o1', 'L9')).toEqual(['L1', 'L2', 'L3']);
    expect(passLanguagesBesides(held, 'o2', 'L4')).toEqual([]);
    expect(passLanguagesBesides([], 'o1', 'L1')).toEqual([]);
  });

  it('takes nothing from an answer the Worker would not send', () => {
    expect(certificateAnswerOf(null)).toBeNull();
    expect(certificateAnswerOf({ chains: [] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, chains: [{ orgId: 'o1' }] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, discoveryKeys: [{ ...ok.discoveryKeys[0], floor: 3 }] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, discoveryKeys: [{ ...ok.discoveryKeys[0], key: 'short' }] })).toBeNull();
    expect(certificateAnswerOf({ ...ok, revocations: [{ orgId: 'o1', text: 1, kid: 'k1', sig: 's' }] })).toBeNull();
  });
});

describe('chains as stored', () => {
  it('reads organization to chain, and drops organizations no longer on', () => {
    const held = { o1: [{ kind: 'worker@1' }], o2: [] };
    expect(parseChains(JSON.stringify({ ...held, o3: 'x' }))).toEqual(held);
    expect(parseChains(undefined)).toEqual({});
    expect(parseChains('{')).toEqual({});
    expect(parseChains('[]')).toEqual({});
    expect(chainsForOrgs(held, new Set(['o2']))).toEqual({ o2: [] });
  });
});

describe('when to ask', () => {
  const NOW = 1_800_000_000_000;
  const base: AskFacts = {
    now: NOW, last: { at: NOW - 1000, memberships: { o1: 'm' } }, orgId: 'o1', membership: 'm', orgsOn: new Set(['o1']), chainOrgs: new Set(['o1']),
    revokedSeqs: {}, heldRevokedSeqs: {}, languageWithoutKey: false
  };

  it('asks nothing while no organization of theirs is on', () => {
    expect(askReason({ ...base, orgsOn: new Set(), last: null })).toBeNull();
  });

  it('asks the first time, then once a day, and a clock set back counts as a day gone', () => {
    expect(askReason(base)).toBeNull();
    expect(askReason({ ...base, last: null })).toBe('first');
    expect(askReason({ ...base, now: NOW - 1000 + ASK_EVERY_MS })).toBe('day');
    expect(askReason({ ...base, now: NOW - 2000 })).toBe('day');
  });

  it('asks on a membership change here, and not for an organization that is off', () => {
    expect(askReason({ ...base, membership: 'm2' })).toBe('membership');
    expect(askReason({ ...base, orgId: 'o9', membership: 'x' })).toBeNull();
  });

  it('asks when a newer revocation list waits for an organization on', () => {
    expect(askReason({ ...base, revokedSeqs: { o1: 2 }, heldRevokedSeqs: { o1: 1 } })).toBe('revoked');
    expect(askReason({ ...base, revokedSeqs: { o1: 2 }, heldRevokedSeqs: { o1: 2 } })).toBeNull();
    expect(askReason({ ...base, revokedSeqs: { o2: 5 } })).toBeNull();
  });

  it('asks when an organization on has no chain, or a language opens with no key', () => {
    expect(askReason({ ...base, orgsOn: new Set(['o1', 'o2']) })).toBe('noChain');
    expect(askReason({ ...base, languageWithoutKey: true })).toBe('language');
  });

  it('reads the record of the last answer, and nothing from a torn one', () => {
    expect(parseAskRecord(JSON.stringify({ at: 5, memberships: { o1: 'm', o2: 3 } }))).toEqual({ at: 5, memberships: { o1: 'm' } });
    expect(parseAskRecord(null)).toBeNull();
    expect(parseAskRecord('{')).toBeNull();
    expect(parseAskRecord(JSON.stringify({ at: '5', memberships: {} }))).toBeNull();
  });
});

describe('a membership as one string', () => {
  const at = (n: number) => `00170000000${String(n).padStart(4, '0')}:000000:dev`;
  const apply = (state: OrgState, n: number, type: string, payload: Record<string, unknown>) =>
    applyOrgEvent(state, { id: `e${n}`, type, orgId: 'o1', streamId: '_org', actorId: 'admin', deviceId: 'dev', hlc: at(n), payload } as never);

  it('changes with a role, its privileges or a removal, and is empty for someone not in', () => {
    let org = emptyOrgState();
    org = apply(org, 1, 'v1.RoleDefined', { roleId: 'tr', name: 'Translator', privileges: ['translate'] });
    org = apply(org, 2, 'v1.MemberAdded', { profileId: 'p1', roleId: 'tr', scope: { level: 'language', languageId: 'L1' } });
    const first = membershipMarkOf(org, 'p1');
    expect(first).toContain('tr');
    expect(membershipMarkOf(org, 'p2')).toBe('');
    expect(membershipMarkOf(null, 'p1')).toBe('');
    const widened = apply(org, 3, 'v1.RoleDefined', { roleId: 'tr', name: 'Translator', privileges: ['translate', 'review'] });
    expect(membershipMarkOf(widened, 'p1')).not.toBe(first);
    const removed = apply(widened, 4, 'v1.MemberRemoved', { profileId: 'p1', scope: { level: 'language', languageId: 'L1' } });
    expect(membershipMarkOf(removed, 'p1')).toBe('');
  });
});

describe('holding teammates\' recordings', () => {
  // 2026-11-30: no row turns it off any more; the Share nearby switch is that choice, and a phone with a cover holds
  // what it needs, as decision 227 chose by default for it.
  it('holds teammates\' recordings unless the phone wears a cover, with nothing to press', () => {
    expect(holdsTeammates(false)).toBe(true);
    expect(holdsTeammates(true)).toBe(false);
    expect(holdChoiceOf(false)).toEqual({ hold: true });
    expect(holdChoiceOf(true)).toEqual({ hold: false, reviewWindow: 5 });
    expect(holdChoiceOf(true, 3)).toEqual({ hold: false, reviewWindow: 3 });
  });

  // Sharing while LangQuest is open (docs/nearby-sync-plan.md 15.6).
  describe('sharing while LangQuest is open', () => {
    // One feature (2026-11-29): `nearby` alone; `nearby_join` and `nearby_open` are read no more.
    it('is on wherever the organization has nearby, and is kept as a plain list', () => {
      expect(nearbyOpenOrgsOf({ o1: ['nearby', 'nearby_open'], o2: ['nearby_open'], o3: ['nearby'], o4: ['nearby_join'], o0: ['nearby_join', 'nearby', 'nearby_open'] })).toEqual(['o0', 'o1', 'o3']);
      expect([...parseOpenOrgs(JSON.stringify(['o1', 'o2']))]).toEqual(['o1', 'o2']);
      // Damaged or missing turns it off, never on.
      for (const raw of [null, undefined, '', 'nope', '{"o1":true}', '[1,null]']) expect(parseOpenOrgs(raw).size, String(raw)).toBe(0);
    });

    // Off until someone turns it on, or a teammate lets the person in offline (2026-11-29).
    it('the switch is off until pressed on', () => {
      expect(openSwitchOf(null)).toBe(false);
      expect(openSwitchOf(undefined)).toBe(false);
      expect(openSwitchOf('')).toBe(false);
      expect(openSwitchOf('true')).toBe(true);
      expect(openSwitchOf('false')).toBe(false);
    });

    it('runs only with every input agreeing: never on a worn phone, behind the app lock, with a screen open, while busy, online or resting', () => {
      const all: OpenGate = {
        feature: true, switchOn: true, granted: true, radiosOn: true, offered: true, worn: false, locked: false, active: true, offline: true, busy: false, screenOpen: false,
        resting: false, ready: true
      };
      expect(openMayRun(all)).toBe(true);
      const closes: Partial<OpenGate>[] = [
        { feature: false }, { switchOn: false }, { granted: false }, { radiosOn: false }, { offered: false }, { worn: true }, { locked: true }, { active: false }, { offline: false },
        { busy: true }, { screenOpen: true }, { resting: true }, { ready: false }
      ];
      expect(closes.length).toBe(Object.keys(all).length);
      for (const c of closes) expect(openMayRun({ ...all, ...c }), JSON.stringify(c)).toBe(false);
    });

    // Decision 230 as amended: a day met is kept only where the mode that reads it may run, and never under a cover.
    // A moment of signal at a meetup does not cut a session; online nothing new starts (2026-11-29).
    it('reads as offline while offline, and online only for a room already running, in a session or for its first minute', () => {
      expect(offlineForSharing({ running: false, session: false, onlineForMs: null })).toBe(true);
      expect(offlineForSharing({ running: false, session: false, onlineForMs: 0 })).toBe(false);
      expect(offlineForSharing({ running: true, session: false, onlineForMs: NEARBY_ONLINE_GRACE_MS - 1 })).toBe(true);
      expect(offlineForSharing({ running: true, session: false, onlineForMs: NEARBY_ONLINE_GRACE_MS })).toBe(false);
      expect(offlineForSharing({ running: true, session: true, onlineForMs: 10 * NEARBY_ONLINE_GRACE_MS })).toBe(true);
      expect(offlineForSharing({ running: false, session: true, onlineForMs: 1 })).toBe(false);
    });

    // 2026-11-30: a person who flips in and out of LangQuest must not get a fresh meetup, scanning all the time, each time.
    it('the radio timing carries on from run to run while the switch stays on and the language offline, and starts afresh otherwise', () => {
      expect(timingCarriesOn({ switchOn: true, offline: true })).toBe(true);
      expect(timingCarriesOn({ switchOn: false, offline: true })).toBe(false);
      expect(timingCarriesOn({ switchOn: true, offline: false })).toBe(false);
    });

    it('Share nearby notes the day it meets a teammate only with the feature and the switch on, and no cover', () => {
      expect(notesMetOf({ feature: true, switchOn: true, worn: false })).toBe(true);
      for (const c of [{ feature: false }, { switchOn: false }, { worn: true }]) expect(notesMetOf({ feature: true, switchOn: true, worn: false, ...c }), JSON.stringify(c)).toBe(false);
    });
  });
});
