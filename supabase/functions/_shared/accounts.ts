/**
 * Looked-after accounts and refused invites for the Edge Functions: the rule
 * is packages/core/src/accounts.ts, which `npm run build:edge` bundles into
 * ./server/accounts.js
 * (docs/decisions/2026-12-10-edge-functions-take-server-code-by-bundling.md).
 * Written by hand, so the functions and apps/mobile/test/accountsParity.test.ts
 * keep importing it from here.
 */
export { INVITE_REFUSALS, MANAGED_DOMAIN, makeSignInName } from './server/accounts.js';
