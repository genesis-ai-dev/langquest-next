// The organization's shared key words, the list of key words in two columns
// and a word's links load the first time one shows (SharedParts.tsx, which
// carries WordColumns.tsx), not with the word's page or Reference material, so the
// web app's first visit does not carry them (decision 123,
// src/shell/lazyScreens.tsx). Until the module is here nothing shows; a
// phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Parts from './SharedParts';
import type * as Columns from './WordColumns';

// One chunk for all of them: modules two chunks share would move into the first visit.
const loadParts = () => import('./SharedParts');
registerLoader(loadParts);

function LoadedLinks(props: ComponentProps<typeof Parts.WordLinks>) {
  const Part = readModule(loadParts).WordLinks;
  return <Part {...props} />;
}

function LoadedList(props: ComponentProps<typeof Columns.WordColumnsPage>) {
  const Part = readModule(loadParts).WordColumnsPage;
  return <Part {...props} />;
}

function LoadedWord(props: ComponentProps<typeof Parts.SharedWordPage>) {
  const Part = readModule(loadParts).SharedWordPage;
  return <Part {...props} />;
}

export function WordLinks(props: ComponentProps<typeof Parts.WordLinks>) {
  return <Suspense fallback={null}><LoadedLinks {...props} /></Suspense>;
}

export function SharedWordsPage(props: ComponentProps<typeof Columns.WordColumnsPage>) {
  return <Suspense fallback={null}><LoadedList {...props} /></Suspense>;
}

export function SharedWordPage(props: ComponentProps<typeof Parts.SharedWordPage>) {
  return <Suspense fallback={null}><LoadedWord {...props} /></Suspense>;
}
