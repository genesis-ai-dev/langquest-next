// Sync and offline (app only; docs/decisions/2026-11-18-sync-and-offline-one-screen.md): a screen of
// its own module, loaded the first time it is opened (src/shell/lazyScreens.tsx), since most visits
// never open it. Me's row for it stays in account.tsx.
import { unitTitle } from '@langquest-next/core';
import { passagesOf, rejectCodeOf, type LocalEvent } from '@langquest-next/sync';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { refusedHere, speed } from '../account/model';
import { useSyncInspection } from '../account/useSyncInspection';
import { HelpRow } from '../helpMode/helpBadge';
import { Card, Disclosure, Group, Header, PrimaryBtn, Row, Screen } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { storeUrl } from '../appVersion/appVersionModel';
import { belowMinimum } from '../appVersion/syncGate';
import { noteExpected, failureMessage } from '../diagnostics/report';
import { contractsFor } from '../shell/screenContracts';
import { NearbyRow } from '../nearby/NearbyRow';
import { BackupFold } from '../backup/BackupFold';
import { wornNow } from '../shell/appCovered';
import { useDeliveryRefusals } from '../nearby/useDeliveryRefusals';
import { space, TINT } from '../ui/theme';
import { useLayout } from '../ui/useLayout';
import { useInstallFile } from '../nearby/useInstallFile';
import { OFFERS_OFFLINE, syncTitle } from '../sync/offersOffline';
import { SpaceList } from '../offlineSpace/SpaceList';
import { formatBytes } from '../i18n/format';
import { useStorageLow } from '../sync/useStorageLow';
import { NoConnectionCard, ReadyForOffline } from '../sync/readyForOffline';
import { foldsOpenAtFirst, joined, readyLine, refusedLine, refusedRows, refusedWhy, stripLink, uploadsLine } from '../sync/syncScreenModel';
import { STANDING_COLOR, standingTitle, syncStanding, type SyncStanding } from '../sync/syncStanding';
import { TransitScene } from '../sync/transitScene';
import { SentList, WaitingList } from '../sync/uploadLists';
import { uploadsSummary } from '../sync/uploadListsModel';
import { workCount } from '../sync/uploadsModel';
import { useDownloadsNow } from '../sync/useDownloadsNow';
import { useFolds } from '../sync/useFolds';
import { useOfflineSummary } from '../sync/useOfflineSummary';
import { useSignInBlocked } from '../sync/useSignInBlocked';
import { useSyncStatus } from '../sync/useSyncStatus';
import { useUploadState } from '../sync/useUploadState';

const failure = failureMessage;

// ---- Sync and offline (app only) ---------------------------------------------------------------------------------

/**
 * Sync and offline (docs/decisions/2026-11-18-sync-and-offline-one-screen.md): one card that says
 * where this phone stands with the server, drawn as the packages scene (decisions.md 166) over the
 * status word and its sentence, with Sync now; then folds, each one line saying what it holds:
 * Refused (only when there is some, and open), Uploads, and Ready for offline, with what is still
 * coming down and the install file for someone who can let a new person in; Backup where backups are
 * on (BackupFold, docs/backups.md); then Share nearby where it is offered (NearbyRow). In a browser it is "Sync": what to
 * do when the connection drops stands in Ready for offline's place
 * (docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md). Each thing is said in one of them
 * (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md). Each opens in place; a link
 * may ask for one open (`open`). The device's log is read every few seconds (useSyncInspection).
 */
export function SyncStatus(ctx: Ctx) {
  const { language, org } = ctx;
  const sync = useSyncStatus();
  const { ins, orgIns, refused, rates } = useSyncInspection(language, org, (e) => ctx.toast(failure('sync inspect', e), 'problem'));
  const [busy, setBusy] = useState(false);
  const offline = language.online === false;
  // The picture shows what the person is holding: a wide browser window is a computer's.
  const onComputer = useLayout().kind !== 'phone' && !OFFERS_OFFLINE;
  const offlineSummaryNow = useOfflineSummary();
  const rejected = refusedHere(ins, orgIns, refused);
  // Teammates' work this phone carries that the server refused whole (docs/nearby-sync-plan.md section 6).
  const { list: deliveries, tryNow: deliverNow } = useDeliveryRefusals(ctx);
  const standing = syncStanding(language, useSignInBlocked());
  const folds = useFolds(foldsOpenAtFirst(ctx.params['open']));
  const { work, moving: movingUp } = useUploadState(ctx);
  const lastSent = sync.sent.reduce((m, e) => Math.max(m, e.at), 0);
  const down = useDownloadsNow(sync, !offline);
  const uploads = uploadsLine(uploadsSummary(work, movingUp, lastSent, Date.now()), offline, movingUp && rates.up ? speed(rates.up) : null);
  // The language's events not yet accepted: this person's own, the Waiting list's passages, counted as the sync icon counts them;
  // and, on a shared phone, other people's.
  const pending = (ins?.pending ?? []).map((l) => l.event);
  const ownWaiting = pending.filter((e) => e.actorId === ctx.session.actorId);
  const othersWaiting = pending.filter((e) => e.actorId !== ctx.session.actorId);
  const install = useInstallFile(ctx);
  // A newer install file is worth saying only while it can be downloaded (docs/decisions/2026-11-19-carried-build-refreshed-daily.md).
  const ready = readyLine(offlineSummaryNow, install.item, {
    offline, moving: down.moving, rate: rates.down ? speed(rates.down) : null, newer: install.behind && !offline, fill: language.fill
  });
  // This device is almost out of room: the fold carries the cloud's mark, and says how much is left.
  const low = useStorageLow();
  const syncNow = async () => {
    setBusy(true);
    // Waits from failures end here, both ways: a person asking to sync means now.
    try { await deliverNow(); await Promise.all([language.sync(), org.sync()]); language.triggerUpload(); org.triggerUpload(); language.triggerDownload(); }
    catch (e) { ctx.toast(failure('sync now', e), 'problem'); }
    finally { setBusy(false); }
  };
  return (
    <Screen header={<Header title={syncTitle()} onBack={ctx.back} />}
      footer={language.tooOld && STORE ? (
        // Too old to receive: the way on is the store, a button rather than a line (UI audit, finding 119).
        <PrimaryBtn label={t('appVersion.update')} icon="download" help={t('appVersion.updateHelp')}
          onPress={() => { Linking.openURL(storeUrl(STORE)).catch((e: unknown) => noteExpected('store page', e)); }} />
      ) : (
        <PrimaryBtn label={busy ? t('account.sync.syncing') : t('account.sync.syncNow')} icon="restart" help={t('account.sync.syncNowHelp')}
          onPress={() => void syncNow()} disabled={language.tooOld || busy} />
      )}>
      {/* The last try failing to reach the server outranks the live channel, which can take a minute to notice a lost network. */}
      <Card>
        {/* The packages are the work waiting, passages and things done, as the Uploads fold and the sync icon count it. */}
        <TransitScene up={workCount(work)} link={stripLink(standing)} movingUp={movingUp} movingDown={down.moving} computer={onComputer} />
        <View style={styles.profile} accessible accessibilityLabel={standingTitle(standing)}>
          <View style={[styles.liveDot, { backgroundColor: STANDING_COLOR[standing] }]} />
          <Text style={[txt.body, { flex: 1, fontWeight: '700' }]}>{standingTitle(standing)}</Text>
        </View>
        <Text style={txt.smMuted}>{standingHelp(standing)}</Text>
        {/* The server's refusal is English (its reason goes to the log): say what it means. */}
        {language.refused ? <Text style={txt.smMuted}>{t('account.sync.refused')}</Text> : null}
      </Card>
      {/* The one thing to act on, so it comes first and arrives open. */}
      {rejected.length || deliveries.length ? (
        <Disclosure testID="sync-refused" icon="flag" tone="red" title={t('account.sync.fold.refused')}
          summary={refusedLine(rejected.length, joinAnd(deliveries.map((d) => ctx.name(d.actorId))) || null)}
          help={t('account.sync.fold.refusedHelp')} open={folds.isOpen('refused')} onToggle={() => folds.toggle('refused')}>
          <View style={styles.foldBody}>
            {rejected.length ? (
              <Group>
                {refusedRows(rejected.map((l) => ({ eventId: l.event.id, code: rejectCodeOf(l.rejectReason) })), refusedPassage(ctx, rejected)).slice(0, REFUSED_ROWS).map((r, i, a) => (
                  <HelpRow key={`${r.unitId ?? ''} ${r.why}`} of="sync.event">
                    <Row icon="flag" iconColor={TINT.redText} label={r.unitId && language.state ? unitTitle(language.state, r.unitId) : t('uploads.otherChanges')}
                      sub={refusedLine(r.count, r.why)} help={t('account.sync.eventHelp')} last={i === a.length - 1} onPress={openUnit(ctx, r.unitId)} />
                  </HelpRow>
                ))}
              </Group>
            ) : null}
            {[...new Set(deliveries.map((d) => t('nearby.sync.deliveryRefused', { name: ctx.name(d.actorId), reason: refusedWhy(rejectCodeOf(d.reason)) })))].map((line) => (
              <Text key={line} style={txt.sm}>{line}</Text>
            ))}
            {rejected.length ? <Text style={txt.xs}>{t('account.sync.fold.refusedNote')}</Text> : null}
          </View>
        </Disclosure>
      ) : null}
      {/* What waits to upload, by passage, and what went up (decision 166). */}
      <Disclosure testID="sync-uploads" icon="upload" tone={uploads.tone ?? undefined} title={t('account.sync.fold.uploads')} summary={uploads.line}
        help={t('account.sync.fold.uploadsHelp')} open={folds.isOpen('uploads')} onToggle={() => folds.toggle('uploads')}>
        <View style={styles.foldBody}>
          <WaitingList ctx={ctx} events={ownWaiting} others={othersWaiting} />
          <SentList ctx={ctx} allUploaded={workCount(work) === 0} />
        </View>
      </Disclosure>
      {/* What to pack before a trip (decisions.md 61): its line says how many kept passages are here and what is still to come. */}
      {OFFERS_OFFLINE ? (
        <Disclosure testID="sync-ready" icon={low === null ? 'onPhone' : 'warning'} tone={low === null ? ready.tone ?? undefined : 'amber'} title={t('offline.card.readyTitle')}
          summary={low === null ? ready.line : joined(t('offline.space.free', { size: formatBytes(low) }), ready.line)}
          help={t('account.sync.fold.readyHelp')} open={folds.isOpen('ready')} onToggle={() => folds.toggle('ready')}>
          <ReadyForOffline ctx={ctx} notSent={offlineSummaryNow?.notSent ?? 0} install={install.item} installKeeps={install.keeps} installBehind={install.behind}
            space={(onRemoved) => <SpaceList ctx={ctx} low={low} onRemoved={onRemoved} />} />
        </Disclosure>
      ) : <NoConnectionCard offline={offline} />}
      {/* Backup, where staff turned backups on (docs/backups.md): a line saying when the last was saved, not a nudge. */}
      <BackupFold session={ctx.session} language={ctx.language} plainNames={wornNow} open={folds.isOpen('backup')} onToggle={() => folds.toggle('backup')} />
      {/* Share nearby, where this phone may share it (docs/nearby-sync-plan.md 5.8). */}
      <NearbyRow ctx={ctx} />
    </Screen>
  );
}

/** Rows of refused work shown at most. */
const REFUSED_ROWS = 20;

/** The open language's passage a refused change is about, when it has one: a change of another language or the organization names none here. */
function refusedPassage(ctx: Ctx, rejected: readonly LocalEvent[]): (eventId: string) => string | null {
  const { state, languageId } = ctx.language;
  const of = passagesOf(state, rejected.filter((l) => l.event.streamId === languageId).map((l) => l.event));
  return (eventId) => {
    const unitId = of.get(eventId);
    return unitId && state?.units[unitId] ? unitId : null;
  };
}

/** Tapping a change about a passage opens that passage (design principle 11). */
function openUnit(ctx: Ctx, unitId: string | null): (() => void) | undefined {
  const languageId = ctx.language.languageId;
  return unitId && languageId ? () => ctx.openPassage(unitId, languageId) : undefined;
}

/** The store a phone updates from; none on the web, which is always the newest. */
const STORE = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null;

function standingHelp(s: SyncStanding): string {
  return s === 'signIn' ? t('account.sync.help.signIn') : s === 'live' ? t('account.sync.help.live') : s === 'offline' ? t('account.sync.help.offline')
    : s === 'connected' ? t('account.sync.help.connected') : s === 'checking' ? t('account.sync.help.checking')
    // A page open since before the update: loading it again brings the new one.
    : s === 'tooOld' && !STORE ? t('account.update.webReady')
    // Below the minimum version the phone still uploads its own work (syncGate.ts); a server that refuses the protocol takes nothing.
    : s === 'tooOld' ? (belowMinimum() ? t('account.sync.tooOldSends') : t('account.sync.tooOld')) : t('account.sync.help.refused');
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  foldBody: { padding: space.lg, gap: space.md },
  liveDot: { width: 14, height: 14, borderRadius: 7 }
});

export const contracts = contractsFor('sync_status');
