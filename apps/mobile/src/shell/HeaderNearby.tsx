import type { Ctx } from './ctx';

/**
 * The Share nearby button in every header, which only a phone has (HeaderNearby.native.tsx). A plain stub,
 * so the web build carries none of it.
 */
export function HeaderNearby(_props: { ctx: Ctx; onOpen: () => void }) {
  return null;
}
