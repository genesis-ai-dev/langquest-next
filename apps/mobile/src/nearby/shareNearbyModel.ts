import { joinRows } from './carriedApkModel';
import type { LetInWhyNot } from './letInModel';
import type { LocalNetAnswer } from './localNetModel';
import type { NearbyPermission, PermissionReason, PermissionsState, RadioOff } from './nearbyPermissionsModel';
import type { NearbyRunState, NearbySessionLine, NearbyStop, NearbyTeammate, NearbyView, NearbyWhyNot, TeammateState } from './nearbyRunModel';
import type { CarrySeen, CarryTeammate } from './readyToCarryModel';

/**
 * What Share nearby shows first, from `NearbyView` (docs/nearby-sync-plan.md 5.8, section 8):
 * screen states are tested through this model, since the web has no Share nearby and no radio
 * runs in a test. Each state names its words by catalog key; the screen (src/screens/nearby.tsx)
 * says them. A phone that wears a cover hands its own states to `NearbyCoverNotes`, whose words
 * stay in src/disguise/i18n, so none of them is named here.
 */
export type NearbyStage =
  /** It cannot run here, and why: the line under the screen's title. */
  | { t: 'unavailable'; why: NearbyWhyNot }
  /** A phone that wears a cover waits for a press, warns before any prompt, or says why it stopped. `NearbyCoverNotes` speaks. */
  | { t: 'cover'; stopped: NearbyStop | null }
  /** Share nearby is off: nothing runs, and the screen says how to turn it on. */
  | { t: 'off' }
  /** The phone has internet: the switch shares only without, so nothing runs. */
  | { t: 'online' }
  /** Radios the person must turn on. */
  | { t: 'radios'; off: RadioOff[] }
  /** The line saying why, before the phone's question; nothing is asked until the button. */
  | { t: 'permission'; reason: PermissionReason; permissions: NearbyPermission[] }
  /** The phone will not ask again: the app's settings. */
  | { t: 'settings' }
  /** Stopped, and it stays stopped until Look again. */
  | { t: 'stopped'; why: NearbyStop }
  | { t: 'running'; level: boolean; sharing: boolean }
  /** Everything allows it, and the radios are on their way. */
  | { t: 'starting' };

/**
 * The switches come before the radios and the phone's questions, and the phone's questions before
 * the internet: a permission is granted once, best before the person is where there is none, and
 * a radio matters only offline (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md), and one
 * switch turns it on (docs/decisions/2026-12-08-share-nearby-is-one-switch.md). A phone that wears a
 * cover has none, but shares only offline too.
 */
export function stageOf(v: NearbyView): NearbyStage {
  if (v.whyNot !== null) return { t: 'unavailable', why: v.whyNot };
  if (v.worn && (v.needsPress || v.permissions.step.t === 'warn')) return { t: 'cover', stopped: v.stopped };
  if (!v.worn && v.switchOn === null) return { t: 'unavailable', why: 'loading' };
  if (!v.worn && !v.switchOn) return { t: 'off' };
  const step = v.permissions.step;
  if (step.t === 'explain') return { t: 'permission', reason: step.reason, permissions: step.permissions };
  if (step.t === 'settings') return { t: 'settings' };
  if (!v.offline) return { t: 'online' };
  if (v.radiosOff.length > 0) return { t: 'radios', off: v.radiosOff };
  if (v.stopped !== null) return { t: 'stopped', why: v.stopped };
  if (v.running) return { t: 'running', level: v.level, sharing: v.current !== null };
  return { t: 'starting' };
}

/**
 * What recordings need of this iPhone, said on Share nearby as soon as the switch is on, where the person is as they
 * turn it on, rather than once recordings wait (Carl, 2026-12-22): `settings`, Local Network was refused; `wifi`, it was
 * asked and the look found nothing, which is mostly Wi-Fi being off. Online too, as the phone's other questions are.
 * Not while Bluetooth is still to allow, whose question comes first, nor beside a recordings card that says the same.
 */
export type SetUpNeed = 'settings' | 'wifi';

export function setUpNeedOf(v: Pick<NearbyView, 'switchOn' | 'whyNot' | 'permissions' | 'localNet' | 'cards'>): SetUpNeed | null {
  if (!v.switchOn || v.whyNot !== null || v.permissions.step.t !== 'ready') return null;
  const need = v.localNet === 'denied' ? 'settings' : v.localNet === 'unknown' ? 'wifi' : null;
  return need === null || v.cards.some((c) => c.t === 'recordings' && c.who === need) ? null : need;
}

export const WHY_NOT_WORDS = {
  loading: 'nearby.why.loading',
  'not-in-build': 'nearby.why.notInBuild',
  'android-too-old': 'nearby.why.androidTooOld',
  'no-bluetooth-le': 'nearby.why.noBluetoothLe',
  'no-wifi-direct': 'nearby.why.noWifiDirect',
  'no-key': 'nearby.why.noKey',
  'no-certificate': 'nearby.why.noCertificate',
  limited: 'nearby.why.limited',
  'read-only': 'nearby.why.readOnly'
} as const satisfies Record<NearbyWhyNot, string>;

/**
 * The line of the row that opens Share nearby on Sync (docs/nearby-sync-plan.md 5.8): why it
 * cannot run while it cannot. With a switch, the row says what the switch in every header is doing
 * (`switchWords`, 2026-11-30); on a phone that wears a cover, which has no switch (decision 231),
 * its jobs: sharing work with teammates, and bringing in a new person only on the terms that show
 * Let someone in on Share nearby (`joinRows`), so nobody is told of a job the screen will not offer
 * them. Help mode names the jobs either way. Getting the install file is on Ready for offline's
 * list, not here (docs/decisions/2026-11-18-sync-and-offline-one-screen.md).
 */
export function nearbyRowWords(whyNot: NearbyWhyNot | null, letIn: LetInWhyNot | null): {
  sub: (typeof WHY_NOT_WORDS)[NearbyWhyNot] | 'nearby.rowSub' | 'nearby.rowSubJoin';
  help: 'nearby.rowHelp' | 'nearby.rowHelpJoin';
} {
  if (whyNot !== null) return { sub: WHY_NOT_WORDS[whyNot], help: 'nearby.rowHelp' };
  const join = joinRows(letIn, null).letIn !== null;
  const help = join ? 'nearby.rowHelpJoin' : 'nearby.rowHelp';
  return { sub: join ? 'nearby.rowSubJoin' : 'nearby.rowSub', help };
}

// ---- the Share nearby switch (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md) ----

/**
 * What the switch's line reads: whether Share nearby is on, the internet, the phone's
 * permissions and radios read without a prompt (null: not read yet), and what the one sharing room sees.
 */
export interface SwitchFacts {
  on: boolean;
  offline: boolean;
  permissions: PermissionsState | null;
  radiosOff: readonly RadioOff[] | null;
  /** An iPhone's answer to Local Network; null on Android, never asked, or not read yet. */
  localNet?: LocalNetAnswer | null;
  run: Pick<NearbyRunState, 'running' | 'current' | 'level' | 'met' | 'teammates'>;
}

/** The line of Sync's Share nearby row: what sharing nearby is doing. */
export type SwitchLine =
  /** Off: how to turn it on, or online that it shares only without internet. */
  | { t: 'off'; offline: boolean }
  /** On, and the phone must be asked first: the line says why, and Allow asks. */
  | { t: 'permission' }
  /** On, and the phone will not ask again: its settings. */
  | { t: 'settings' }
  /** On, and this iPhone's Local Network was refused: changes go across, recordings cannot (2026-12-22). */
  | { t: 'local-net' }
  /** On, and the phone has internet: nothing runs. */
  | { t: 'online' }
  /** On, offline, and radios are off. */
  | { t: 'radios'; off: readonly RadioOff[] }
  /** A session under way, with this teammate (null: one this phone cannot name yet). */
  | { t: 'sharing'; with: string | null }
  /** "Up to date": with this one teammate, or (null) with everyone nearby. */
  | { t: 'level'; with: string | null }
  | { t: 'looking' }
  /** On, and the room waits: starting, resting, or held while recording or playing. */
  | { t: 'on' };

/**
 * The switch's line. A permission is asked for online too, since it is granted once and before the
 * person is where there is no internet (Carl, 2026-11-25); a radio only offline. What is not read
 * yet counts as allowed and on. A room still running a moment after the phone came online goes on
 * saying what it does. Local Network refused is said online too, as a permission is, but after what stops all sharing,
 * and not over a session under way.
 */
export function switchLineOf(f: SwitchFacts): SwitchLine {
  if (!f.on) return { t: 'off', offline: f.offline };
  if (f.permissions === 'blocked') return { t: 'settings' };
  if (f.permissions === 'needed' || f.permissions === 'approximate') return { t: 'permission' };
  if (f.offline && f.radiosOff && f.radiosOff.length > 0) return { t: 'radios', off: f.radiosOff };
  if (f.localNet === 'denied' && !f.run.current) return { t: 'local-net' };
  if (!f.offline && !f.run.running) return { t: 'online' };
  if (!f.run.running) return { t: 'on' };
  const current = f.run.current;
  if (current) return { t: 'sharing', with: f.run.teammates.find((m) => m.tag === current.tag)?.profileId ?? null };
  if (f.run.level && f.run.met) {
    const named = [...new Set(f.run.teammates.filter((m) => m.state === 'done' || m.state === 'here').map((m) => m.profileId))];
    return { t: 'level', with: named.length === 1 ? named[0] ?? null : null };
  }
  return { t: 'looking' };
}

/**
 * Sharing nearby as the header's button and Sync's row show it (useNearbySwitch): the one switch, a share a person
 * tapped for, what waits on them, and what the one sharing room does. The switch and the cards are on Share nearby
 * (docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 */
export interface NearbySwitchHandle {
  /** Share nearby is on. */
  on: boolean;
  /** A share a person tapped for is under way (shareRun.ts): the button wears a small badge. */
  sharing: boolean;
  /** A card on Share nearby waits on this person (`needsYouOf`). */
  needsYou: boolean;
  line: SwitchLine;
  /** The radios are finding now, whichever room holds them (radiosNow.ts), for the header button's look. */
  radiosOn: boolean;
}

/**
 * The Share nearby button in every header (docs/decisions/2026-11-30-share-nearby-in-every-header.md): what it shows of
 * sharing at a glance (a share a person tapped for adds a small badge). Purple says it works now or soon; grey that it
 * does not. `off`; `cannot`, the organization has `nearby` but this phone cannot share here (`nearbyButtonOf`), drawn
 * as off; `waiting`, on with internet, when nothing runs, grey with a slash and the internet's mark; `resting`, on and
 * offline with the radios off between their runs (`radiosOn`), pale; `on`, the radios finding, filled; `sharing` with a
 * teammate now; `attention`, on with a permission (an iPhone's Local Network too) or a radio missing, which Share nearby, the page it opens, says and
 * fixes; `needs`, on with a card that waits on the person (recordings to share, a teammate the switch stops taking,
 * Connect), drawn like `attention` (docs/decisions/2026-12-08-share-nearby-is-one-switch.md). A session under way
 * shows before a card: the card may be what it settles.
 */
export type NearbyButtonLook = 'off' | 'cannot' | 'waiting' | 'resting' | 'on' | 'sharing' | 'attention' | 'needs';

export function nearbyButtonLookOf(on: boolean, line: SwitchLine, radiosOn: boolean, needsYou = false): NearbyButtonLook {
  if (!on) return 'off';
  switch (line.t) {
    case 'sharing': return 'sharing';
    case 'online': return 'waiting';
    case 'permission': case 'settings': case 'radios': case 'local-net': return 'attention';
    default: return needsYou ? 'needs' : radiosOn ? 'on' : 'resting';
  }
}

/**
 * What the header's Share nearby button shows (useNearbyButton): the switch where this phone can share in the open
 * language, or why it cannot where the organization has `nearby`, so the button never just goes
 * (docs/decisions/2026-11-30-share-nearby-in-every-header.md). Nothing under a cover (decision 231), before what the
 * phone keeps is read or while it checks the phone (so it never flashes a state it is not in), or where the
 * organization has no `nearby`.
 */
export type NearbyButtonState = { t: 'switch'; handle: NearbySwitchHandle } | { t: 'cannot'; why: NearbyButtonWhy };

/** Why the phone cannot share here: Share nearby's own reasons, or `not-here-yet`, a language it has no key for yet. */
type NearbyButtonWhy = Exclude<NearbyWhyNot, 'loading'> | 'not-here-yet';

export function nearbyButtonOf(s: {
  handle: NearbySwitchHandle | null; known: boolean; orgOn: boolean; worn: boolean; radio: boolean; offered: boolean; whyNot: NearbyWhyNot | null;
}): NearbyButtonState | null {
  if (s.handle) return { t: 'switch', handle: s.handle };
  if (s.worn || !s.known || !s.orgOn || s.whyNot === 'loading') return null;
  if (s.whyNot) return { t: 'cannot', why: s.whyNot };
  if (!s.radio) return { t: 'cannot', why: 'not-in-build' };
  return { t: 'cannot', why: 'not-here-yet' };
}

/**
 * Whether two reads of the header's button show the same: its look and its ring. The app reads it once for every
 * header (useNearbyButton), and hands them the same object while this holds.
 */
export function sameNearbyButton(a: NearbyButtonState | null, b: NearbyButtonState | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.t === 'cannot' || b.t === 'cannot') return a.t === 'cannot' && b.t === 'cannot' && a.why === b.why;
  const x = a.handle;
  const y = b.handle;
  return x.on === y.on && x.sharing === y.sharing && x.needsYou === y.needsYou && x.radiosOn === y.radiosOn && JSON.stringify(x.line) === JSON.stringify(y.line);
}

/** The button's spoken name by catalog key, one for each look; while a tapped share runs it is said within `nearby.button.inShare`. */
export const NEARBY_BUTTON_WORDS = {
  off: 'nearby.button.off', cannot: 'nearby.button.cannot', waiting: 'nearby.button.waiting', resting: 'nearby.button.resting', on: 'nearby.button.on',
  sharing: 'nearby.button.sharing', attention: 'nearby.button.attention', needs: 'nearby.button.needs'
} as const satisfies Record<NearbyButtonLook, string>;

/** The switch's line by catalog key. `level` with one teammate and `sharing` take a name. */
export const SWITCH_WORDS = {
  off: 'nearby.switch.off',
  offOnline: 'nearby.switch.offOnline',
  permission: 'nearby.switch.permission',
  settings: 'nearby.switch.settings',
  localNet: 'nearby.switch.localNet',
  online: 'nearby.switch.online',
  radios: 'nearby.switch.radios',
  sharing: 'nearby.sharingWith',
  levelWith: 'nearby.switch.upToDateWith',
  levelAll: 'nearby.upToDateLine',
  looking: 'nearby.switch.looking',
  on: 'nearby.switch.on'
} as const;

export const RADIO_WORDS = { bluetooth: 'nearby.radios.bluetooth', wifi: 'nearby.radios.wifi', location: 'nearby.radios.location' } as const satisfies Record<RadioOff, string>;

export const PERMISSION_WORDS = {
  location: 'nearby.permission.location',
  'nearby-and-location': 'nearby.permission.nearbyAndLocation',
  'nearby-devices': 'nearby.permission.nearbyDevices',
  precise: 'nearby.permission.precise',
  bluetooth: 'nearby.permission.bluetooth',
  settings: 'nearby.permission.settings'
} as const satisfies Record<PermissionReason, string>;

/**
 * Why the phone will ask, on Share nearby with the switch on. It shares while LangQuest is open, so where a covered
 * phone's words say "while this screen is open" (PERMISSION_WORDS) these say so.
 */
export const SWITCH_PERMISSION_WORDS = {
  location: 'nearby.switchNeed.location',
  'nearby-and-location': 'nearby.permission.nearbyAndLocation',
  'nearby-devices': 'nearby.switchNeed.nearbyDevices',
  precise: 'nearby.permission.precise',
  bluetooth: 'nearby.switchNeed.bluetooth',
  settings: 'nearby.permission.settings'
} as const satisfies Record<PermissionReason, string>;

/**
 * Why the phone will ask, on Share nearby's own screen (2026-12-04). On a phone with no cover the screen asks only once
 * the switch is on (`stageOf`), and it shares on every screen, so a line saying the permission is used
 * "only while this screen is open" was untrue there. A phone that wears a cover has neither and shares only from this
 * screen after a press (decision 231), so its line still says this screen.
 */
export function permissionWordsOf(worn: boolean): typeof PERMISSION_WORDS | typeof SWITCH_PERMISSION_WORDS {
  return worn ? PERMISSION_WORDS : SWITCH_PERMISSION_WORDS;
}

/**
 * Words that name the phone's own question, its settings, or what only Android offers: Android's,
 * and an iPhone's, which never names Android or the install file (section 7's phase 5). The
 * screen's first line is the same on both, since its two headings say what each phone can do.
 */
export const PHONE_WORDS = {
  android: { settings: 'nearby.permission.settings', allowHelp: 'nearby.permission.allowHelp', newerApp: 'nearby.newerApp' },
  iphone: { settings: 'nearby.permission.settingsIphone', allowHelp: 'nearby.permission.allowHelpIphone', newerApp: 'nearby.newerAppIphone' }
} as const;

export function phoneWords(v: Pick<NearbyView, 'iphone'>): (typeof PHONE_WORDS)[keyof typeof PHONE_WORDS] {
  return v.iphone ? PHONE_WORDS.iphone : PHONE_WORDS.android;
}

/** Connect's help: one teammate, or on an iPhone every teammate it cannot get an echo from (Carl's answer 26). */
export function connectHelp(v: Pick<NearbyView, 'tapCoversAll'>): 'nearby.connectHelp' | 'nearby.connectHelpAll' {
  return v.tapCoversAll ? 'nearby.connectHelpAll' : 'nearby.connectHelp';
}

/**
 * A stop's line on a phone with no cover. `run` and `level` stop only a phone that wears one, and
 * `left` only follows its lock, so their words are `NearbyCoverNotes`' own; here they say nothing.
 */
export const STOP_WORDS = {
  idle: 'nearby.stopped.idle',
  wait: 'nearby.stopped.wait',
  // The same line as when it cannot start for want of a key: one thing, said one way.
  'no-key': 'nearby.why.noKey',
  failed: 'nearby.stopped.failed',
  run: null,
  level: null,
  left: null
} as const satisfies Record<NearbyStop, string | null>;

export const TEAMMATE_WORDS = {
  here: 'nearby.state.here',
  maybe: 'nearby.state.maybe',
  exchanging: 'nearby.state.exchanging',
  done: 'nearby.state.done',
  waiting: 'nearby.state.waiting',
  shared: 'nearby.state.shared',
  busy: 'nearby.state.busy',
  missed: 'nearby.state.missed'
} as const satisfies Record<TeammateState, string>;

/**
 * A teammate's line: what this phone holds of their work, never when the two last shared, which no
 * phone keeps (decision 230). `today` takes the time of the newest, `sinceOnline` its day and time.
 */
export const SEEN_WORDS = {
  today: 'nearby.carry.today',
  'since-online': 'nearby.carry.sinceOnline',
  'not-since-online': 'nearby.carry.notSinceOnline'
} as const satisfies Record<CarrySeen, string>;

/** Why a session did not end well, where there is more to say than "Did not finish. It will try again."; null for `done` too. */
export function endedWords(how: string) {
  switch (how) {
    case 'dropped': return 'nearby.came.dropped';
    case 'stalled': return 'nearby.came.stalled';
    case 'no-answer': case 'silent': return 'nearby.came.noAnswer';
    case 'heard': return 'nearby.came.heard';
    case 'said': return 'nearby.came.said';
    default: return null;
  }
}

/** What went each way with one teammate since LangQuest opened, the session under way in it, and how the last one ended. */
export type TeammateCame = Pick<NearbySessionLine, 'eventsIn' | 'eventsOut' | 'filesIn' | 'filesOut' | 'guideFilesIn' | 'docsIn'> & { last: NearbySessionLine | null };

/**
 * What a teammate's row says went across (2026-12-21): their line (`sessionsWith`) and the session under way, added up, so
 * the numbers only grow while the row stands. Null where nothing was tried with them.
 */
function cameOf(m: { profileId: string | null; tag: string | null }, sessions: readonly NearbySessionLine[], current: NearbyRunState['current']): TeammateCame | null {
  const last = sessions.find((l) => (m.profileId !== null ? l.profileId === m.profileId : l.profileId === null && l.tag !== null && l.tag === m.tag)) ?? null;
  const now = current !== null && current.tag !== null && current.tag === m.tag ? current : null;
  if (!last && !now) return null;
  const sum = (k: 'eventsIn' | 'eventsOut' | 'filesIn' | 'filesOut' | 'guideFilesIn' | 'docsIn') => (last?.[k] ?? 0) + (now?.[k] ?? 0);
  return { eventsIn: sum('eventsIn'), eventsOut: sum('eventsOut'), filesIn: sum('filesIn'), filesOut: sum('filesOut'), guideFilesIn: sum('guideFilesIn'), docsIn: sum('docsIn'), last };
}

/** The counts a row shows, recordings first, each only when there is one. */
export const CAME_WORDS = [
  ['filesOut', 'nearby.came.filesOut'], ['filesIn', 'nearby.came.filesIn'], ['eventsOut', 'nearby.came.changesOut'], ['eventsIn', 'nearby.came.changesIn'],
  ['guideFilesIn', 'nearby.came.guideFilesIn'], ['docsIn', 'nearby.came.docsIn']
] as const satisfies readonly (readonly [Exclude<keyof TeammateCame, 'last'>, string])[];

/**
 * Teammates worth a row: a session that named nobody and did not finish was no teammate this phone
 * can show. Where one tap covers every teammate without an echo (`tapCoversAll`, an iPhone), one
 * "A teammate may be nearby" row stands for them all, since its Connect reaches every one: phones
 * heard only by their advert have no name and look alike.
 */
export function teammatesShown(teammates: readonly NearbyTeammate[], tapCoversAll = false): NearbyTeammate[] {
  const shown = teammates.filter((m) => !((m.state === 'missed' || m.state === 'busy') && m.profileId === null));
  if (!tapCoversAll) return shown;
  const firstMaybe = shown.findIndex((m) => m.state === 'maybe');
  return shown.filter((m, i) => m.state !== 'maybe' || i === firstMaybe);
}

/**
 * One row of Share nearby's Teammates list: a teammate heard this run, with how it stands with
 * them (`state`), and what this phone holds of their work (`held`, Ready to carry's line), or one of
 * the two alone. "A teammate may be nearby" has no person and no `held`.
 */
interface TeammateRow {
  key: string;
  profileId: string | null;
  /** The tag Connect taps, for a teammate heard this run. */
  tag: string | null;
  state: TeammateState | null;
  held: CarryTeammate | null;
  /** What went across with them, and how the last session ended (`cameOf`); null where none was tried. */
  came: TeammateCame | null;
}

/** What the rows are made of beside who is heard and held. */
export interface RowFacts {
  sessions?: readonly NearbySessionLine[];
  current?: NearbyRunState['current'];
  /** The room says nobody in range has anything new. */
  level?: boolean;
  /** People whose recordings wait (`nearbyCardsModel`'s recordings cards). */
  waiting?: ReadonlySet<string>;
}

/**
 * Share nearby's one list of teammates (docs/decisions/2026-11-30-teammates-on-share-nearby.md), and the one place that
 * says how sharing with each stands and what went across (its 2026-12-21 amendment): those heard this run first, as
 * `teammatesShown` has them, then those shared with since LangQuest opened, newest first, then every other teammate Ready
 * to carry lists, in its order. A person heard under two tags is one row. A teammate here with nothing new for this phone
 * (`level`) is up to date, unless their recordings wait.
 */
export function teammateRowsOf(heard: readonly NearbyTeammate[], held: readonly CarryTeammate[], tapCoversAll = false, f: RowFacts = {}): TeammateRow[] {
  const { sessions = [], current = null, level = false, waiting } = f;
  const heldOf = new Map(held.map((m) => [m.profileId, m]));
  const rows: TeammateRow[] = [];
  const named = new Set<string>();
  const add = (m: { profileId: string | null; tag: string | null; state: TeammateState | null }) => {
    if (m.profileId !== null) {
      if (named.has(m.profileId)) {
        // Heard under two names, and sharing under the second: the row says so.
        const row = rows.find((r) => r.profileId === m.profileId);
        if (row && m.state === 'exchanging') Object.assign(row, { tag: m.tag, state: m.state, came: cameOf(m, sessions, current) });
        return;
      }
      named.add(m.profileId);
    }
    const quiet = m.state === 'here' || m.state === 'done';
    const state = quiet && m.profileId !== null && waiting?.has(m.profileId) ? 'waiting' : (m.state === 'here' || m.state === 'busy') && level ? 'done' : m.state;
    rows.push({ key: m.profileId ?? `@${m.tag}`, profileId: m.profileId, tag: m.tag, state, held: m.profileId ? heldOf.get(m.profileId) ?? null : null, came: cameOf(m, sessions, current) });
  };
  for (const m of teammatesShown(heard, tapCoversAll)) add(m);
  for (const l of [...sessions].reverse()) if (l.profileId !== null) add({ profileId: l.profileId, tag: null, state: null });
  for (const m of held) add({ profileId: m.profileId, tag: null, state: null });
  return rows;
}

/**
 * What a share the person tapped for says it is doing (`ShareUnderWay`): with whom the phone is sharing now, whoever it
 * was tapped for, since a full-speed share meets every teammate here; else, tapped for one teammate and nothing across
 * yet, that it waits for their phone, and whether that phone is busy with another. Carl's test of three phones,
 * 2026-12-23: the card named the teammate tapped for while files moved with another, and for the three minutes that
 * teammate was sharing with someone else.
 */
export function sharingNow(view: Pick<NearbyView, 'sharing' | 'teammates' | 'current' | 'level'>): { title: 'nearby.share.title' | 'nearby.share.titleAll' | 'nearby.save.waitingTitle'; profileId: string | null; busy: boolean } {
  const all = { title: 'nearby.share.titleAll', profileId: null, busy: false } as const;
  const { current } = view;
  if (current) {
    const profileId = view.teammates.find((m) => m.tag === current.tag)?.profileId ?? null;
    return profileId === null ? all : { title: 'nearby.share.title', profileId, busy: false };
  }
  const keys = view.sharing?.keys ?? [];
  if (keys.length !== 1) return all;
  const one = view.teammates.find((m) => m.key === keys[0]);
  const profileId = one?.profileId ?? null;
  const met = one !== undefined && (one.state === 'done' || one.state === 'shared' || one.state === 'waiting' || view.level);
  return met ? { title: 'nearby.share.title', profileId, busy: false } : { title: 'nearby.save.waitingTitle', profileId, busy: one?.state === 'busy' };
}
