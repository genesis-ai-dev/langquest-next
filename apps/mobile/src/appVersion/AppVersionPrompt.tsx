import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatDayYear } from '../i18n/format';
import { GhostBtn, IconBtn, PrimaryBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { C, radius, space, type as T } from '../ui/theme';
import type { Offer } from './appVersionModel';

/**
 * Telling people to update (decisions.md 154). An older version than the
 * newest in the store shows a bar with Update, which opens the store page,
 * and a close button that hides it until a newer version comes out; once a
 * coming minimum passes this version, the bar says the day to update by. In
 * the week before that day the bar has no close button, and below the
 * minimum, until the third day with a connection, a bar says to update now
 * (docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md). Then
 * the whole screen says "Please update the app", and why:
 * the phone still sends its own work, but nothing new from the team reaches
 * it (syncGate.ts). Keep working closes the screen for this launch, and a
 * bar with Update stays.
 */
export function AppVersionPrompt(props: { offer: Offer; updateBy: number | null; onUpdate: () => void; onDismiss: () => void }) {
  const [keptWorking, setKeptWorking] = useState(false);
  // Below the minimum, before downloads stop: update now, with no close button.
  if (props.offer === 'grace') {
    return (
      <View style={styles.bar} testID="update-grace-bar">
        <Text style={styles.barText}>{t('appVersion.grace')}</Text>
        <GhostBtn label={t('appVersion.update')} help={t('appVersion.updateHelp')} onPress={props.onUpdate} full={false} />
      </View>
    );
  }
  // A week before the minimum rises past this version: the day to update by, with no close button.
  if (props.offer === 'due' && props.updateBy !== null) {
    return (
      <View style={styles.bar} testID="update-due-bar">
        <Text style={styles.barText}>{t('appVersion.due', { date: formatDayYear(props.updateBy) })}</Text>
        <GhostBtn label={t('appVersion.update')} help={t('appVersion.updateHelp')} onPress={props.onUpdate} full={false} />
      </View>
    );
  }
  if (props.offer === 'available') {
    return (
      <View style={styles.bar} testID="new-version-bar">
        <Text style={styles.barText}>{props.updateBy !== null ? t('appVersion.due', { date: formatDayYear(props.updateBy) }) : t('appVersion.available')}</Text>
        <GhostBtn label={t('appVersion.update')} help={t('appVersion.updateHelp')} onPress={props.onUpdate} full={false} />
        <IconBtn name="close" label={t('appVersion.dismiss')} help={t('appVersion.dismissHelp')} onPress={props.onDismiss} />
      </View>
    );
  }
  if (props.offer !== 'required') return null;
  // After Keep working, Update stays one tap away for the rest of the launch (UI audit, finding 119).
  if (keptWorking) {
    return (
      <View style={styles.bar} testID="update-required-bar">
        <Text style={styles.barText}>{t('appVersion.requiredBar')}</Text>
        <GhostBtn label={t('appVersion.update')} help={t('appVersion.updateHelp')} onPress={props.onUpdate} full={false} />
      </View>
    );
  }
  return (
    <View style={styles.cover} testID="update-required">
      <Text style={styles.title} accessibilityRole="header">{t('appVersion.required')}</Text>
      <Text style={styles.sub}>{t('appVersion.requiredSub')}</Text>
      <PrimaryBtn label={t('appVersion.update')} help={t('appVersion.updateHelp')} onPress={props.onUpdate} icon="download" />
      <GhostBtn label={t('appVersion.keepWorking')} help={t('appVersion.keepWorkingHelp')} onPress={() => setKeptWorking(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg,
    margin: space.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
    backgroundColor: C.bg
  },
  barText: { flex: 1, fontSize: T.sm, color: C.dark, fontWeight: '600' },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10, backgroundColor: C.card, justifyContent: 'center', padding: space.xl, gap: space.lg },
  title: { fontSize: T.xl, fontWeight: '700', color: C.dark, textAlign: 'center' },
  sub: { fontSize: T.base, color: C.muted, textAlign: 'center' }
});
