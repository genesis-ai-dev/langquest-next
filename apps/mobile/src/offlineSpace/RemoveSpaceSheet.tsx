import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatBytes, joinAnd } from '../i18n/format';
import { GhostBtn, PrimaryBtn, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import type { RemovalPlan } from './spaceModel';

/** Parts and passages named in the sheet at most, so its buttons stay on screen. */
const NAMED = 5;

/**
 * Before offline content is removed: what goes, by name and size, that the server keeps it, and which passages stay
 * because some of their work is on this device alone. With nothing that can go, it says so and offers no removal.
 */
export function RemoveSpaceSheet(props: { plan: RemovalPlan | null; busy: boolean; onClose: () => void; onRemove: () => void }) {
  const { plan } = props;
  const goes = !!plan && plan.bytes > 0;
  const size = formatBytes(plan?.bytes ?? 0);
  const more = (n: number) => t('offline.space.askMore', { count: n });
  const names = plan ? [...plan.stay.slice(0, NAMED), ...(plan.stay.length > NAMED ? [more(plan.stay.length - NAMED)] : [])] : [];
  return (
    <Sheet visible={!!plan} title={t('offline.space.askTitle', { name: plan?.name ?? '' })} onClose={props.onClose}
      footer={(
        <View style={{ gap: space.sm }}>
          {goes ? <PrimaryBtn label={t('offline.space.confirm', { size })} tone="red" icon="trash" busy={props.busy} onPress={props.onRemove} help={t('offline.space.removeHelp')} /> : null}
          <GhostBtn label={t('common.cancel')} onPress={props.onClose} full help={t('offline.space.cancelHelp')} />
        </View>
      )}>
      {plan ? (
        <>
          <Text style={txt.body}>
            {!goes ? t('offline.space.askNothing') : plan.passages > 0 ? t('offline.space.askWhat', { count: plan.passages, size }) : t('offline.space.askMaterial', { size })}
          </Text>
          {goes && plan.parts.length > 0 ? (
            <View style={styles.parts}>
              {plan.parts.slice(0, NAMED).map((p, i) => (
                <View key={`${i} ${p.name}`} style={styles.part}>
                  <Text style={[txt.sm, { flex: 1 }]}>{p.name}</Text>
                  <Text style={txt.smMuted}>{formatBytes(p.bytes)}</Text>
                </View>
              ))}
              {plan.parts.length > NAMED ? <Text style={txt.smMuted}>{more(plan.parts.length - NAMED)}</Text> : null}
            </View>
          ) : null}
          {goes ? <Text style={txt.body}>{t('offline.space.askServer')}</Text> : null}
          {plan.stay.length > 0 ? <Text style={[txt.body, { fontWeight: '600' }]}>{t('offline.space.askStay', { count: plan.stay.length, names: joinAnd(names) })}</Text> : null}
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  parts: { gap: space.xs, paddingLeft: space.md, borderLeftWidth: 2, borderColor: C.border },
  part: { flexDirection: 'row', gap: space.md }
});
