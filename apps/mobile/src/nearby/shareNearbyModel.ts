import { joinRows } from './carriedApkModel';
import type { LetInWhyNot } from './letInModel';
import type { NearbyPermission, PermissionReason, PermissionStep, PermissionsState, RadioOff } from './nearbyPermissionsModel';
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
  /** The Share nearby switch is off: nothing runs, and the screen says how to turn it on. */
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
 * The switch comes before the radios and the phone's questions, and the phone's questions before
 * the internet: a permission is granted once, best before the person is where there is none, and
 * a radio matters only offline (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md). A
 * phone that wears a cover has no switch, but shares only offline too.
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
 * What the switch's line reads: the switch, the internet, the phone's permissions and radios read without a prompt
 * (null: not read yet), and what the room that runs sees (`runShownOf`).
 */
export interface SwitchFacts {
  on: boolean;
  offline: boolean;
  permissions: PermissionsState | null;
  radiosOff: readonly RadioOff[] | null;
  run: Pick<NearbyRunState, 'running' | 'current' | 'level' | 'met' | 'teammates'>;
}

/**
 * Which room the switch's line and the header's button say: Share nearby's own while it runs, else the quiet one. Only
 * one holds the radios at a time (`nearbyOwner`), as the radios' state says (radiosNow.ts). Found 2026-12-01: a phone
 * taking a teammate's files on Share nearby showed no green dot, since the button read the quiet room alone, while
 * the teammate's phone, sharing quietly, showed one.
 */
export function runShownOf<R extends Pick<NearbyRunState, 'running'>>(quiet: R, screen: R): R {
  return screen.running ? screen : quiet;
}

/** The switch's line, on Work and on Sync and offline. */
export type SwitchLine =
  /** Off: how to turn it on, or online that it shares only without internet. */
  | { t: 'off'; offline: boolean }
  /** On, and the phone must be asked first: the line says why, and Allow asks. */
  | { t: 'permission' }
  /** On, and the phone will not ask again: its settings. */
  | { t: 'settings' }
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
 * saying what it does.
 */
export function switchLineOf(f: SwitchFacts): SwitchLine {
  if (!f.on) return { t: 'off', offline: f.offline };
  if (f.permissions === 'blocked') return { t: 'settings' };
  if (f.permissions === 'needed' || f.permissions === 'approximate') return { t: 'permission' };
  if (!f.offline && !f.run.running) return { t: 'online' };
  if (f.offline && f.radiosOff && f.radiosOff.length > 0) return { t: 'radios', off: f.radiosOff };
  if (!f.run.running) return { t: 'on' };
  const current = f.run.current;
  if (current) return { t: 'sharing', with: f.run.teammates.find((m) => m.tag === current.tag)?.profileId ?? null };
  if (f.run.level && f.run.met) {
    const named = [...new Set(f.run.teammates.filter((m) => m.state === 'done' || m.state === 'here').map((m) => m.profileId))];
    return { t: 'level', with: named.length === 1 ? named[0] ?? null : null };
  }
  return { t: 'looking' };
}

/** The switch as its rows use it (useNearbySwitch). */
export interface NearbySwitchHandle {
  on: boolean;
  line: SwitchLine;
  /** Why the phone will ask, for the line above Allow: `explain` while a permission is missing. */
  step: PermissionStep;
  /** An iPhone: its own words for its settings. */
  iphone: boolean;
  /** The radios are finding now, whichever room holds them (radiosNow.ts), for the header button's look. */
  radiosOn: boolean;
  set(on: boolean): Promise<void>;
  /** The phone's question, for what is missing. */
  allow(): Promise<void>;
  /** The phone will not ask again: the app's settings. */
  openSettings(): Promise<void>;
}

/**
 * The Share nearby button in every header (docs/decisions/2026-11-30-share-nearby-in-every-header.md): what it shows of
 * the switch at a glance. Purple says it works now or soon; grey that it does not. `off`; `cannot`, the organization has
 * `nearby` but this phone cannot share here (`nearbyButtonOf`), drawn as off; `waiting`, on with internet,
 * when nothing runs, grey with a slash and the internet's mark; `resting`, on and offline with the radios off between their runs
 * (`radiosOn`), pale; `on`, the radios finding, filled; `sharing` with a teammate now; `attention`, on with a permission
 * or a radio missing, which the sheet it opens says and fixes.
 */
export type NearbyButtonLook = 'off' | 'cannot' | 'waiting' | 'resting' | 'on' | 'sharing' | 'attention';

export function nearbyButtonLookOf(on: boolean, line: SwitchLine, radiosOn: boolean): NearbyButtonLook {
  if (!on) return 'off';
  switch (line.t) {
    case 'sharing': return 'sharing';
    case 'online': return 'waiting';
    case 'permission': case 'settings': case 'radios': return 'attention';
    default: return radiosOn ? 'on' : 'resting';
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
export type NearbyButtonWhy = Exclude<NearbyWhyNot, 'loading'> | 'not-here-yet';

export const NEARBY_BUTTON_WHY_WORDS = {
  'not-in-build': 'nearby.why.notInBuild',
  'android-too-old': 'nearby.why.androidTooOld',
  'no-bluetooth-le': 'nearby.why.noBluetoothLe',
  'no-wifi-direct': 'nearby.why.noWifiDirect',
  'no-key': 'nearby.why.noKey',
  'no-certificate': 'nearby.why.noCertificate',
  limited: 'nearby.why.limited',
  'read-only': 'nearby.why.readOnly',
  'not-here-yet': 'nearby.why.notHereYet'
} as const satisfies Record<NearbyButtonWhy, string>;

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
 * Whether two reads of the header's button show and do the same: its look, its sheet's words and the same switch to
 * press. The app reads it once for every header (useNearbyButton), and hands them the same object while this holds.
 */
export function sameNearbyButton(a: NearbyButtonState | null, b: NearbyButtonState | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.t === 'cannot' || b.t === 'cannot') return a.t === 'cannot' && b.t === 'cannot' && a.why === b.why;
  const x = a.handle;
  const y = b.handle;
  return x.on === y.on && x.iphone === y.iphone && x.radiosOn === y.radiosOn
    && x.set === y.set && x.allow === y.allow && x.openSettings === y.openSettings
    && JSON.stringify(x.line) === JSON.stringify(y.line) && JSON.stringify(x.step) === JSON.stringify(y.step);
}

/** The button's spoken name by catalog key, one for each look. */
export const NEARBY_BUTTON_WORDS = {
  off: 'nearby.button.off', cannot: 'nearby.button.cannot', waiting: 'nearby.button.waiting', resting: 'nearby.button.resting', on: 'nearby.button.on',
  sharing: 'nearby.button.sharing', attention: 'nearby.button.attention'
} as const satisfies Record<NearbyButtonLook, string>;

/** The switch's line by catalog key. `level` with one teammate and `sharing` take a name. */
export const SWITCH_WORDS = {
  off: 'nearby.switch.off',
  offOnline: 'nearby.switch.offOnline',
  permission: 'nearby.switch.permission',
  settings: 'nearby.switch.settings',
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
 * What the switch needs of the person now, which the header's sheet shows straight under the switch with its button
 * (docs/decisions/2026-11-30-share-nearby-in-every-header.md): a permission the phone will still ask for, its settings
 * where it will not ask again, or radios to turn on. Null when it needs nothing.
 */
export type SwitchNeed = 'permission' | 'settings' | 'radios';

export function switchNeedOf(line: SwitchLine, step: PermissionStep): SwitchNeed | null {
  if (line.t === 'permission' && step.t === 'explain') return 'permission';
  if (line.t === 'settings') return 'settings';
  if (line.t === 'radios') return 'radios';
  return null;
}

/**
 * Why the phone will ask, above Give permission under the switch. The switch shares while LangQuest is open, so where
 * Share nearby's own words say "while this screen is open" (PERMISSION_WORDS, right on that screen) these say so.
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
 * the switch is on (`stageOf`), and the switch shares on every screen, so a line saying the permission is used "only
 * while this screen is open" was untrue there: it says what the switch's card says. A phone that wears a cover has no
 * switch and shares only from this screen after a press (decision 231), so its line still says this screen.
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

/** How a session ended, when it did not end well; null for `done`. */
export function endedWords(how: string) {
  switch (how) {
    case 'done': return null;
    case 'dropped': return 'nearby.came.dropped';
    case 'stalled': return 'nearby.came.stalled';
    case 'no-answer': case 'silent': return 'nearby.came.noAnswer';
    case 'heard': return 'nearby.came.heard';
    case 'said': return 'nearby.came.said';
    default: return 'nearby.came.failed';
  }
}

/**
 * Sessions worth a line: one with a known teammate, or one where something moved, guide pictures
 * and audio among it. A played-back advert or a stranger's connection moves nothing and names
 * nobody, and draws no line (section 8).
 */
export function linesShown(sessions: readonly NearbySessionLine[]): NearbySessionLine[] {
  const moved = (l: NearbySessionLine) => l.eventsIn + l.eventsOut + l.filesIn + l.filesOut + l.guideFilesIn + l.guideFilesShort + l.refused + l.filesFailed > 0;
  return sessions.filter((l) => l.profileId !== null || moved(l)).reverse();
}

/**
 * Teammates worth a row: a session that named nobody and did not finish was no teammate this phone
 * can show. Where one tap covers every teammate without an echo (`tapCoversAll`, an iPhone), one
 * "A teammate may be nearby" row stands for them all, since its Connect reaches every one: phones
 * heard only by their advert have no name and look alike.
 */
export function teammatesShown(teammates: readonly NearbyTeammate[], tapCoversAll = false): NearbyTeammate[] {
  const shown = teammates.filter((m) => !(m.state === 'missed' && m.profileId === null));
  if (!tapCoversAll) return shown;
  const firstMaybe = shown.findIndex((m) => m.state === 'maybe');
  return shown.filter((m, i) => m.state !== 'maybe' || i === firstMaybe);
}

/**
 * One row of Share nearby's Teammates list: a teammate heard this run, with how it stands with
 * them (`state`), and what this phone holds of their work (`held`, Ready to carry's line), or one of
 * the two alone. "A teammate may be nearby" has no person and no `held`.
 */
export interface TeammateRow {
  key: string;
  profileId: string | null;
  /** The tag Connect taps, for a teammate heard this run. */
  tag: string | null;
  state: TeammateState | null;
  held: CarryTeammate | null;
}

/**
 * Share nearby's one list of teammates (docs/decisions/2026-11-30-teammates-on-share-nearby.md):
 * those heard this run first, as `teammatesShown` has them, then every other teammate Ready to
 * carry lists, in its order. A person heard under two tags is one row.
 */
export function teammateRowsOf(heard: readonly NearbyTeammate[], held: readonly CarryTeammate[], tapCoversAll = false): TeammateRow[] {
  const heldOf = new Map(held.map((m) => [m.profileId, m]));
  const rows: TeammateRow[] = [];
  const named = new Set<string>();
  for (const m of teammatesShown(heard, tapCoversAll)) {
    if (m.profileId !== null) {
      if (named.has(m.profileId)) continue;
      named.add(m.profileId);
    }
    rows.push({ key: m.profileId ?? `@${m.tag}`, profileId: m.profileId, tag: m.tag, state: m.state, held: m.profileId ? heldOf.get(m.profileId) ?? null : null });
  }
  for (const m of held) if (!named.has(m.profileId)) rows.push({ key: m.profileId, profileId: m.profileId, tag: null, state: null, held: m });
  return rows;
}
