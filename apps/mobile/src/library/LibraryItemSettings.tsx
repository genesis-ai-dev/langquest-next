import type { LibraryItemView } from '@langquest-next/core';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { GhostBtn, Group, SectionLabel, Toggle } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { MoveItem } from '../moves/MoveItem';
import { sourceLine } from './model';
import { C, space } from '../ui/theme';
import { type Library, libraryAct } from './libraryAct';

/** A switch with a label and a line saying what it does, wrapping in full. */
function ToggleRow(props: { label: string; desc: string; on: boolean; disabled?: boolean; onToggle: () => void; last?: boolean; icon?: ReactNode }) {
  return (
    <View style={[styles.toggleRow, !props.last && styles.rowBorder]}>
      {props.icon}
      <View style={{ flex: 1 }}>
        <Text style={[txt.body, { fontWeight: '600' }]}>{props.label}</Text>
        <Text style={[txt.smMuted, { marginTop: 2 }]}>{props.desc}</Text>
      </View>
      <Toggle on={props.on} disabled={props.disabled} label={props.label} onToggle={props.onToggle} help={props.desc} />
    </View>
  );
}

/**
 * An item's library settings, on its own screen: sharing and archiving for
 * one this organization controls; following, updates and copying for one
 * it follows (docs/library.md).
 */
export function LibraryItemSettings(props: { ctx: Ctx; lib: Library; it: LibraryItemView; canManage: boolean; update?: string; onCopied: () => void }) {
  const { ctx, lib, it, canManage } = props;
  const [busy, setBusy] = useState(false);
  const run = async (where: string, action: () => Promise<unknown>, message: string) => {
    if (busy) return false;
    setBusy(true);
    const ok = await libraryAct(ctx, where, action, message);
    setBusy(false);
    return ok;
  };
  const sub = it.subscription;
  return (
    <>
      <SectionLabel label={t('config.library.sectionTitle')} />
      <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{sourceLine(it)}</Text>
      {sub ? (
        <>
          <Group>
            <ToggleRow label={t('config.library.updateAutomatically')} desc={t('config.library.takeEachVersion', { org: sub.sourceOrgName })} on={sub.autoUpdate}
              disabled={!canManage || busy || !sub.active} last
              onToggle={() => void run('follow updates', () => lib.follow(it.itemId, { autoUpdate: !sub.autoUpdate }), // i18n-ignore: log label
                sub.autoUpdate ? t('config.library.youChooseUpdates') : t('config.library.updatesAutomatically'))} />
          </Group>
          {props.update && canManage ? (
            <GhostBtn label={t('config.library.takeUpdate')} icon="download" disabled={busy} help={t('config.library.takeUpdateHelp')}
              onPress={() => void run('take update', // i18n-ignore: log label
                () => lib.takeUpdate(it, props.update!), t('config.library.upToDate', { name: it.name }))} />
          ) : null}
          {canManage ? (
            <>
              <GhostBtn label={t('config.library.copyToChange')} icon="plus" disabled={busy} help={t('config.library.copyToChangeHelp')}
                onPress={() => void run('copy', () => lib.copyFollowed(it), t('config.library.copied', { name: it.name })).then((ok) => ok && props.onCopied())} />
              {sub.active ? (
                <GhostBtn label={t('config.library.stopFollowing')} tone="red" disabled={busy} help={t('config.library.stopFollowingHelp')}
                  onPress={() => void run('stop following', // i18n-ignore: log label
                    () => lib.follow(it.itemId, { active: false }), t('config.library.stoppedFollowing'))} />
              ) : (
                <GhostBtn label={t('config.library.followAgain')} disabled={busy} help={t('config.library.followAgainHelp')} onPress={() => void run('follow', () => lib.follow(it.itemId, { active: true }), t('config.library.followingAgain', { org: sub.sourceOrgName }))} />
              )}
            </>
          ) : null}
        </>
      ) : (
        <>
          <Group>
            <ToggleRow label={t('config.library.share')} desc={t('config.library.shareDesc')} on={it.shared} disabled={!canManage || busy} last={!it.shared}
              onToggle={() => void run('share', () => lib.setSharing(it, !it.shared, it.subscribable),
                it.shared ? t('config.library.unshared') : t('config.library.shared'))} />
            {it.shared ? (
              <ToggleRow label={t('config.library.letFollow')} desc={t('config.library.letFollowDesc')} on={it.subscribable}
                disabled={!canManage || busy} last
                onToggle={() => void run('share', () => lib.setSharing(it, true, !it.subscribable),
                  it.subscribable ? t('config.library.noLongerFollowable') : t('config.library.followableNow'))} />
            ) : null}
          </Group>
          {canManage ? (
            <GhostBtn label={it.archived ? t('config.library.unarchive') : t('config.library.archive')} icon="folder" disabled={busy}
              help={it.archived ? t('config.library.unarchiveHelp') : t('config.library.archiveHelp')}
              onPress={() => void run('archive', () => lib.archive(it, !it.archived),
                it.archived ? t('config.library.unarchived', { name: it.name }) : t('config.library.archived', { name: it.name }))} />
          ) : null}
          <MoveItem ctx={ctx} it={it} canManage={canManage} />
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: C.card }
});
