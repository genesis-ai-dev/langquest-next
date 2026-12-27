// Ports no demo screen: backups came after the partner demo (docs/backups.md, docs/backup-files-plan.md section 5).
import type { Directory } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { reportError } from '../diagnostics/report';
import { nearbyFlag, onNearbyFlag } from '../nearby/nearbyFlag';
import type { LanguageHandle } from '../sync/useLanguage';
import { syncStanding } from '../sync/syncStanding';
import { useSyncStatus } from '../sync/useSyncStatus';
import { Disclosure, GhostBtn, PrimaryBtn, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { backupLine, backupNow, cardGoesLine, folderPlace, inBackupLine, outcomeLine, troubleHelp, type BackupRecords, type BackupWaiting } from './backupModel';
import { backupOrgs } from './backupOrgsModel';
import { hasPasswordHere } from './backupPassword';
import { backupOrgsHere, BACKUPS_BUILT, keptFolder, keptHere, lookAtKept, onKeptUpdated, pickFolder, readRecords, stickNow, stopFolder, stoppedSeen, unsentHere, updateFolder } from './backupPhone';
import { CARD } from './phoneCard';
import { RestoreSheet } from './RestoreSheet';
import { SaveSheet, type SaveMode } from './SaveSheet';

type OpenSheet = { kind: 'restore' } | { kind: SaveMode; passwordHere: boolean; cardIn?: boolean; dir?: Directory };

/**
 * Backup on Sync and offline (docs/backups.md, the plan's section 5): a fold whose line says whether
 * the unsent work is in a backup, or when the last was saved, not a nudge. Inside, Save a backup, Restore from a backup and a kept
 * folder: on Android a copy on the phone's own memory card, which updates by itself, and on an
 * iPhone, which keeps no access to a folder once the app closes, one backup on a stick with Update
 * the backup, which asks for no password. A line under each says what it is for, since a card
 * inside the phone is lost with the phone and a backup kept apart is not. Shown only where staff turned backups on for one of this
 * person's organizations and this build carries the server's key; offline too, since the phone
 * keeps that answer. What a button starts is a sheet of its own (SaveSheet.tsx, RestoreSheet.tsx).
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
  /** Whether the kept folder is on a stick, and whether Update was tapped with that stick out. */
  const [onStick, setOnStick] = useState(false);
  const [stickOut, setStickOut] = useState(false);
  /** The kept copy stopped by itself: said until this screen closes, and on Me until it is read here. */
  const [stopped, setStopped] = useState(false);
  const [waiting, setWaiting] = useState<BackupWaiting | null>(null);
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [busy, setBusy] = useState<'save' | 'folder' | 'update' | null>(null);
  const going = useRef(false);
  const sync = useSyncStatus();

  const read = useCallback(async () => {
    const { features } = nearbyFlag(actorId);
    setOrgIds(await backupOrgsHere(actorId, features ? backupOrgs(features) : null));
    setRecords(await readRecords(actorId));
    const kept = await keptFolder(actorId);
    setFolderOn(!!kept?.on);
    setOnStick(!!kept && folderPlace(kept.uri) === 'removable');
    if (kept?.lost) setStopped(true);
  }, [actorId]);
  const reread = useCallback(() => { void read().catch((e: unknown) => reportError('backup: read', e)); }, [read]);
  const look = useCallback(async () => {
    await read();
    if (await lookAtKept(actorId)) await read();
  }, [actorId, read]);
  const lookAgain = useCallback(() => { void look().catch((e: unknown) => reportError('backup: read', e)); }, [look]);
  useEffect(() => { lookAgain(); return onNearbyFlag(reread); }, [lookAgain, reread]);
  // The kept copy updates by itself soon after work is saved, and as the app goes to the background: the line says when, or that the card is out.
  useEffect(() => onKeptUpdated(reread), [reread]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') lookAgain(); });
    return () => sub.remove();
  }, [lookAgain]);
  useEffect(() => {
    if (props.open && stopped) void stoppedSeen(actorId).catch((e: unknown) => reportError('backup: stopped', e));
  }, [actorId, props.open, stopped]);
  // What a save would hold, counted again when the fold opens, after a save, and as the open
  // language's queue moves (a moment after it settles: a sync sends in many steps).
  useEffect(() => {
    if (!BACKUPS_BUILT || orgIds.length === 0) return;
    const timer = setTimeout(() => {
      void unsentHere({ actorId, orgIds }).then(setWaiting, (e: unknown) => { reportError('backup: count', e); setWaiting(null); });
    }, 600);
    return () => clearTimeout(timer);
  }, [actorId, orgIds, records, folderOn, props.open, sync.pending, sync.orgPending, sync.pendingUp]);

  if (!BACKUPS_BUILT || orgIds.length === 0) return null;

  /** One at a time, and the button tapped says so, so no tap seems to do nothing. */
  const run = (key: 'save' | 'folder' | 'update', fn: () => Promise<void>) => () => {
    if (going.current) return;
    going.current = true;
    setBusy(key);
    void fn().catch((e: unknown) => reportError('backup', e)).finally(() => { going.current = false; setBusy(null); });
  };
  const openSave = async (kind: 'save' | 'folder') => setSheet({ kind, passwordHere: await hasPasswordHere(actorId), cardIn: (await stickNow(actorId, kind === 'save' ? 'saved' : 'kept')).opens });
  const save = run('save', () => openSave('save'));
  const toggleFolder = run('folder', async () => {
    if (folderOn) { await stopFolder(actorId); setFolderOn(false); return; }
    await openSave('folder');
  });
  /** The kept folder, before any sheet, since no password is asked: an iPhone's reached with its stick in, or picked; Android's picked when it cannot be written. */
  const update = run('update', async () => {
    const here = CARD ? null : await keptHere(actorId);
    setStickOut(here === 'out');
    // Said once: on the next tap the person picks, in case the stick is in and the phone lists it where we do not look.
    if (here === 'out' && !stickOut) return;
    const dir = here && here !== 'out' ? here : await pickFolder(actorId, 'kept');
    if (!dir) return;
    setStickOut(false);
    setSheet({ kind: 'update', passwordHere: true, dir });
  });
  const restore = () => setSheet({ kind: 'restore' });
  const close = () => { setSheet(null); reread(); };
  /** What came back is on the card at once, and no line says it is not. */
  const closeRestore = () => {
    close();
    if (folderOn && CARD) void updateFolder({ actorId, orgIds, password: '', now: Date.now() }).catch((e: unknown) => reportError('backup: folder', e));
  };

  const now = backupNow(waiting, syncStanding(language) === 'live', folderOn ? records.folder?.only : null);
  const off = stopped && !folderOn;
  const summary = off ? { line: t('backup.line.stopped'), tone: 'amber' as const } : backupLine(records, folderOn ? (CARD ? 'card' : 'folder') : null, Date.now(), waiting);
  const folderLabel = CARD ? t('backup.card.label') : t('backup.folderHand');
  const folderSub = CARD ? t('backup.card.sub') : t('backup.folderSubHand');
  const inApart = inBackupLine(waiting, 'apart', records.saved);
  const again = CARD && folderOn && records.folder?.folderGone ? troubleHelp(records.folder) : null;
  // With the copy in trouble, the fold's own line says that; what the card had held would seem to say all is well.
  const onCard = summary.tone ? null : inBackupLine(waiting, 'card');

  return (
    <Disclosure testID="sync-backup" icon="lock" tone={summary.tone ?? undefined} title={t('backup.title')} summary={summary.line}
      help={t('backup.help')} open={props.open} onToggle={props.onToggle}>
      {/* Each part has a band above it, and what it says close under its button, so no text seems to belong to the button below it. */}
      <View style={styles.part}>
        <Text style={txt.smMuted}>{t('backup.intro')}</Text>
        {/* What waits, and whether a backup has it already: what a person opens this to learn. */}
        {now.line ? <Text style={txt.sm} accessibilityLiveRegion="polite">{now.line}</Text> : null}
        {inApart ? <Text style={txt.sm}>{inApart}</Text> : null}
        {now.also.map((line) => <Text key={line} style={txt.sm}>{line}</Text>)}
        {off ? <Text style={txt.sm}>{outcomeLine('key-gone')}</Text> : null}
      </View>
      {/* Nothing unsent: no Save, which would ask for a password and a folder only to write nothing. */}
      {/* What each is for, in sight under it: only one of them helps when the phone itself is gone. */}
      {now.save ? (
        <View style={[styles.part, styles.band]}>
          <PrimaryBtn label={t('backup.save')} icon="download" help={t('backup.saveHelp')} onPress={save} />
          <Text style={txt.smMuted}>{t('backup.saveFor')}</Text>
        </View>
      ) : null}
      {/* Under Save, on or off, so it stays where the person found it. Off, a button: turning it on picks a folder and asks for the password, as Save does. On, a switch that turns it off at once. */}
      {folderOn ? (
        <View style={[styles.band, styles.switch]}>
          <SwitchRow label={folderLabel} sub={CARD ? t('backup.card.onSub') : folderSub} on onToggle={toggleFolder} icon="folder" last
            // A card inside the phone is lost with it: said while there is work to save, beside how old the backup kept apart is.
            below={CARD && now.save ? (
              <View style={styles.lines}>
                {onCard ? <Text style={txt.sm}>{onCard}</Text> : null}
                <Text style={txt.smMuted}>{cardGoesLine(records.saved, Date.now())}</Text>
              </View>
            ) : undefined} />
          {!CARD ? (
            <View style={styles.under}>
              <GhostBtn label={t('backup.update')} icon="folder" help={t('backup.updateHelp')} busy={busy === 'update'} onPress={update} />
              {/* No sheet comes before the picker, where one is needed, so what to tap there is said here. */}
              {stickOut ? <Text style={txt.error} accessibilityLiveRegion="polite">{t('backup.stick.out')}</Text>
                : onStick ? <Text style={txt.smMuted}>{t('backup.stick.update')}</Text> : null}
            </View>
          ) : again ? (
            // The card's folder was renamed or removed, or there is another card now: chosen here, it goes on with no password.
            <View style={styles.under}>
              <GhostBtn label={t('backup.restoring.pickFolder')} icon="folder" help={again} busy={busy === 'update'} onPress={update} />
              <Text style={txt.smMuted}>{again}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={[styles.part, styles.band]}>
          <GhostBtn label={folderLabel} icon="folder" help={folderSub} busy={busy === 'folder'} onPress={toggleFolder} />
          <Text style={txt.smMuted}>{folderSub}</Text>
        </View>
      )}
      <View style={[styles.part, styles.band]}>
        <GhostBtn label={t('backup.restore')} icon="upload" help={t('backup.restoreHelp')} onPress={restore} />
      </View>
      {sheet?.kind === 'restore' ? <RestoreSheet actorId={actorId} language={language} onClose={closeRestore} /> : null}
      {sheet && sheet.kind !== 'restore' ? (
        <SaveSheet mode={sheet.kind} session={props.session} orgIds={orgIds} plainNames={props.plainNames} passwordHere={sheet.passwordHere} cardIn={sheet.cardIn === true}
          {...(sheet.dir ? { dir: sheet.dir } : {})} onRestore={restore} onClose={close} />
      ) : null}
    </Disclosure>
  );
}

const styles = StyleSheet.create({
  part: { paddingHorizontal: space.lg, paddingVertical: space.lg, gap: space.sm },
  // The switch brings its own side and top room; these make its part as roomy as the others.
  switch: { paddingTop: space.xs, paddingBottom: space.sm },
  under: { paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.sm },
  lines: { gap: space.xs },
  // A band of the page's own colour, not the hairline of rows: that one is lost on a cheap screen in the sun.
  band: { borderTopWidth: space.sm, borderColor: C.bg }
});
