import { View } from 'react-native';
import { t } from '../i18n';
import { useNearbySwitch } from '../nearby/useNearbySwitch';
import { isOffline } from '../sync/uploadsModel';
import { Group, Row } from '../ui/kit';
import { space } from '../ui/theme';
import type { Ctx } from './ctx';
import { NearbySwitchNeed, NearbySwitchRow } from './NearbySwitchRow.native';

/**
 * The Share nearby switch on Work, while the phone is offline
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md): where a person without internet
 * looks first, so it is easy to turn on at a meetup and off after. Online it would only be clutter,
 * since the switch shares only without internet; Sync and offline keeps it, so it can be turned on
 * before leaving (Carl, 2026-11-29). Under it, Share nearby itself: who is nearby and what came
 * across. Nothing where the phone has no switch (useNearbySwitch).
 */
export function NearbyWorkCard(props: { ctx: Ctx }) {
  const { ctx } = props;
  const handle = useNearbySwitch(ctx);
  if (!handle || !isOffline(ctx.language.online)) return null;
  return (
    <View style={{ gap: space.md }}>
      <Group>
        <NearbySwitchRow ctx={ctx} handle={handle} />
        <Row icon="people" label={t('nearby.screenRow')} sub={t('nearby.screenRowSub')} help={t('nearby.rowHelp')} onPress={() => ctx.go('share_nearby')} last />
      </Group>
      <NearbySwitchNeed handle={handle} />
    </View>
  );
}
