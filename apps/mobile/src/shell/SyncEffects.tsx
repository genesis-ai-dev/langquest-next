import { useSharedRecordingUploads } from '../keyTerms/useSharedRecordingUploads';
import { useLabelsLoad } from '../library/useLabels';
import { useLibraryUpload } from '../library/useLibraryFollow';
import { useNearbyIdentity } from '../nearby/useNearbyIdentity';
import { useLeaveGuard } from '../web/useLeaveGuard';
import type { OrgHandle } from '../sync/useOrg';
import { useSyncStatus } from '../sync/useSyncStatus';

/**
 * What the shell does as sync counts tick, in a component of its own that
 * draws nothing: reading the status here redraws this alone, not the shell
 * and the screens under it (useSyncStatus.ts).
 */
export function SyncEffects(props: {
  orgId: string; refused: string | null;
  actorId: string; signedIn: boolean; org: OrgHandle; languageId: string | null; online: boolean | null;
}) {
  const status = useSyncStatus();
  const { state, pulled } = props.org;
  // Web: warn before the tab closes with work still to send (storageGate.tsx).
  useLeaveGuard(!props.refused && (status.pending > 0 || status.pendingUp > 0) || status.orgPending > 0);
  useLibraryUpload(props.orgId, pulled);
  // What LangQuest's templates and flows are called in the language showing (decision 195).
  useLabelsLoad(props.orgId, props.signedIn);
  // Shared key words said on this phone, sent to the organization's files (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
  useSharedRecordingUploads(props.orgId, props.org, status.orgPending);
  // Nearby sync's key, certificates and discovery keys, after each organization pull (Android only; docs/nearby-sync-plan.md 5.10).
  useNearbyIdentity({ actorId: props.actorId, signedIn: props.signedIn, orgId: props.orgId, orgPulled: pulled, org: state, languageId: props.languageId, online: props.online });
  return null;
}
