// Ports no demo screen: backups came after the partner demo (docs/backups.md, docs/backup-files-plan.md section 5).
import type { Directory } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatClock } from '../i18n/format';
import { useHasPassword } from '../account/useHasPassword';
import { signInName } from '../auth/accounts';
import { Field, GhostBtn, PrimaryBtn, ProgressBar, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { BackupWorking, CancelWork } from './BackupWorking';
import { StickIn, StickSteps } from './StickSteps';
import { apartLine, backupWorking, BackupStopped, folderPlace, holdsLine, mayWorkAgain, outcomeLine, setPasswordLine, type BackupOutcome, type PreparedSeal, type SaveAsk } from './backupModel';
import { checkBackupPassword, setBackupPassword } from './backupPassword';
import { keepFolder, pickFolder, saveBackup, startSeal, updateFolder } from './backupPhone';
import { useBackupWork } from './useBackupWork';
import { useStick } from './useStick';

/** Android's kept folder is on the card inside the phone and updates by itself; an iPhone's is on a stick, updated by hand. */
export const CARD = Platform.OS === 'android';

/** The shortest password a backup takes when someone sets one here. */
const MIN_PASSWORD = 8;

export type SaveMode = 'save' | 'folder' | 'update';
type Step = 'password' | 'set' | 'where' | 'working' | 'done';

/**
 * Save a backup, turn on the kept folder, or bring one just picked up to date, each a step at a time: the password (checked on the phone,
 * or set where it has none), on an iPhone where to tap in its folder picker, the folder from that picker, how far it is, and what
 * happened in words. Nothing closes it while it works, but Cancel stops it; what did not go
 * through offers another try, with the password still typed.
 */
export function SaveSheet(props: {
  mode: SaveMode;
  session: { actorId: string; email?: string | null };
  orgIds: readonly string[];
  plainNames: () => boolean;
  /** Whether the phone has a password for this person: one who has none (joined by a code, or uses a pattern) sets one first. */
  passwordHere: boolean;
  /** Whether the picker opens on a card or stick by itself (`stickNow`): when it does not, the sheet says where to look for it. */
  cardIn: boolean;
  /** The kept folder, picked before the sheet opened (`update`). */
  dir?: Directory;
  onRestore: () => void;
  onClose: () => void;
}) {
  const { mode, orgIds } = props;
  const { actorId } = props.session;
  const [hasAccountPassword] = useHasPassword();
  const [step, setStep] = useState<Step>(mode === 'update' ? 'working' : props.passwordHere ? 'password' : 'set');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<BackupOutcome>('ok');
  // How far the phone has stretched the password while Continue says Checking… (seconds on a slow phone).
  const [stretch, setStretch] = useState<number | null>(null);
  const stretched = (done: number, total: number) => setStretch(total > 0 ? (done / total) * 100 : null);
  // The seal being made, or made and not used yet: a picker closed with no folder, or a wrong one, does not make the phone start again.
  const seal = useRef<{ password: string; made: Promise<PreparedSeal> } | null>(null);
  const work = useBackupWork<'go' | 'update'>();
  const { busy } = work;
  const stick = useStick(actorId, mode === 'save' ? 'saved' : 'kept', !CARD && step === 'where', props.cardIn);

  const finish = (o: BackupOutcome, done: string[] = []) => {
    // One used, or stopped half way, is not for another try.
    seal.current = null;
    work.clear();
    setStretch(null);
    setOutcome(o);
    setLines(o === 'ok' || done.length > 0 ? done : [outcomeLine(o)]);
    setStep('done');
  };
  const failed = (e: unknown) => finish(e instanceof BackupStopped ? 'cancelled' : 'failed');
  const ask = (): SaveAsk => {
    // A backup already in the folder is opened with the password too: its bar starts only once that does.
    let opening: ((done: number) => void) | null = null;
    return {
      actorId, orgIds, password, plainNames: props.plainNames(), now: Date.now(), progress: work.moved, stopped: work.stopped,
      heard: (done) => (opening ??= work.fillsBar())(done)
    };
  };
  const sealFor = (asked: SaveAsk): Promise<PreparedSeal> => {
    if (seal.current?.password !== asked.password) seal.current = { password: asked.password, made: startSeal(asked, work.fillsBar()) };
    return seal.current.made;
  };
  const title = (kind: SaveMode) => (kind === 'save' ? t('backup.save') : kind === 'update' && !CARD ? t('backup.update') : CARD ? t('backup.card.label') : t('backup.folderHand'));

  /** The password, checked on the phone or set there; false when it will not do, said on the sheet. */
  const passwordGood = async (): Promise<boolean> => {
    if (step === 'set') {
      if (password.length < MIN_PASSWORD) { setProblem(t('backup.password.short')); return false; }
      if (password !== again) { setProblem(t('backup.password.differ')); return false; }
      const set = await setBackupPassword(actorId, props.session.email ?? '', password, hasAccountPassword === false, stretched);
      setStretch(null);
      if (set.kind !== 'ok') { setProblem(outcomeLine('failed')); return false; }
      return true;
    }
    const checked = await checkBackupPassword(actorId, password, stretched);
    setStretch(null);
    if (checked.kind === 'ok') return true;
    setProblem(checked.kind === 'wait' ? t('backup.password.wait', { time: formatClock(checked.ms) }) : t('backup.password.wrong'));
    return false;
  };

  /** The folder, then the work. */
  const save = async () => {
    // The sheet says it is saving before the picker covers it, so the password is not asked for again, as
    // it seemed, when the picker closes. The password's scrypt, the slowest part on a cheap phone, runs
    // while the person picks, and its bar goes on from there.
    setStep('working');
    const asked = ask();
    const picking = pickFolder(actorId, mode === 'save' ? 'saved' : 'kept');
    const made = sealFor(asked);
    const dir = await picking;
    if (!dir) { setStep(CARD ? 'password' : 'where'); return; }
    const place = folderPlace(dir.uri);
    // A copy on the phone itself would be lost with it, or go with a reset: Continue opens the picker again.
    if (CARD && mode === 'folder' && place !== 'removable') { setStep('password'); setProblem(t('backup.card.notCard')); return; }
    const saved = mode === 'folder' ? await keepFolder(asked, dir, made) : await saveBackup(asked, dir, made);
    if (saved.outcome !== 'ok') { finish(saved.outcome); return; }
    finish('ok', [
      // A kept folder can be turned on with nothing unsent: it fills as the person works.
      saved.changes + saved.recordings > 0 ? t('backup.saving.doneLine', { holds: holdsLine(saved) }) : t('backup.outcome.nothing'),
      ...(mode === 'save' ? [t('backup.saving.parts', { count: saved.parts })] : []),
      ...(mode === 'save' || !CARD ? [apartLine(place, !CARD)] : [])
    ]);
  };
  const choose = () => work.run('go', save, failed)();

  /** The password, then the folder and the work; on an iPhone first where to tap for that folder, since its picker opens on an empty page. */
  const go = () => work.run('go', async () => {
    setProblem(null);
    if (!(await passwordGood())) return;
    if (CARD) { await save(); return; }
    // The password's scrypt runs while the person reads.
    void sealFor(ask());
    setStep('where');
  }, failed)();

  /** The kept folder: only what is new is written, with the key the phone kept. `dir` is the folder picked first; another try picks again. */
  const update = (dir?: Directory) => work.run('update', async () => {
    const folder = dir ?? await pickFolder(actorId, 'kept');
    if (!folder) return;
    if (CARD && folderPlace(folder.uri) !== 'removable') { finish('gone', [t('backup.card.notCard')]); return; }
    setStep('working');
    const saved = await updateFolder(ask(), folder);
    if (saved.outcome !== 'ok') { finish(saved.outcome); return; }
    finish('ok', [
      saved.changes + saved.recordings > 0 ? t('backup.saving.doneLine', { holds: holdsLine(saved) }) : t('backup.outcome.nothing'),
      ...(CARD ? [] : [apartLine(folderPlace(folder.uri), true)])
    ]);
  }, failed)();
  // An update starts as the sheet opens.
  const begun = useRef(false);
  useEffect(() => {
    if (mode !== 'update' || begun.current) return;
    begun.current = true;
    update(props.dir);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, with the folder picked before it opened

  const tryAgain = step === 'done' && mayWorkAgain(outcome);
  const restoreFirst = step === 'done' && outcome === 'restore-first';
  const asksPassword = step === 'password' || step === 'set';
  // "Saved" only when it was: what went wrong is said under the name of what was asked for.
  const heading = step === 'set' ? t('backup.password.setTitle') : step === 'password' ? t('backup.password.title')
    : step === 'where' ? t('backup.stick.title') : step === 'working' ? t('backup.saving.title') : outcome === 'ok' ? t('backup.saving.done') : title(mode);

  return (
    <Sheet visible title={heading} onClose={busy ? () => undefined : props.onClose} noClose={busy !== null}
      sub={step === 'password' ? t('backup.password.sub') : step === 'set' ? t('backup.password.setSub') : undefined}
      problem={asksPassword && problem ? <Text style={txt.error} accessibilityRole="alert">{problem}</Text> : undefined}
      footer={asksPassword ? (
        <>
          {/* Above the button, so the keyboard never hides it: how far the check has gone. */}
          {busy === 'go' && stretch !== null ? <ProgressBar value={stretch} label={t('backup.password.checking')} /> : null}
          <PrimaryBtn label={t('backup.password.go')} help={t('backup.password.goHelp')} disabled={!password} busy={busy === 'go'}
            busyLabel={t('backup.password.checking')} onPress={go} />
        </>
      ) : step === 'where' ? (
        <PrimaryBtn label={t('backup.stick.go')} icon="folder" help={t('backup.stick.goHelp')} busy={busy === 'go'} onPress={choose} />
      ) : step === 'working' ? (
        <CancelWork onCancel={work.cancel} cancelling={work.cancelling} />
      ) : (
        <>
          {tryAgain ? <PrimaryBtn label={t('common.tryAgain')} busy={busy === 'update'} onPress={mode === 'update' ? () => update() : () => { setProblem(null); setStep('password'); }} />
            : restoreFirst ? <PrimaryBtn label={t('backup.restore')} help={t('backup.restoreHelp')} onPress={props.onRestore} /> : null}
          {tryAgain || restoreFirst ? <GhostBtn label={t('common.done')} help={t('backup.doneHelp')} onPress={props.onClose} />
            : <PrimaryBtn label={t('common.done')} help={t('backup.doneHelp')} onPress={props.onClose} />}
        </>
      )}>
      <View style={styles.sheet}>
        {step === 'set' ? <Text style={txt.sm}>{setPasswordLine(hasAccountPassword === false, signInName(props.session.email))}</Text> : null}
        {asksPassword ? (
          <>
            {/* Android's picker takes no card without a folder on it, and keeps one put in later behind its menu. */}
            {CARD ? <Text style={txt.sm}>{props.cardIn ? t('backup.whereOpen') : mode === 'folder' ? t('backup.card.where') : t('backup.where')}</Text> : null}
            <Field label={t('backup.password.field')} help={t('backup.password.fieldHelp')} value={password} onChangeText={setPassword} secure autoFocus
              onSubmit={step === 'password' ? go : undefined} />
            {step === 'set' ? <Field label={t('backup.password.again')} help={t('backup.password.againHelp')} value={again} onChangeText={setAgain} secure onSubmit={go} /> : null}
          </>
        ) : null}
        {step === 'where' ? (
          <>
            <StickIn names={stick.names} />
            <Text style={txt.sm}>{stick.opens ? t('backup.stick.opens') : t('backup.stick.find')}</Text>
            <StickSteps name={stick.names?.length === 1 ? stick.names[0] : undefined} />
          </>
        ) : null}
        {/* It fills as the phone stretches the password, moves while the work is gathered, and fills again as it is written. */}
        {step === 'working' ? <BackupWorking working={backupWorking(mode, work.progress, false, work.sealing)} /> : null}
        {step === 'done' ? lines.map((l) => <Text key={l} style={txt.sm}>{l}</Text>) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ sheet: { gap: space.md, paddingVertical: space.sm } });
