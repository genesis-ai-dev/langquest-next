// Ports no demo screen: backups came after the partner demo (docs/backups.md).
import { t } from '../i18n';
import { GhostBtn, MovingBar, ProgressBar } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';

/** What a Backup sheet shows while it works: a bar that fills, or moves while the amount is not known, what it does, and that the app must stay open. */
export function BackupWorking({ working }: { working: { percent: number | null; line: string } }) {
  return (
    <>
      {working.percent === null ? <MovingBar /> : <ProgressBar value={working.percent} label={working.line} />}
      <Text style={txt.smMuted} accessibilityLiveRegion="polite">{working.line}</Text>
      <Text style={txt.smMuted}>{t('backup.saving.keep')}</Text>
    </>
  );
}

/** Its Cancel, in the footer: a spinner until the work has stopped, between two chunks. */
export function CancelWork(props: { onCancel: () => void; cancelling: boolean }) {
  return <GhostBtn label={t('common.cancel')} help={t('backup.cancelHelp')} busy={props.cancelling} onPress={props.onCancel} />;
}
