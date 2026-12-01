import { View } from 'react-native';
import { t } from '../i18n';
import { useDeliveryRefusals } from '../nearby/useDeliveryRefusals';
import { useLetInOffered } from '../nearby/useLetIn';
import { useNearbyOffered } from '../nearby/useNearby';
import { useNearbySwitch } from '../nearby/useNearbySwitch';
import { nearbyRowWords } from '../nearby/shareNearbyModel';
import { joinRows } from '../nearby/carriedApkModel';
import { useCarriedApk } from '../nearby/useCarriedApk';
import { Card, Group, Ico, Row } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space, TINT } from '../ui/theme';
import type { Ctx } from './ctx';
import { switchWords } from '../nearby/switchWords';

/**
 * Share nearby on the Sync screen of an Android phone or an iPhone (docs/nearby-sync-plan.md 5.8,
 * 5.10, section 7's phase 5): shown once this phone holds a certificate for the organization and a
 * discovery key for the language, labelled experimental. Where the organization has nearby on and
 * the phone does not hold them yet, it shows disabled, saying what is missing, rather than
 * vanishing: too many new phones for this account today, or a certificate not fetched yet
 * (`nearbyRowShown`, Carl 2026-11-19). Its line names its two jobs, teammates'
 * phones and a new person, where Share nearby offers Let someone in, else the first alone
 * (`nearbyRowWords`). The install file is on Ready for offline's list above it, not here (14.4).
 * Only Android lets someone in: on an iPhone `useLetIn` is its plain stub, so the row names
 * teammates alone. Below
 * Android 10, or without Bluetooth LE or (on Android) Wi-Fi Direct, it is disabled with a line
 * saying why, and keeps its `onPress` so help mode can explain it (Carl's answer 7). A
 * batch stamped far ahead names its author here too (5.4), whether or not the row shows, and so
 * does teammates' work the server refused whole when this phone delivered it, with the server's
 * reason (section 6).
 *
 * The Share nearby switch itself is in the sheet the header's Share nearby button opens
 * (NearbySwitchCard, docs/decisions/2026-11-30-share-nearby-in-every-header.md); the row here says
 * what it is doing. A phone with a cover has no switch, and shares from Share nearby after a press
 * each time. Each teammate, what this phone holds of their work and until when it shares with them
 * while LangQuest is open are on Share nearby, not here
 * (docs/decisions/2026-11-30-teammates-on-share-nearby.md).
 */
export function NearbyRow(props: { ctx: Ctx }) {
  const { ctx } = props;
  const { offered, whyNot } = useNearbyOffered(ctx);
  const letIn = useLetInOffered(ctx);
  // The Share nearby switch, on and off here as on Work, and online too, so it can be turned on before leaving (2026-11-29).
  const sw = useNearbySwitch(ctx);
  const words = nearbyRowWords(whyNot, letIn);
  // Give LangQuest to a new person, where Share nearby shows it: a new person may be let in and an install file exists (`joinRows`).
  const apk = useCarriedApk();
  const give = whyNot === null && joinRows(letIn, apk.needed).installFile;
  const farAhead = farAheadOf(ctx);
  const refusals = useDeliveryRefusals(ctx);
  return (
    <>
      {offered ? (
        // Two lines (Carl, 2026-11-30): Share nearby, saying what the switch in every header is doing, and giving
        // LangQuest to a new person where Share nearby would offer it. The switch itself is in the header.
        <Group>
          <Row icon="nearby" label={t('nearby.row')} sub={sw && whyNot === null ? switchWords(sw.line, ctx.name) : t(words.sub)} help={t(words.help)}
            badge={t('nearby.experimental')} badgeTone="amber" disabled={whyNot !== null} muted={whyNot !== null}
            onPress={() => ctx.go('share_nearby')} last={!give} testID="sync-share-nearby" />
          {give ? (
            <Row icon="send" label={t('nearby.giveRow')} sub={t('nearby.giveRowSub')} help={t('nearby.giveRowHelp')}
              onPress={() => ctx.go('give_app')} last testID="sync-give-app" />
          ) : null}
        </Group>
      ) : null}
      {farAhead.length > 0 ? (
        <Card>
          {farAhead.map((actorId) => (
            <View key={actorId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Ico name="warning" size={20} color={TINT.amberText} />
              <Text style={[txt.sm, { flex: 1 }]}>{t('nearby.farAhead', { name: ctx.name(actorId) })}</Text>
            </View>
          ))}
        </Card>
      ) : null}
      {refusals.length > 0 ? (
        <Card>
          {refusals.map((r) => (
            <View key={`${r.actorId} ${r.reason}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Ico name="flag" size={20} color={TINT.redText} />
              <Text style={[txt.sm, { flex: 1 }]}>{t('nearby.sync.deliveryRefused', { name: ctx.name(r.actorId), reason: r.reason })}</Text>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

/** Authors of batches stamped far ahead, once each, from the open language's client. */
function farAheadOf(ctx: Ctx): string[] {
  try {
    return [...new Set((ctx.language.nearby()?.client.nearbyFarAhead ?? []).map((f) => f.actorId))];
  } catch {
    return [];
  }
}
