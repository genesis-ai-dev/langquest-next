// The organization's shared key words and a word's links to them load the
// first time one shows (SharedParts.tsx), not with the word's page or
// Reference material, so the web app's first visit does not carry them
// (decision 123, src/shell/lazyScreens.tsx). Until the module is here
// nothing shows; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Parts from './SharedParts';

const loadParts = () => import('./SharedParts');
registerLoader(loadParts);

function LoadedLinks(props: ComponentProps<typeof Parts.WordLinks>) {
  const Part = readModule(loadParts).WordLinks;
  return <Part {...props} />;
}

function LoadedList(props: ComponentProps<typeof Parts.SharedWordsPage>) {
  const Part = readModule(loadParts).SharedWordsPage;
  return <Part {...props} />;
}

function LoadedWord(props: ComponentProps<typeof Parts.SharedWordPage>) {
  const Part = readModule(loadParts).SharedWordPage;
  return <Part {...props} />;
}

export function WordLinks(props: ComponentProps<typeof Parts.WordLinks>) {
  return <Suspense fallback={null}><LoadedLinks {...props} /></Suspense>;
}

export function SharedWordsPage(props: ComponentProps<typeof Parts.SharedWordsPage>) {
  return <Suspense fallback={null}><LoadedList {...props} /></Suspense>;
}

export function SharedWordPage(props: ComponentProps<typeof Parts.SharedWordPage>) {
  return <Suspense fallback={null}><LoadedWord {...props} /></Suspense>;
}
