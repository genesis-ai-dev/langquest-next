import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { phoneWords, RADIO_WORDS, SWITCH_PERMISSION_WORDS, switchNeedOf, type NearbySwitchHandle } from '../nearby/shareNearbyModel';
import { switchWords } from '../nearby/switchWords';
import { Group, Ico, Row, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space, TINT } from '../ui/theme';
import type { Ctx } from './ctx';

/**
 * The Share nearby switch's card, in the sheet the header's Share nearby button opens
 * (docs/decisions/2026-11-30-share-nearby-in-every-header.md): the switch itself, with its line
 * saying what it does now (`switchLineOf`), never a name the phone could not show elsewhere. When
 * the switch needs something of the person now (`switchNeedOf`), the line and why the phone will ask
 * are one paragraph under the switch, in the same card, with the button that does it: Give
 * permission, Open settings, or the radios to turn on. The sheet's title carries Experimental. A
 * phone only (useNearbySwitch.native.ts).
 */
export function NearbySwitchCard(props: { ctx: Ctx; handle: NearbySwitchHandle }) {
  const { ctx, handle } = props;
  const { line, step, iphone } = handle;
  const need = switchNeedOf(line, step);
  const words = phoneWords({ iphone });
  const said = switchWords(line, ctx.name);
  const why = need === 'permission' && step.t === 'explain' ? t(SWITCH_PERMISSION_WORDS[step.reason])
    : need === 'settings' ? t(words.settings)
      : need === 'radios' ? t('nearby.radios.title') : null;
  return (
    <Group>
      <Row icon="nearby" label={t('nearby.row')} {...(why === null ? { sub: said } : {})} help={t('nearby.switch.help')} role="switch" checked={handle.on}
        onPress={() => { void handle.set(!handle.on); }} last testID="nearby-switch" />
      {why === null ? null : (
        <View style={styles.need}>
          <Text style={txt.sm} testID="nearby-switch-need">{t('nearby.switchNeed.joined', { line: said, why })}</Text>
          {need === 'permission' ? (
            <SmallBtn label={t('nearby.switchNeed.allow')} tone="primary" help={t(words.allowHelp)} testID="nearby-switch-allow" onPress={() => { void handle.allow(); }} />
          ) : null}
          {need === 'settings' ? (
            <SmallBtn label={t('nearby.permission.openSettings')} help={t('nearby.permission.openSettingsHelp')} onPress={() => { void handle.openSettings(); }} />
          ) : null}
          {need === 'radios' && line.t === 'radios' ? line.off.map((r) => (
            <View key={r} style={styles.radio}>
              <Ico name="warning" size={20} color={TINT.amberText} />
              <Text style={[txt.sm, { flex: 1 }]}>{t(RADIO_WORDS[r])}</Text>
            </View>
          )) : null}
        </View>
      )}
    </Group>
  );
}

const styles = StyleSheet.create({
  need: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md },
  radio: { flexDirection: 'row', alignItems: 'center', gap: space.md }
});
