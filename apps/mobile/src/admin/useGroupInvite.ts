// A group invite for the admin screen: issue one, and say what went wrong (invites/InviteScanCode.tsx).
import { useEffect, useState } from 'react';
import { scopeKey, type Scope } from '@langquest-next/core';
import { APP_URL } from '../web/appUrl';
import { inviteUri, issueInvite } from '../invites/invites';
import { noteExpected } from '../diagnostics/report';
import { inviteFailureText, GROUP_USES } from '../invites/inviteText';

export type InviteState = { uri: string } | { error: string; retry: () => void } | null;

const NO_CHECKS: readonly string[] = [];

/**
 * A group code for one role at one scope, issued when first shown (the same
 * RPC as Invite by QR) and kept while the screen is up, so switching back to
 * a role shows the code already made. Offline, it says so, and Try again
 * asks once more (UI audit, finding 95).
 *
 * The server writes the invite into the organization's stream, and an issued
 * invite answers "Invite your translators" (decision 146, amended). `pull`
 * brings it to this phone before the code shows, so the phone that made it
 * counts it at once: otherwise My Work, right after Done, led with "Get
 * ‹language› ready" and swapped it for the next passage a moment later, when
 * the stream caught up. A pull that fails still shows the code.
 */
export function useGroupInvite(orgId: string, roleId: string | null, scope: Scope | null, label: string,
  opts: { checks?: readonly string[]; pull?: () => Promise<unknown> } = {}): InviteState {
  const checks = opts.checks ?? NO_CHECKS;
  const pull = opts.pull;
  const [made, setMade] = useState<Record<string, InviteState>>({});
  const [tries, setTries] = useState(0);
  // A code that puts people on checks (decisions.md 146) is another code.
  const key = roleId && scope ? `${roleId}|${scopeKey(scope)}|${[...checks].sort().join(',')}` : '';
  useEffect(() => {
    if (!key || !roleId || !scope || made[key]) return;
    let live = true;
    void issueInvite(orgId, roleId, scope, { label, maxUses: GROUP_USES, ...(checks.length ? { checks } : {}) })
      // Pulled even when the screen has gone: My Work, where Done leads, reads the invite too.
      .then(async (inv) => { if (pull) await pull().catch(() => {}); return inv; })
      .then((inv) => { if (live) setMade((m) => ({ ...m, [key]: { uri: inviteUri(orgId, inv.token, APP_URL) } })); })
      .catch((e: unknown) => {
        // Offline or refused by the server: its words say which.
        noteExpected('issue group invite', e);
        const retry = () => {
          setMade((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== key)));
          setTries((n) => n + 1);
        };
        if (live) setMade((m) => ({ ...m, [key]: { error: inviteFailureText(e), retry } }));
      });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `made` is read to skip a code already made; it must not re-run the effect
  }, [key, orgId, label, tries]);
  return key ? made[key] ?? null : null;
}
