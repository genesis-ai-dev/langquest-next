// Bring in our own content (app only, no demo screen; docs/own-content.md),
// a screen of its own module so it loads the first time it is opened: it
// reads Word files and spreadsheets, which nothing else in the app does
// (src/shell/lazyScreens.tsx, scripts/export-web.mjs).
import { orgName } from '../config/screenHelpers';
import { OwnContentPage } from '../ownContent/OwnContentPage';
import type { Ctx } from '../shell/ctx';
import { contractsFor } from '../shell/screenContracts';

export function OwnContent(ctx: Ctx) {
  return <OwnContentPage ctx={ctx} orgName={orgName(ctx)} />;
}

export const contracts = contractsFor('own_content');
