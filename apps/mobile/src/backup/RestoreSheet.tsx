// Ports no demo screen: backups came after the partner demo (docs/backups.md, docs/backup-files-plan.md section 5).
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatAgo } from '../i18n/format';
import type { LanguageHandle } from '../sync/useLanguage';
import { Field, GhostBtn, LinkBtn, PrimaryBtn, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { BackupWorking, CancelWork } from './BackupWorking';
import { StickSteps } from './StickSteps';
import { backupWorking, BackupStopped, holdsLine, leftOutLine, mayWorkAgain, missingLine, outcomeLine, restoredLines, type BackupOutcome } from './backupModel';
import { pickBackupFiles, pickFolder } from './backupPhone';
import { lookAtPicked, openPicked, restoreBackups, type LeftOut, type OpenedParts, type PickedBackup } from './backupRestorePhone.native';
import { sendBackups } from './backupSend';
import { CARD } from './phoneCard';
import { useBackupWork } from './useBackupWork';

type Step = 'pick' | 'password' | 'opening' | 'look' | 'restoring' | 'send' | 'sending' | 'done';
type Busy = 'files' | 'folder' | 'open' | 'restore' | 'send';

/**
 * Restore from a backup, on a phone (docs/backups.md): what the person picks is looked at at once,
 * so a file or folder with no backup in it is said before any password; then the password, what
 * opened, and the restore, of every backup picked. A backup whose password is forgotten, or that
 * someone else saved, can go to the server instead, which opens it with its own key. Nothing
 * closes the sheet while it works, but Cancel stops it.
 */
export function RestoreSheet(props: { actorId: string; language: LanguageHandle; onClose: () => void }) {
  const { actorId, language } = props;
  const [step, setStep] = useState<Step>('pick');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedBackup[]>([]);
  /** What of it did not read as a backup, and what did not open though the password was right. */
  const [unread, setUnread] = useState<LeftOut | null>(null);
  const [broken, setBroken] = useState<LeftOut | null>(null);
  const [mine, setMine] = useState<OpenedParts[]>([]);
  /** Those of someone else, and those this password did not open: the server can take both. */
  const [others, setOthers] = useState<{ theirs: PickedBackup[]; shut: PickedBackup[] }>({ theirs: [], shut: [] });
  const [lines, setLines] = useState<string[]>([]);
  const [ended, setEnded] = useState<{ outcome: BackupOutcome; from: 'look' | 'password' | 'send' }>({ outcome: 'ok', from: 'look' });
  const [sent, setSent] = useState(false);
  const work = useBackupWork<Busy>();
  const { busy } = work;

  const finish = (outcome: BackupOutcome, from: 'look' | 'password' | 'send', done: string[] = []) => {
    work.clear();
    setProblem(null);
    setEnded({ outcome, from });
    setLines(outcome === 'ok' ? [...new Set(done)] : [outcomeLine(outcome)]);
    setStep('done');
  };
  const failed = (from: 'look' | 'password' | 'send') => (e: unknown) => finish(e instanceof BackupStopped ? 'cancelled' : 'failed', from);

  const pick = (how: 'files' | 'folder') => work.run(how, async () => {
    setProblem(null);
    const folder = how === 'folder' ? await pickFolder(actorId, 'saved') : null;
    const files = how === 'files' ? await pickBackupFiles(actorId) : [];
    if (!folder && !files.length) return;
    const got = await lookAtPicked(folder ? { folder } : { files }).catch(() => ({ outcome: 'gone' as const }));
    if ('outcome' in got) { setProblem(outcomeLine(got.outcome)); return; }
    setPicked(got.backups);
    setUnread(got.left);
    setStep('password');
  }, () => setProblem(outcomeLine('failed')));

  const open = work.run('open', async () => {
    setProblem(null);
    setStep('opening');
    const got = await openPicked(picked, password, work.fillsBar());
    work.clear();
    if (!got.backups.length) {
      if (got.why !== 'wrong-password') { finish(got.why ?? 'not-a-backup', 'password'); return; }
      setStep('password');
      setProblem(outcomeLine('wrong-password'));
      return;
    }
    const own = got.backups.filter((b) => b.look.savedBy === actorId);
    const ids = new Set(got.backups.filter((b) => b.look.savedBy !== actorId).map((b) => b.id));
    setMine(own);
    setOthers({ theirs: picked.filter((b) => ids.has(b.id)), shut: got.shut });
    setBroken(got.shut.length && got.why && got.why !== 'wrong-password' ? { count: got.shut.length, why: got.why } : null);
    if (own.length) setStep('look'); else finish('someone-else', 'password');
  }, failed('password'));

  const restore = work.run('restore', async () => {
    setStep('restoring');
    const done = await restoreBackups(mine, {
      actorId, progress: work.moved, stopped: work.stopped,
      refold: async (orgId, streamId) => {
        if (orgId === language.orgId && streamId === language.languageId) await language.restored();
      }
    });
    if (done.outcome !== 'ok') { finish(done.outcome, 'look'); return; }
    finish('ok', 'look', [...restoredLines(done.report, done.notHere), ...mine.flatMap((b) => missingLine(b.look) ?? [])]);
  }, failed('look'));

  const unopened = [...others.theirs, ...others.shut];
  const send = work.run('send', async () => {
    setProblem(null);
    setSent(false);
    setStep('sending');
    // Those restored here need no sending; before any opened, it is all of them.
    const done = await sendBackups(unopened.length ? unopened : picked, { progress: work.moved, sent: () => { work.clear(); setSent(true); }, stopped: work.stopped });
    if ('stopped' in done) finish('cancelled', 'send');
    else if ('problem' in done) { work.clear(); setProblem(done.problem); setStep('send'); }
    else finish('ok', 'send', done.sent);
  }, failed('send'));

  const working = step === 'opening' || step === 'restoring' || step === 'sending';
  const shown = step === 'sending' && sent ? { percent: null, line: t('backup.send.opening') }
    : backupWorking(step === 'sending' ? 'send' : 'restore', work.progress, step === 'restoring', work.sealing);
  const { outcome, from } = ended;
  const title = step === 'pick' ? t('backup.restoring.pick') : step === 'send' || step === 'sending' ? t('backup.send.title')
    : step === 'done' && outcome === 'ok' ? (from === 'send' ? t('backup.send.done') : t('backup.restoring.done')) : t('backup.restore');
  // Someone else's, or one no password here opens: the server can still take it in.
  const canSend = step === 'done' && (outcome === 'someone-else' || (outcome === 'ok' && from === 'look' && unopened.length > 0));
  const again = step === 'done' && mayWorkAgain(outcome);

  return (
    <Sheet visible title={title} onClose={busy ? () => undefined : props.onClose} noClose={busy !== null}
      problem={problem ? <Text style={txt.error} accessibilityRole="alert">{problem}</Text> : undefined}
      footer={step === 'password' ? (
        <>
          <PrimaryBtn label={t('backup.password.go')} help={t('backup.password.goHelp')} disabled={!password} onPress={open} />
          <LinkBtn label={t('backup.restoring.noPassword')} help={t('backup.send.what')} onPress={() => { setProblem(null); setStep('send'); }} />
        </>
      ) : step === 'look' ? (
        <PrimaryBtn label={t('backup.restoring.go')} help={t('backup.restoring.goHelp')} onPress={restore} />
      ) : step === 'send' ? (
        <PrimaryBtn label={problem ? t('common.tryAgain') : t('backup.send.go')} icon="upload" help={t('backup.send.what')} onPress={send} />
      ) : working ? (
        <CancelWork onCancel={work.cancel} cancelling={work.cancelling} />
      ) : step === 'done' ? (
        <>
          {again ? <PrimaryBtn label={t('common.tryAgain')} help={t('help.details.tryAgain')} onPress={() => setStep(from)} />
            : canSend && outcome !== 'ok' ? <PrimaryBtn label={t('backup.send.title')} icon="upload" help={t('backup.send.what')} onPress={() => setStep('send')} /> : null}
          {canSend && outcome === 'ok' ? <GhostBtn label={t('backup.send.title')} icon="upload" help={t('backup.send.what')} onPress={() => setStep('send')} /> : null}
          {again || (canSend && outcome !== 'ok') ? <GhostBtn label={t('common.done')} help={t('backup.doneHelp')} onPress={props.onClose} />
            : <PrimaryBtn label={t('common.done')} help={t('backup.doneHelp')} onPress={props.onClose} />}
        </>
      ) : undefined}>
      <View style={styles.sheet}>
        {step === 'pick' ? (
          <>
            <Text style={txt.sm}>{t('backup.restoring.pickHelp')}</Text>
            <PrimaryBtn label={t('backup.restoring.pickFiles')} icon="file" help={t('backup.restoring.pickFilesHelp')} busy={busy === 'files'}
              busyLabel={t('backup.restoring.opening')} disabled={busy !== null} onPress={pick('files')} />
            <GhostBtn label={t('backup.restoring.pickFolder')} icon="folder" help={t('backup.restoring.pickFolderHelp')} busy={busy === 'folder'}
              disabled={busy !== null && busy !== 'folder'} onPress={pick('folder')} />
            {CARD ? null : (
              <>
                <Text style={txt.sm}>{t('backup.stick.look')}</Text>
                <StickSteps restore />
              </>
            )}
          </>
        ) : null}
        {step === 'password' ? (
          <>
            {picked.length > 1 || unread ? <Text style={txt.sm}>{t('backup.restoring.found', { count: picked.length })}</Text> : null}
            {unread ? <Text style={txt.sm}>{leftOutLine(unread)}</Text> : null}
            <Text style={txt.sm}>{t('backup.restoring.which')}</Text>
            <Field label={t('backup.password.field')} help={t('backup.password.fieldHelp')} value={password} onChangeText={setPassword} secure autoFocus onSubmit={open} />
          </>
        ) : null}
        {step === 'send' ? <Text style={txt.sm}>{t('backup.send.what')}</Text> : null}
        {working ? <BackupWorking working={shown} /> : null}
        {step === 'look' ? (
          <>
            {mine.map((b) => (
              <View key={b.id} style={styles.one}>
                <Text style={txt.body}>{t('backup.restoring.looks', { holds: holdsLine(b.look), ago: formatAgo(b.look.savedAt) })}</Text>
                {missingLine(b.look) ? <Text style={txt.smMuted}>{missingLine(b.look)}</Text> : null}
              </View>
            ))}
            {others.theirs.length ? <Text style={txt.smMuted}>{t('backup.restoring.theirs', { count: others.theirs.length })}</Text> : null}
            {broken ? <Text style={txt.sm}>{leftOutLine(broken)}</Text>
              : others.shut.length ? <Text style={txt.smMuted}>{t('backup.restoring.shut', { count: others.shut.length })}</Text> : null}
          </>
        ) : null}
        {step === 'done' ? lines.map((l) => <Text key={l} style={txt.sm}>{l}</Text>) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space.md, paddingVertical: space.sm },
  one: { gap: space.xs }
});
