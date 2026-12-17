// The whole-screen picture view (PictureZoom.tsx) loads when a picture is first tapped, not with every
// first visit on the web (src/shell/lazyScreens.tsx keeps the first visit inside its budget, decision 123),
// as the film player does (lazyVideoPlayer.tsx). Until it is here nothing shows; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../ui/lazyModules';
import type * as Zoom from './PictureZoom';

const load = () => import('./PictureZoom');
registerLoader(load);

function Loaded(props: ComponentProps<typeof Zoom.PictureZoom>) {
  const Shown = readModule(load).PictureZoom;
  return <Shown {...props} />;
}

export function PictureZoom(props: ComponentProps<typeof Zoom.PictureZoom>) {
  return (
    <Suspense fallback={null}>
      <Loaded {...props} />
    </Suspense>
  );
}
