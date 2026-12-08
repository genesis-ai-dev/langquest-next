import { useSyncExternalStore } from 'react';
import type { Meeting } from './meetingModel';
import { meetingNow, onMeeting } from './nearbyMeeting';
import type { NearbyRunState } from './nearbyRunModel';
import { onSharingRun, sharingNotedNow, sharingRunNow } from './sharingRunNow';

/**
 * What the one sharing room sees (sharingRunNow.ts): who is in range, the session under way and its counts, "Up to
 * date", what came across. The start state while it is not running. Read by Share nearby's page, the header's button
 * and Sync's row.
 */
export function useSharingRun(): NearbyRunState {
  return useSyncExternalStore(onSharingRun, sharingRunNow);
}

/** Changes each time the room finishes noting a session, or says "Up to date": Share nearby reads its lines again. */
export function useSharingNoted(): number {
  return useSyncExternalStore(onSharingRun, sharingNotedNow);
}

/** The meeting now (nearbyMeeting.ts), or null. */
export function useMeeting(): Meeting | null {
  return useSyncExternalStore(onMeeting, meetingNow);
}
