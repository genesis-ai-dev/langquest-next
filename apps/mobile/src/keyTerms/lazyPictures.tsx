// A key word's pictures and videos load the first time a word's page shows
// them (PictureParts.tsx), not with the word's page, so the web app's first
// visit does not carry them (decision 123, src/shell/lazyScreens.tsx). Until
// the module is here nothing shows; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../ui/lazyModules';
import type * as Parts from './PictureParts';

const loadParts = () => import('./PictureParts');
registerLoader(loadParts);

function LoadedPictures(props: ComponentProps<typeof Parts.WordPictures>) {
  const Part = readModule(loadParts).WordPictures;
  return <Part {...props} />;
}

export function WordPictures(props: ComponentProps<typeof Parts.WordPictures>) {
  return <Suspense fallback={null}><LoadedPictures {...props} /></Suspense>;
}
