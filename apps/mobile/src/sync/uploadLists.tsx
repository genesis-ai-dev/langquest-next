// Sync's Uploads fold: what waits to upload, by passage, and what went up, by day (decisions.md
// 166; docs/decisions/2026-12-01-sync-counts-work-by-passage.md). Only the Sync screen shows them,
// and it loads when first opened (screens/sync.tsx), so a first visit carries none of this.
import { unitTitle, unitOrder, type AnyEvent } from '@langquest-next/core';
import { waitingWork, workOf } from '@langquest-next/sync';
import { useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { Group, Row, SectionLabel, ShowMore } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { t } from '../i18n';
import { formatDay } from '../i18n/format';
import { C, space, TINT } from '../ui/theme';
import { PackageBoxes } from './transit';
import { useSyncStatus } from './useSyncStatus';
import { useWaitingElsewhere } from './useWaitingElsewhere';
import { isOffline, waitingWords } from './uploadsModel';
import { dayKind, sentDays, sentPassages, sentWords, waitingRowWords, waitingRows } from './uploadListsModel';

/**
 * "Waiting to upload": each passage with work waiting, "7 of 9 recordings uploaded" where it has
 * recordings, then the things done about no passage, counted as the sync icon counts them. `events`
 * are this person's own in the language, not yet accepted. `others` are other people's who use this
 * phone: theirs to send (decisions.md 60), so no count has them, and one row says they are here.
 */
export function WaitingList(props: { ctx: Ctx; events: readonly AnyEvent[]; others: readonly AnyEvent[] }) {
  const { ctx, others } = props;
  const status = useSyncStatus();
  const elsewhere = useWaitingElsewhere(ctx);
  const state = ctx.language.state;
  const files = [...status.uploads.keys()].map((unitId) => ({ unitId, mine: true }));
  const units = workOf(state, props.events, files).own;
  const rows = waitingRows(status.uploads, units, status.work.other + status.orgWork, (id) => (state ? unitOrder(state, id) : undefined) ?? id);
  if (rows.length === 0 && elsewhere.length === 0 && others.length === 0) return null;
  const languageId = ctx.language.languageId;
  return (
    <>
      <SectionLabel label={t('uploads.waitingTitle')} />
      <Group>
        {rows.map((r, i) => {
          const title = r.unitId && state?.units[r.unitId] ? unitTitle(state, r.unitId) : t('uploads.otherChanges');
          const sub = waitingRowWords(r);
          const uploaded = r.recordings ? r.recordings.of - r.recordings.waiting : 0;
          const open = r.unitId && languageId && state?.units[r.unitId] ? () => ctx.openPassage(r.unitId!, languageId) : undefined;
          return (
            <Row key={r.unitId ?? 'other'} testID={`waiting-${r.unitId ?? 'other'}`} icon="upload" iconColor={C.primary} label={title} {...(sub ? { sub } : {})}
              help={t('account.sync.eventHelp')} last={i === rows.length - 1} {...(open ? { onPress: open } : {})}
              {...(r.recordings ? { below: <PackageBoxes uploaded={uploaded} total={r.recordings.of} offline={isOffline(ctx.language.online)} /> } : {})} />
          );
        })}
        {/* Other languages: what waits there goes when each is next open. */}
        {elsewhere.map((e, i) => (
          <Row key={e.languageId} testID={`waiting-language-${e.languageId}`} icon="globe" iconColor={C.primary} label={e.name}
            sub={waitingWords(e.work)} last={i === elsewhere.length - 1 && others.length === 0} />
        ))}
        {others.length > 0 ? (
          <Row testID="waiting-others" icon="people" iconColor={C.primary} label={t('uploads.otherPeople')} sub={waitingWords(waitingWork(state, others, []))} last />
        ) : null}
      </Group>
    </>
  );
}

const SENT_STEP = 15;

/** "Uploaded": the passages this device sent work of, by day, newest first, each with its time; "All uploaded" where there are none to list and nothing waits. */
export function SentList(props: { ctx: Ctx; allUploaded: boolean }) {
  const { ctx } = props;
  const status = useSyncStatus();
  const [limit, setLimit] = useState(SENT_STEP);
  const state = ctx.language.state;
  const languageId = ctx.language.languageId;
  const sent = sentPassages(status.sent, (unitId) => !!state?.units[unitId]);
  if (sent.length === 0) return props.allUploaded ? <Text style={txt.smMuted}>{t('uploads.allUploaded')}</Text> : null;
  const now = Date.now();
  const days = sentDays(sent, limit);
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
                const open = languageId ? () => ctx.openPassage(e.unitId, languageId) : undefined;
                return (
                  <Row key={`${e.unitId}-${e.at}`} icon="check" iconColor={TINT.greenText} iconBg={TINT.green}
                    label={unitTitle(state!, e.unitId)} sub={sentWords(e)}
                    help={t('account.sync.eventHelp')} last={i === d.entries.length - 1} {...(open ? { onPress: open } : {})} />
                );
              })}
            </Group>
          </View>
        );
      })}
      <ShowMore remaining={sent.length - limit} step={SENT_STEP} onMore={() => setLimit((n) => n + SENT_STEP)} />
    </>
  );
}
