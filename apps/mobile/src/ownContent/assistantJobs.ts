// What the assistant of Bring in our own content can work on (docs/own-content.md,
// The assistant): the content's rules, and a team's own recordings. Each job
// says what it reads, how its change goes into the rules, and our count.
import type { OrgState } from '@langquest-next/core';
import {
  outline, recordingsOutline, whatOrgHas, withChange, withRecordingsChange, type BookNames, type Built, type OtherFile, type ContentRules, type Count, type RecordingLanguage, type RecordingPlan,
  type RecordingRules, type RecordingsChange, type RulesChange, type SourceFile
} from '@langquest-next/own-content';
import { countOf } from './recordingsModel';

interface Made { built: Built; count: Count }
/** The files as they are now, and how to make content of them by other rules. */
export interface Work { files: SourceFile[]; names: BookNames; rules: ContentRules; make: (files: SourceFile[], rules: ContentRules) => Made; org: OrgState | null }

/** Where the admin is: the file in front of them, and the step of its guide. */
export interface Open { file: string; step?: number }
/** What the assistant works on: the content's rules here, a team's own recordings in useOwnRecordings.ts. */
export interface AssistantJob<W extends { rules: R }, R, C> {
  about?: 'recordings';
  outline: (work: W, open?: Open) => string;
  /** The work's rules with its change in them. */
  change: (work: W, change: C) => R;
  count: (work: W, rules: R) => Count['by'];
}
export const CONTENT_JOB: AssistantJob<Work, ContentRules, RulesChange> = {
  outline: (w, open) => outline(w.files, w.rules, w.make(w.files, w.rules), open, whatOrgHas(w.org)),
  change: (w, c) => withChange(w.rules, c, w.files, w.names),
  count: (w, rules) => w.make(w.files, rules).count.by
};

/** What the assistant works on: the names, where each goes, and the languages there are. */
export interface RecordingWork {
  rules: RecordingRules;
  plan: (rules: RecordingRules) => RecordingPlan;
  languages: readonly RecordingLanguage[];
  texts: readonly SourceFile[];
  paths: ReadonlySet<string>;
  /** The files that are no recordings. */
  others: readonly OtherFile[];
  org: OrgState | null;
}
export const RECORDINGS_JOB: AssistantJob<RecordingWork, RecordingRules, RecordingsChange> = {
  about: 'recordings',
  outline: (w, open) => recordingsOutline(w.plan(w.rules), w.rules, w.languages, w.texts, { open: open?.file, others: w.others, has: whatOrgHas(w.org) }),
  change: (w, c) => withRecordingsChange(w.rules, c, w.languages, w.paths),
  count: (w, rules) => countOf(w.plan(rules))
};
