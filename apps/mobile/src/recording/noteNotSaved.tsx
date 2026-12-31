// A voice note that did not save: what went wrong, and Retry saving, so that
// nobody has to say it again (LAN-611).
import { t } from '../i18n';
import { SaveProblem } from './parts';
import type { useRecorder } from './useRecorder';

export function NoteNotSaved(props: { rec: Pick<ReturnType<typeof useRecorder>, 'error' | 'busy' | 'retryFailed'> }) {
  const { rec } = props;
  return <SaveProblem message={rec.error || t('common.tryAgain')} retryLabel={t('translate.retrySaving')} busy={rec.busy} onRetry={() => void rec.retryFailed()} />;
}
