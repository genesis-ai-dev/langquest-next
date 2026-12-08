// A missing language's request (LanguoidRequests.tsx) loads when a language's
// page or the organization's home opens, not with every first visit
// (src/shell/lazyScreens.tsx keeps the web app's first visit inside its
// budget, decision 123). Until the module is here nothing shows; a phone has
// it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Parts from './LanguoidRequests';

const load = () => import('./LanguoidRequests');
registerLoader(load);

function LoadedLinker(props: ComponentProps<typeof Parts.LinkAnsweredRequests>) {
  const Shown = readModule(load).LinkAnsweredRequests;
  return <Shown {...props} />;
}

function LoadedPart(props: ComponentProps<typeof Parts.LanguoidRequestPart>) {
  const Shown = readModule(load).LanguoidRequestPart;
  return <Shown {...props} />;
}

export function LinkAnsweredRequests(props: ComponentProps<typeof Parts.LinkAnsweredRequests>) {
  return <Suspense fallback={null}><LoadedLinker {...props} /></Suspense>;
}

export function LanguoidRequestPart(props: ComponentProps<typeof Parts.LanguoidRequestPart>) {
  return <Suspense fallback={null}><LoadedPart {...props} /></Suspense>;
}
