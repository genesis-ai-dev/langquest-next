// A draft that could not be written to this device, for field diagnostics
// (docs/diagnostics.md). Drafts are written a moment after each change, so
// one broken key would otherwise report a fault per keystroke: a full phone
// is expected (`nospace`, as a back translation's draft notes it), and any
// other failure is reported once per draft and only counted after that.
import { noteExpected, reportError } from '../diagnostics/report';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';

/** Drafts already reported this run, by where and key; cleared when large, so it cannot grow without end. */
const reported = new Set<string>();
const MAX_REPORTED = 200;

/** A full phone (`nospace`) or anything else (`write`): the code a failed write to this device's storage (a draft, a kept list) is recorded with. */
export function writeFailureCode(e: unknown): 'nospace' | 'write' {
  return recorderFaultCode(e) === 'nospace' ? 'nospace' : 'write';
}

/** A draft's write failed: noted when the phone is full or this draft was reported already, else reported. Answers the error id when it was reported. */
export function draftWriteFailed(where: string, key: string, e: unknown): string | null {
  const code = writeFailureCode(e);
  const seen = `${where}|${key}`;
  if (code === 'nospace' || reported.has(seen)) { noteExpected(where, e, code); return null; }
  if (reported.size >= MAX_REPORTED) reported.clear();
  reported.add(seen);
  return reportError(where, e, false, code);
}
