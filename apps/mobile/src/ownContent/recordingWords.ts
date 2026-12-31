import type { RecordingOut } from '@langquest-next/own-content';
import { t } from '../i18n';

/** Why a file of the upload does not come in, in words. */
export function outReason(why: RecordingOut): string {
  switch (why) {
    case 'no_language': return t('ownContent.recordings.why.no_language');
    case 'may_not': return t('ownContent.recordings.why.may_not');
    case 'no_passage': return t('ownContent.recordings.why.no_passage');
    case 'not_in_language': return t('ownContent.recordings.why.not_in_language');
    case 'many_passages': return t('ownContent.recordings.why.many_passages');
    case 'has_recording': return t('ownContent.recordings.why.has_recording');
    case 'broken': return t('ownContent.recordings.why.broken');
    case 'not_sound': return t('ownContent.recordings.why.not_sound');
    case 'left_out': return t('ownContent.recordings.why.left_out');
  }
}
