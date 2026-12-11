import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { GhostBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { reportError } from '../diagnostics/report';
import { t } from '../i18n';
import type { ScreenId } from './flow';

/**
 * Whatever is wrong, the app says so. A release build has no redbox: an
 * uncaught error there is a white screen, which tells a tester on TestFlight
 * nothing and a developer less. Two backstops, because they catch different
 * moments: `serverConfigError` for a build that was assembled without its
 * configuration, and this boundary for anything thrown while rendering.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; id: string }> {
  override state: { error: Error | null; id: string } = { error: null, id: '' };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ id: reportError('app render', error) });
    void info;
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return <Fatal title={t('shell.errors.somethingWentWrong')} id={this.state.id} detail={this.state.error.stack ?? this.state.error.name} />;
  }
}

/**
 * A screen that failed to draw. Says what was kept before what went wrong,
 * gives an id to read to support, and offers a way out (error-tracking §3).
 */
export class ScreenBoundary extends Component<{ screen: ScreenId; onBack: () => void; onHome: () => void; homeLabel: string; children: ReactNode }, { error: Error | null; id: string }> {
  override state: { error: Error | null; id: string } = { error: null, id: '' };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error) {
    this.setState({ id: reportError(`screen ${this.props.screen}`, error) });
  }

  override render() {
    if (!this.state.error) return this.props.children;
    const reset = (then: () => void) => () => { this.setState({ error: null, id: '' }); then(); };
    return (
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.md, backgroundColor: C.bg, flexGrow: 1 }}>
        <Text style={txt.h2} accessibilityRole="header">{t('shell.errors.screenTitle')}</Text>
        <Text style={txt.body}>{t('shell.errors.safe')}</Text>
        <Text style={txt.smMuted} selectable>{t('shell.errors.tellCode', { code: this.state.id })}</Text>
        {/* help-ignore: the crash screen has no ? to turn help on */}
        <GhostBtn label={t('shell.errors.goBack')} icon="left" onPress={reset(this.props.onBack)} />
        {/* A viewer's home is Progress, not My Work (NAV-070). help-ignore: the crash screen has no ? to turn help on */}
        <GhostBtn label={this.props.homeLabel} icon="home" onPress={reset(this.props.onHome)} />
      </ScrollView>
    );
  }
}

/**
 * Something the first screen needs is not in yet: the launch spinner, never an empty view. After a first install
 * and sign-in, asking for this account's organizations and its first sync take seconds (test/launchSpinner.test.ts).
 * `over` covers what is under it, and only it, for a screen reader too.
 */
export function Waiting(props: { label: string; over?: boolean }) {
  return (
    <View style={[props.over ? StyleSheet.absoluteFill : null, styles.root, styles.waiting]} accessible accessibilityViewIsModal={!!props.over}
      accessibilityLabel={props.label}>
      <ActivityIndicator size="large" color={C.muted} />
    </View>
  );
}

/** A message a tester can read out over a call, and a developer can act on. */
export function Fatal(props: { title: string; detail: string; id?: string }) {
  return (
    <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.md }}>
      <Text style={txt.h3}>{props.title}</Text>
      <Text style={txt.body}>{t('shell.errors.safe')}</Text>
      {props.id ? <Text style={txt.smMuted} selectable>{t('shell.errors.codeForTeam', { code: props.id })}</Text> : null}
      <Text style={txt.xs} selectable>{props.detail}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.card },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center' }
});
