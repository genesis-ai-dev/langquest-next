// Types for scripts/watch-model.mjs, which is plain Node so that workflows run it before `npm ci`.
export declare const FAMILIES: readonly ['error', 'sync', 'transfer', 'auth', 'expected', 'audio', 'fill', 'device', 'slow', 'snapshot', 'job', 'worker', 'feedback', 'ops', 'nightly', 'found', 'email'];
export declare const KEY: RegExp;
export declare const ISSUE_PREFIX: 'User issue: ';
export declare const FOUND_LABEL: string;
export declare const ISSUE_LABEL: 'User issue';
export declare const EMAIL: RegExp;
export declare const ADDRESSES: RegExp;
export declare const DIAGRAM: { readonly min: number; readonly max: number; readonly text: number; readonly where: number };
export declare const LESSON_MAX: number;
export declare const PLAN_TEXT: { readonly next: number; readonly steps: number; readonly probe: number };
export declare const STEPS_MAX: { readonly steps: number; readonly words: number; readonly kind: number };
export declare const STEP_STATES: readonly ['waiting', 'running', 'done', 'skipped'];
export interface ChosenSteps { kind: string | null; steps: { words: string; state: (typeof STEP_STATES)[number] }[] }
export declare function parseChosenSteps(input: Record<string, unknown>, wrong: (message: string) => Error): ChosenSteps;
export declare function maskLogLine(line: string | null | undefined): string;
export declare function isClosedState(state: { name?: string; type?: string } | null | undefined): boolean;
export declare const DISGUISE: RegExp;
/** Whether Claude takes a video change that failed again by itself, as ops.tutorial_fix_retries says: at most `most` tries (flow-code.mjs videoTries). */
export function triesAgain(fix: { state?: string; at?: string; note?: string | null; tries?: number; again?: string | null } | null | undefined, now: number, most: number): boolean;
