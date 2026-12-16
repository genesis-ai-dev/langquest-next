import { CommandError } from '@langquest-next/core';
import { commandErrorText } from '../i18n/coreText';
import { diagnostics } from './diagnostics';
import { errorCode, errorName } from './errorCode';
import { t } from '../i18n';
import { readOnlyRefusal } from '../session/readOnly';

// Callers read an error's code beside the reporter.
export { errorCode } from './errorCode';

// The one place faults are reported (error-tracking skill). There is no
// third-party tracker (decisions.md 39): this logs a content-free line,
// keeps an `error` record for field diagnostics, and hands back a short id
// the user can read to support, who finds it with `npm run diag -- error`.
// Never pass user content in `where`; the error's message is neither logged
// nor recorded, only its type and stack frames, because messages can carry
// what people typed.

let counter = 0;

/** A short id a tester can read out over a call ("E-7K2Q"). */
function errorId(): string {
  counter = (counter + 1) % 1296;
  const t = (Date.now() % 1_679_616).toString(36).toUpperCase().padStart(4, '0');
  return `E-${t}${counter.toString(36).toUpperCase().padStart(2, '0')}`;
}

/** `where` as a diagnostics tag: code-written, but kept to the token alphabet so it is never dropped. */
function tagOf(where: string): string {
  return where.replace(/[^A-Za-z0-9 _.:()/#-]/g, ' ').trim().slice(0, 80) || 'unknown';
}

/**
 * Errors already reported, by the id shown. A language's open that failed is
 * reported where it failed and then thrown to the app's error boundary: one
 * fault, one record, and the boundary shows the same id (2026-12-04).
 */
const reported = new WeakMap<object, string>();

/**
 * Report a fault; returns the id shown to the user. `code` is a fixed code
 * the caller gives the cause (a recorder's `nospace`); without it, the
 * error's own code (`errorCode`) when it has one. The same error reported
 * again gives its first id and no second record.
 */
export function reportError(where: string, error: unknown, fatal = false, code?: string): string {
  const seen = error !== null && typeof error === 'object' ? reported.get(error) : undefined;
  if (seen) return seen;
  const id = errorId();
  if (error !== null && typeof error === 'object') reported.set(error, id);
  const e = error instanceof Error ? error : new Error('non-error thrown');
  // PostgREST's refusal is a plain object, not an Error: named for what it is.
  const name = errorName(error) === 'PostgrestError' ? 'PostgrestError' : e.name;
  console.error(`[error ${id}] ${where}: ${name}`, e.stack ?? '');
  const c = code ?? errorCode(error);
  diagnostics.record('error', {
    t: { name, where: tagOf(where), errorId: id, fatal: fatal ? 'yes' : 'no', ...(c ? { code: c } : {}) },
    ...(e.stack ? { stack: e.stack } : {})
  });
  return id;
}

/**
 * A failure that is expected and already shown to the user: not a fault,
 * but counted on the hourly `expected` tally by where, class and code
 * (never the message), so a pattern (every invite check refused, every
 * stream link failing) reaches support.
 */
export function noteExpected(where: string, error: unknown, code?: string): void {
  const name = errorName(error);
  console.warn(`[expected] ${where}: ${name}`);
  diagnostics.expected(tagOf(where), /^[A-Za-z0-9_.]{1,80}$/.test(name) ? name : 'unknown', code ?? errorCode(error));
}

/**
 * `noteExpected` for a read tried again until it answers, such as the Inbox
 * badge's counts, every 15 seconds while one fails. A failure that never
 * reached the server (`offline`, `unrenewed`) is counted once until a read
 * answers or the server refuses one, so one phone without a connection does
 * not fill the tally with its tries (2026-12-10: 870 of a day's counts were
 * one to three phones' retries). A failure the server gave is counted each
 * time, as a fault is.
 */
export function retriedRead(where: string): { failed: (error: unknown) => void; answered: () => void } {
  let unreached = false;
  return {
    failed(error) {
      const code = errorCode(error);
      const offline = code === 'offline' || code === 'unrenewed';
      if (offline && unreached) return;
      unreached = offline;
      noteExpected(where, error, code);
    },
    answered() { unreached = false; }
  };
}

let installed = false;

/** Hermes's own tracker of rejected promises (`HermesInternal`), as React Native turns it on in development. */
interface RejectionTracker {
  hasPromise?: () => boolean;
  enablePromiseRejectionTracker?: (options: { allRejections: boolean; onUnhandled: (id: number, rejection?: unknown) => void; onHandled: (id: number) => void }) => void;
}

/** A promise rejected and nobody caught it. */
function unhandledRejection(reason: unknown): void {
  // A browser's media element refuses a play() that a pause() overtook (leaving a
  // player mid-start, JRN-002). expo-audio's web player does not hand that promise
  // back to catch; it is expected, not a fault to report.
  const r = reason as { name?: unknown } | null | undefined;
  if (r && r.name === 'AbortError') { noteExpected('media play interrupted', reason); return; }
  reportError('unhandled promise', reason);
}

/**
 * Route uncaught JS errors and unhandled promise rejections to the same
 * reporter as the error boundaries, keeping React Native's own handler.
 */
export function installGlobalHandlers(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void };
    addEventListener?: (type: string, listener: (event: { reason?: unknown; error?: unknown }) => void) => void;
    HermesInternal?: RejectionTracker;
  };
  const previous = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((e, fatal) => {
    // A browser opening a screen's chunk (src/shell/lazyScreens.tsx) first asks for its module, and
    // Metro reports the missing module here before Expo loads the file and asks again: not a fault.
    // i18n-ignore: Metro's own message
    if (typeof document !== 'undefined' && e instanceof Error && e.message.startsWith('Requiring unknown module')) { previous?.(e, fatal); return; }
    // i18n-ignore: log labels
    reportError(fatal ? 'global (fatal)' : 'global', e, !!fatal);
    previous?.(e, fatal);
  });
  // A browser says so with an event.
  g.addEventListener?.('unhandledrejection', (event) => unhandledRejection(event.reason));
  // React Native has no such event, and turns Hermes's tracker on only in development, where it
  // shows the warning (react-native/Libraries/Core/polyfillPromise.js): a release build heard of
  // none. Development keeps React Native's own tracker and its warnings; a release build has this.
  const dev = typeof __DEV__ !== 'undefined' && __DEV__;
  const hermes = g.HermesInternal;
  if (!dev && hermes?.hasPromise?.()) {
    hermes.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_id, rejection) => unhandledRejection(rejection), onHandled: () => {} });
  }
  // A browser has no ErrorUtils: an error thrown outside React and outside a promise arrives here.
  if (typeof document !== 'undefined') g.addEventListener?.('error', (event) => { reportError('global (web)', event.error); });
}

/**
 * What to tell someone when an action failed: a command's own reason when
 * core refused it (an expected outcome), otherwise a reported fault with its
 * code and the reassurance that nothing was lost.
 */
export function failureMessage(where: string, e: unknown): string {
  if (e instanceof CommandError) return commandErrorText(e);
  // Read-only (a Global Viewer looking in): the server refusing a write is expected, not reported.
  const readOnly = readOnlyRefusal(e);
  if (readOnly) return readOnly;
  return t('common.somethingWentWrong', { code: reportError(where, e) });
}
