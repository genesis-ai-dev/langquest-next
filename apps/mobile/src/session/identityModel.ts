import type { LocalPerson } from './localPersonModel';

/**
 * Who the app runs as (docs/nearby-sync-plan.md 14.1, 5 "Identity"): the saved sign-in, or the
 * local person of joining offline when there is none. Pure, and apart from the local person's
 * record rules (localPersonModel.ts), so the web bundle, which never has a local person, carries
 * only this.
 */

/** Is this record the person the phone works as, when nobody is signed in? `ready`, and `joined` whose session went. */
export function isLocalIdentity(p: LocalPerson | null | undefined): p is LocalPerson {
  return !!p && (p.stage === 'ready' || p.stage === 'joined');
}

/**
 * Does someone let in offline hold this phone, so that Sign In leads only back to joining and no
 * other account signs in or comes back here (section 14.1, 5)? From the grant until first contact
 * is over: `filling`, `ready` and `joined`. A `done` person has an account like anyone's and holds
 * the phone only by their session: with it gone, a record that still held the phone sent Sign In
 * and Join to each other for good (2026-12-16).
 */
export function holdsPhone(p: LocalPerson | null | undefined): p is LocalPerson {
  return !!p && (p.stage === 'filling' || isLocalIdentity(p));
}

/**
 * The id whose `done` record has nothing left to do, since its overlay counts only while they are
 * signed in here (section 14.1, 6 "After"): their session went (signed out, the account deleted,
 * or ended by the server), or someone else's is here. Null for anyone else, and until the saved
 * sign-in (`authId`, null for none) is read.
 */
export function recordLeftBehind(authId: string | null | undefined, p: LocalPerson | null | undefined): string | null {
  if (authId === undefined || p?.stage !== 'done') return null;
  return authId === p.profileId ? null : p.profileId;
}

/**
 * Is first contact still open for this person, so that they may not sign out (section 14.1, 5
 * "Me")? `ready`, and `joined` too, though it has a session: a session that goes in `joined` leaves
 * the phone running as the record, so a sign-out with the lock would open straight back into their
 * work with no lock asked, and first contact would join again (security review, 2026-11-10).
 */
export function firstContactOpen(p: LocalPerson | null | undefined, actorId: string): boolean {
  return isLocalIdentity(p) && p.profileId === actorId;
}

/** Who the app runs as (section 14.1, 5 "Identity"): `signedIn` routes, `serverSession` is what the server would take. */
interface Identity {
  actorId: string;
  email: string | null;
  /** Someone is on this phone: routing, tabs and the screens behind Sign In. */
  signedIn: boolean;
  /** A real session the server would take: anything that calls the server waits for this. */
  serverSession: boolean;
  /** The local person, when the phone runs as them. */
  local: LocalPerson | null;
}

/**
 * The identity from the saved sign-in and the local person; undefined until both are read. A
 * session wins: after first contact it is the same id, so `Shell`, keyed on the actor id, does
 * not remount. A local person counts only from `ready`, so a copy still filling stays a guest.
 */
export function identityOf(auth: { id: string; email?: string | null } | null | undefined, local: LocalPerson | null | undefined): Identity | undefined {
  if (auth === undefined || local === undefined) return undefined;
  if (auth) return { actorId: auth.id, email: auth.email ?? null, signedIn: true, serverSession: true, local: local && local.profileId === auth.id ? local : null };
  if (isLocalIdentity(local)) return { actorId: local.profileId, email: null, signedIn: true, serverSession: false, local };
  return { actorId: 'guest', email: null, signedIn: false, serverSession: false, local: null };
}
