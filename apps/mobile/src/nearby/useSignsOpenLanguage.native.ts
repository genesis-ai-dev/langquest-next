import { useEffect } from 'react';
import type { Ctx } from '../shell/ctx';
import { phoneSignerFor } from './nearbyPhone.native';
import { setSignOpenLanguage } from './signOpenLanguage';

/** While a language is open, says how a backup signs its unsent work first (signOpenLanguage.ts). Mounted beside the screens (NearbyWhileOpen.native.tsx). */
export function useSignsOpenLanguage(ctx: Ctx): void {
  const { actorId } = ctx.session;
  const { orgId, nearby } = ctx.language;
  useEffect(() => setSignOpenLanguage(async () => {
    const open = nearby();
    const signer = open ? await phoneSignerFor(orgId, actorId) : null;
    if (open && signer) await open.client.signUnsigned(signer);
  }), [actorId, orgId, nearby]);
}
