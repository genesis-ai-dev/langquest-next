import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ctx } from './ctx';
import { orgListRetryMs } from './routingModel';
import { recordAuth, recordAuthFailure, since } from '../diagnostics/authDiag';
import { OutcomeThrottle } from '../session/authOutcome';
import { noteExpected, reportError } from '../diagnostics/report';
import { setHelpAudioOrg } from '../helpMode/helpAudio';
import { myOrganizations } from '../server/account';
import { onWake } from '../sync/wake';

/** Failures to read the list repeat while it is retried: recorded on a change or once an hour. */
const listFailures = new OutcomeThrottle();

/** A language, and maybe a passage, to open once an organization opened from elsewhere is in. */
export interface Arrival { orgId: string; languageId: string; unitId?: string }

/**
 * Which organization is open, remembered per account on this device. None
 * until this account's organization is known: a guest, or an account in no
 * organization, syncs nothing. Opening a placeholder instead asked the
 * server for an organization this person is not in.
 *
 * A local person (docs/nearby-sync-plan.md 14.1, 5) opens `localOrg`, the organization their
 * chain names, and the server's list is never asked for them: they have no session to ask with.
 * It is remembered, so after first contact the same organization stays open.
 */
export function useOpenOrganization(actorId: string, signedIn: boolean, localOrg: string | null = null) {
  const [orgId, setOrgId] = useState<string | null>(null);
  const [decided, setDecided] = useState(false);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [noOrganizations, setNoOrganizations] = useState(false);
  // What to open once a newly opened organization is in (an Inbox row or a push from there).
  const [arrival, setArrival] = useState<Arrival | null>(null);
  const key = `selection:${actorId}`;
  // The server's last answer here was "no organization": what a start that cannot read the list goes by.
  const noneKey = `no-organizations:${actorId}`;
  // Set once an organization is opened here; a slower "my organizations"
  // reply from before must not overrule it (it once said "none" right
  // after an invite had been used, docs/invites-and-accounts.md section 1).
  const chosen = useRef(false);
  // The list could not be read this many times running; each failure asks again (orgListRetryMs).
  const [failures, setFailures] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unwake = () => {};
    void (async () => {
      if (!signedIn) return;
      if (localOrg) {
        await AsyncStorage.setItem(key, JSON.stringify({ orgId: localOrg }));
        if (active) setOrgId(localOrg);
        return;
      }
      const raw = await AsyncStorage.getItem(key);
      // Saved before decision 34 as { orgId, languageId }: the org is what counts.
      const saved = raw ? (JSON.parse(raw) as { orgId?: string }).orgId : undefined;
      if (saved) { if (active) setOrgId(saved); return; }
      // Nothing chosen on this device yet: open the first organization this
      // account belongs to, so someone just added to a team lands in it.
      const started = Date.now();
      const { data, error } = await myOrganizations();
      if (error) {
        noteExpected('restore organization', error);
        if (listFailures.shouldRecord(key, `${error.code}`, Date.now())) recordAuthFailure('org_list', error, { attempt: failures + 1, ms: since(started) });
        const noneBefore = await AsyncStorage.getItem(noneKey).catch(() => null);
        if (!active || chosen.current) return;
        if (noneBefore) setNoOrganizations(true);
        // Until it is read, which organization is theirs is unknown and the
        // app cannot route on (Session.teamUnknown): ask again soon, then whenever the phone wakes.
        const ask = () => { if (active) setFailures((n) => n + 1); };
        const wait = orgListRetryMs(failures + 1);
        if (wait !== null) timer = setTimeout(ask, wait);
        unwake = onWake(ask);
        return;
      }
      if (failures > 0) {
        listFailures.forget(key);
        recordAuth('org_list', 'ok', { n: { attempt: failures + 1, ms: since(started) } });
      }
      // A removed organization opens only when it is the only one (decision 2026-12-03, an admin removes an organization).
      const listed = (data as { org_id: string; removed_by?: string | null }[] | null) ?? [];
      const first = listed.find((o) => !o.removed_by) ?? listed[0];
      if (!active || chosen.current) return;
      // The server's own list is empty: a new account, in no organization yet.
      setNoOrganizations(!first);
      await (first ? AsyncStorage.removeItem(noneKey) : AsyncStorage.setItem(noneKey, '1')).catch(() => {});
      if (!first) return;
      await AsyncStorage.setItem(key, JSON.stringify({ orgId: first.org_id }));
      setOrgId(first.org_id);
    })().catch((e: unknown) => { reportError('restore organization', e); })
      .finally(() => { if (active) setDecided(true); });
    return () => { active = false; if (timer) clearTimeout(timer); unwake(); };
  }, [key, noneKey, signedIn, failures, localOrg]);
  // Help audio is the app's, not an organization's; its downloads are tallied under the one open here.
  useEffect(() => { setHelpAudioOrg(orgId); }, [orgId]);
  const openOrganization: Ctx['openOrganization'] = useCallback(async (next, open) => {
    chosen.current = true;
    setArrival(open ? { orgId: next, ...open } : null);
    await AsyncStorage.setItem(key, JSON.stringify({ orgId: next }));
    await AsyncStorage.removeItem(noneKey).catch(() => {});
    setNoOrganizations(false);
    setOrgId(next);
    setDecided(true);
    setSelectionRevision((revision) => revision + 1);
  }, [key, noneKey]);
  /** Ask for the list now, rather than at the next retry. */
  const askAgain = useCallback(() => setFailures((n) => n + 1), []);
  return { orgId, decided, selectionRevision, noOrganizations, askAgain, arrival, openOrganization };
}
