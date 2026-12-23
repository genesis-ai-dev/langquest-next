import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { originsOf, originWords } from '../src/nearby/nearbyHistoryModel';
import { nearbyRunReducer, nearbyViewOf, NEARBY_RUN_START, type NearbyRunAction, type NearbyRunState, type NearbyView, type TeammateState } from '../src/nearby/nearbyRunModel';
import { NOTHING_TO_CARRY, type CarrySeen } from '../src/nearby/readyToCarryModel';
import { nearbyRowShown } from '../src/nearby/nearbyRowModel';
import {
  CAME_WORDS, connectHelp, endedWords, NEARBY_BUTTON_WORDS, nearbyButtonLookOf, nearbyButtonOf, nearbyRowWords, sameNearbyButton, PERMISSION_WORDS, PHONE_WORDS, phoneWords, RADIO_WORDS, SEEN_WORDS, stageOf, STOP_WORDS, SWITCH_WORDS,
  permissionWordsOf, setUpNeedOf, SWITCH_PERMISSION_WORDS, switchLineOf, teammateRowsOf, teammatesShown, TEAMMATE_WORDS, WHY_NOT_WORDS, sharingNow, type SwitchFacts
} from '../src/nearby/shareNearbyModel';

// Share nearby's states (docs/nearby-sync-plan.md 5.8, section 8): tested through the model, since
// the web has no Share nearby and no radio runs in a test. Every state has words in English.

const ROOT = join(import.meta.dirname, '..');
type Tree = { [k: string]: string | Tree };
const en = { ...JSON.parse(readFileSync(join(ROOT, 'src/i18n/en.json'), 'utf8')), ...JSON.parse(readFileSync(join(ROOT, 'src/nearby/i18n/en.json'), 'utf8')) } as Tree;
const disguiseEn = JSON.parse(readFileSync(join(ROOT, 'src/disguise/i18n/en.json'), 'utf8')) as Tree;
const has = (tree: Tree, key: string) => typeof key.split('.').reduce<Tree | string | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), tree) === 'string';

const LINE = {
  tag: 't', profileId: null as string | null, role: 'i' as const, how: 'silent', linkKind: null, eventsIn: 0, eventsOut: 0, refused: 0, filesIn: 0, filesOut: 0, filesFailed: 0, guideFilesIn: 0,
  guideFilesShort: 0, docsIn: 0, noRoom: false, cutBackups: false, olderFromServer: false, workDone: false, triesAgain: false
};

const view = (over: Partial<Omit<Parameters<typeof nearbyViewOf>[0], 'run'>> = {}, run: Partial<NearbyRunState> = {}): NearbyView => nearbyViewOf({
  offered: true, iphone: false, tapCoversAll: false, whyNot: null, radiosOff: [], permissions: { state: 'granted', step: { t: 'ready' } }, worn: false, holding: 0, hold: true,
  carry: NOTHING_TO_CARRY, switchOn: true, offline: true,
  ...over, run: { ...NEARBY_RUN_START, ...run }
});

describe('whether Sync shows the Share nearby row', () => {
  // Why: the row vanished on a carrier's phone that had set up too many new phones in a day (the
  // server signs at most five new keys a day for one person), with nothing saying why (Carl,
  // 2026-11-19). Where the organization has nearby on, it now stays, disabled, saying what is missing.
  const at = (o: Partial<Parameters<typeof nearbyRowShown>[0]> = {}) => nearbyRowShown({ offered: false, orgOn: true, limited: false, readOnly: false, ...o });

  it('shows the row with nothing missing once the phone holds what it needs', () => {
    expect(at({ offered: true })).toEqual({ shown: true, missing: null });
    expect(at({ offered: true, orgOn: null })).toEqual({ shown: true, missing: null });
  });

  it('keeps the row, disabled, with why, where the organization has nearby on and the phone lacks a certificate or key', () => {
    expect(at()).toEqual({ shown: true, missing: 'no-certificate' });
    expect(at({ limited: true })).toEqual({ shown: true, missing: 'limited' });
  });

  it('hides it where nearby is off for the organization, before the server has said, and for someone who only views', () => {
    expect(at({ orgOn: false })).toEqual({ shown: false, missing: null });
    expect(at({ orgOn: null })).toEqual({ shown: false, missing: null });
    expect(at({ readOnly: true })).toEqual({ shown: false, missing: null });
  });

  it('words each reason, and the limit says it mends by itself', () => {
    expect(nearbyRowWords('limited', null)).toEqual({ sub: 'nearby.why.limited', help: 'nearby.rowHelp' });
    expect(nearbyRowWords('no-certificate', null)).toEqual({ sub: 'nearby.why.noCertificate', help: 'nearby.rowHelp' });
    const line = 'nearby.why.limited'.split('.').reduce<Tree | string | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), en);
    expect(line).toMatch(/tomorrow/);
  });
});

describe('the Share nearby row on Sync', () => {
  it('names a new person only where Share nearby offers Let someone in, and says why not while it cannot run', () => {
    const plain = { sub: 'nearby.rowSub', help: 'nearby.rowHelp' };
    const join = { sub: 'nearby.rowSubJoin', help: 'nearby.rowHelpJoin' };
    expect(nearbyRowWords(null, null)).toEqual(join);
    // A run-out pass still shows Let someone in on Share nearby, disabled, so the row still names it.
    expect(nearbyRowWords(null, 'expired')).toEqual(join);
    for (const why of ['loading', 'not-in-build', 'no-pass', 'no-role', 'read-only'] as const) {
      expect(nearbyRowWords(null, why), why).toEqual(plain);
    }
    expect(nearbyRowWords('android-too-old', null)).toEqual({ sub: 'nearby.why.androidTooOld', help: 'nearby.rowHelp' });
    expect(nearbyRowWords('no-key', 'no-pass')).toEqual({ sub: 'nearby.why.noKey', help: 'nearby.rowHelp' });
    for (const k of ['rowSub', 'rowSubJoin', 'rowHelp', 'rowHelpJoin']) expect(has(en, `nearby.${k}`), k).toBe(true);
    // The install file is on Ready for offline's list now, not under this row (Carl, 2026-11-18).
    for (const k of ['rowHelpRemind', 'installFile.remind']) expect(has(en, `nearby.${k}`), k).toBe(false);
    // Carl's words, shortened with him (2026-11-19): "share" is the act, and work goes both ways.
    expect(en.nearby).toMatchObject({
      rowSub: 'Share work with teammates without internet',
      rowSubJoin: 'Share work with teammates, or bring in a new person, without internet'
    });
  });

  // 2026-11-30: the switch moved to every header, and Sync's Share nearby row says what the switch is doing.
  // 2026-12-04: the header's button opens Share nearby itself, with no sheet.
  // 2026-12-08: one switch, Share nearby, and cards, in place of Automatically and Meeting.
  // 2026-12-10: giving LangQuest to a new person is on Share nearby alone, with no row on Sync.
  it('the header\'s button and Share nearby\'s switch and cards have their words, and the sheet\'s, the two switches\' and the row Sync had for a new person are gone', () => {
    const cards = ['recordings', 'recordingsHere', 'recordingsThere', 'recordingsSettings', 'shareRecordings', 'shareRecordingsHelp', 'settingsHelp', 'keep', 'keepHelp', 'all', 'allLine', 'keepAll', 'keepAllHelp'];
    for (const k of ['button.help', 'button.inShare', 'switch.row', 'switch.sub', 'switch.help', ...cards.map((c) => `cards.${c}`),
      'share.title', 'share.titleAll', 'share.line', 'share.stop', 'share.stopHelp']) {
      expect(has(en, `nearby.${k}`), k).toBe(true);
    }
    for (const k of ['screenRow', 'screenRowSub', 'screenRowSubJoin', 'hold', 'button.openHelp', 'switch.turnOn', 'switchNeed.allow', 'switchNeed.joined', 'why.notHereYet',
      'auto', 'meeting', 'button.inMeeting', 'giveRow', 'giveRowSub', 'giveRowHelp']) {
      expect(has(en, `nearby.${k}`), k).toBe(false);
    }
  });
});

// Carl, 2026-12-22: what recordings need of an iPhone is said as Share nearby is turned on, not once recordings wait.
describe('what recordings need of this iPhone, on Share nearby', () => {
  const view = (over: Partial<Parameters<typeof setUpNeedOf>[0]> = {}): Parameters<typeof setUpNeedOf>[0] => ({
    switchOn: true, whyNot: null, permissions: { state: 'granted', step: { t: 'ready' } }, localNet: 'granted', cards: [], ...over
  });
  const waits = (who: 'settings' | 'wifi' | 'here') => ({ t: 'recordings' as const, key: 'k', profileId: 'p', count: 2, who });

  it('Local Network refused, or Wi-Fi to check while the answer is not known; nothing once allowed, on Android, or before it was asked', () => {
    expect(setUpNeedOf(view({ localNet: 'denied' }))).toBe('settings');
    expect(setUpNeedOf(view({ localNet: 'unknown' }))).toBe('wifi');
    expect(setUpNeedOf(view())).toBeNull();
    expect(setUpNeedOf(view({ localNet: null }))).toBeNull();
  });

  it('not with the switch off, while sharing cannot run here, or before Bluetooth is settled', () => {
    for (const localNet of ['denied', 'unknown'] as const) {
      expect(setUpNeedOf(view({ localNet, switchOn: false }))).toBeNull();
      expect(setUpNeedOf(view({ localNet, switchOn: null }))).toBeNull();
      expect(setUpNeedOf(view({ localNet, whyNot: 'no-pass' }))).toBeNull();
      expect(setUpNeedOf(view({ localNet, permissions: { state: 'needed', step: { t: 'explain', reason: 'bluetooth', permissions: ['BLUETOOTH'] } } }))).toBeNull();
    }
  });

  it('once: not beside a recordings card that says the same', () => {
    expect(setUpNeedOf(view({ localNet: 'denied', cards: [waits('settings')] }))).toBeNull();
    expect(setUpNeedOf(view({ localNet: 'unknown', cards: [waits('wifi')] }))).toBeNull();
    expect(setUpNeedOf(view({ localNet: 'unknown', cards: [waits('here')] }))).toBe('wifi');
  });

  it('has its words, and the line before the questions names both', () => {
    for (const k of ['localNet', 'localNetLine', 'wifi', 'wifiLine']) expect(has(en, `nearby.setUp.${k}`), k).toBe(true);
    expect(en.nearby.switchNeed.bluetooth).toMatch(/Bluetooth.*local network.*Allow both/);
  });
});

// The Share nearby switch's line on Work and on Sync and offline (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md).
describe('the Share nearby switch', () => {
  const facts = (over: Partial<SwitchFacts> = {}, run: Partial<NearbyRunState> = {}): SwitchFacts => ({
    on: true, offline: true, permissions: 'granted', radiosOff: [], ...over, run: { ...NEARBY_RUN_START, ...run }
  });
  const sam = { tag: 's', key: 'k', profileId: 'sam', older: false, state: 'here' as const };
  const ana = { tag: 'a', key: 'k2', profileId: 'ana', older: false, state: 'done' as const };

  it('off, says how to turn it on, or online that it shares only without internet', () => {
    expect(switchLineOf(facts({ on: false }))).toEqual({ t: 'off', offline: true });
    expect(switchLineOf(facts({ on: false, offline: false, permissions: 'needed' }, { running: true }))).toEqual({ t: 'off', offline: false });
  });

  it('asks for a permission online too, before anything else, and for radios only offline', () => {
    for (const permissions of ['needed', 'approximate'] as const) {
      expect(switchLineOf(facts({ permissions })), permissions).toEqual({ t: 'permission' });
      expect(switchLineOf(facts({ permissions, offline: false })), permissions).toEqual({ t: 'permission' });
    }
    expect(switchLineOf(facts({ permissions: 'blocked', radiosOff: ['wifi'] }))).toEqual({ t: 'settings' });
    expect(switchLineOf(facts({ radiosOff: ['bluetooth'] }))).toEqual({ t: 'radios', off: ['bluetooth'] });
    expect(switchLineOf(facts({ offline: false, radiosOff: ['wifi'] }))).toEqual({ t: 'online' });
  });

  it("an iPhone whose Local Network was refused says recordings cannot go across, before any wait, and the header's button asks for the person (2026-12-22)", () => {
    const refused = { t: 'local-net' };
    expect(switchLineOf(facts({ localNet: 'denied' }))).toEqual(refused);
    // Online too, where the person turns the switch on, as a permission is.
    expect(switchLineOf(facts({ localNet: 'denied', offline: false }))).toEqual(refused);
    // After what stops all sharing, and not over a session under way.
    expect(switchLineOf(facts({ localNet: 'denied', permissions: 'needed' }))).toEqual({ t: 'permission' });
    expect(switchLineOf(facts({ localNet: 'denied', radiosOff: ['bluetooth'] }))).toEqual({ t: 'radios', off: ['bluetooth'] });
    expect(switchLineOf(facts({ localNet: 'denied', on: false }))).toEqual({ t: 'off', offline: true });
    const current = { peer: null, tag: 's', phase: 'events' } as unknown as NearbyRunState['current'];
    expect(switchLineOf(facts({ localNet: 'denied' }, { running: true, current, teammates: [sam] })).t).toBe('sharing');
    // Not known asks nothing of anyone away from Share nearby's page.
    for (const localNet of ['granted', 'unknown', null] as const) expect(switchLineOf(facts({ localNet })), String(localNet)).toEqual({ t: 'on' });
    expect(nearbyButtonLookOf(true, { t: 'local-net' }, true)).toBe('attention');
    // An Android that asks nothing, and what is not read yet, count as allowed and on.
    expect(switchLineOf(facts({ permissions: 'none' }))).toEqual({ t: 'on' });
    expect(switchLineOf(facts({ permissions: null, radiosOff: null }))).toEqual({ t: 'on' });
  });

  it('says what the room does: looking, sharing with a teammate by name, up to date with one or with everyone', () => {
    expect(switchLineOf(facts({}, { running: true }))).toEqual({ t: 'looking' });
    const current = { tag: 's', role: 'i' as const, eventsIn: 0, eventsOut: 0, filesIn: 2, filesOut: 0, guideFilesIn: 0, docsIn: 0 };
    expect(switchLineOf(facts({}, { running: true, current, teammates: [sam] }))).toEqual({ t: 'sharing', with: 'sam' });
    expect(switchLineOf(facts({}, { running: true, current: { ...current, tag: 'x' }, teammates: [sam] }))).toEqual({ t: 'sharing', with: null });
    expect(switchLineOf(facts({}, { running: true, level: true, met: true, teammates: [sam] }))).toEqual({ t: 'level', with: 'sam' });
    expect(switchLineOf(facts({}, { running: true, level: true, met: true, teammates: [sam, ana] }))).toEqual({ t: 'level', with: null });
    // Level with nobody heard is still looking (5.11).
    expect(switchLineOf(facts({}, { running: true, level: true }))).toEqual({ t: 'looking' });
    // A room still running a moment after the phone came online goes on saying what it does.
    expect(switchLineOf(facts({ offline: false }, { running: true, current, teammates: [sam] }))).toEqual({ t: 'sharing', with: 'sam' });
  });

  it('has English words for every line and for the switch itself', () => {
    expect(Object.values(SWITCH_WORDS).filter((k) => !has(en, k))).toEqual([]);
    for (const k of ['help', 'offTitle', 'offLine', 'onlineTitle', 'onlineLine']) expect(has(en, `nearby.switch.${k}`), k).toBe(true);
    // The quiet mode's own switch and lines are gone: there is one switch.
    for (const k of ['whileOpen', 'whileOpenHelp', 'whileOpenNow', 'whileOpenOn', 'whileOpenNeeds']) expect(has(en, `nearby.${k}`), k).toBe(false);
  });
});

describe('Share nearby\'s states', () => {
  it('says why it cannot run before anything else, the phone too old among them', () => {
    expect(stageOf(view({ whyNot: 'android-too-old', radiosOff: ['bluetooth'] }))).toEqual({ t: 'unavailable', why: 'android-too-old' });
    expect(stageOf(view({ whyNot: 'loading' }))).toEqual({ t: 'unavailable', why: 'loading' });
  });

  it('on a phone that wears a cover, hands a press, the warning and its stops to the cover\'s notes, before radios and prompts', () => {
    expect(stageOf(view({ worn: true, radiosOff: ['wifi'] }))).toEqual({ t: 'cover', stopped: null });
    expect(stageOf(view({ worn: true }, { pressed: true, stopped: null }))).toEqual({ t: 'starting' });
    expect(stageOf(view({ worn: true, permissions: { state: 'needed', step: { t: 'warn' } } }, { pressed: true }))).toEqual({ t: 'cover', stopped: null });
    expect(stageOf(view({ worn: true }, { stopped: 'left' }))).toEqual({ t: 'cover', stopped: 'left' });
  });

  // 2026-11-29: the switch first; a permission online too, since it is granted once; then the internet; radios only offline.
  it('says the switch is off, then why before Android asks, the settings when Android will not ask, the internet, then radios', () => {
    const explain = { t: 'explain' as const, reason: 'nearby-devices' as const, permissions: ['BLUETOOTH_SCAN' as const] };
    expect(stageOf(view({ switchOn: false, radiosOff: ['wifi'], permissions: { state: 'needed', step: explain } }))).toEqual({ t: 'off' });
    // 2026-12-08: off is off, with nothing of its own to say before it is turned on.
    expect(stageOf(view({ switchOn: false }, { running: true }))).toEqual({ t: 'off' });
    // A covered phone has no switch: no tapped share and no card reaches its page.
    const share = { keys: ['k'], until: 1_000 };
    expect(view({ worn: true, sharing: share, cards: [{ t: 'all', keys: ['k'] }] })).toMatchObject({ sharing: null, cards: [] });
    expect(view({ sharing: share }).sharing).toEqual(share);
    expect(stageOf(view({ switchOn: null }))).toEqual({ t: 'unavailable', why: 'loading' });
    expect(stageOf(view({ offline: false, radiosOff: ['wifi'], permissions: { state: 'needed', step: explain } }))).toEqual({ t: 'permission', reason: 'nearby-devices', permissions: ['BLUETOOTH_SCAN'] });
    expect(stageOf(view({ permissions: { state: 'blocked', step: { t: 'settings' } } }))).toEqual({ t: 'settings' });
    expect(stageOf(view({ offline: false, radiosOff: ['wifi'] }, { running: true }))).toEqual({ t: 'online' });
    expect(stageOf(view({ radiosOff: ['bluetooth', 'location'] }))).toEqual({ t: 'radios', off: ['bluetooth', 'location'] });
    // A phone that wears a cover has no switch, and shares only offline too.
    expect(stageOf(view({ worn: true, offline: false }, { pressed: true }))).toEqual({ t: 'online' });
  });

  it('then a stop that latched, then running, level or sharing, then starting', () => {
    expect(stageOf(view({}, { stopped: 'idle' }))).toEqual({ t: 'stopped', why: 'idle' });
    expect(stageOf(view({}, { running: true }))).toEqual({ t: 'running', level: false, sharing: false });
    expect(stageOf(view({}, { running: true, level: true, met: true }))).toEqual({ t: 'running', level: true, sharing: false });
    // Level with nobody heard this run is still looking for teammates (5.11).
    expect(stageOf(view({}, { running: true, level: true }))).toEqual({ t: 'running', level: false, sharing: false });
    expect(stageOf(view({}, { running: true, current: { tag: 't', role: 'i', eventsIn: 0, eventsOut: 0, filesIn: 0, filesOut: 0, guideFilesIn: 0, docsIn: 0 } }))).toMatchObject({ sharing: true });
    expect(stageOf(view())).toEqual({ t: 'starting' });
  });

  it('has English words for every state, and leaves the stops only a covered phone has to the cover\'s own words', () => {
    const keys = [
      ...Object.values(WHY_NOT_WORDS), ...Object.values(RADIO_WORDS), ...Object.values(PERMISSION_WORDS), ...Object.values(TEAMMATE_WORDS), ...Object.values(SEEN_WORDS),
      ...Object.values(STOP_WORDS).filter((k): k is NonNullable<typeof k> => k !== null),
      ...['done', 'dropped', 'stalled', 'no-answer', 'silent', 'heard', 'said', 'failed', 'odd'].map(endedWords).filter((k) => k !== null)
    ];
    expect(keys.filter((k) => !has(en, k))).toEqual([]);
    // Share nearby's Teammates list (2026-11-30) and Me's reminder on Sync and offline (docs/nearby-sync-plan.md 15.5).
    expect(['teamTitle', 'onlyHere', 'onlyHereHelp', 'quietUntil', 'quietSoon', 'quietLapsed'].map((k) => `nearby.carry.${k}`).filter((k) => !has(en, k))).toEqual([]);
    // Each teammate's last session (2026-11-30).
    expect(['okToday', 'ok', 'unknown', 'failed', 'help'].map((k) => `nearby.last.${k}`).filter((k) => !has(en, k))).toEqual([]);
    // The Share nearby switch's stages (2026-11-29).
    expect(['switch.offTitle', 'switch.offLine', 'switch.onlineTitle', 'switch.onlineLine'].filter((k) => !has(en, `nearby.${k}`))).toEqual([]);
    expect([STOP_WORDS.run, STOP_WORDS.level, STOP_WORDS.left]).toEqual([null, null, null]);
    for (const k of ['start', 'startLine', 'warning', 'warned', 'left', 'run', 'level']) expect(has(disguiseEn, `disguise.nearby.${k}`), k).toBe(true);
    expect([endedWords('done'), endedWords('failed')]).toEqual([null, null]);
    expect(has(en, 'nearby.state.retrying')).toBe(true);
  });

  it('draws no row for a played-back advert or a stranger: nothing moved and nobody named', () => {
    expect(teammateRowsOf([], [], false, { sessions: [LINE] })).toEqual([]);
    expect(CAME_WORDS.map(([, k]) => k).filter((k) => !has(en, k))).toEqual([]);
    expect(['refused', 'filesFailed', 'noRoom', 'guideFilesShort', 'cutBackups'].filter((k) => !has(en, `nearby.came.${k}`))).toEqual([]);
    expect(teammatesShown([{ tag: 'a', key: null, profileId: null, older: false, state: 'missed' }, { tag: 'b', key: null, profileId: null, older: false, state: 'maybe' }]).map((m) => m.tag)).toEqual(['b']);
  });
});

describe('Share nearby on an iPhone (section 7, phase 5)', () => {
  const iphone = { iphone: true, tapCoversAll: true };
  const words = (tree: Tree, key: string) => key.split('.').reduce<Tree | string | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), tree) as string;

  it("says why before the Bluetooth prompt, and sends a refusal to the settings in the iPhone's words", () => {
    const explain = { t: 'explain' as const, reason: 'bluetooth' as const, permissions: ['BLUETOOTH' as const] };
    expect(stageOf(view({ ...iphone, permissions: { state: 'needed', step: explain } }))).toEqual({ t: 'permission', reason: 'bluetooth', permissions: ['BLUETOOTH'] });
    expect(stageOf(view({ ...iphone, permissions: { state: 'blocked', step: { t: 'settings' } } }))).toEqual({ t: 'settings' });
    expect(phoneWords(view(iphone))).toBe(PHONE_WORDS.iphone);
    expect(phoneWords(view())).toBe(PHONE_WORDS.android);
  });

  it('never names Android, the install file or giving a new person the app, in English', () => {
    const shown = [...Object.values(PHONE_WORDS.iphone), PERMISSION_WORDS.bluetooth, connectHelp(view(iphone))];
    expect(shown.filter((k) => !has(en, k))).toEqual([]);
    for (const k of shown) expect(words(en, k), k).not.toMatch(/Android|install file|new person|Wi-Fi Direct/);
    // Android keeps its own.
    for (const k of Object.values(PHONE_WORDS.android)) expect(has(en, k), k).toBe(true);
    expect(words(en, PHONE_WORDS.android.settings)).toMatch(/Android/);
  });

  it('shows one "A teammate may be nearby" for every teammate without an echo, since one tap covers them all', () => {
    const maybe = (tag: string) => ({ tag, key: null, profileId: null, older: false, state: 'maybe' as const });
    const here = { tag: 't1', key: 'K1', profileId: 'sam', older: false, state: 'here' as const };
    const teammates = [maybe('@salt1'), here, maybe('@salt2'), maybe('t3')];
    expect(teammatesShown(teammates, true).map((m) => m.tag)).toEqual(['@salt1', 't1']);
    expect(teammatesShown(teammates).map((m) => m.tag)).toEqual(['@salt1', 't1', '@salt2', 't3']);
    expect(connectHelp(view(iphone))).toBe('nearby.connectHelpAll');
    expect(connectHelp(view())).toBe('nearby.connectHelp');
  });
});

describe("Share nearby's one list of teammates (2026-11-30)", () => {
  const heard = (tag: string, profileId: string | null, state: TeammateState) => ({ tag, key: null, profileId, older: false, state });
  const held = (profileId: string, seen: CarrySeen = 'today') => ({ profileId, seen, newestMs: seen === 'not-since-online' ? null : 5 });

  it('puts teammates heard this run first, each with what this phone holds of their work, then every other teammate', () => {
    const rows = teammateRowsOf([heard('t1', 'sam', 'exchanging'), heard('@s', null, 'maybe')], [held('ana'), held('sam'), held('joe', 'not-since-online')]);
    expect(rows.map((r) => [r.key, r.state, r.held?.profileId ?? null, r.tag])).toEqual([
      ['sam', 'exchanging', 'sam', 't1'],
      ['@@s', 'maybe', null, '@s'],
      ['ana', null, 'ana', null],
      ['joe', null, 'joe', null]
    ]);
  });

  // Carl's test, 2026-12-21: the numbers for the other phone stood in three or four places, and nothing plainly said a
  // recording went across. One row says it all, as it moves and after.
  it('says on the one row what went across: every session so far and the one under way', () => {
    const sam = { ...LINE, tag: 't1', profileId: 'sam', how: 'done', filesOut: 2, eventsIn: 5 };
    const current = { tag: 't1', role: 'i' as const, eventsIn: 1, eventsOut: 0, filesIn: 3, filesOut: 0, guideFilesIn: 0, docsIn: 0 };
    const [row, ...rest] = teammateRowsOf([heard('t1', 'sam', 'exchanging')], [held('sam')], false, { sessions: [sam], current });
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ state: 'exchanging', came: { filesOut: 2, filesIn: 3, eventsIn: 6, last: sam } });
    // Gone from range, or the radios off once back online: the row and its numbers stay, for someone held nowhere too.
    expect(teammateRowsOf([], [], false, { sessions: [sam, { ...sam, profileId: 'eve' }] }).map((r) => [r.key, r.state, r.came?.filesOut])).toEqual([['eve', null, 2], ['sam', null, 2]]);
    expect(teammateRowsOf([heard('t1', 'sam', 'here')], []).map((r) => r.came)).toEqual([null]);
  });

  it('is up to date once nobody has anything new, but never while their recordings wait', () => {
    const state = (s: Parameters<typeof heard>[2], f: Parameters<typeof teammateRowsOf>[3]) => teammateRowsOf([heard('t1', 'sam', s)], [], false, f)[0]!.state;
    expect(state('here', {})).toBe('here');
    expect(state('here', { level: true })).toBe('done');
    expect(state('here', { level: true, waiting: new Set(['sam']) })).toBe('waiting');
    expect(state('done', { level: true, waiting: new Set(['sam']) })).toBe('waiting');
    expect(state('exchanging', { level: false, waiting: new Set(['sam']) })).toBe('exchanging');
  });

  it('shows no card online, where the work goes through the internet', () => {
    const cards = [{ t: 'recordings' as const, key: 'k', profileId: 'sam', count: 1, who: 'wifi' as const }];
    expect(view({ cards }).cards).toEqual(cards);
    expect(view({ cards, offline: false }).cards).toEqual([]);
  });

  it('shows a person heard under two tags once, and nobody where no one is heard or held', () => {
    expect(teammateRowsOf([heard('t1', 'sam', 'done'), heard('t2', 'sam', 'here')], [held('sam')]).map((r) => [r.key, r.state])).toEqual([['sam', 'done']]);
    expect(teammateRowsOf([heard('t1', 'sam', 'done'), heard('t2', 'sam', 'exchanging')], []).map((r) => [r.key, r.tag, r.state])).toEqual([['sam', 't2', 'exchanging']]);
    expect(teammateRowsOf([], [])).toEqual([]);
    // A teammate heard but not on this language's list still has a row, with nothing held.
    expect(teammateRowsOf([heard('t1', 'eve', 'here')], []).map((r) => [r.key, r.held])).toEqual([['eve', null]]);
  });

  it('keeps one "A teammate may be nearby" where one tap covers them all, and drops a nameless session that did not finish', () => {
    const rows = teammateRowsOf([heard('@a', null, 'maybe'), heard('@b', null, 'maybe'), heard('x', null, 'missed')], [held('ana')], true);
    expect(rows.map((r) => r.key)).toEqual(['@@a', 'ana']);
  });
});

describe('the History line for a row still nearby', () => {
  const row = (status: string, via: unknown) => ({ event: { id: 'e', actorId: 'sam', hlc: 'h1' }, status, via }) as never;

  it('names the phone a row came from, says a batch row is not on the server yet, and leaves confirmed rows alone', () => {
    const names = new Map([['K-sam', 'sam']]);
    const origins = originsOf([row('nearby', { batch: 1, key: 'K-sam' })], names);
    expect(origins.get('sam\nh1')).toEqual({ from: 'sam', claim: false });
    expect(originWords(origins.get('sam\nh1')!)).toBe('nearby.history.nearby');
    expect(originWords(originsOf([row('nearby', { claim: { key: 'K-x', seq: 3 } })], names).get('sam\nh1')!)).toBe('nearby.history.claimUnknown');
    expect(originsOf([row('confirmed', undefined), row('pending', { batch: 1, key: 'K-sam' })], names).size).toBe(0);
    expect(originWords(null)).toBeNull();
    for (const k of ['nearby', 'nearbyUnknown', 'claim', 'claimUnknown']) expect(has(en, `nearby.history.${k}`), k).toBe(true);
  });
});

// docs/decisions/2026-11-30-share-nearby-in-every-header.md: the Share nearby button in every header, at a glance.
describe('the Share nearby button in every header', () => {
  it('is off, waiting while online, resting or on as the radios are, sharing, needs attention, or needs the person, each with its own spoken name', () => {
    expect(nearbyButtonLookOf(false, { t: 'off', offline: true }, false)).toBe('off');
    expect(nearbyButtonLookOf(false, { t: 'off', offline: true }, true)).toBe('off');
    // Offline and on: filled while the radios find, pale while they rest between runs.
    for (const line of [{ t: 'looking' }, { t: 'level', with: null }, { t: 'on' }] as const) {
      expect(nearbyButtonLookOf(true, line, true), line.t).toBe('on');
      expect(nearbyButtonLookOf(true, line, false), line.t).toBe('resting');
    }
    expect(nearbyButtonLookOf(true, { t: 'sharing', with: 'p1' }, true)).toBe('sharing');
    // With internet it waits, grey, whatever the radios: they run on only for a moment after the internet comes.
    expect(nearbyButtonLookOf(true, { t: 'online' }, false)).toBe('waiting');
    expect(nearbyButtonLookOf(true, { t: 'online' }, true)).toBe('waiting');
    for (const line of [{ t: 'permission' }, { t: 'settings' }, { t: 'radios', off: ['bluetooth'] }] as const) expect(nearbyButtonLookOf(true, line, false), line.t).toBe('attention');
    // 2026-12-08: a card waits on the person: amber, unless a session is under way, which may be what settles it; off is off.
    for (const line of [{ t: 'looking' }, { t: 'level', with: null }, { t: 'on' }] as const) expect(nearbyButtonLookOf(true, line, false, true), line.t).toBe('needs');
    expect(nearbyButtonLookOf(true, { t: 'sharing', with: 'p1' }, true, true)).toBe('sharing');
    expect(nearbyButtonLookOf(true, { t: 'online' }, false, true)).toBe('waiting');
    expect(nearbyButtonLookOf(true, { t: 'permission' }, false, true)).toBe('attention');
    expect(nearbyButtonLookOf(false, { t: 'off', offline: true }, false, true)).toBe('off');
    for (const key of Object.values(NEARBY_BUTTON_WORDS)) expect(has(en, key), key).toBe(true);
  });

  // Carl, 2026-12-01: a phone taking a teammate's files on Share nearby showed no green dot, while the teammate's phone,
  // sharing quietly, did. 2026-12-04: on a phone with no cover there is one sharing room, and the page shows it, so the
  // button and the page read the same run.
  it('shows sharing, with its green dot, while the one sharing room shares', () => {
    const facts = { on: true, offline: true, permissions: 'granted' as const, radiosOff: [] };
    const run = ([
      { t: 'started' },
      { t: 'room', worn: false, report: { t: 'teammates', seen: [{ tag: 's', key: 'k', older: false }] }, names: new Map([['k', 'sam']]) },
      { t: 'room', worn: false, report: { t: 'session', tag: 's', role: 'i' } }
    ] satisfies NearbyRunAction[]).reduce(nearbyRunReducer, NEARBY_RUN_START);
    const line = switchLineOf({ ...facts, run });
    expect(line).toEqual({ t: 'sharing', with: 'sam' });
    expect(nearbyButtonLookOf(true, line, true)).toBe('sharing');
    expect(nearbyButtonLookOf(true, switchLineOf({ ...facts, run: NEARBY_RUN_START }), true)).toBe('on');
    // A share the person tapped for adds a badge (HeaderNearby.native.tsx), and says so in its name.
    expect(has(en, 'nearby.button.inShare')).toBe(true);
  });

  // Carl, 2026-11-30: it went with no word where this phone could not share the open language; now it says why.
  // 2026-12-04: a tap opens Share nearby, which says why in its own words (WHY_NOT_WORDS).
  it('shows wherever the organization has Share nearby: the switch where it can share here, else why it cannot', () => {
    const handle = { on: true, sharing: false, needsYou: false, line: { t: 'on' as const }, radiosOn: false };
    const base = { handle: null, known: true, orgOn: true, worn: false, radio: true, offered: false, whyNot: null };
    expect(nearbyButtonOf({ ...base, handle, offered: true })).toEqual({ t: 'switch', handle });
    // A language this phone was never online with: no key for it yet.
    expect(nearbyButtonOf(base)).toEqual({ t: 'cannot', why: 'not-here-yet' });
    expect(nearbyButtonOf({ ...base, whyNot: 'no-certificate' })).toEqual({ t: 'cannot', why: 'no-certificate' });
    expect(nearbyButtonOf({ ...base, whyNot: 'android-too-old' })).toEqual({ t: 'cannot', why: 'android-too-old' });
    expect(nearbyButtonOf({ ...base, whyNot: 'read-only' })).toEqual({ t: 'cannot', why: 'read-only' });
    expect(nearbyButtonOf({ ...base, radio: false })).toEqual({ t: 'cannot', why: 'not-in-build' });
    // Nothing: no Share nearby in the organization, a cover (decision 231), or before the phone is read, so no false look.
    expect(nearbyButtonOf({ ...base, orgOn: false })).toBeNull();
    expect(nearbyButtonOf({ ...base, worn: true })).toBeNull();
    expect(nearbyButtonOf({ ...base, known: false })).toBeNull();
    expect(nearbyButtonOf({ ...base, whyNot: 'loading' })).toBeNull();
  });

  // 2026-12-02: each screen's header read the button afresh and drew it a moment late, which moved the title onto its
  // own line as a passage opened. The app reads it once for every header and keeps one object while nothing it shows changes.
  it('is the same button while its look, its words and its switch are, and a new one when any of them changes', () => {
    const handle = { on: true, sharing: false, needsYou: false, line: { t: 'on' as const }, radiosOn: false };
    const sw = (over: Partial<typeof handle> = {}) => ({ t: 'switch' as const, handle: { ...handle, ...over } });
    // Built again on every draw, with a new object for the line: still the same button.
    expect(sameNearbyButton(sw(), sw({ line: { t: 'on' } }))).toBe(true);
    expect(sameNearbyButton(sw(), sw({ on: false }))).toBe(false);
    expect(sameNearbyButton(sw(), sw({ sharing: true }))).toBe(false);
    expect(sameNearbyButton(sw(), sw({ needsYou: true }))).toBe(false);
    expect(sameNearbyButton(sw(), sw({ radiosOn: true }))).toBe(false);
    expect(sameNearbyButton(sw(), sw({ line: { t: 'looking' } }))).toBe(false);
    expect(sameNearbyButton({ t: 'cannot', why: 'no-key' }, { t: 'cannot', why: 'no-key' })).toBe(true);
    expect(sameNearbyButton({ t: 'cannot', why: 'no-key' }, { t: 'cannot', why: 'limited' })).toBe(false);
    expect(sameNearbyButton({ t: 'cannot', why: 'no-key' }, sw())).toBe(false);
    expect(sameNearbyButton(null, null)).toBe(true);
    expect(sameNearbyButton(null, sw())).toBe(false);
  });

  it('Share nearby asks with the switch\'s words on a phone with no cover, saying it shares while LangQuest is open', () => {
    const words = (key: string) => key.split('.').reduce<Tree | string | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), en);
    for (const key of Object.values(SWITCH_PERMISSION_WORDS)) expect(has(en, key), key).toBe(true);
    // Share nearby's own words are for a covered phone's page; the switch's must not say "while this screen is open".
    for (const key of Object.values(SWITCH_PERMISSION_WORDS)) expect(words(key), key).not.toMatch(/this screen/);
  });

  it('Share nearby asks with the switch\'s words on a phone with no cover, since it asks only once the switch is on (2026-12-04)', () => {
    // Off comes before any question there, and once on the switch uses the permission on every screen.
    const offView = { whyNot: null, worn: false, switchOn: false, permissions: { step: { t: 'explain', reason: 'nearby-devices', permissions: [] } } } as unknown as NearbyView;
    expect(stageOf(offView).t).toBe('off');
    expect(permissionWordsOf(false)).toBe(SWITCH_PERMISSION_WORDS);
    // A phone that wears a cover has no switch and shares only from the screen, after a press (decision 231).
    expect(permissionWordsOf(true)).toBe(PERMISSION_WORDS);
  });
});

// Carl's test of three phones, 2026-12-23: the iPhone's full-speed share was tapped for one Android and moved files with the
// other, and its card named the first throughout. Why: a person holds the phones close to the one the card names.
describe('whom a full-speed share says it is sharing with', () => {
  const mate = (key: string, state: TeammateState) => ({ tag: `t-${key}`, key, profileId: `p-${key}`, older: false, state });
  const under = (tag: string | null) => ({ tag, role: 'i' as const, eventsIn: 0, eventsOut: 0, filesIn: 0, filesOut: 0, guideFilesIn: 0, docsIn: 0 });
  const at = (teammates: ReturnType<typeof mate>[], over: { current?: ReturnType<typeof under> | null; level?: boolean; keys?: string[] } = {}) =>
    sharingNow({ sharing: { keys: over.keys ?? ['sam'], until: 0 }, teammates, current: over.current ?? null, level: over.level ?? false });

  it('the phone the session is with, whoever it was tapped for', () => {
    expect(at([mate('sam', 'here'), mate('ana', 'exchanging')], { current: under('t-ana') })).toEqual({ title: 'nearby.share.title', profileId: 'p-ana', busy: false });
    // Not known yet who connected: nobody is named.
    expect(at([mate('sam', 'here')], { current: under(null) })).toEqual({ title: 'nearby.share.titleAll', profileId: null, busy: false });
  });

  it('with no session yet, that it waits for the one it was tapped for, and whether that phone is busy', () => {
    expect(at([mate('sam', 'here'), mate('ana', 'done')])).toEqual({ title: 'nearby.save.waitingTitle', profileId: 'p-sam', busy: false });
    expect(at([mate('sam', 'busy')])).toEqual({ title: 'nearby.save.waitingTitle', profileId: 'p-sam', busy: true });
    // Out of range: still the one waited for, without a name.
    expect(at([])).toEqual({ title: 'nearby.save.waitingTitle', profileId: null, busy: false });
  });

  it('once shared with them, or up to date, it waits for nobody; for several it names none', () => {
    for (const state of ['done', 'shared', 'waiting'] as const) expect(at([mate('sam', state)])).toEqual({ title: 'nearby.share.title', profileId: 'p-sam', busy: false });
    expect(at([mate('sam', 'here')], { level: true }).title).toBe('nearby.share.title');
    expect(at([mate('sam', 'busy')], { keys: ['sam', 'ana'] }).title).toBe('nearby.share.titleAll');
  });

  it('a busy teammate\'s row says so, unless all are up to date', () => {
    expect(teammateRowsOf([mate('sam', 'busy')], [])[0]!.state).toBe('busy');
    expect(teammateRowsOf([mate('sam', 'busy')], [], false, { level: true })[0]!.state).toBe('done');
    expect(has(en, TEAMMATE_WORDS.busy)).toBe(true);
  });
});
