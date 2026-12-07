// A dictionary's sheet and a key word's Look it up load only when they show
// (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md),
// not with every first visit (src/shell/lazyScreens.tsx keeps the web app's
// first visit inside its budget, decision 123): both What helps here and a
// key word's page use them, so they would otherwise go in the chunk every
// screen shares. Until the module is here nothing shows; a phone has it in
// its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Sheet from './DictionarySheet';
import type * as Look from './LookItUp';

const loadSheet = () => import('./DictionarySheet');
registerLoader(loadSheet);
const loadLook = () => import('./LookItUp');
registerLoader(loadLook);

function LoadedSheet(props: ComponentProps<typeof Sheet.DictionarySheet>) {
  const Shown = readModule(loadSheet).DictionarySheet;
  return <Shown {...props} />;
}

function LoadedLook(props: ComponentProps<typeof Look.LookItUp>) {
  const Shown = readModule(loadLook).LookItUp;
  return <Shown {...props} />;
}

export function DictionarySheet(props: ComponentProps<typeof Sheet.DictionarySheet>) {
  return <Suspense fallback={null}><LoadedSheet {...props} /></Suspense>;
}

export function LookItUp(props: ComponentProps<typeof Look.LookItUp>) {
  return <Suspense fallback={null}><LoadedLook {...props} /></Suspense>;
}
