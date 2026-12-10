// The form that asks LangQuest to add a language (LanguoidAsk.tsx) loads when
// someone first opens it, not with every first visit (src/shell/lazyScreens.tsx
// keeps the web app's first visit inside its budget, decision 123). A phone
// has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { ActivityIndicator } from 'react-native';
import { readModule, registerLoader } from '../shell/lazyModules';
import { C } from '../ui/theme';
import type * as Ask from './LanguoidAsk';

const load = () => import('./LanguoidAsk');
registerLoader(load);

function Loaded(props: ComponentProps<typeof Ask.LanguoidAsk>) {
  const Shown = readModule(load).LanguoidAsk;
  return <Shown {...props} />;
}

export function LanguoidAsk(props: ComponentProps<typeof Ask.LanguoidAsk>) {
  return <Suspense fallback={<ActivityIndicator size="small" color={C.primary} />}><Loaded {...props} /></Suspense>;
}
