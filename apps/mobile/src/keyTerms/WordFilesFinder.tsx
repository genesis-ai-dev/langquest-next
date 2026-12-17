// Finds the key-word recordings a set of kept passages takes along with the
// key-word lists' models, which load only where study files are kept
// (useWordFilesAhead.ts says what it finds), and tells the caller. It draws
// nothing. As study/VideosFinder.tsx does for videos.
import { useEffect } from 'react';
import type { Ctx } from '../shell/ctx';
import { readModule, registerLoader } from '../ui/lazyModules';
import type { UnitIncludes, WordFilesAhead } from './useWordFilesAhead';

const load = () => import('./useWordFilesAhead');
registerLoader(load);

export function WordFilesFinder(props: { ctx: Ctx; unitIds: readonly string[]; includes: UnitIncludes; onChange: (v: WordFilesAhead) => void }) {
  const found = readModule(load).useWordFilesAhead(props.ctx, props.unitIds, props.includes);
  const { onChange } = props;
  useEffect(() => onChange(found), [found, onChange]);
  return null;
}
