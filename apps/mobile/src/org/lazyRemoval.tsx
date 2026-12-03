// A removed organization's banner and Switch Organization's Removed load only
// when an organization is removed, not with every first visit
// (src/shell/lazyScreens.tsx keeps the web app's first visit inside its
// budget, decision 123; docs/decisions/2026-12-03-an-admin-removes-an-organization.md).
// Until the module is here nothing shows; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { orgRemoval } from '@langquest-next/core';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Banner from './OrgRemovedBanner';
import type * as Removed from '../account/RemovedOrgs';

const loadBanner = () => import('./OrgRemovedBanner');
registerLoader(loadBanner);
const loadRemoved = () => import('../account/RemovedOrgs');
registerLoader(loadRemoved);

function LoadedBanner(props: ComponentProps<typeof Banner.OrgRemovedBanner>) {
  const Shown = readModule(loadBanner).OrgRemovedBanner;
  return <Shown {...props} />;
}

function LoadedRemoved(props: ComponentProps<typeof Removed.RemovedOrgs>) {
  const Shown = readModule(loadRemoved).RemovedOrgs;
  return <Shown {...props} />;
}

export function OrgRemovedBanner(props: ComponentProps<typeof Banner.OrgRemovedBanner>) {
  if (!orgRemoval(props.org.state)) return null;
  return <Suspense fallback={null}><LoadedBanner {...props} /></Suspense>;
}

export function RemovedOrgs(props: ComponentProps<typeof Removed.RemovedOrgs>) {
  if (!props.rows.length) return null;
  return <Suspense fallback={null}><LoadedRemoved {...props} /></Suspense>;
}
