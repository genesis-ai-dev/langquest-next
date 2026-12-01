// What waits on this device to upload and what went up, by passage (decisions.md
// 166): the bar over every screen while anything waits, and Sync's Uploads fold
// with its "Waiting to upload" and "Uploaded" lists. The words count passages and
// things done, as people count their work, never the events and files a sync
// moves (docs/decisions/2026-12-01-sync-counts-work-by-passage.md).
import { unitTitle, type AnyEvent } from '@langquest-next/core';
import { workOf, type SentEntry } from '@langquest-next/sync';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { Card, Group, Ico, Row, SectionLabel, ShowMore, type IconName } from '../ui/kit';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { txt } from '../ui/textStyles';
import { t } from '../i18n';
import { formatDay } from '../i18n/format';
import { C, radius, space, TINT } from '../ui/theme';
import { PackageBoxes, WaveArrow } from './transit';
import { useSyncStatus } from './useSyncStatus';
import { useWaitingElsewhere } from './useWaitingElsewhere';
import { barState, dayKind, isOffline, sentDays, sentWords, uploadsSummary, waitingRowWords, waitingRows, waitingWords, workCount } from './uploadsModel';
import { useJustEmptied } from './useJustEmptied';
import { useUploadState } from './useUploadState';

/**
 * Over every screen while anything made on this device waits to upload: how
 * many, growing as people record, and whether it is going up or the device
 * is offline. "All uploaded" once the last of it went, until the person
 * moves to another screen (`screenKey`, the stack's top route): the screens
 * sit below the bar, so it goes only as one gives way to the next. Tapping
 * opens the Sync screen, as the tabs open theirs (chrome, decisions.md 166);
 * `onOpen` is null where leaving is not wanted (the recorder).
 */
export function UploadBar(props: { ctx: Ctx; screenKey: string; onOpen: (() => void) | null }) {
  const { work, offline, moving } = useUploadState(props.ctx);
  const justEmptied = useJustEmptied(workCount(work), props.screenKey);
  const bar = barState(work, offline, justEmptied);
  const label = !bar ? '' : bar.kind === 'done' ? t('uploads.allUploaded') : waitingWords(bar.work);
  const state = bar?.kind === 'waiting' ? (bar.offline ? t('account.sync.standing.offline') : moving ? t('uploads.uploading') : '') : '';
  const spot = useHelpSpot(label, t('uploads.barHelp'), props.onOpen ?? undefined);
  if (!bar) return null;
  const tone = bar.kind === 'done' ? { bg: TINT.green, fg: TINT.greenText, icon: 'check' as IconName }
    : bar.offline ? { bg: TINT.amber, fg: TINT.amberText, icon: 'upload' as IconName } : { bg: C.light, fg: C.primary, icon: 'upload' as IconName };
  const body = (
    <>
      {/* Going up: the arrow wave; offline or done, a still mark. */}
      {bar.kind === 'waiting' && moving ? <View style={styles.wave}><WaveArrow direction="up" color={tone.fg} size={11} /></View> : <Ico name={tone.icon} size={20} color={tone.fg} />}
      <Text style={[txt.sm, { flex: 1, fontWeight: '700', color: tone.fg }]}>{label}</Text>
      {state ? <Text style={[txt.xsStrong, { color: tone.fg }]}>{state}</Text> : null}
      {props.onOpen ? <Ico name="right" size={18} color={tone.fg} /> : null}
    </>
  );
  const spoken = state ? `${label}, ${state}` : label;
  if (!props.onOpen) {
    return <View testID="upload-bar" style={[styles.bar, { backgroundColor: tone.bg }]} accessible accessibilityLabel={spoken}>{body}</View>;
  }
  return (
    <Pressable testID="upload-bar" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={spoken}
      style={({ pressed }) => [styles.bar, { backgroundColor: tone.bg }, pressed && { opacity: 0.7 }]}>
      {body}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * "Waiting to upload": each passage with work waiting, "7 of 9 recordings uploaded" or saved on
 * this device, then the things done about no passage, counted as the bar counts them. `events`
 * are this person's own in the language, not yet accepted.
 */
export function WaitingList(props: { ctx: Ctx; events: readonly AnyEvent[] }) {
  const { ctx } = props;
  const status = useSyncStatus();
  const elsewhere = useWaitingElsewhere(ctx);
  const state = ctx.language.state;
  const files = [...status.uploads.keys()].map((unitId) => ({ unitId, mine: true }));
  const units = workOf(state, props.events, files).own;
  const rows = waitingRows(status.uploads, units, status.work.other + status.orgWork, (id) => state?.units[id]?.order ?? id);
  if (rows.length === 0 && elsewhere.length === 0) return null;
  const languageId = ctx.language.languageId;
  return (
    <>
      <SectionLabel label={t('uploads.waitingTitle')} />
      <Group>
        {rows.map((r, i) => {
          const title = r.unitId && state?.units[r.unitId] ? unitTitle(state, r.unitId) : t('uploads.otherChanges');
          const uploaded = r.recordings ? r.recordings.of - r.recordings.waiting : 0;
          // Its recordings and its changes, both when both wait, as the bar and the sync icon count them.
          const sub = waitingRowWords(r);
          const open = r.unitId && languageId && state?.units[r.unitId] ? () => ctx.openPassage(r.unitId!, languageId) : undefined;
          return (
            <Row key={r.unitId ?? 'other'} testID={`waiting-${r.unitId ?? 'other'}`} icon="upload" iconColor={C.primary} label={title} sub={sub}
              help={t('account.sync.eventHelp')} last={i === rows.length - 1} {...(open ? { onPress: open } : {})}
              {...(r.recordings ? { below: <PackageBoxes uploaded={uploaded} total={r.recordings.of} offline={isOffline(ctx.language.online)} /> } : {})} />
          );
        })}
        {/* Other languages: what waits there goes when each is next open. */}
        {elsewhere.map((e, i) => (
          <Row key={e.languageId} testID={`waiting-language-${e.languageId}`} icon="globe" iconColor={C.primary} label={e.name}
            sub={waitingWords(e.work)} last={i === elsewhere.length - 1} />
        ))}
      </Group>
    </>
  );
}

const SENT_STEP = 15;

/** "Uploaded": what this device sent, by day, newest first, each with its time. */
export function SentList(props: { ctx: Ctx }) {
  const { ctx } = props;
  const status = useSyncStatus();
  const [limit, setLimit] = useState(SENT_STEP);
  if (status.sent.length === 0) return null;
  const state = ctx.language.state;
  const languageId = ctx.language.languageId;
  const now = Date.now();
  const days = sentDays(status.sent, limit);
  return (
    <>
      <SectionLabel label={t('uploads.uploadedTitle')} />
      {days.map((d) => {
        const kind = dayKind(d.start, now);
        return (
          <View key={d.start} style={{ gap: space.xs }}>
            <Text style={[txt.xsStrong, { color: C.muted, paddingHorizontal: space.xs }]}>
              {kind === 'today' ? t('time.today') : kind === 'yesterday' ? t('time.yesterday') : formatDay(d.start)}
            </Text>
            <Group>
              {d.entries.map((e, i) => {
                const known = e.unitId && state?.units[e.unitId];
                const open = known && languageId ? () => ctx.openPassage(e.unitId!, languageId) : undefined;
                return (
                  <Row key={`${e.unitId ?? 'other'}-${e.at}`} icon="check" iconColor={TINT.greenText} iconBg={TINT.green}
                    label={known ? unitTitle(state!, e.unitId!) : t('uploads.otherChanges')} sub={sentWords(e)}
                    help={t('account.sync.eventHelp')} last={i === d.entries.length - 1} {...(open ? { onPress: open } : {})} />
                );
              })}
            </Group>
          </View>
        );
      })}
      <ShowMore remaining={status.sent.length - limit} step={SENT_STEP} onMore={() => setLimit((n) => n + SENT_STEP)} />
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, marginHorizontal: space.sm, marginTop: space.xs,
    paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.md },
  wave: { width: 20, alignItems: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }
});
