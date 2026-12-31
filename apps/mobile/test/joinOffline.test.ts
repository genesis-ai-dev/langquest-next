import {
  afterCopy, afterGrant, askingRecord, copyWholeMark, goOnOnline, JOIN_START, joinEndOf, joinFilesGot, joinGuideFilesCame, joinGuideFilesLine, joinName, joinReducer, notEmptyWhy, seedsFor, wholeAtStart,
  type JoinAction, type JoinStage
} from '../src/nearby/joinOfflineModel';
import { keepGrant, setWhenWhole, type GrantStores } from '../src/nearby/joinGrant';
import { localPersonText, mayKeepLocalPerson, parseLocalPerson, type LocalPerson } from '../src/session/localPersonModel';
import { inviteChain, KEY, person } from './localPersonFixtures';

/**
 * Joining offline on the newcomer's phone (docs/nearby-sync-plan.md 14.1, 3 to 5). Why these
 * tests: a newcomer may join only a phone with nobody on it, or a local person would lock out
 * everyone signed out there; a grant must be kept in the record and where signing reads it, with
 * its discovery key, though no session exists; and the person is set only once the copy is whole,
 * because the app remounts on the actor id.
 */

const empty = { session: false, locks: false, handOvers: false, local: null, unsent: false };

describe('only a phone with nobody on it takes a newcomer', () => {
  it('refuses a session, a lock, a hand-over, a granted local person, unsent work or a cover, and says which', () => {
    expect(notEmptyWhy(empty)).toBeNull();
    expect(notEmptyWhy({ ...empty, session: true })).toBe('session');
    expect(notEmptyWhy({ ...empty, locks: true })).toBe('locks');
    expect(notEmptyWhy({ ...empty, handOvers: true })).toBe('hand-over');
    expect(notEmptyWhy({ ...empty, unsent: true })).toBe('unsent');
    expect(notEmptyWhy({ ...empty, worn: true })).toBe('cover');
    for (const stage of ['filling', 'ready', 'joined', 'done'] as const) expect(notEmptyWhy({ ...empty, local: person({ stage }) })).toBe('local-person');
    // A leftover record with nothing granted is no one: a new key replaces it.
    expect(notEmptyWhy({ ...empty, local: person({ stage: 'asking' }) })).toBeNull();
  });

  it('keeps a leftover ask only with the same key and name, so a dropped link gets the same id', () => {
    const left = person({ stage: 'asking' });
    expect(askingRecord(left, KEY, 'Nyibol')).toBe(left);
    expect(askingRecord(left, 'Z'.repeat(43), 'Nyibol')).toBeNull();
    expect(askingRecord(left, KEY, 'Someone')).toBeNull();
    expect(askingRecord(left, null, 'Nyibol')).toBeNull();
    expect(askingRecord(person({ stage: 'filling' }), KEY, 'Nyibol')).toBeNull();
  });
});

describe('the grant and the copy', () => {
  const asked = person({ stage: 'asking' });
  const grant = { chain: inviteChain({ profileId: asked.profileId }), orgId: 'org-1', languageId: 'lang-1', discovery: { key: 'k'.repeat(43), gen: 4, floor: 2 } };

  function stores(o: { keep?: boolean; find?: boolean } = {}) {
    const log: string[] = [];
    const kept: LocalPerson[] = [];
    const chains: Record<string, Record<string, unknown[]>> = {};
    const find: Record<string, string> = {};
    const seeds = new Map<string, string>();
    const missed: string[] = [];
    const s: GrantStores = {
      keepLocalPerson: async (p) => { log.push('record'); if (o.keep === false) return false; kept.push(p); return true; },
      keepChains: async (id, c) => { log.push('chain'); chains[id] = c; },
      keepFindKeys: async (id, raw) => { log.push('key'); if (o.find === false) return false; find[id] = raw; return true; },
      seed: async (pairs) => { log.push('seed'); for (const [k, v] of pairs) seeds.set(k, v); },
      missed: (w) => missed.push(w)
    };
    return { s, log, kept, chains, find, seeds, missed };
  }

  it('keeps the chain in the record and in nearbyChain, then the discovery key with no session, then the first start\'s seeds', async () => {
    const t = stores();
    const next = await keepGrant(asked, grant, t.s);
    expect(t.log).toEqual(['record', 'chain', 'key', 'seed']);
    expect(next).toMatchObject({ stage: 'filling', chain: grant.chain, profileId: asked.profileId });
    expect(t.kept).toEqual([next]);
    expect(t.chains[asked.profileId]).toEqual({ 'org-1': grant.chain });
    expect(JSON.parse(t.find[asked.profileId]!)).toEqual({ 'org-1/lang-1': { gen: 4, key: 'k'.repeat(43), floor: 2, direct: false } });
    expect(t.seeds.get(`selection:${asked.profileId}`)).toBe(JSON.stringify({ orgId: 'org-1' }));
    expect(t.seeds.get(`language:${asked.profileId}:org-1`)).toBe('lang-1');
    expect(t.seeds.get(`joined:${asked.profileId}`)).toBe('1');
  });

  it('a grant the record will not take keeps nothing at all, and the session asks for no copy', async () => {
    const t = stores({ keep: false });
    await expect(keepGrant(asked, grant, t.s)).rejects.toThrow();
    expect(t.log).toEqual(['record']);
    const other = stores();
    await expect(keepGrant(asked, { ...grant, chain: inviteChain({ profileId: 'someone-else' }) }, other.s)).rejects.toThrow();
    expect(other.log).toEqual([]);
  });

  // Carl, 2026-11-24: a phone that joined offline never heard the server say the organization shares while
  // LangQuest is open, so it never did, and the two phones never met by themselves. The inviter's word stands in.
  // 2026-11-29: one feature, `nearby`, and the switch starts on for a phone let in offline.
  it('takes the organization as sharing while open from the inviter\'s grant and turns the switch on, before the seeds, and nothing when the grant does not say nearby', async () => {
    const open: [string, readonly string[]][] = [];
    const t = stores();
    const s = {
      ...t.s, keepOpenOrgs: async (id: string, orgs: readonly string[]) => { t.log.push('open'); open.push([id, orgs]); },
      switchOn: async () => { t.log.push('switch'); }
    };
    await keepGrant(asked, { ...grant, features: ['nearby', 'nearby_join'] }, s);
    expect(t.log).toEqual(['record', 'chain', 'key', 'open', 'switch', 'seed']);
    expect(open).toEqual([[asked.profileId, ['org-1']]]);
    for (const features of [undefined, [], ['nearby_join']]) {
      const u = stores();
      await keepGrant(asked, { ...grant, ...(features ? { features } : {}) }, { ...u.s, keepOpenOrgs: async () => { u.log.push('open'); }, switchOn: async () => { u.log.push('switch'); } });
      expect(u.log, JSON.stringify(features)).toEqual(['record', 'chain', 'key', 'seed']);
    }
  });

  // docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md: the passages the inviter chose are kept offline in
  // the grant's language, before the seeds and the copy, so the join's steps after the copy bring their recordings.
  it('keeps the passages the inviter chose offline, in the grant\'s language, before the seeds, and nothing when none were chosen', async () => {
    const kept: [string, string, readonly string[]][] = [];
    const t = stores();
    const s = { ...t.s, keepOffline: async (orgId: string, languageId: string, ids: readonly string[]) => { t.log.push('kept'); kept.push([orgId, languageId, ids]); } };
    await keepGrant(asked, { ...grant, kept: ['u1', 'u2'] }, s);
    expect(t.log).toEqual(['record', 'chain', 'key', 'kept', 'seed']);
    expect(kept).toEqual([[grant.orgId, grant.languageId, ['u1', 'u2']]]);
    for (const none of [undefined, []]) {
      const u = stores();
      await keepGrant(asked, { ...grant, ...(none ? { kept: none } : {}) }, { ...u.s, keepOffline: async () => { u.log.push('kept'); } });
      expect(u.log).toEqual(['record', 'chain', 'key', 'seed']);
    }
  });

  it('a key that could not be kept is said, and the grant still stands', async () => {
    const t = stores({ find: false });
    await keepGrant(asked, grant, t.s);
    expect(t.missed).toEqual(['discovery key']);
    expect(t.log).toEqual(['record', 'chain', 'key', 'seed']);
  });

  it('sets the person only once the copy is whole', async () => {
    const filling = afterGrant(asked, grant.chain)!;
    const set: LocalPerson[] = [];
    const keep = async (p: LocalPerson) => { set.push(p); return true; };
    expect(await setWhenWhole(filling, false, keep)).toBe(false);
    expect(await setWhenWhole(null, true, keep)).toBe(false);
    expect(set).toEqual([]);
    expect(await setWhenWhole(filling, true, keep)).toBe(true);
    expect(set).toEqual([{ ...filling, stage: 'ready' }]);
    expect(afterCopy(asked, true)).toBeNull();
    expect(afterCopy(person({ stage: 'ready' }), true)).toBeNull();
  });

  // Review of 2026-11-24, item 2: setting the person now waits on the steps after the copy on the join's link, which can take
  // minutes of file moves. A phone that died, or an app swiped away, in that time kept a whole copy under a `filling` record,
  // and offline only a teammate on the same versions with Share nearby open could set the person after.
  it('a person whose copy came whole before the phone died during the steps after it is set at the next start, with no teammate', () => {
    const filling = afterGrant(asked, grant.chain)!;
    const marked = copyWholeMark(filling)!;
    expect(marked).toEqual({ ...filling, copyWhole: true });
    // Still `filling`, so the app does not start over as them while the session runs; and it may be kept over the record.
    expect(marked.stage).toBe('filling');
    expect(mayKeepLocalPerson(filling, marked)).toBe(true);
    // As kept, and read back at the next start.
    const read = parseLocalPerson(localPersonText(marked));
    expect(read).toEqual(marked);
    const ready = wholeAtStart(read)!;
    expect(ready).toEqual({ ...filling, stage: 'ready' });
    expect(ready).not.toHaveProperty('copyWhole');
    expect(mayKeepLocalPerson(read, ready)).toBe(true);
    // A copy that was not whole waits for a teammate or the server, as before; nobody else is set.
    expect(wholeAtStart(filling)).toBeNull();
    expect(wholeAtStart(null)).toBeNull();
    for (const stage of ['asking', 'ready', 'joined', 'done'] as const) {
      expect(copyWholeMark(person({ stage }))).toBeNull();
      expect(wholeAtStart({ ...person({ stage }), copyWhole: true })).toBeNull();
    }
    // The mark is the `filling` stage's alone: a record at any other stage reads without it, and the person set drops it.
    expect(parseLocalPerson(localPersonText({ ...person({ stage: 'ready' }), copyWhole: true }))).not.toHaveProperty('copyWhole');
    expect(afterCopy(marked, true)).not.toHaveProperty('copyWhole');
    expect(goOnOnline(marked)).not.toHaveProperty('copyWhole');
  });

  // Carl, 2026-11-09: online, a copy left part way needs no teammate. Found on two emulators: such a person sat on the join screen online and never reached the server.
  it('sets a person whose copy stopped part way once the server answers, and no one else', () => {
    const filling = afterGrant(asked, grant.chain)!;
    expect(goOnOnline(filling)).toEqual({ ...filling, stage: 'ready' });
    for (const stage of ['asking', 'ready', 'joined', 'done'] as const) expect(goOnOnline(person({ stage }))).toBeNull();
  });

  it('seeds the names the copy gave, with the person\'s own, and leaves out what is not a name', () => {
    const seeds = new Map(seedsFor({ profileId: 'n1', orgId: 'o', languageId: 'l', name: ' Nyibol ', names: { ana: 'Ana', blank: ' ', bad: 3 as unknown as string } }));
    expect(JSON.parse(seeds.get('profile-directory:n1')!)).toEqual({ ana: 'Ana', n1: 'Nyibol' });
  });
});

describe('the progress screen', () => {
  const run = (...actions: JoinAction[]): JoinStage => actions.reduce(joinReducer, JOIN_START);

  it('goes from the name through the ask and the copy to whole', () => {
    const begun: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'asked', pictures: [3, 9] }];
    expect(run(...begun)).toEqual({ t: 'asked', pictures: [3, 9] });
    expect(run(...begun, { t: 'granted' }, { t: 'part', parts: 1, rest: false, files: 0 }, { t: 'part', parts: 2, rest: false, files: 0 })).toEqual({ t: 'copying', parts: 2, rest: false, files: 0 });
    expect(run(...begun, { t: 'granted' }, { t: 'copied', whole: true })).toEqual({ t: 'whole' });
  });

  // Carl, 2026-12-16: the inviter's screen said one number of parts sent and this one about twice it, since this one
  // counted every message on the link, its own asks too. Now it counts the parts taken, as the inviter counts them.
  it('counts the parts taken, as the inviter counts those sent: never back, and nothing else moves it', () => {
    const granted: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'asked', pictures: [3, 9] }, { t: 'granted' }];
    const part = (parts: number): JoinAction => ({ t: 'part', parts, rest: false, files: 0 });
    const three = run(...granted, part(1), part(1), part(3));
    expect(three).toEqual({ t: 'copying', parts: 3, rest: false, files: 0 });
    // A message that took no part, or a report from before the last, leaves the screen as it was.
    expect(joinReducer(three, part(3))).toBe(three);
    expect(joinReducer(three, part(2))).toBe(three);
  });

  // Carl, 2026-12-03: after the copy the inviter's bar counts the files sent, and this screen counts the same files as received.
  it('counts the files taken once the copy is whole, as the inviter counts those sent, and stops counting parts', () => {
    const granted: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'asked', pictures: [3, 9] }, { t: 'granted' }];
    const part = (rest: boolean, files: number, parts = 0): JoinAction => ({ t: 'part', parts, rest, files });
    expect(run(...granted, part(false, 0, 1), part(false, 0, 2), part(true, 0, 2))).toEqual({ t: 'copying', parts: 2, rest: true, files: 0 });
    expect(run(...granted, part(false, 0, 1), part(true, 0, 1), part(true, 1, 1), part(true, 3, 1))).toEqual({ t: 'copying', parts: 1, rest: true, files: 3 });
    // Never back, and the steps after the copy never go back to counting parts.
    expect(run(...granted, part(true, 3), part(true, 2))).toMatchObject({ rest: true, files: 3 });
    expect(run(...granted, part(true, 3), part(false, 3))).toMatchObject({ parts: 0, rest: true, files: 3 });
    // A report that moved no file leaves the state as it was: the session reports every message.
    const counting = run(...granted, part(true, 2));
    expect(joinReducer(counting, part(true, 2))).toBe(counting);
    // Not before the grant, nor once the copy has ended.
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, part(true, 4))).toEqual({ t: 'connecting' });
    expect(run(...granted, { t: 'copied', whole: true }, part(true, 4))).toEqual({ t: 'whole' });
  });

  it('counts the recordings and the guides\' pictures and audio taken, as the inviter counts those sent', () => {
    expect(joinFilesGot({ files: { got: 2 }, libraryFiles: { got: 5 } })).toBe(7);
    // An older phone on either side: no library files step.
    expect(joinFilesGot({ files: { got: 2 }, libraryFiles: null })).toBe(2);
    expect(joinFilesGot({ files: { got: 0 }, libraryFiles: { got: 0 } })).toBe(0);
  });

  it('says guide pictures and audio come later once the copy is left to finish or whole without them, and not before it or when not let in', () => {
    // The starting copy carries no guide files; the first Wi-Fi session with a teammate brings them (5.12, Library files).
    const begun: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'asked', pictures: [3, 9] }];
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'copied', whole: true }))).toBe(true);
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'copied', whole: true, guideFilesCame: false }))).toBe(true);
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'copied', whole: false }))).toBe(true);
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'copied', whole: false }, { t: 'look' }))).toBe(true);
    // Set online, or at the next start from a copy marked whole: nothing says any came.
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'copied', whole: false }, { t: 'online' }))).toBe(true);
    expect(joinGuideFilesLine(run(...begun))).toBe(false);
    expect(joinGuideFilesLine(run(...begun, { t: 'ended', why: 'not-let-in' }))).toBe(false);
    expect(joinGuideFilesLine(run({ t: 'checked', notEmpty: null, code: true, filling: false }))).toBe(false);
  });

  // The review of 2026-11-24, item 2: the join's link now brings the guides' files after a whole copy, and the line still sent the
  // newcomer to Share nearby for files that had already come.
  it('says nothing of guide pictures and audio while the copy comes, nor once the link brought some', () => {
    const begun: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'asked', pictures: [3, 9] }];
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }))).toBe(false);
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'part', parts: 1, rest: false, files: 0 }))).toBe(false);
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'part', parts: 1, rest: true, files: 2 }))).toBe(false);
    const came = run(...begun, { t: 'granted' }, { t: 'copied', whole: true, guideFilesCame: true });
    expect(came).toEqual({ t: 'whole', guideFilesCame: true });
    expect(joinGuideFilesLine(came)).toBe(false);
    // A drop after it, or the server answering, changes nothing.
    expect(joinGuideFilesLine(joinReducer(came, { t: 'ended', why: 'dropped' }))).toBe(false);
    expect(joinGuideFilesLine(joinReducer(came, { t: 'online' }))).toBe(false);
    // A teammate met while looking that finished the copy and brought them.
    expect(joinGuideFilesLine(run(...begun, { t: 'granted' }, { t: 'copied', whole: false }, { t: 'look' }, { t: 'copied', whole: true, guideFilesCame: true }))).toBe(false);
  });

  it('counts guide pictures and audio as come only when the session ended done and its library files step brought one', () => {
    const done = { how: 'done' };
    expect(joinGuideFilesCame({ ended: done, libraryFiles: { got: 3 } })).toBe(true);
    expect(joinGuideFilesCame({ ended: done, libraryFiles: { got: 1 } })).toBe(true);
    // An older phone on either side, or no library half: no library files step at all.
    expect(joinGuideFilesCame({ ended: done, libraryFiles: null })).toBe(false);
    // The teammate's phone held none the guides name.
    expect(joinGuideFilesCame({ ended: done, libraryFiles: { got: 0 } })).toBe(false);
    // The link dropped, or the person left, during the steps after the copy: the rest come later.
    expect(joinGuideFilesCame({ ended: { how: 'dropped' }, libraryFiles: { got: 2 } })).toBe(false);
    expect(joinGuideFilesCame({ ended: { how: 'said' }, libraryFiles: { got: 2 } })).toBe(false);
    expect(joinGuideFilesCame(null)).toBe(false);
    // Start now stopped it once backups were next (2026-12-09): the guide files, which come before them, came.
    expect(joinGuideFilesCame({ ended: { how: 'said' }, files: { backupsBegan: true }, libraryFiles: { got: 2 } })).toBe(true);
    expect(joinGuideFilesCame({ ended: { how: 'said' }, files: { backupsBegan: true }, libraryFiles: { got: 0 } })).toBe(false);
  });

  // Carl, 2026-12-09: the join brings backups too, after what the person needs, and the person may start without them.
  it('says the person may start once backups are next, and keeps saying so', () => {
    const granted: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'asked', pictures: [3, 9] }, { t: 'granted' }];
    const part = (files: number, ready?: boolean): JoinAction => ({ t: 'part', parts: 1, rest: true, files, ...(ready === undefined ? {} : { ready }) });
    expect(run(...granted, part(4))).toEqual({ t: 'copying', parts: 0, rest: true, files: 4 });
    expect(run(...granted, part(4), part(4, true))).toEqual({ t: 'copying', parts: 0, rest: true, files: 4, ready: true });
    expect(run(...granted, part(4, true), part(6, false))).toEqual({ t: 'copying', parts: 0, rest: true, files: 6, ready: true });
    const ready = run(...granted, part(4, true));
    expect(joinReducer(ready, part(4, true))).toBe(ready);
  });

  it('says why a phone that holds someone\'s work cannot join, and asks for a code when none was scanned', () => {
    expect(run({ t: 'checked', notEmpty: 'locks', code: true, filling: false })).toEqual({ t: 'not-empty', why: 'locks' });
    expect(run({ t: 'checked', notEmpty: null, code: false, filling: false })).toEqual({ t: 'no-code' });
    expect(run({ t: 'checked', notEmpty: null, code: false, filling: true })).toEqual({ t: 'unfinished' });
    // The local person the check sees is the one whose copy is left to finish.
    expect(run({ t: 'checked', notEmpty: 'local-person', code: false, filling: true })).toEqual({ t: 'unfinished' });
  });

  it('after the grant a drop leaves the copy to finish, never a new code; before it, a new code', () => {
    const granted: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'granted' }];
    expect(run(...granted, { t: 'ended', why: 'dropped' })).toEqual({ t: 'unfinished' });
    expect(run(...granted, { t: 'copied', whole: false })).toEqual({ t: 'unfinished' });
    expect(run(...granted, { t: 'copied', whole: false }, { t: 'look' }, { t: 'look-stopped' })).toEqual({ t: 'unfinished' });
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'ended', why: 'not-let-in' })).toEqual({ t: 'ended', why: 'not-let-in' });
  });

  it('goes on when the server answers while the copy is left to finish, and not before the grant', () => {
    const left: JoinAction[] = [{ t: 'checked', notEmpty: null, code: false, filling: true }];
    expect(run(...left, { t: 'online' })).toEqual({ t: 'whole' });
    expect(run(...left, { t: 'look' }, { t: 'online' })).toEqual({ t: 'whole' });
    expect(run(...left, { t: 'look' }, { t: 'wifi-off' }, { t: 'online' })).toEqual({ t: 'whole' });
    // Before the grant there is no one to set: the server's answer changes nothing.
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'online' })).toEqual({ t: 'name' });
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'online' })).toEqual({ t: 'connecting' });
    // A copy still coming goes on coming; the screen goes on only once it has stopped.
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'granted' }, { t: 'online' })).toEqual({ t: 'copying', parts: 0, rest: false, files: 0 });
  });

  it('says when the teammate met runs another version, and keeps saying so while looking on', () => {
    const left: JoinAction[] = [{ t: 'checked', notEmpty: null, code: false, filling: true }, { t: 'look' }];
    expect(run(...left, { t: 'other-version' })).toEqual({ t: 'looking', otherVersion: true });
    expect(run(...left, { t: 'other-version' }, { t: 'look-stopped' })).toEqual({ t: 'unfinished', otherVersion: true });
    expect(run(...left, { t: 'other-version' }, { t: 'look-stopped' }, { t: 'look' })).toEqual({ t: 'looking', otherVersion: true });
    expect(run(...left, { t: 'other-version' }, { t: 'copied', whole: true })).toEqual({ t: 'whole' });
    // Only while a copy is left to finish.
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'other-version' })).toEqual({ t: 'name' });
  });

  // 2026-12-23, on a real phone: the copy failed on the new phone whoever gave it, and the screen went on saying that any
  // teammate could finish it.
  it('stops looking when this phone could not keep the copy, and says so until the person tries again', () => {
    const granted: JoinAction[] = [{ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'start' }, { t: 'granted' }];
    const left: JoinAction[] = [{ t: 'checked', notEmpty: null, code: false, filling: true }, { t: 'look' }];
    for (const from of [granted, left]) {
      expect(run(...from, { t: 'not-kept' })).toEqual({ t: 'unfinished', notKept: true });
      // The room's stop comes after.
      expect(run(...from, { t: 'not-kept' }, { t: 'look-stopped' })).toEqual({ t: 'unfinished', notKept: true });
      expect(run(...from, { t: 'not-kept' }, { t: 'look' })).toEqual({ t: 'looking' });
      expect(run(...from, { t: 'not-kept' }, { t: 'online' })).toEqual({ t: 'whole' });
    }
    expect(run({ t: 'checked', notEmpty: null, code: true, filling: false }, { t: 'not-kept' })).toEqual({ t: 'name' });
  });

  it('reads how a session ended for someone not let in', () => {
    const base = { versionsDiffer: false, clockOff: false, join: { granted: false, refused: null } };
    expect(joinEndOf({ ...base, ended: { how: 'heard', reason: 'stopped' } })).toBe('not-let-in');
    expect(joinEndOf({ ...base, ended: { how: 'silent' } })).toBe('no-answer');
    expect(joinEndOf({ ...base, versionsDiffer: true, ended: { how: 'said', reason: 'protocol' } })).toBe('versions');
    expect(joinEndOf({ ...base, clockOff: true, ended: { how: 'said', reason: 'protocol' } })).toBe('clock');
    expect(joinEndOf({ ...base, ended: { how: 'said', reason: 'identity' } })).toBe('refused');
    expect(joinEndOf({ ...base, ended: { how: 'dropped' } })).toBe('dropped');
  });

  it('takes a name of 1 to 80 characters with no control character', () => {
    expect(joinName('  Nyibol   Deng ')).toBe('Nyibol Deng');
    expect(joinName('   ')).toBeNull();
    expect(joinName('x'.repeat(81))).toBeNull();
    expect(joinName('a\u0007b')).toBeNull();
  });
});
