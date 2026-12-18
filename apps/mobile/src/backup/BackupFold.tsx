// Ports no demo screen: backups came after the partner demo (docs/backups.md, docs/backup-files-plan.md section 5).
import type { Directory, File } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatAgo, formatBytes, formatClock } from '../i18n/format';
import { useHasPassword } from '../account/useHasPassword';
import { reportError } from '../diagnostics/report';
import { nearbyFlag, onNearbyFlag } from '../nearby/nearbyFlag';
import { checkBackupPassword, hasPasswordHere, setBackupPassword } from './backupPassword';
import type { LanguageHandle } from '../sync/useLanguage';
import { Disclosure, Field, GhostBtn, PrimaryBtn, ProgressBar, Sheet, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import {
  backupOrgsHere, backupSigner, BACKUPS_BUILT, keepFolder, keptFolder, openPicked, pickBackupFiles, pickFolder, readRecord, restoreParts, saveBackup, stopFolder, updateFolder,
  type OpenedParts
} from './backupPhone';
import {
  backupLine, backupOrgs, holdsLine, missingLine, outcomeLine, restoredLines, type BackupOutcome, type BackupRecord, type SaveAsk
} from './backupModel';

type Mode = 'save' | 'folder' | 'update' | 'restore';
type Step = 'password' | 'set' | 'pick' | 'working' | 'look' | 'done';

/** The shortest password a backup takes when someone sets one here. */
const MIN_PASSWORD = 8;

/**
 * Backup on Sync and offline (docs/backups.md, the plan's section 5): a fold whose line says when
 * the last backup was saved, not a nudge. Inside, Save a backup, Restore from a backup and Keep a
 * backup in a folder: Android updates it by itself, and an iPhone, which keeps no access to a
 * folder once the app closes, has Update the backup, which asks for no password. Shown only where staff turned backups on for one of this
 * person's organizations and this build carries the server's key; offline too, since the phone
 * keeps that answer. Each step is one sheet: the password (checked on the phone, or set where it
 * has none), the folder or files from the system picker, progress, and what happened in words.
 */
export function BackupFold(props: {
  session: { actorId: string; email?: string | null };
  language: LanguageHandle;
  /** Whether a file's name must say nothing of the app (a phone that wears a cover). */
  plainNames: () => boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const { language } = props;
  const actorId = props.session.actorId;
  const [orgIds, setOrgIds] = useState<string[]>([]);
  const [record, setRecord] = useState<BackupRecord | null>(null);
  const [folderOn, setFolderOn] = useState(false);
  const [hasAccountPassword] = useHasPassword();
  const [mode, setMode] = useState<Mode | null>(null);
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [opened, setOpened] = useState<OpenedParts | null>(null);
  const [picked, setPicked] = useState<{ files?: File[]; folder?: Directory } | null>(null);

  const read = useCallback(async () => {
    setOrgIds(await backupOrgsHere(actorId, (() => { const f = nearbyFlag(actorId).features; return f ? backupOrgs(f) : null; })()));
    setRecord(await readRecord(actorId));
    setFolderOn(!!(await keptFolder(actorId))?.on);
  }, [actorId]);
  useEffect(() => {
    void read().catch((e: unknown) => reportError('backup: read', e));
    return onNearbyFlag(() => { void read().catch((e: unknown) => reportError('backup: read', e)); });
  }, [read]);

  if (!BACKUPS_BUILT || orgIds.length === 0) return null;

  const close = () => {
    setMode(null); setPassword(''); setAgain(''); setProblem(null); setProgress(null); setLines([]); setOpened(null); setPicked(null);
    void read().catch((e: unknown) => reportError('backup: read', e));
  };
  const begin = async (m: Mode) => {
    setMode(m); setProblem(null); setLines([]);
    if (m === 'restore') { setStep('pick'); return; }
    // Someone with no password here (joined by a code, or uses a pattern) sets one first.
    setStep((await hasPasswordHere(actorId)) ? 'password' : 'set');
  };
  const ask = (): SaveAsk => ({
    actorId, orgIds, password, plainNames: props.plainNames(), now: Date.now(),
    signFirst: async () => {
      const nearby = language.nearby();
      const signer = nearby ? await backupSigner(language.orgId, actorId) : null;
      if (nearby && signer) await nearby.client.signUnsigned(signer);
    },
    moreFiles: async () => (await language.blobs.unsent()).map((ref) => ({ hash: ref.hash, format: ref.format, orgId: language.orgId, streamId: language.languageId })),
    progress: (done, total) => setProgress({ done, total })
  });
  const finish = (outcome: BackupOutcome, done: string[]) => {
    setStep('done');
    setLines(outcome === 'ok' ? done : [outcomeLine(outcome)]);
  };

  /** The password checked on the phone, then the folder, then the work. */
  const afterPassword = async () => {
    setProblem(null);
    if (mode === 'restore') {
      if (!picked) return;
      setStep('working');
      const got = await openPicked(picked, password);
      if ('outcome' in got) { setStep('password'); setProblem(outcomeLine(got.outcome)); return; }
      setOpened(got);
      setStep(got.look.savedBy === actorId ? 'look' : 'done');
      if (got.look.savedBy !== actorId) setLines([outcomeLine('someone-else')]);
      return;
    }
    if (step === 'set') {
      if (password.length < MIN_PASSWORD) { setProblem(t('backup.password.short')); return; }
      if (password !== again) { setProblem(t('backup.password.differ')); return; }
      const set = await setBackupPassword(actorId, props.session.email ?? '', password, hasAccountPassword === false);
      if (set.kind !== 'ok') { setProblem(outcomeLine('failed')); return; }
    } else {
      const checked = await checkBackupPassword(actorId, password);
      if (checked.kind === 'wait') { setProblem(t('backup.password.wait', { time: formatClock(checked.ms) })); return; }
      if (checked.kind !== 'ok') { setProblem(t('backup.password.wrong')); return; }
    }
    const dir = await pickFolder();
    if (!dir) return;
    setStep('working');
    const saved = mode === 'folder' ? await keepFolder(ask(), dir) : await saveBackup(ask(), dir);
    if (saved.outcome !== 'ok') { finish(saved.outcome, []); return; }
    finish('ok', [
      t('backup.saving.doneLine', { holds: holdsLine(saved) }),
      ...(mode === 'save' ? [t('backup.saving.parts', { count: saved.parts })] : [])
    ]);
  };
  const run = (fn: () => Promise<void>) => () => {
    void fn().catch((e: unknown) => { reportError('backup', e); finish('failed', []); });
  };

  const pick = (how: 'files' | 'folder') => run(async () => {
    if (how === 'folder') {
      const folder = await pickFolder();
      if (folder) { setPicked({ folder }); setStep('password'); }
    } else {
      const files = await pickBackupFiles();
      if (files.length) { setPicked({ files }); setStep('password'); }
    }
  });
  const restore = run(async () => {
    if (!opened) return;
    setStep('working');
    const done = await restoreParts(opened, actorId, async (orgId, streamId) => {
      const nearby = language.nearby();
      if (nearby && orgId === language.orgId && streamId === language.languageId) await nearby.client.load();
    }, (d, total) => setProgress({ done: d, total }));
    if (done.outcome !== 'ok') { finish(done.outcome, []); return; }
    const missing = missingLine(opened.look);
    finish('ok', [
      ...restoredLines(done.report, done.notHere),
      ...(missing ? [missing] : [])
    ]);
  });
  /** An iPhone's kept folder: the picker starts at it, and only what is new is written, with the key the phone kept. */
  const update = run(async () => {
    const dir = await pickFolder((await keptFolder(actorId))?.uri);
    if (!dir) return;
    setMode('update'); setProblem(null); setLines([]); setStep('working');
    const saved = await updateFolder(ask(), dir);
    if (saved.outcome !== 'ok') { finish(saved.outcome, []); return; }
    finish('ok', [t('backup.saving.doneLine', { holds: holdsLine(saved) })]);
  });
  const toggleFolder = run(async () => {
    if (folderOn) { await stopFolder(actorId); setFolderOn(false); return; }
    await begin('folder');
  });

  const summary = backupLine(record, folderOn, Date.now());
  const title = mode === 'restore' ? (step === 'done' ? t('backup.restoring.done') : step === 'pick' ? t('backup.restoring.pick') : t('backup.restore'))
    : step === 'set' ? t('backup.password.setTitle') : step === 'done' ? t('backup.saving.done') : step === 'working' ? t('backup.saving.title') : t('backup.password.title');

  return (
    <Disclosure testID="sync-backup" icon="lock" tone={summary.tone ?? undefined} title={t('backup.title')} summary={summary.line}
      help={t('backup.help')} open={props.open} onToggle={props.onToggle}>
      <View style={styles.body}>
        <Text style={txt.smMuted}>{t('backup.intro')}</Text>
        <PrimaryBtn label={t('backup.save')} icon="download" help={t('backup.saveHelp')} onPress={run(() => begin('save'))} />
        <GhostBtn label={t('backup.restore')} icon="upload" help={t('backup.restoreHelp')} onPress={run(() => begin('restore'))} />
        {Platform.OS === 'ios' && folderOn ? (
          <GhostBtn label={t('backup.update')} icon="folder" help={t('backup.updateHelp')} onPress={update} />
        ) : null}
        <SwitchRow label={t('backup.folder')} sub={Platform.OS === 'android' ? t('backup.folderSub') : t('backup.folderSubHand')} on={folderOn} onToggle={toggleFolder}
          icon="folder" last />
      </View>
      <Sheet visible={mode !== null} title={title} onClose={close}
        sub={step === 'password' && mode !== 'restore' ? t('backup.password.sub') : step === 'set' ? t('backup.password.setSub') : undefined}
        footer={step === 'password' || step === 'set' ? (
          <>
            {/* Beside the button, not under the fields: with the keyboard up, the fields scroll and the button stays in sight. */}
            {problem ? <Text style={txt.error} accessibilityRole="alert">{problem}</Text> : null}
            <PrimaryBtn label={t('backup.password.go')} help={t('backup.password.goHelp')} disabled={!password} onPress={run(afterPassword)} />
          </>
        ) : step === 'look' ? (
          <PrimaryBtn label={t('backup.restoring.go')} help={t('backup.restoring.goHelp')} onPress={restore} />
        ) : step === 'done' ? (
          <PrimaryBtn label={t('common.done')} help={t('backup.doneHelp')} onPress={close} />
        ) : undefined}>
        <View style={styles.sheet}>
          {step === 'set' ? (
            <Text style={txt.sm}>{hasAccountPassword === false ? t('backup.password.setForAccount') : t('backup.password.setOwn')}</Text>
          ) : null}
          {step === 'password' || step === 'set' ? (
            <>
              <Field label={t('backup.password.field')} help={t('backup.password.fieldHelp')} value={password} onChangeText={setPassword} secure autoFocus
                onSubmit={step === 'password' ? run(afterPassword) : undefined} />
              {step === 'set' ? <Field label={t('backup.password.again')} help={t('backup.password.againHelp')} value={again} onChangeText={setAgain} secure onSubmit={run(afterPassword)} /> : null}
            </>
          ) : null}
          {step === 'pick' ? (
            <>
              <Text style={txt.sm}>{t('backup.restoring.pickHelp')}</Text>
              <PrimaryBtn label={t('backup.restoring.pickFiles')} icon="file" help={t('backup.restoring.pickFilesHelp')} onPress={pick('files')} />
              <GhostBtn label={t('backup.restoring.pickFolder')} icon="folder" help={t('backup.restoring.pickFolderHelp')} onPress={pick('folder')} />
            </>
          ) : null}
          {step === 'working' ? (
            <>
              <ProgressBar value={progress && progress.total > 0 ? progress.done / progress.total : 0} />
              {progress ? <Text style={txt.smMuted}>{t('backup.saving.progress', { done: formatBytes(progress.done), total: formatBytes(progress.total) })}</Text> : null}
              {mode === 'restore' ? <Text style={txt.smMuted}>{t('backup.restoring.progress')}</Text> : null}
              <Text style={txt.smMuted}>{t('backup.saving.keep')}</Text>
            </>
          ) : null}
          {step === 'look' && opened ? (
            <>
              <Text style={txt.body}>{t('backup.restoring.looks', { holds: holdsLine(opened.look), ago: formatAgo(opened.look.savedAt) })}</Text>
              {missingLine(opened.look) ? <Text style={txt.smMuted}>{missingLine(opened.look)}</Text> : null}
            </>
          ) : null}
          {step === 'done' ? lines.map((l) => <Text key={l} style={txt.sm}>{l}</Text>) : null}
        </View>
      </Sheet>
    </Disclosure>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.md },
  sheet: { gap: space.md, paddingVertical: space.sm }
});
