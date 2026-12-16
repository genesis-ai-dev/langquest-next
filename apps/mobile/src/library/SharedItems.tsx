import { followerItemId } from '@langquest-next/core';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Card, GhostBtn, PrimaryBtn, SectionLabel, Sheet, ShowMore, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { OrgLine } from '../verified/VerifiedSeal';
import type { SharedItem } from './model';
import type { useSharedItems } from './useLibrary';
import { space } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { STEP, withCount } from '../config/screenHelpers';
import { type Library, libraryAct } from './libraryAct';

/**
 * "From other organizations": what they share of one kind, with Follow
 * (when the owner allows it; a Sheet asks how) and Copy. Items this
 * organization already follows are listed with its own. Offline, the list
 * this phone saw last.
 */
export function SharedItems(props: {
  ctx: Ctx; lib: Library; shared: ReturnType<typeof useSharedItems>; canManage: boolean;
  detail?: (s: SharedItem) => ReactNode; use?: { label: string; onUse: (s: SharedItem) => void; disabled?: boolean; help?: string };
}) {
  const { ctx, lib, shared } = props;
  const [following, setFollowing] = useState<SharedItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(STEP);
  const rows = shared.rows.filter((s) => !lib.item(followerItemId(props.ctx.org.state?.library ?? {}, s.org_id, s.item_id))?.subscription?.active);

  async function follow(s: SharedItem, autoUpdate: boolean) {
    setFollowing(null);
    setBusy(true);
    await libraryAct(ctx, 'follow', () => lib.subscribe(s, autoUpdate),
      autoUpdate ? t('config.library.followingAuto', { name: s.name }) : t('config.library.followingManual', { name: s.name }));
    setBusy(false);
  }
  async function copy(s: SharedItem) {
    setBusy(true);
    await libraryAct(ctx, 'copy', () => lib.copy(s), t('config.library.copied', { name: s.name }));
    setBusy(false);
  }

  return (
    <>
      <SectionLabel label={withCount(t('config.library.fromOthers'), rows.length)} />
      {shared.error ? (
        <Card><Text style={txt.smMuted}>{shared.rows.length ? t('config.library.refreshFailed') : t('config.library.loadFailed')}</Text></Card>
      ) : null}
      {!shared.loaded ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('common.loading')}</Text>
        : rows.length === 0 && !shared.error ? <Card><Text style={txt.smMuted}>{t('config.library.nothingShared')}</Text></Card> : null}
      {rows.slice(0, n).map((s) => (
        <HelpRow key={`${s.org_id}/${s.item_id}`} of="library.sharedItem">
          <Card>
            <Text style={txt.h3}>{s.name}</Text>
            <OrgLine style={txt.xsStrong} text={`${s.org_name} · ${t('config.library.versions', { count: s.version_count })}`} orgName={s.org_name} orgId={s.org_id} />
            {s.description ? <Text style={txt.smMuted}>{s.description}</Text> : null}
            {props.detail?.(s)}
            {props.canManage || props.use ? (
              <View style={styles.actions}>
                {props.use ? <SmallBtn label={props.use.label} tone="primary" disabled={busy || props.use.disabled} help={props.use.help} onPress={() => props.use!.onUse(s)} /> : null}
                {props.canManage && s.subscribable ? <SmallBtn label={t('config.library.follow')} icon="link" disabled={busy} help={t('config.library.followHelp')} onPress={() => setFollowing(s)} /> : null}
                {props.canManage ? <SmallBtn label={t('common.copy')} icon="plus" disabled={busy} help={t('config.library.copyHelp')} onPress={() => void copy(s)} /> : null}
              </View>
            ) : null}
          </Card>
        </HelpRow>
      ))}
      <ShowMore remaining={rows.length - n} step={STEP} onMore={() => setN(n + STEP)} />

      <Sheet visible={following !== null} title={following ? t('config.library.followNamed', { name: following.name }) : t('config.library.follow')} onClose={() => setFollowing(null)}
        sub={following ? t('config.library.followSheetSub', { org: following.org_name }) : undefined}
        footer={<>
          <PrimaryBtn label={t('config.library.updateAutomatically')} help={t('config.library.updateAutomaticallyHelp')} onPress={() => following && void follow(following, true)} busy={busy} />
          <GhostBtn label={t('config.library.takeUpdatesMyself')} help={t('config.library.takeUpdatesMyselfHelp')} onPress={() => following && void follow(following, false)} />
        </>}>
        <Text style={txt.sm}>{t('config.library.followSheetBody')}</Text>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }
});
