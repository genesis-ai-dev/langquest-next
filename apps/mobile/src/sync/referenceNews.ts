import { onStudyFiles } from '../study/studyFiles';
import { onReferenceFiles } from './referenceCounts';

/** Hear when a study file or a chapter of reference audio arrives, or what is wanted of them changes. */
export const onReferenceOrStudy = (heard: () => void): (() => void) => {
  const stops = [onStudyFiles(heard), onReferenceFiles(heard)];
  return () => { for (const stop of stops) stop(); };
};
