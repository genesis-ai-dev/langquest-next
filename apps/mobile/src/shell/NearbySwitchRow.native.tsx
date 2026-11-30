import { View } from 'react-native';
import { t } from '../i18n';
import { PERMISSION_WORDS, phoneWords, RADIO_WORDS, SWITCH_WORDS, type NearbySwitchHandle, type SwitchLine } from '../nearby/shareNearbyModel';
import { Card, Ico, Row, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space, TINT } from '../ui/theme';
import type { Ctx } from './ctx';

/**
 * The Share nearby switch's row, on Work and on Sync and offline
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md): the switch itself, labelled
 * experimental, its line saying what it does now (`switchLineOf`), never a name the phone could not
 * show elsewhere. A phone only (useNearbySwitch.native.ts); Work and Sync reach it through files
 * that are themselves for a phone.
 */
export function NearbySwitchRow(props: { ctx: Ctx; handle: NearbySwitchHandle; last?: boolean }) {
  const { ctx, handle } = props;
  return (
    <Row icon="swap" label={t('nearby.row')} sub={switchWords(handle.line, ctx.name)} help={t('nearby.switch.help')} role="switch" checked={handle.on}
      badge={t('nearby.experimental')} badgeTone="amber" onPress={() => { void handle.set(!handle.on); }} last={props.last} testID="nearby-switch" />
  );
}

/**
 * What the switch needs of the person, under its row: why the phone will ask and Allow, the
 * phone's settings where it will not ask again, or the radios to turn on. Nothing otherwise.
 */
export function NearbySwitchNeed(props: { handle: NearbySwitchHandle }) {
  const { line, step, iphone } = props.handle;
  const words = phoneWords({ iphone });
  if (line.t === 'permission' && step.t === 'explain') {
    return (
      <Card>
        <Text style={txt.sm}>{t(PERMISSION_WORDS[step.reason])}</Text>
        <SmallBtn label={t('nearby.permission.allow')} tone="primary" help={t(words.allowHelp)} onPress={() => { void props.handle.allow(); }} />
      </Card>
    );
  }
  if (line.t === 'settings') {
    return (
      <Card>
        <Text style={txt.sm}>{t(words.settings)}</Text>
        <SmallBtn label={t('nearby.permission.openSettings')} help={t('nearby.permission.openSettingsHelp')} onPress={() => { void props.handle.openSettings(); }} />
      </Card>
    );
  }
  if (line.t === 'radios') {
    return (
      <Card>
        <Text style={[txt.sm, { fontWeight: '700' }]}>{t('nearby.radios.title')}</Text>
        {line.off.map((r) => (
          <View key={r} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Ico name="warning" size={20} color={TINT.amberText} />
            <Text style={[txt.sm, { flex: 1 }]}>{t(RADIO_WORDS[r])}</Text>
          </View>
        ))}
      </Card>
    );
  }
  return null;
}

/** The switch's line in words: a teammate by name where the phone can name them, else "A teammate". */
function switchWords(line: SwitchLine, name: (profileId: string) => string): string {
  switch (line.t) {
    case 'off': return t(line.offline ? SWITCH_WORDS.off : SWITCH_WORDS.offOnline);
    case 'sharing': return t(SWITCH_WORDS.sharing, { name: line.with ? name(line.with) : t('nearby.aTeammate') });
    case 'level': return line.with ? t(SWITCH_WORDS.levelWith, { name: name(line.with) }) : t(SWITCH_WORDS.levelAll);
    case 'permission': return t(SWITCH_WORDS.permission);
    case 'settings': return t(SWITCH_WORDS.settings);
    case 'online': return t(SWITCH_WORDS.online);
    case 'radios': return t(SWITCH_WORDS.radios);
    case 'looking': return t(SWITCH_WORDS.looking);
    case 'on': return t(SWITCH_WORDS.on);
  }
}
