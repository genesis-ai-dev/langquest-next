import { useEffect } from 'react';
import { noteExpected } from '../diagnostics/report';
import { forgetLocalPerson, type LocalPerson } from '../server/localPerson';
import { recordLeftBehind } from '../session/localPersonModel';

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
