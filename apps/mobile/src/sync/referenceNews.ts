import { onStudyFiles } from '../study/studyFiles';
import { onBibleText } from './bibleTextCounts';
import { onReferenceFiles } from './referenceCounts';

/** Hear when a study file, a chapter of reference audio or Bible text arrives, or what is wanted of them changes. */
export const onReferenceOrStudy = (heard: () => void): (() => void) => {
  const stops = [onStudyFiles(heard), onReferenceFiles(heard), onBibleText(heard)];
  return () => { for (const stop of stops) stop(); };
};
