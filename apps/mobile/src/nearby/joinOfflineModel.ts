import type { LocalPerson } from '../session/localPersonModel';
import { mayKeepLocalPerson } from '../session/localPersonModel';

/**
 * Joining offline on the newcomer's phone (docs/nearby-sync-plan.md 14.1, 3 to 5), as pure rules:
 * whether this phone may take a newcomer at all, the record after the inviter's grant and after the
 * starting copy, what the app is told before the person is set, and what the progress screen says.
 * Nothing here calls anything, so every rule is tested without a phone.
 */

/** Why this phone cannot take a newcomer: it already holds someone's work (14.1, 3, "Only on a phone with nobody on it"). */
export type NotEmptyWhy = 'session' | 'locks' | 'hand-over' | 'local-person' | 'unsent' | 'cover';

/**
 * Only a phone with nobody on it: no saved session, lock, hand-over, local person beyond a leftover
 * `asking` record, or unsent row. A local person makes Sign In unreachable, which would lock out
 * everyone signed out here (decision 168), so the first of these that holds says why not.
 */
export function notEmptyWhy(here: { session: boolean; locks: boolean; handOvers: boolean; local: LocalPerson | null; unsent: boolean; worn?: boolean }): NotEmptyWhy | null {
  if (here.session) return 'session';
  if (here.local && here.local.stage !== 'asking') return 'local-person';
  if (here.locks) return 'locks';
  if (here.handOvers) return 'hand-over';
  if (here.unsent) return 'unsent';
  // A cover is chosen by someone signed in, so a phone that wears one has had someone on it.
  if (here.worn) return 'cover';
  return null;
}

/**
 * The record to ask with: a leftover `asking` record is kept only when its install key is still the
 * one in the Keystore and its name is the one typed, so a dropped link or another inviter gets the
 * same id (14.1, 3); otherwise a new key and `idSalt` replace it. Null means make new ones.
 */
export function askingRecord(held: LocalPerson | null, installKey: string | null, name: string): LocalPerson | null {
  if (!held || held.stage !== 'asking' || !installKey || held.installKey !== installKey || held.name !== name) return null;
  return held;
}

/** The record once the grant has been checked: `filling`, with the two-link chain. Null when it may not be kept over what is held. */
export function afterGrant(held: LocalPerson, chain: unknown[]): LocalPerson | null {
  const next: LocalPerson = { ...held, stage: 'filling', chain };
  return mayKeepLocalPerson(held, next) ? next : null;
}

/** The record once the copy is whole: `ready`, and only then, since `Shell` remounts on the actor id (section 7, phase 6). */
export function afterCopy(held: LocalPerson, whole: boolean): LocalPerson | null {
  if (!whole || held.stage !== 'filling') return null;
  return readyFrom(held);
}

/**
 * The record marked when the copy came whole and the join's link went on to the steps after it
 * (2026-11-24): still `filling`, so `Shell` does not remount and stop the session those steps run
 * in, but a phone that dies before they end is set at its next start (`wholeAtStart`).
 */
export function copyWholeMark(held: LocalPerson): LocalPerson | null {
  return held.stage === 'filling' && !held.copyWhole ? { ...held, copyWhole: true } : null;
}

/**
 * At the join screen's start, a person whose copy came whole before the phone died, or the app was
 * swiped away, during the steps after it on the join's link (2026-11-24): `ready`, with no teammate,
 * as the copy alone would have set them. Null for anyone else.
 */
export function wholeAtStart(held: LocalPerson | null): LocalPerson | null {
  return held?.stage === 'filling' && held.copyWhole ? readyFrom(held) : null;
}

/**
 * The record once the server answers while the copy is left to finish (Carl, 2026-11-09): `ready`
 * all the same, so the app starts as them, first contact makes their account, and the server's
 * first download fills in what the copy did not. Only a granted person whose copy is not whole.
 */
export function goOnOnline(held: LocalPerson): LocalPerson | null {
  return held.stage === 'filling' ? readyFrom(held) : null;
}

/** `ready`, without the `filling` stage's mark. */
function readyFrom(held: LocalPerson): LocalPerson {
  const next: LocalPerson = { ...held, stage: 'ready' };
  delete next.copyWhole;
  return next;
}

/**
 * What the app reads at its first start as this person, written before `ready`: the organization
 * open, the language worked in, the welcome for joining, and the names the copy's members go by,
 * with the person's own and the inviter's (the chain names both). Plain `AsyncStorage` pairs.
 */
export function seedsFor(o: { profileId: string; orgId: string; languageId: string; name: string; names: Record<string, string> }): [string, string][] {
  const names: Record<string, string> = {};
  for (const [id, n] of Object.entries(o.names)) if (typeof n === 'string' && n.trim() && n.length <= 200) names[id] = n;
  if (o.name.trim()) names[o.profileId] = o.name.trim();
  return [
    [`selection:${o.profileId}`, JSON.stringify({ orgId: o.orgId })],
    [`language:${o.profileId}:${o.orgId}`, o.languageId],
    [`joined:${o.profileId}`, '1'],
    [`profile-directory:${o.profileId}`, JSON.stringify(names)]
  ];
}

/** How a join ended, as the progress screen words it. */
export type JoinEnd =
  /** The inviter said No, or never tapped in time. */
  | 'not-let-in'
  /** The opening did not answer, or did not match the code: an old code, or another phone. */
  | 'no-answer'
  /** The two phones' clocks are over five minutes apart. */
  | 'clock'
  /** The two phones run other versions of the app: no starting copy moves between them. */
  | 'versions'
  /** The grant did not check: refused, as a stranger would be. */
  | 'refused'
  /** The link dropped before the grant: a new code is needed. */
  | 'dropped'
  /** Something on this phone failed. */
  | 'failed';

/** What the session's report says of how it ended, for a newcomer who was not let in. */
export function joinEndOf(r: {
  ended: { how: string; reason?: string; detail?: string }; versionsDiffer: boolean; clockOff: boolean; join: { granted: boolean; refused: string | null } | null;
}): JoinEnd {
  if (r.versionsDiffer) return 'versions';
  if (r.clockOff) return 'clock';
  const e = r.ended;
  if (e.how === 'silent' || e.how === 'no-answer') return 'no-answer';
  if (e.how === 'heard' && e.reason === 'stopped') return 'not-let-in';
  if (e.how === 'said' && e.reason === 'stopped') return 'not-let-in';
  if (e.how === 'said' && (e.reason === 'identity' || e.reason === 'protocol')) return 'refused';
  if (e.how === 'heard' && (e.reason === 'identity' || e.reason === 'protocol' || e.reason === 'nothing')) return 'refused';
  if (e.how === 'failed') return 'failed';
  return 'dropped';
}

/** The progress screen's state (14.1, 3 and 4). */
export type JoinStage =
  | { t: 'checking' }
  /** This phone holds someone's work already. */
  | { t: 'not-empty'; why: NotEmptyWhy }
  /** No code held: scan one first. */
  | { t: 'no-code' }
  /** Not on this phone: only an Android phone joins offline. */
  | { t: 'not-in-build' }
  /** The person types their name. */
  | { t: 'name' }
  /** Android has not allowed the nearby radios; `blocked`, only the phone's settings can. */
  | { t: 'permission'; blocked: boolean }
  /** Wi-Fi is off, and the link comes over it. */
  | { t: 'wifi-off' }
  | { t: 'connecting' }
  /** Asked; the two pictures to compare while the inviter decides. */
  | { t: 'asked'; pictures: [number, number] | null }
  /**
   * Let in: the starting copy comes. `parts`: the parts of it taken, as the inviter's screen counts
   * those sent (`copyTaken`, 2026-12-16). `rest`: the copy is whole, and the newest work and the guides' files follow on the same
   * link (`join-exchange`); `files`, the files taken on it so far (`joinFilesGot`), the count the
   * inviter's screen shows as sent (2026-12-03). `ready`: backups of teammates' recordings are next, so
   * what the person needs to start is here, and the screen offers to start now (2026-12-09).
   */
  | { t: 'copying'; parts: number; rest: boolean; files: number; ready?: true }
  /**
   * Let in, the copy not whole: any teammate on the same versions can finish it, or the server once it answers.
   * `otherVersion`: a teammate met while looking runs another version of the app, which can never finish it.
   * `notKept`: this phone could not keep the copy it was given (`copyNotKept`, 2026-12-23), which every teammate's would
   * end as, so it looks no further until the person tries again.
   */
  | { t: 'unfinished'; otherVersion?: true; notKept?: true }
  /** Looking for a teammate to finish the copy. */
  | { t: 'looking'; otherVersion?: true }
  /**
   * Whole: the person is set, and the app starts over as them. `guideFilesCame`: guide pictures and
   * audio came on the link that made it whole (`joinGuideFilesCame`), so none are said to come later.
   */
  | { t: 'whole'; guideFilesCame?: true }
  | { t: 'ended'; why: JoinEnd };

export type JoinAction =
  | { t: 'checked'; notEmpty: NotEmptyWhy | null; code: boolean; filling: boolean }
  | { t: 'start' }
  | { t: 'permission'; blocked: boolean }
  | { t: 'wifi-off' }
  | { t: 'look' }
  | { t: 'look-stopped' }
  /** A teammate met while looking runs another version: no copy can come from them. */
  | { t: 'other-version' }
  | { t: 'asked'; pictures: [number, number] }
  | { t: 'granted' }
  /**
   * Something moved on the link: `rest`, the copy is whole and the steps after it run; `files`, the files taken on it;
   * `ready`, backups began (`files.backupsBegan`).
   */
  | { t: 'part'; parts: number; rest: boolean; files: number; ready?: boolean }
  /** This phone could not keep the copy a teammate was giving it: the look ends (`notKept`). */
  | { t: 'not-kept' }
  /** `guideFilesCame`: the session that ended said guide pictures and audio came (`joinGuideFilesCame`). */
  | { t: 'copied'; whole: boolean; guideFilesCame?: boolean }
  /** The server answered while the copy is left to finish: the person is set, and the server fills in the rest. */
  | { t: 'online' }
  | { t: 'ended'; why: JoinEnd }
  | { t: 'again'; code: boolean };

export const JOIN_START: JoinStage = { t: 'checking' };

/** Each step of the progress screen. A grant never goes back to asking: once let in, only the copy is left. */
export function joinReducer(s: JoinStage, a: JoinAction): JoinStage {
  switch (a.t) {
    case 'checked':
      // The person this phone let in, with a copy to finish: the local person the empty-phone check sees is them.
      if (a.filling) return { t: 'unfinished' };
      if (a.notEmpty) return { t: 'not-empty', why: a.notEmpty };
      return a.code ? { t: 'name' } : { t: 'no-code' };
    case 'start':
      return s.t === 'name' || s.t === 'ended' || s.t === 'permission' || s.t === 'wifi-off' ? { t: 'connecting' } : s;
    case 'permission':
      return s.t === 'connecting' || s.t === 'name' || s.t === 'permission' ? { t: 'permission', blocked: a.blocked } : s;
    case 'wifi-off':
      return s.t === 'connecting' || s.t === 'name' || s.t === 'unfinished' || s.t === 'looking' ? { t: 'wifi-off' } : s;
    case 'look':
      return s.t === 'unfinished' ? { t: 'looking', ...(s.otherVersion ? { otherVersion: true as const } : {}) } : s.t === 'wifi-off' ? { t: 'looking' } : s;
    case 'look-stopped':
      return s.t === 'looking' ? { t: 'unfinished', ...(s.otherVersion ? { otherVersion: true as const } : {}) } : s;
    case 'other-version':
      return s.t === 'looking' || s.t === 'unfinished' ? { ...s, otherVersion: true } : s;
    case 'not-kept':
      return s.t === 'copying' || s.t === 'looking' || s.t === 'unfinished' ? { t: 'unfinished', notKept: true } : s;
    case 'asked':
      return s.t === 'connecting' || s.t === 'asked' ? { t: 'asked', pictures: a.pictures } : s;
    case 'granted':
      return { t: 'copying', parts: 0, rest: false, files: 0 };
    case 'part': {
      if (s.t !== 'copying') return s;
      // The parts taken, as the inviter's screen counts those sent (2026-12-16): before, every message on the link
      // counted, this phone's own asks too, and the two screens never agreed. Never back.
      if (!a.rest && !s.rest) return a.parts > s.parts ? { ...s, parts: a.parts } : s;
      // After the copy only the files are counted: the same screen when none came, since the session reports every message.
      const files = Math.max(s.files, a.files);
      const ready = s.ready === true || a.ready === true;
      return s.rest && files === s.files && ready === (s.ready === true) ? s : { ...s, rest: true, files, ...(ready ? { ready: true as const } : {}) };
    }
    case 'copied':
      if (!a.whole) return { t: 'unfinished' };
      return a.guideFilesCame ? { t: 'whole', guideFilesCame: true } : { t: 'whole' };
    case 'online':
      return s.t === 'unfinished' || s.t === 'looking' || s.t === 'wifi-off' ? { t: 'whole' } : s;
    case 'ended':
      // After the grant a drop leaves the copy to finish, never a new code.
      if (s.t === 'copying' || s.t === 'unfinished' || s.t === 'looking' || s.t === 'whole') return s.t === 'whole' ? s : { t: 'unfinished' };
      return { t: 'ended', why: a.why };
    case 'again':
      return s.t === 'ended' || s.t === 'permission' || s.t === 'wifi-off' ? (a.code ? { t: 'name' } : { t: 'no-code' }) : s;
  }
}

/**
 * The files this phone has taken on the join's link (Carl, 2026-12-03): the recordings and the
 * guides' pictures and audio the steps after a whole copy bring. Each counts once it has come
 * whole and checked, as the inviter counts each it has sent (`letInFilesSent`), so the two screens
 * show the same number, but for one that came broken or one still on its way.
 */
export function joinFilesGot(r: { files: { got: number }; libraryFiles: { got: number } | null }): number {
  return r.files.got + (r.libraryFiles?.got ?? 0);
}

/**
 * Whether guide pictures and audio came in the session that ended: it ran to its end, or on to the
 * backups that follow them (`files.backupsBegan`, where Start now stops a join, 2026-12-09), and its
 * library files step brought at least one (docs/nearby-sync-plan.md 5.12, Library files). On the
 * join's link that step runs only after a whole copy, when both phones run a build from 2026-11-24
 * (`join-exchange`, `library-files`); a teammate met while looking runs it after finishing a copy.
 */
export function joinGuideFilesCame(r: { ended: { how: string }; files?: { backupsBegan?: true }; libraryFiles: { got: number } | null } | null): boolean {
  return (r?.ended.how === 'done' || r?.files?.backupsBegan === true) && (r.libraryFiles?.got ?? 0) > 0;
}

/**
 * Whether the progress screen says guide pictures and audio come later: once the copy is left to
 * finish, or is whole without any having come (`guideFilesCame`). The copy carries the language's
 * guides but never the files they name. Since 2026-11-24 the join's link brings them after a
 * whole copy, from the teammate's phone, so nothing is said while the copy comes; but a copy left
 * to finish, an older phone on either side, a link that dropped first, or a teammate whose phone
 * holds none leaves them to the first Wi-Fi session with any teammate, and until then guides show
 * without them. When some came, nothing is said: any the teammate's phone did not hold come in any
 * later session, as for everyone.
 */
export function joinGuideFilesLine(s: JoinStage): boolean {
  return s.t === 'unfinished' || s.t === 'looking' || (s.t === 'whole' && !s.guideFilesCame);
}

/** A name as the newcomer typed it, trimmed, or null when it cannot go in an invite link (1 to 80 characters, no control characters). */
export function joinName(typed: string): string | null {
  const name = typed.trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}
