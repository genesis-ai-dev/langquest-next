// A word's sheet, a check's key words and a key mark's sheets load the first
// time one opens, not with the recorder, the review or the passage
// (src/shell/lazyScreens.tsx keeps the web app's first visit inside its
// budget, decision 123). Until the module is here nothing shows; a phone has
// it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Sheets from './KeyWordSheets';
import type * as MarkSheets from './KeyMarkSheets';

const loadSheets = () => import('./KeyWordSheets');
registerLoader(loadSheets);
/** A key mark's sheets, apart: the passage opens them, and a check's key words never do. */
const loadMarkSheets = () => import('./KeyMarkSheets');
registerLoader(loadMarkSheets);

function LoadedWord(props: ComponentProps<typeof Sheets.KeyWordSheet>) {
  const Sheet = readModule(loadSheets).KeyWordSheet;
  return <Sheet {...props} />;
}

function LoadedTerm(props: ComponentProps<typeof Sheets.KeyTermSheet>) {
  const Sheet = readModule(loadSheets).KeyTermSheet;
  return <Sheet {...props} />;
}

function LoadedReview(props: ComponentProps<typeof Sheets.ReviewKeyWordsSheet>) {
  const Sheet = readModule(loadSheets).ReviewKeyWordsSheet;
  return <Sheet {...props} />;
}

function LoadedMark(props: ComponentProps<typeof MarkSheets.KeyMarkSheet>) {
  const Sheet = readModule(loadMarkSheets).KeyMarkSheet;
  return <Sheet {...props} />;
}

export function KeyWordSheet(props: ComponentProps<typeof Sheets.KeyWordSheet>) {
  return <Suspense fallback={null}><LoadedWord {...props} /></Suspense>;
}

export function KeyTermSheet(props: ComponentProps<typeof Sheets.KeyTermSheet>) {
  return <Suspense fallback={null}><LoadedTerm {...props} /></Suspense>;
}

export function ReviewKeyWordsSheet(props: ComponentProps<typeof Sheets.ReviewKeyWordsSheet>) {
  return <Suspense fallback={null}><LoadedReview {...props} /></Suspense>;
}

export function KeyMarkSheet(props: ComponentProps<typeof MarkSheets.KeyMarkSheet>) {
  return <Suspense fallback={null}><LoadedMark {...props} /></Suspense>;
}

function LoadedAddRows(props: ComponentProps<typeof Sheets.AddWordRows>) {
  const Part = readModule(loadSheets).AddWordRows;
  return <Part {...props} />;
}

/** Add a key word's rows in Key Words (AddWordRows.tsx). */
export function AddWordRows(props: ComponentProps<typeof Sheets.AddWordRows>) {
  return <Suspense fallback={null}><LoadedAddRows {...props} /></Suspense>;
}
