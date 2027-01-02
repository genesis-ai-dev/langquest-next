// "Space used on this device" in Sync and offline's Ready for offline: how much each organization, language, book or
// folder, and passage takes, each opened by a tap, with a button to remove it
// (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md). Read only while the fold is open.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { orgName as orgNameOf } from '@langquest-next/core';
import { useOrganizations } from '../account/useOrganizations';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatBytes, wholeSentences } from '../i18n/format';
import type { Ctx } from '../shell/ctx';
import { Group, IconBtn, Ico, Row, SectionLabel, ShowMore } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space as gap, TINT } from '../ui/theme';
import { LOW_STORAGE_BYTES } from '../sync/blobsModel';
import { Block } from '../sync/offline';
import { askStorage } from '../sync/storageLow';
import { joined } from '../sync/syncScreenModel';
import { askRemoval, readSpace, removeSpace, type SpaceRead } from './readSpace';
import { StorageBar } from './StorageBar';
import { RemoveSpaceSheet } from './RemoveSpaceSheet';
import { markLargest, SPACE_STEP, spaceRows, spaceShares, worthRemoving, type RemovalPlan, type SpaceRow } from './spaceModel';

/** How far each level is set in from the one above it. */
const INDENT = 14;
const CHEVRON = 20;

export function SpaceList(props: { ctx: Ctx; /** Free space when it is low (sync/storageLow.ts). */ low: number | null; onRemoved: () => void }) {
  const { ctx, low } = props;
  const { orgId, languageId } = ctx.language;
  const { actorId } = ctx.session;
  const listed = useOrganizations(actorId).rows;
  const openName = orgNameOf(ctx.org.state) ?? '';
  // This account's organizations, the open one first known by its own record: a new one is not on the server's list yet.
  const orgKey = JSON.stringify([[orgId, openName || listed?.find((o) => o.org_id === orgId)?.name || ''], ...(listed ?? []).filter((o) => o.org_id !== orgId).map((o) => [o.org_id, o.name])]);
  const [read, setRead] = useState<SpaceRead | null>(null);
  const [again, setAgain] = useState(0);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set([`org:${orgId}`]));
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const [plan, setPlan] = useState<RemovalPlan | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(ctx);
  useEffect(() => { latest.current = ctx; });
  const { store } = ctx.language.blobs;
  useEffect(() => {
    if (!store) return;
    let left = false;
    void readSpace(latest.current, (JSON.parse(orgKey) as [string, string][]).map(([id, name]) => ({ orgId: id, name })), () => left)
      .then((r) => { if (!left && r) setRead(r); })
      .catch((e: unknown) => { if (!left) latest.current.toast(failureMessage('offline space', e), 'problem'); });
    return () => { left = true; };
  }, [store, languageId, actorId, orgKey, again]);
  // What a removal could free: the texts and the history stay.
  const offline = read ? read.space.total - read.space.texts : 0;
  const helps = !!read && low !== null && worthRemoving(offline, low, LOW_STORAGE_BYTES);
  const rows = useMemo(() => {
    const all = read ? spaceRows(read.space, open, limits) : [];
    return helps ? markLargest(all) : all;
  }, [read, open, limits, helps]);
  const shares = useMemo(() => !!read && spaceShares(read.space), [read]);
  const toggle = (key: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next; });
  const ask = useCallback(async (row: SpaceRow) => {
    if (!read || !row.target) return;
    setAsking(row.key);
    try { setPlan(await askRemoval(read, row.target, row.name)); }
    catch (e) { latest.current.toast(failureMessage('offline space: ask', e), 'problem'); }
    finally { setAsking(null); }
  }, [read]);
  const { onRemoved } = props;
  const remove = async () => {
    if (!read || !plan) return;
    setBusy(true);
    try {
      const bytes = await removeSpace(read, plan.target);
      ctx.toast(t('offline.space.done', { size: formatBytes(bytes) }));
    } catch (e) {
      ctx.toast(failureMessage('offline space: remove', e), 'problem');
    } finally {
      setBusy(false);
      setPlan(null);
      setAgain((n) => n + 1);
      askStorage();
      onRemoved();
    }
  };
  if (!read) return <Text style={txt.xs}>{t('offline.summary.checking')}</Text>;
  if (rows.length === 0) return null;
  return (
    <>
      {/* With the bar, LangQuest's size is beside its name there: the device uses far more than that. */}
      <SectionLabel label={read.disk ? t('offline.space.title') : joined(t('offline.space.title'), formatBytes(read.space.total))} />
      {read.disk ? <StorageBar disk={read.disk} langquest={read.space.total} /> : null}
      {low !== null ? (
        <Block icon="warning" tint={TINT.amberText} bg={TINT.amber} title={t('offline.space.low')}
          body={helps ? t('offline.space.lowHere') : t('offline.space.lowElsewhere', { size: formatBytes(offline) })} />
      ) : null}
      <Group>
        {rows.map((r, i) => (r.more !== undefined ? (
          <ShowMore key={r.key} remaining={r.more} step={SPACE_STEP}
            onMore={() => { const of = r.key.slice(0, -'/more'.length); setLimits((was) => new Map(was).set(of, (was.get(of) ?? 0) + SPACE_STEP)); }} />
        ) : (
          <HelpRow key={r.key} of="sync.space">
            <SpaceLine row={r} last={i === rows.length - 1} asking={asking === r.key} onToggle={() => toggle(r.key)} onRemove={() => { void ask(r); }} />
          </HelpRow>
        )))}
      </Group>
      <Text style={txt.xs}>{shares ? wholeSentences(t('offline.kept.shared'), t('offline.space.notCounted')) : t('offline.space.notCounted')}</Text>
      <RemoveSpaceSheet plan={plan} busy={busy} onClose={() => { if (!busy) setPlan(null); }} onRemove={() => { void remove(); }} />
    </>
  );
}

function SpaceLine(props: { row: SpaceRow; last: boolean; asking: boolean; onToggle: () => void; onRemove: () => void }) {
  const { row: r } = props;
  const waiting = r.waiting > 0 ? t('offline.space.waiting', { count: r.waiting }) : null;
  return (
    <Row testID={`space-${r.key}`} label={r.name} sub={joined(formatBytes(r.bytes), waiting)} last={props.last}
      {...(r.largest ? { afterLabel: <Text testID={`space-largest-${r.key}`} accessibilityLabel={t('offline.space.largest')}> <Ico name="warning" size={18} color={TINT.amberText} /></Text> } : {})} muted={r.target === null}
      leading={(
        <View style={[styles.lead, { width: CHEVRON + r.depth * INDENT }]}>
          {r.open === null ? null : <Ico name={r.open ? 'down' : 'right'} size={CHEVRON} color={C.muted} />}
        </View>
      )}
      right={<View style={{ width: gap.xs }} />}
      {...(r.open === null ? {} : { onPress: props.onToggle, expanded: r.open, help: t('offline.space.help') })}
      action={r.target ? (
        <IconBtn testID={`space-remove-${r.key}`} name="trash" label={t('offline.space.remove', { name: r.name })} help={t('offline.space.removeHelp')} busy={props.asking}
          onPress={props.onRemove} bg="transparent" color={TINT.redText} />
      ) : null} />
  );
}

const styles = StyleSheet.create({ lead: { alignItems: 'flex-end' } });
