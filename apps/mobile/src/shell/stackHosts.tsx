import { useContext, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationContext, type RouteProp } from '@react-navigation/native';
import { stopAudioPlayback } from '../audio/audioSession';
import { t } from '../i18n';
import { useListNames } from '../reference/useListNames';
import { PassageNotHere } from '../sync/offline';
import { EmptyState } from '../ui/kit';
import { C } from '../ui/theme';
import { FooterHeightContext, LayoutContext, PaneSelectionContext, type Layout, type OpenDetail } from '../ui/useLayout';
import { ScreenBoundary } from './boundaries';
import type { Ctx } from './ctx';
import { SCREEN_IDS, type ScreenId } from './flow';
import type { StackParams } from './nav';
import type { SplitSpec } from './panes';
import { ScreenScope } from './ScreenScope';
import { homeScreenFor } from './session';
import { CtxContext, FooterReportContext, PaneKeyContext } from './stackContexts';
import { usePassageReady } from './usePassageReady';

type HostProps = { route: RouteProp<StackParams, ScreenId> };
type PaneSlotProps = { route: { screen: ScreenId; key: string; params?: Record<string, string> }; ctx: Ctx; layout: Layout; open: OpenDetail | null };

/** What the shell draws each screen in: its host on the stack, and a split's list pane. */
export interface StackHosts {
  /** One per screen id, for the navigator's `Stack.Screen`. */
  hosts: Record<ScreenId, (props: HostProps) => React.JSX.Element | null>;
  /**
   * The list of a split, drawn left of the stack on a desktop-wide window
   * (decisions.md 55). Outside the navigator: the screen gets its route's
   * params as it would on the stack, and a ctx whose moves start from it.
   */
  PaneSlot: (props: PaneSlotProps) => React.JSX.Element;
}

/** Draws the host again when its screen shows again after another was over it, so what it read as it was drawn is read afresh. */
function useAgainOnReturn(): void {
  const navigation = useContext(NavigationContext);
  const [, again] = useState(0);
  useEffect(() => {
    if (!navigation) return;
    let covered = false;
    const off = navigation.addListener('blur', () => { covered = true; });
    const on = navigation.addListener('focus', () => { if (covered) again((n) => n + 1); covered = false; });
    return () => { off(); on(); };
  }, [navigation]);
}

/** The hosts for the app's screen table (`SCREENS` in App.tsx), made once when the app loads. */
export function stackHosts(screens: Record<ScreenId, (ctx: Ctx) => React.JSX.Element | null>): StackHosts {
  function hostFor(id: ScreenId) {
    const Screen = screens[id];
    function Host(props: HostProps) {
      const ctx = useContext(CtxContext);
      useAgainOnReturn();
      // Playback belongs to the screen it started on: leaving it (another screen pushed over it, or a tab
      // switched away) stops whatever was playing. Popping back unmounts the screen, and its players with it.
      // Heard from the navigation event, not from a render: a screen being frozen may never draw its blur.
      const navigation = useContext(NavigationContext);
      useEffect(() => navigation?.addListener('blur', stopAudioPlayback), [navigation]);
      const pane = useContext(PaneKeyContext);
      const report = useContext(FooterReportContext);
      const key = props.route.key;
      const onFooter = useMemo(() => (report ? (height: number) => report(key, height) : null), [report, key]);
      const ready = usePassageReady(ctx, props.route.params);
      // A language the app cannot name takes the language list's name once it comes, on every screen.
      useListNames();
      if (!ctx) return null;
      if (pane && props.route.key === pane.key) return <PaneEmpty spec={pane.empty} />;
      // A passage's screen waits the moment it takes to bring the passage in from the phone's disk, on the ground every
      // screen has, so it does not flash white as it slides in (2026-12-02).
      if (ready === 'waiting') return <View style={styles.screenGround} accessibilityLabel={t('common.loading')} />;
      // Offline, a passage the first download has not reached yet shows what its line knows (decisions.md 147).
      if (ready === 'notHere') return <PassageNotHere ctx={ctx} unitId={props.route.params?.['unitId'] ?? ''} />;
      // One boundary per screen (error-tracking): a crash in a study guide
      // never takes the recorder, or the rest of the app, down with it.
      return (
        <FooterHeightContext.Provider value={onFooter}>
          <ScreenBoundary screen={id} onBack={ctx.back} onHome={ctx.home}
            homeLabel={homeScreenFor(ctx.session) === 'my_work' ? t('shell.errors.goToMyWork') : t('shell.errors.goHome')}>
            {/* Help mode numbers only the showing screen's parts. */}
            <ScreenScope><Screen {...ctx} params={props.route.params ?? {}} /></ScreenScope>
          </ScreenBoundary>
        </FooterHeightContext.Provider>
      );
    }
    Host.displayName = `Host(${id})`;
    return Host;
  }
  const hosts = {} as StackHosts['hosts'];
  for (const id of SCREEN_IDS) hosts[id] = hostFor(id);

  /** Beside a list with nothing open: what tapping a row will show here. */
  function PaneEmpty(props: { spec: SplitSpec['empty'] | undefined }) {
    return (
      <View style={styles.paneEmpty}>
        {props.spec ? <EmptyState icon={props.spec.icon} title={props.spec.title} sub={props.spec.sub} /> : null}
      </View>
    );
  }

  function PaneSlot(props: PaneSlotProps) {
    const { screen, key, params } = props.route;
    // The same element as what is open beside it changes, which its rows hear of on their own (PaneSelectionContext).
    const host = useMemo(() => {
      const Host = hosts[screen];
      return <Host route={{ key, name: screen, params } as HostProps['route']} />;
    }, [screen, key, params]);
    return (
      <LayoutContext.Provider value={props.layout}>
        <PaneSelectionContext.Provider value={props.open}>
          <CtxContext.Provider value={props.ctx}>
            <View style={[styles.pane, { width: props.layout.contentWidth }]}>
              {/* The toast sits over the stack, so the list's footer does not move it. */}
              <FooterReportContext.Provider value={null}>
                {host}
              </FooterReportContext.Provider>
            </View>
          </CtxContext.Provider>
        </PaneSelectionContext.Provider>
      </LayoutContext.Provider>
    );
  }

  return { hosts, PaneSlot };
}

const styles = StyleSheet.create({
  pane: { borderRightWidth: StyleSheet.hairlineWidth, borderColor: C.border, backgroundColor: C.bg },
  paneEmpty: { flex: 1, backgroundColor: C.bg, justifyContent: 'center' },
  screenGround: { flex: 1, backgroundColor: C.bg }
});
