// What a recording answers (REC-W6, useWorkspace.ts): feedback on the version
// before it, or a request to record.
import type { PassageState } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';

export function useAnswering(ctx: Ctx, p: PassageState) {
  const me = ctx.session.actorId;
  const reviseId = ctx.params['reviewId'];
  const revising = reviseId ? p.reviews.find((r) => r.id === reviseId) : undefined;
  const requestId = ctx.params['requestId'];
  const request = (requestId ? p.requests.find((r) => r.id === requestId) : undefined)
    ?? p.openRequests.find((r) => r.what === 'record' && (!r.profileId || r.profileId === me));
  // Publishing answers every open feedback on the latest version (REC-W4).
  const answers = useMemo(() => {
    const out = [...p.awaitingResponse];
    if (revising && !out.some((r) => r.id === revising.id) && !revising.response) out.unshift(revising);
    return out;
  }, [p.awaitingResponse, revising]);

  return { revising, request, answers };
}
