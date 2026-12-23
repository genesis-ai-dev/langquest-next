// Ports no demo screen: backups came after the partner demo (docs/backups.md, docs/backup-files-plan.md 6.2).
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { reportError } from '../diagnostics/report';
import { nearbyFlag, onNearbyFlag } from '../nearby/nearbyFlag';
import { Disclosure, GhostBtn, MovingBar, PrimaryBtn, ProgressBar } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { backupOrgs } from './backupOrgsModel';
import { uploadLine, uploadsSummary, waitLine } from './backupUploadModel';
import { canChooseFolder, chooseBackupFiles, chooseBackupFolder } from './backupFiles.web';
import { useBackupUploads } from './useBackupUploads';
// The words this fold shows (the web loads them only here, backupWords.web.ts).
import './backupWords';

/**
 * Upload a backup, on the web app's Sync and offline (docs/backups.md, "Through the web app"):
 * a browser saves and restores no backup, since it forgets everything on sign-out (decision 11),
 * but a teammate's backup can come in here when their phone is lost or taken. Shown to a member
 * of an organization where staff turned backups on. The list says what the server delivered,
 * what it already had, what it refused and what waits for its author.
 */
export function BackupFold(props: { session: { actorId: string }; open: boolean; onToggle: () => void }) {
  const actorId = props.session.actorId;
  const [orgs, setOrgs] = useState<string[]>(() => backupOrgs(nearbyFlag(actorId).features));
  useEffect(() => onNearbyFlag(() => setOrgs(backupOrgs(nearbyFlag(actorId).features))), [actorId]);
  const on = orgs.length > 0;
  const { uploads, progress, problem, waitingSince, upload, uploadFolder } = useBackupUploads(on);
  if (!on) return null;

  const now = Date.now();
  const summary = uploads ? uploadsSummary(uploads, now) : { line: '', tone: null };
  const moving = progress && t('backup.upload.uploading', { name: progress.name, done: formatBytes(progress.done), total: formatBytes(progress.total) });
  const pick = () => {
    void chooseBackupFiles().then(upload).catch((e: unknown) => reportError('backup uploads: pick', e));
  };
  const pickFolder = () => {
    void chooseBackupFolder().then(uploadFolder).catch((e: unknown) => reportError('backup uploads: pick folder', e));
  };

  return (
    <Disclosure testID="sync-backup-upload" icon="upload" tone={summary.tone ?? undefined} title={t('backup.upload.title')} summary={summary.line}
      help={t('backup.upload.help')} open={props.open} onToggle={props.onToggle}>
      <View style={styles.body}>
        <Text style={txt.smMuted}>{t('backup.upload.help')}</Text>
        <PrimaryBtn label={t('backup.upload.pick')} icon="upload" help={t('backup.upload.pickHelp')} busy={!!progress} disabled={!!progress} onPress={pick} />
        {canChooseFolder() ? (
          <GhostBtn label={t('backup.upload.pickFolder')} icon="folder" help={t('backup.upload.pickFolderHelp')} disabled={!!progress} onPress={pickFolder} />
        ) : null}
        {progress ? (
          <>
            <ProgressBar value={progress.total > 0 ? (progress.done / progress.total) * 100 : 0} label={moving!} />
            <Text style={txt.smMuted}>{moving}</Text>
          </>
        ) : waitingSince !== null ? (
          <>
            <MovingBar />
            <Text style={txt.sm}>{waitLine(now - waitingSince)}</Text>
          </>
        ) : null}
        {problem ? <Text style={txt.error}>{problem}</Text> : null}
        {(uploads ?? []).map((u) => {
          const row = uploadLine(u, now);
          return (
            <View key={u.id} style={styles.row}>
              <Text style={txt.sm}>{row.title}</Text>
              <Text accessibilityLiveRegion="polite" style={row.tone === 'red' ? txt.error : txt.smMuted}>{row.line}</Text>
            </View>
          );
        })}
      </View>
    </Disclosure>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.md },
  row: { gap: space.xs }
});
