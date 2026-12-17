// Writing cluster events to the organization (clusters/parts.tsx).
import type { Ctx } from '../shell/ctx';
import { appendOrgSpecs } from '../org/orgCommands';
import type { ClusterEvent } from './model';

/** Append a cluster's events in order, to the organization's stream. */
export function appendClusterEvents(ctx: Ctx, events: readonly ClusterEvent[]): Promise<void> {
  return appendOrgSpecs(ctx.org, events);
}
