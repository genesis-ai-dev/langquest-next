// A film's player loads when a film shows (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md),
// not with every first visit on the web (src/shell/lazyScreens.tsx keeps the first visit inside its budget,
// decision 123): a study step's pictures and a dictionary's article both draw it. Until it is here, an empty
// frame of the film's size holds its place, so nothing under it moves; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { View } from 'react-native';
import { readModule, registerLoader } from '../shell/lazyModules';
import { radius } from '../ui/theme';
import type * as Player from './VideoPlayer';

const load = () => import('./VideoPlayer');
registerLoader(load);

function Loaded(props: ComponentProps<typeof Player.VideoPlayer>) {
  const Shown = readModule(load).VideoPlayer;
  return <Shown {...props} />;
}

export function VideoPlayer(props: ComponentProps<typeof Player.VideoPlayer>) {
  return (
    <Suspense fallback={<View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: '#1f1d2b' }} />}>
      <Loaded {...props} />
    </Suspense>
  );
}
