import { useEffect, useState } from 'react';
import { forgetLocalPerson, localPersonNow, onLocalPerson, readLocalPerson, type LocalPerson } from '../server/localPerson';
import { noteExpected, reportError } from '../diagnostics/report';
import { recordLeftBehind } from '../session/identityModel';

/**
 * The local person of joining offline (docs/nearby-sync-plan.md 14.1, 5), read beside the saved
 * sign-in: undefined until read, then null or the record, and every change after. Only an
 * Android phone ever has one (server/localPerson.android.ts).
 */
export function useLocalPerson(): LocalPerson | null | undefined {
  const [person, setPerson] = useState<LocalPerson | null | undefined>(() => localPersonNow());
  useEffect(() => {
    let active = true;
    const off = onLocalPerson((p) => { if (active) setPerson(p); });
    readLocalPerson().then((p) => { if (active) setPerson(p); }, (e: unknown) => { reportError('local person', e); if (active) setPerson(null); });
    return () => { active = false; off(); };
  }, []);
  return person;
}

/**
 * Forgets a `done` record once its person has no session here (`recordLeftBehind`): they signed
 * out, deleted their account, or the server ended the session. Its overlay counts only while they
 * are signed in, and a record left behind once kept a phone whose account was deleted on Sign In's
 * "Go on joining" for good (2026-12-16). At every start too, so a phone already stuck that way is
 * freed by the update that brings this. `authId` is the saved sign-in's id, null for none.
 */
export function useForgetLeftRecord(authId: string | null | undefined, local: LocalPerson | null | undefined): void {
  const gone = recordLeftBehind(authId, local);
  useEffect(() => {
    if (gone) forgetLocalPerson(gone).catch((e: unknown) => noteExpected('local person', e));
  }, [gone]);
}
