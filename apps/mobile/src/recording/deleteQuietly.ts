// Removing a recording's file that is not needed any more.
import { File } from 'expo-file-system';
import { noteExpected } from '../diagnostics/report';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';

/** A finished file the phone may delete: a take too short to keep, or a WAV once its AAC copy is safe. */
export function deleteQuietly(uri: string) {
  try { const f = new File(uri); if (f.exists) f.delete(); } catch (e) { noteExpected('recorder: delete', e, recorderFaultCode(e)); }
}
