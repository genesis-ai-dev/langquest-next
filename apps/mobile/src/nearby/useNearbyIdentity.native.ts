import { useEffect, useRef, useState } from 'react';
import { useAppCovered } from '../shell/useAppCovered';
import { isOffline } from '../sync/uploadsModel';
import { keepNearbyOrg } from './holdChoice';
import { refreshHoldChoice, refreshNearbyIdentity } from './nearbyIdentity.native';
import { nearbyFlag, onNearbyFlag } from './nearbyFlag';
import { membershipMarkOf } from './nearbyModel';
import type { NearbyIdentityProps } from './useNearbyIdentity';

/** After a call with no answer: the first wait before asking again, doubled each time up to the longest (starting guesses). */
const ASK_AGAIN_MS = 30_000;
const ASK_AGAIN_MAX_MS = 600_000;

/**
 * A phone's nearby identity, from `SyncEffects`, whatever screen is open (docs/nearby-sync-plan.md
 * 5.5, 5.10, 5.12), on an Android phone or an iPhone: after each organization pull, on each
 * `get_user_state` answer, on a change of this person's membership and when another language
 * opens, it keeps the install key, certificates, discovery keys and revocation lists current
 * (nearbyIdentity.native.ts). A call that got no answer is made again: when the phone is back online, and after a wait
 * while it stays online, so one lost call does not leave a language that cannot be shared offline. It also keeps "Hold teammates' recordings" where `openLanguage` reads
 * it, so sync never reads a cover; whether the phone wears one comes through `useAppCovered`, so an
 * iPhone carries none of that code. Draws nothing and shows nothing.
 */
export function useNearbyIdentity(props: NearbyIdentityProps): void {
  const { actorId, signedIn, orgId, orgPulled, languageId } = props;
  const offline = isOffline(props.online);
  const { worn } = useAppCovered();
  useEffect(() => { void refreshHoldChoice(worn); }, [worn]);

  const [revision, setRevision] = useState(() => nearbyFlag(actorId).revision);
  useEffect(() => {
    setRevision(nearbyFlag(actorId).revision);
    return onNearbyFlag(() => setRevision(nearbyFlag(actorId).revision));
  }, [actorId]);

  // The fold changes in place, so the membership is read each draw, and the latest fold handed over by ref.
  const membership = membershipMarkOf(props.org, actorId);
  const org = useRef(props.org);
  org.current = props.org;
  // For the language session's nearby files: may this person review, may they write files.
  useEffect(() => { if (orgId) keepNearbyOrg(orgId, props.org); });
  useEffect(() => {
    if (!signedIn || actorId === 'guest' || !orgId || !orgPulled) return;
    let left = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = (wait: number) => {
      void refreshNearbyIdentity({ actorId, orgId, org: org.current, languageId }).then((settled) => {
        if (settled || left || offline) return;
        timer = setTimeout(() => check(Math.min(wait * 2, ASK_AGAIN_MAX_MS)), wait);
      });
    };
    check(ASK_AGAIN_MS);
    return () => { left = true; if (timer) clearTimeout(timer); };
  }, [actorId, signedIn, orgId, orgPulled, languageId, membership, revision, offline]);
}
