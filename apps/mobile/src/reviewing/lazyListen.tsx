// What a review's Listen and Decide add for notes (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): the key
// word and study rows, what changed, the tops of the note sheets and Feedback load when a review shows them, not with
// every first visit (src/shell/lazyScreens.tsx keeps the web app's first visit inside its budget, decision 123). Until
// a module is here nothing shows in its place; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Rows from './listenRows';
import type * as Tops from './noteTops';
import type * as Fb from './feedback';

const loadRows = () => import('./listenRows');
registerLoader(loadRows);
const loadTops = () => import('./noteTops');
registerLoader(loadTops);
const loadFeedback = () => import('./feedback');
registerLoader(loadFeedback);

function LoadedKeyWords(props: ComponentProps<typeof Rows.KeyWordRows>) { const Shown = readModule(loadRows).KeyWordRows; return <Shown {...props} />; }
function LoadedStudy(props: ComponentProps<typeof Rows.StudyRows>) { const Shown = readModule(loadRows).StudyRows; return <Shown {...props} />; }
function LoadedChange(props: ComponentProps<typeof Rows.ChangeCard>) { const Shown = readModule(loadRows).ChangeCard; return <Shown {...props} />; }
function LoadedTermTop(props: ComponentProps<typeof Tops.TermTop>) { const Shown = readModule(loadTops).TermTop; return <Shown {...props} />; }
function LoadedStudyTop(props: ComponentProps<typeof Tops.StudyTop>) { const Shown = readModule(loadTops).StudyTop; return <Shown {...props} />; }
function LoadedChangeTop(props: ComponentProps<typeof Tops.ChangeTop>) { const Shown = readModule(loadTops).ChangeTop; return <Shown {...props} />; }
function LoadedFeedback(props: ComponentProps<typeof Fb.FeedbackSection>) { const Shown = readModule(loadFeedback).FeedbackSection; return <Shown {...props} />; }
function LoadedEdit(props: ComponentProps<typeof Fb.EditNoteSheet>) { const Shown = readModule(loadFeedback).EditNoteSheet; return <Shown {...props} />; }

export type { CountOf } from './listenRows';

export function KeyWordRows(props: ComponentProps<typeof Rows.KeyWordRows>) {
  if (props.links.length === 0) return null;
  return <Suspense fallback={null}><LoadedKeyWords {...props} /></Suspense>;
}
export function StudyRows(props: ComponentProps<typeof Rows.StudyRows>) { return <Suspense fallback={null}><LoadedStudy {...props} /></Suspense>; }
export function ChangeCard(props: ComponentProps<typeof Rows.ChangeCard>) { return <Suspense fallback={null}><LoadedChange {...props} /></Suspense>; }
export function TermTop(props: ComponentProps<typeof Tops.TermTop>) { return <Suspense fallback={null}><LoadedTermTop {...props} /></Suspense>; }
export function StudyTop(props: ComponentProps<typeof Tops.StudyTop>) { return <Suspense fallback={null}><LoadedStudyTop {...props} /></Suspense>; }
export function ChangeTop(props: ComponentProps<typeof Tops.ChangeTop>) { return <Suspense fallback={null}><LoadedChangeTop {...props} /></Suspense>; }
export function FeedbackSection(props: ComponentProps<typeof Fb.FeedbackSection>) { return <Suspense fallback={null}><LoadedFeedback {...props} /></Suspense>; }
export function EditNoteSheet(props: ComponentProps<typeof Fb.EditNoteSheet>) { return <Suspense fallback={null}><LoadedEdit {...props} /></Suspense>; }
