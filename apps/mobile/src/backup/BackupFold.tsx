// Ports no demo screen: backups came after the partner demo (docs/backups.md, docs/backup-files-plan.md section 5).
import type { Directory, File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatAgo, formatClock } from '../i18n/format';
import { useHasPassword } from '../account/useHasPassword';
import { reportError } from '../diagnostics/report';
import { nearbyFlag, onNearbyFlag } from '../nearby/nearbyFlag';
import { checkBackupPassword, hasPasswordHere, setBackupPassword } from './backupPassword';
import { signInName } from '../auth/accounts';
import type { LanguageHandle } from '../sync/useLanguage';
import { syncStanding } from '../sync/syncStanding';
import { useSyncStatus } from '../sync/useSyncStatus';
import { Disclosure, Field, GhostBtn, MovingBar, PrimaryBtn, ProgressBar, Sheet, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import {
  backupOrgsHere, backupSigner, BACKUPS_BUILT, keepFolder, keptFolder, openPicked, pickBackupFiles, pickFolder, readRecords, restoreParts, saveBackup, startSeal, stopFolder, unsentHere, updateFolder,
  type OpenedParts
} from './backupPhone';
import {
  apartLine, backupLine, backupNow, cardGoesLine, folderPlace, setPasswordLine, backupWorking, holdsLine, missingLine, outcomeLine, restoredLines,
  type BackupOutcome, type BackupRecords, type BackupWaiting, type PreparedSeal, type SaveAsk
} from './backupModel';
import { backupOrgs } from './backupOrgsModel';

type Mode = 'save' | 'folder' | 'update' | 'restore';
type Step = 'password' | 'set' | 'pick' | 'working' | 'look' | 'done';
/** Which button started what is running now, so that one says it is working. */
type Busy = 'begin' | 'go' | 'files' | 'folder' | 'restore' | 'update' | 'switch';

/** Android's kept folder is on the card inside the phone and updates by itself; an iPhone's is on a stick, updated by hand. */
const CARD = Platform.OS === 'android';

/** The shortest password a backup takes when someone sets one here. */
const MIN_PASSWORD = 8;

/**
 * Backup on Sync and offline (docs/backups.md, the plan's section 5): a fold whose line says when
 * the last backup was saved, not a nudge. Inside, Save a backup, Restore from a backup and a kept
 * folder: on Android a copy on the phone's own memory card, which updates by itself, and on an
 * iPhone, which keeps no access to a folder once the app closes, one backup on a stick with Update
 * the backup, which asks for no password. A line under each says what it is for, since a card
 * inside the phone is lost with the phone and a backup kept apart is not. Shown only where staff turned backups on for one of this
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
  const [records, setRecords] = useState<BackupRecords>({ saved: null, folder: null });
  const [folderOn, setFolderOn] = useState(false);
  const [hasAccountPassword] = useHasPassword();
  const [mode, setMode] = useState<Mode | null>(null);
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  /** Whether what just finished went through: its title says so only then. */
  const [worked, setWorked] = useState(false);
  const [opened, setOpened] = useState<OpenedParts | null>(null);
  const [picked, setPicked] = useState<{ files?: File[]; folder?: Directory } | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  // How far the phone has stretched the password while Continue says Checking… (seconds on a slow phone).
  const [stretch, setStretch] = useState<number | null>(null);
  const stretched = (done: number, total: number) => setStretch(total > 0 ? (done / total) * 100 : null);
  // How far it is with the seal, or with opening one, once the password is known to be right.
  const [sealing, setSealing] = useState<number | null>(null);
  const going = useRef(false);
  // The seal being made, or made and not used yet: a picker closed with no folder, or a wrong one, does not make the phone start again.
  const seal = useRef<{ password: string; made: Promise<PreparedSeal> } | null>(null);
  // Which filling of the bar is the last: one left behind (a password typed anew, the sheet closed) no longer moves it.
  const filling = useRef(0);
  const [waiting, setWaiting] = useState<BackupWaiting | null>(null);
  const sync = useSyncStatus();
  // The handle may be a new object each render: read through a ref, so it does not restart the count below.
  const languageNow = useRef(language);
  languageNow.current = language;
  const moreFiles = useCallback(async () => {
    const l = languageNow.current;
    return (await l.blobs.unsent()).map((ref) => ({ hash: ref.hash, format: ref.format, orgId: l.orgId, streamId: l.languageId }));
  }, []);

  const read = useCallback(async () => {
    setOrgIds(await backupOrgsHere(actorId, (() => { const f = nearbyFlag(actorId).features; return f ? backupOrgs(f) : null; })()));
    setRecords(await readRecords(actorId));
    setFolderOn(!!(await keptFolder(actorId))?.on);
  }, [actorId]);
  useEffect(() => {
    void read().catch((e: unknown) => reportError('backup: read', e));
    return onNearbyFlag(() => { void read().catch((e: unknown) => reportError('backup: read', e)); });
  }, [read]);
  // The kept copy updates as the app goes to the background: back in it, the line says when, or that the card is out.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void read().catch((e: unknown) => reportError('backup: read', e)); });
    return () => sub.remove();
  }, [read]);
  // What a save would hold, counted again when the fold opens, after a save, and as the open
  // language's queue moves (a moment after it settles: a sync sends in many steps).
  useEffect(() => {
    if (!BACKUPS_BUILT || orgIds.length === 0) return;
    const timer = setTimeout(() => {
      void unsentHere({ orgIds, moreFiles }).then(setWaiting, (e: unknown) => { reportError('backup: count', e); setWaiting(null); });
    }, 600);
    return () => clearTimeout(timer);
  }, [orgIds, moreFiles, records, props.open, sync.pending, sync.orgPending, sync.pendingUp]);

  if (!BACKUPS_BUILT || orgIds.length === 0) return null;

  const close = () => {
    seal.current = null;
    filling.current += 1;
    setMode(null); setPassword(''); setAgain(''); setProblem(null); setProgress(null); setStretch(null); setSealing(null); setLines([]); setOpened(null); setPicked(null);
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
    moreFiles,
    progress: (done, total) => setProgress({ done, total })
  });
  /** Fills the working step's bar with how far scrypt is, a percent at a time. */
  const fillsBar = () => {
    const mine = ++filling.current;
    let shown = 0;
    setSealing(null);
    return (done: number) => {
      const percent = Math.floor(done * 100);
      if (filling.current === mine && percent > shown) { shown = percent; setSealing(percent); }
    };
  };
  const sealFor = (asked: SaveAsk): Promise<PreparedSeal> => {
    if (seal.current?.password !== asked.password) seal.current = { password: asked.password, made: startSeal(asked, fillsBar()) };
    return seal.current.made;
  };
  const finish = (outcome: BackupOutcome, done: string[]) => {
    setStep('done'); setWorked(outcome === 'ok');
    setLines(outcome === 'ok' ? done : [outcomeLine(outcome)]);
  };

  /** The password checked on the phone, then the folder, then the work. */
  const afterPassword = async () => {
    setProblem(null);
    if (mode === 'restore') {
      if (!picked) return;
      setStep('working');
      const got = await openPicked(picked, password, fillsBar());
      if ('outcome' in got) { setStep('password'); setProblem(outcomeLine(got.outcome)); return; }
      setOpened(got);
      if (got.look.savedBy === actorId) setStep('look'); else finish('someone-else', []);
      return;
    }
    if (step === 'set') {
      if (password.length < MIN_PASSWORD) { setProblem(t('backup.password.short')); return; }
      if (password !== again) { setProblem(t('backup.password.differ')); return; }
      const set = await setBackupPassword(actorId, props.session.email ?? '', password, hasAccountPassword === false, stretched);
      setStretch(null);
      if (set.kind !== 'ok') { setProblem(outcomeLine('failed')); return; }
    } else {
      const checked = await checkBackupPassword(actorId, password, stretched);
      setStretch(null);
      if (checked.kind === 'wait') { setProblem(t('backup.password.wait', { time: formatClock(checked.ms) })); return; }
      if (checked.kind !== 'ok') { setProblem(t('backup.password.wrong')); return; }
    }
    // The sheet says it is saving before the picker covers it, so the password is not asked for again, as
    // it seemed, when the picker closes. The password's scrypt, the slowest part on a cheap phone, runs
    // while the person picks, and its bar goes on from there.
    setStep('working');
    const asked = ask();
    const picking = pickFolder();
    const made = sealFor(asked);
    const dir = await picking;
    if (!dir) { setStep('password'); return; }
    const place = folderPlace(dir.uri);
    // A copy on the phone itself would be lost with it, or go with a reset: Continue opens the picker again.
    if (CARD && mode === 'folder' && place !== 'removable') { setStep('password'); setProblem(t('backup.card.notCard')); return; }
    seal.current = null;
    const saved = mode === 'folder' ? await keepFolder(asked, dir, made) : await saveBackup(asked, dir, made);
    if (saved.outcome !== 'ok') { finish(saved.outcome, []); return; }
    finish('ok', [
      // A kept folder can be turned on with nothing unsent: it fills as the person works.
      saved.changes + saved.recordings > 0 ? t('backup.saving.doneLine', { holds: holdsLine(saved) }) : t('backup.now.nothing'),
      ...(mode === 'save' ? [t('backup.saving.parts', { count: saved.parts })] : []),
      ...(mode === 'save' || !CARD ? [apartLine(place === 'phone')] : [])
    ]);
  };
  /**
   * One thing at a time: while one runs (a password checked, a system picker opening, a backup
   * written), the button tapped says so, a second tap does nothing and the sheet stays open, so
   * no tap seems to do nothing and no second backup starts beside the first.
   */
  const run = (key: Busy, fn: () => Promise<void>) => () => {
    if (going.current) return;
    going.current = true;
    setBusy(key);
    void fn().catch((e: unknown) => { reportError('backup', e); finish('failed', []); })
      .finally(() => { going.current = false; setBusy(null); });
  };

  const pick = (how: 'files' | 'folder') => run(how, async () => {
    if (how === 'folder') {
      const folder = await pickFolder();
      if (folder) { setPicked({ folder }); setStep('password'); }
    } else {
      const files = await pickBackupFiles();
      if (files.length) { setPicked({ files }); setStep('password'); }
    }
  });
  const restore = run('restore', async () => {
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
  const update = run('update', async () => {
    const dir = await pickFolder((await keptFolder(actorId))?.uri);
    if (!dir) return;
    setMode('update'); setProblem(null); setLines([]); setStep('working');
    const saved = await updateFolder(ask(), dir);
    if (saved.outcome !== 'ok') { finish(saved.outcome, []); return; }
    finish('ok', [t('backup.saving.doneLine', { holds: holdsLine(saved) }), apartLine(false)]);
  });
  const toggleFolder = run('switch', async () => {
    if (folderOn) { await stopFolder(actorId); setFolderOn(false); return; }
    await begin('folder');
  });

  const go = run('go', afterPassword);
  const working = step === 'working' && mode ? backupWorking(mode, progress, opened !== null, sealing) : null;
  const now = backupNow(waiting, syncStanding(language) === 'live');
  const summary = backupLine(records, folderOn ? (CARD ? 'card' : 'folder') : null, Date.now(), !now.save);
  const folderLabel = CARD ? t('backup.card.label') : t('backup.folderHand');
  const folderSub = CARD ? t('backup.card.sub') : t('backup.folderSubHand');
  // "Saved" and "Restored" only when it was: what went wrong is said under the name of what was asked for.
  const title = step === 'done' && !worked ? (mode === 'restore' ? t('backup.restore') : mode === 'folder' ? folderLabel : mode === 'update' ? t('backup.update') : t('backup.save'))
    : mode === 'restore' ? (step === 'done' ? t('backup.restoring.done') : step === 'pick' ? t('backup.restoring.pick') : t('backup.restore'))
    : step === 'set' ? t('backup.password.setTitle') : step === 'done' ? t('backup.saving.done') : step === 'working' ? t('backup.saving.title') : t('backup.password.title');

  return (
    <Disclosure testID="sync-backup" icon="lock" tone={summary.tone ?? undefined} title={t('backup.title')} summary={summary.line}
      help={t('backup.help')} open={props.open} onToggle={props.onToggle}>
      {/* Each part has a band above it, and what it says close under its button, so no text seems to belong to the button below it. */}
      <View style={styles.part}>
        <Text style={txt.smMuted}>{t('backup.intro')}</Text>
        {now.line ? <Text style={txt.sm} accessibilityLiveRegion="polite">{now.line}</Text> : null}
      </View>
      {/* On, it comes first, saying so, and its switch turns it off at once. */}
      {folderOn ? (
        <View style={[styles.band, styles.switch]}>
          <SwitchRow label={folderLabel} sub={CARD ? t('backup.card.onSub') : folderSub} on onToggle={toggleFolder} icon="folder" last
            // A card inside the phone is lost with it: said while there is work to save, beside how old the backup kept apart is.
            below={CARD && now.save ? <Text style={txt.smMuted}>{cardGoesLine(records.saved, Date.now())}</Text> : undefined} />
          {!CARD ? (
            <View style={styles.under}>
              <GhostBtn label={t('backup.update')} icon="folder" help={t('backup.updateHelp')} busy={busy === 'update'} onPress={update} />
            </View>
          ) : null}
        </View>
      ) : null}
      {/* Nothing unsent: no Save, which would ask for a password and a folder only to write nothing. */}
      {/* What each is for, in sight under it: only one of them helps when the phone itself is gone. */}
      {now.save ? (
        <View style={[styles.part, styles.band]}>
          <PrimaryBtn label={t('backup.save')} icon="download" help={t('backup.saveHelp')} onPress={run('begin', () => begin('save'))} />
          <Text style={txt.smMuted}>{t('backup.saveFor')}</Text>
        </View>
      ) : null}
      {/* Off, it is a button beside Save, not a switch at the bottom: turning it on picks a folder and asks for the password, as Save does. */}
      {!folderOn ? (
        <View style={[styles.part, styles.band]}>
          <GhostBtn label={folderLabel} icon="folder" help={folderSub} busy={busy === 'switch'} onPress={toggleFolder} />
          <Text style={txt.smMuted}>{folderSub}</Text>
        </View>
      ) : null}
      <View style={[styles.part, styles.band]}>
        <GhostBtn label={t('backup.restore')} icon="upload" help={t('backup.restoreHelp')} onPress={run('begin', () => begin('restore'))} />
      </View>
      {/* Nothing closes it while it works: the work would go on out of sight, and Save again would start a second backup. */}
      <Sheet visible={mode !== null} title={title} onClose={busy ? () => undefined : close} noClose={busy !== null}
        sub={step === 'password' && mode !== 'restore' ? t('backup.password.sub') : step === 'set' ? t('backup.password.setSub') : undefined}
        problem={(step === 'password' || step === 'set') && problem ? <Text style={txt.error} accessibilityRole="alert">{problem}</Text> : undefined}
        footer={step === 'password' || step === 'set' ? (
          <>
            {/* Above the button, so the keyboard never hides it: how far the check has gone. */}
            {busy === 'go' && stretch !== null ? <ProgressBar value={stretch} label={t('backup.password.checking')} /> : null}
            <PrimaryBtn label={t('backup.password.go')} help={t('backup.password.goHelp')} disabled={!password} busy={busy === 'go'}
              busyLabel={t('backup.password.checking')} onPress={go} />
          </>
        ) : step === 'look' ? (
          <PrimaryBtn label={t('backup.restoring.go')} help={t('backup.restoring.goHelp')} busy={busy === 'restore'} onPress={restore} />
        ) : step === 'done' ? (
          <PrimaryBtn label={t('common.done')} help={t('backup.doneHelp')} onPress={close} />
        ) : undefined}>
        <View style={styles.sheet}>
          {step === 'set' ? (
            <Text style={txt.sm}>{setPasswordLine(hasAccountPassword === false, signInName(props.session.email))}</Text>
          ) : null}
          {step === 'password' || step === 'set' ? (
            <>
              {/* Android's picker opens on the phone itself, with the card behind its menu, and takes no card without a folder on it. */}
              {CARD && mode !== 'restore' ? <Text style={txt.sm}>{mode === 'folder' ? t('backup.card.where') : t('backup.where')}</Text> : null}
              <Field label={t('backup.password.field')} help={t('backup.password.fieldHelp')} value={password} onChangeText={setPassword} secure autoFocus
                onSubmit={step === 'password' ? go : undefined} />
              {step === 'set' ? <Field label={t('backup.password.again')} help={t('backup.password.againHelp')} value={again} onChangeText={setAgain} secure onSubmit={go} /> : null}
            </>
          ) : null}
          {step === 'pick' ? (
            <>
              <Text style={txt.sm}>{t('backup.restoring.pickHelp')}</Text>
              <PrimaryBtn label={t('backup.restoring.pickFiles')} icon="file" help={t('backup.restoring.pickFilesHelp')} busy={busy === 'files'}
                busyLabel={t('backup.restoring.opening')} disabled={busy !== null} onPress={pick('files')} />
              <GhostBtn label={t('backup.restoring.pickFolder')} icon="folder" help={t('backup.restoring.pickFolderHelp')} busy={busy === 'folder'}
                disabled={busy !== null && busy !== 'folder'} onPress={pick('folder')} />
            </>
          ) : null}
          {working ? (
            <>
              {/* It fills as the phone stretches the password, moves while the work is gathered, and fills again as it is written. */}
              {working.percent === null ? <MovingBar /> : <ProgressBar value={working.percent} label={working.line} />}
              <Text style={txt.smMuted} accessibilityLiveRegion="polite">{working.line}</Text>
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
  part: { paddingHorizontal: space.lg, paddingVertical: space.lg, gap: space.sm },
  // The switch brings its own side and top room; these make its part as roomy as the others.
  switch: { paddingTop: space.xs, paddingBottom: space.sm },
  under: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  // A band of the page's own colour, not the hairline of rows: that one is lost on a cheap screen in the sun.
  band: { borderTopWidth: space.sm, borderColor: C.bg },
  sheet: { gap: space.md, paddingVertical: space.sm }
});
