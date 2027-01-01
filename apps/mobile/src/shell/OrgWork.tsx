import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { recordUserEvent } from '../account/accountData';
import { GlobalViewerLink } from '../account/GlobalViewerLink';
import { useAccountSync, useDisplayNames, useProfileName } from '../account/useAccount';
import { useGlobalViewer, useGlobalViewerNames } from '../account/useGlobalViewer';
import { useKnownLanguages } from '../account/useKnownLanguages';
import { useWelcomeBack } from '../account/useWelcomeBack';
import { hasWelcome } from '../account/welcomeBack';
import { FeedbackHost } from '../feedback/FeedbackSheet';
import { t } from '../i18n';
import type { InviteHandle } from '../invites/useHeldInvite';
import { useLibraryFollow, useTranslatorReview } from '../library/useLibraryFollow';
import { useBlocks } from '../moderation/useModeration';
import { useNearbyButton } from '../nearby/useNearbySwitch';
import { LanguageRemovedBanner, OrgRemovedBanner } from '../org/lazyRemoval';
import type { LocalPerson } from '../server/localPerson';
import { maySwitchPersona } from '../session/dev';
import type { FirstContactView } from '../session/firstContactModel';
import { ReadOnlyContext } from '../session/useReadOnly';
import { useSourceOffline } from '../sources/useSourceOffline';
import { useHelpsAhead } from '../helps/useHelpsAhead';
import { useOpenMedia } from '../reference/useOpenMedia';
import { StudyPrefetch } from '../study/StudyPrefetch';
import { BookDownloadWatch } from '../sync/BookDownloadWatch';
import { LostFilesAlert } from '../sync/lostFiles';
import { SyncEffects } from './SyncEffects';
import { syncTitle } from '../sync/offersOffline';
import { SyncIndicator } from '../sync/SyncIndicator';
import { useLanguage } from '../sync/useLanguage';
import { useNoneKept } from '../sync/useNoneKept';
import type { OrgHandle } from '../sync/useOrg';
import { SyncStatusContext } from '../sync/useSyncStatus';
import { HeaderExtraContext } from '../ui/headerExtra';
import { frame, layoutKind } from '../ui/layout';
import { C, space } from '../ui/theme';
import { LayoutContext, type Layout, type OpenDetail } from '../ui/useLayout';
import { PeopleContext } from '../ui/usePerson';
import { chromeVisible, showsGlobalViewerLink, TASK_SCREENS } from './chromeModel';
import type { Ctx } from './ctx';
import { DevMenu } from './DevMenu';
import { FirstScreenWait } from './FirstScreenWait';
import { MAP_SCREENS, PASSAGE_READING, SCREEN_IDS, TAB_SCREENS, titleFor, titleOf, type ScreenId } from './flow';
import { HeaderNearby } from '../nearby/HeaderNearby';
import { navRef, type StackParams } from './nav';
import { NavChrome } from './NavChrome';
import { NearbyWhileOpen } from './NearbyWhileOpen';
import { paneFor } from './panes';
import { awaitingFirstScreen } from './routingModel';
import { deriveSession, foldsSettled, homeScreenFor, tabsFor, type TabId } from './session';
import { CtxContext, FooterReportContext, PaneKeyContext, RecentPassagesContext } from './stackContexts';
import type { StackHosts } from './stackHosts';
import { ToastHost } from './ToastHost';
import { useActions } from './useActions';
import { useAppLockSignOut } from './useAppLockSignOut';
import { useDetails } from './useDetails';
import { useInbox } from '../account/useInbox';
import { usePhoneAlerts } from '../notifications/usePhoneAlerts';
import { useIncoming } from './useIncoming';
import { useNav } from './useNav';
import { useNavActions } from './useNavActions';
import { useOnboarding } from './useOnboarding';
import type { Arrival } from './useOpenOrganization';
import { usePassagesInMemory } from './usePassagesInMemory';
import { useReadOnlyHandles } from './useReadOnlyHandles';
import { useRecentPassages } from './useRecentPassages';
import { useRootBack } from './useRootBack';
import { useRouting } from './useRouting';
import { useTestProbes } from './useTestProbes';
import { useWorkingLanguage } from './useWorkingLanguage';

const IS_DEV = __DEV__;
const NO_PARAMS: Record<string, string> = {};
const markJoined: Ctx['markJoined'] = (actorId) => AsyncStorage.setItem(`joined:${actorId}`, '1');
const Stack = createNativeStackNavigator<StackParams>();

/**
 * Who is on the phone, as the shell and everything under it take it (docs/nearby-sync-plan.md
 * 14.1, 5 "Identity"): `signedIn` for routing, tabs and chrome, and `serverSession` for anything
 * that calls the server, which a local person waits for until first contact while their work goes on.
 */
export interface Who { actorId: string; email: string | null; signedIn: boolean; serverSession: boolean; local: LocalPerson | null; fromV2: boolean }

/**
 * The organization with one language open (decision 63). Each language is
 * its own stream: this phone syncs the organization's and the open
 * language's, and a screen about another language opens that one, in
 * place, without leaving the screen.
 */
export function OrgWork(props: Who & {
  orgId: string; noOrganizations: boolean; askAgain: () => void; org: OrgHandle; openOrganization: Ctx['openOrganization']; invite: InviteHandle; firstContact: FirstContactView; arrival: Arrival | null;
  /** Each screen's host on the stack, and a split's list pane, made once from App.tsx's screen table (stackHosts.tsx). */
  stack: StackHosts }) {
  const liveOrg = props.org;
  const nav = useNav({ screen: 'sign_in' });
  // A Global Viewer whose access is on reads every organization, as a Viewer (decisions.md 158).
  const globalViewer = useGlobalViewer(props.actorId, props.serverSession).access;
  const { languageId, setLanguage, languages } = useWorkingLanguage(liveOrg.state, props.actorId, props.orgId, nav.current.params?.['languageId'],
    globalViewer === 'on');
  const liveLanguage = useLanguage(props.orgId, languageId, props.actorId, liveOrg.membershipEpoch);
  useNoneKept(liveLanguage);
  usePassagesInMemory(liveLanguage, nav.current.params?.['unitId']);
  useAccountSync(props.actorId);
  useProfileName(props.actorId, props.email);
  const blocks = useBlocks(props.actorId);
  // Read names again when someone joins, or a new member shows as a placeholder until restart.
  // Keyed on the state, not its members: the fold adds members in place (OrgHandle.state).
  const memberIds = useMemo(() => Object.keys(liveOrg.state?.members ?? {}).sort().join(','), [liveOrg.state]);
  // A member still without a name (the directory read before they joined, or before this account did) is asked for
  // again a few times, further apart each time (LAN-129).
  const [askedAgain, setAskedAgain] = useState(0);
  const people = useDisplayNames(props.actorId, `${memberIds}#${askedAgain}`);
  const unnamed = useMemo(() => memberIds.split(',').some((id) => id && id !== props.actorId && !(id in people)), [memberIds, people, props.actorId]);
  useEffect(() => {
    if (!unnamed || askedAgain >= 4) return;
    const timer = setTimeout(() => setAskedAgain((n) => n + 1), 15_000 * (askedAgain + 1));
    return () => clearTimeout(timer);
  }, [unnamed, askedAgain]);
  const [devOpen, setDevOpen] = useState(false);
  // Asks the server whether this account was welcomed elsewhere; a local person has no account to ask about yet.
  const onboarding = useOnboarding(props.actorId, props.serverSession);
  // Someone from v2 is welcomed back to their work instead (demo ADR-043).
  const welcomeBack = useWelcomeBack(props.actorId, props.fromV2 && props.serverSession && onboarding.loaded && !onboarding.welcomed);
  const isLocal = !props.serverSession && props.local !== null;
  // Whether the server has said which team is theirs: the list's answer, or the open organization's (LAN-656).
  const teamAnswered = props.orgId ? liveOrg.answered : props.noOrganizations;
  const session = useMemo(
    () => deriveSession(props.actorId, props.email, onboarding.welcomed, liveOrg.state, languageId, hasWelcome(welcomeBack.data), globalViewer, isLocal, teamAnswered),
    [props.actorId, props.email, onboarding.welcomed, liveOrg.state, languageId, welcomeBack.data, globalViewer, isLocal, teamAnswered]
  );
  // A read-only session (a Global Viewer looking in) writes nothing, from any screen or hook (readOnly.ts).
  const { readOnly } = session;
  const { org: current, language } = useReadOnlyHandles(readOnly, liveOrg, liveLanguage);
  const { chosen, loaded } = useKnownLanguages(props.actorId);
  const media = useOpenMedia(current, language, chosen, loaded && props.serverSession && !readOnly);
  const org = useMemo(() => ({ ...current, media }), [current, media]);
  // Members' names, which a Global Viewer's own directory does not hold.
  const viewedNames = useGlobalViewerNames(props.orgId, session.viewingAsGlobalViewer);
  // Languages follow the library versions their template and flow are at (docs/library.md).
  useLibraryFollow(language, org, session);
  useTranslatorReview(org, session);
  // Sources phones may keep follow the offline scope (docs/reference-material.md).
  useSourceOffline(language, org, session);
  // Their notes, dictionaries and Bible Brain text too (helps/useHelpsAhead.ts, docs/offline-content-plan.md section 8).
  useHelpsAhead(language, org, session);

  const { recent, remember } = useRecentPassages(props.actorId, props.orgId);
  const details = useDetails();
  const { toast, act, registerToast } = useActions(language);
  // Names: the signed-in person is always "you" (CORE-6).
  const name = useCallback((id: string, lower = false) => {
    if (id === props.actorId) return lower ? t('shell.youInSentence') : t('common.you');
    // A person whose name this account cannot see is "someone", never their picture's colour and shape (LAN-129).
    return people[id] ?? viewedNames[id] ?? t(lower ? 'shell.person.someoneInSentence' : 'shell.person.someone');
  }, [people, viewedNames, props.actorId]);
  const inbox = useInbox({ language, actorId: props.actorId, orgId: props.orgId, session, blocks, signedIn: props.serverSession });
  // The bell's number on the app icon too (iPhone), and the app's language for the words of a phone's alerts.
  usePhoneAlerts(inbox.unread);

  const { goFrom, go, openPassage, openTask } = useNavActions({ nav, session, toast, remember });
  useRouting({
    nav, session, signedIn: props.signedIn, actorId: props.actorId, orgId: props.orgId, noOrganizations: props.noOrganizations, arrival: props.arrival, openTask, setLanguage,
    loaded: foldsSettled(org.state !== null && org.settled, language.state !== null, props.noOrganizations),
    ready: onboarding.loaded && welcomeBack.loaded, welcomedLate: onboarding.welcomedLate
  });
  const homeIsWork = homeScreenFor(session) === 'my_work';
  const { invite, firstContact } = props;
  // Links still open screens for a local person; asking "Join as you?" and the Inbox's pushes wait for a server session.
  useIncoming({
    nav, invite, signedIn: props.serverSession, guest: session.isGuest, onboardingLoaded: onboarding.loaded, actorId: props.actorId, orgId: props.orgId,
    homeIsWork, toast, openTask, openOrganization: props.openOrganization
  });
  useTestProbes({ org, language, languageId, orgId: props.orgId, go, openTask });
  const canSwitchPersona = maySwitchPersona(props.email, IS_DEV);

  const navReset = nav.reset;
  const home = useCallback(() => navReset({ screen: homeScreenFor(session) }), [navReset, session]);
  // Android's Back for the whole app, and a Back arrow with nothing under it: to the first screen (useRootBack.ts).
  // Here, not in a child: this component's effects run after the navigator's, so its listener is asked first.
  const backFromRoot = useRootBack(nav, session, toast);
  const navBack = nav.back;
  const back = useCallback(() => { if (navRef.isReady() && navRef.canGoBack()) navBack(); else backFromRoot(); }, [navBack, backFromRoot]);
  const acceptTerms = useCallback((actorId = props.actorId) => recordUserEvent(actorId, 'v1.TermsAccepted'), [props.actorId]);
  const openDev = useCallback(() => setDevOpen(true), []);
  const inboxView = useMemo(
    () => ({ updates: inbox.updates, unread: inbox.unread, unreadStale: inbox.unreadStale, waiting: inbox.waiting, isRead: inbox.isRead, markRead: inbox.markRead, seeAll: inbox.seeAll }),
    [inbox.updates, inbox.unread, inbox.unreadStale, inbox.waiting, inbox.isRead, inbox.markRead, inbox.seeAll]
  );
  const { data: welcomeData, refresh: refreshWelcome } = welcomeBack;
  const welcomeView = useMemo(() => (hasWelcome(welcomeData) ? { data: welcomeData, refresh: refreshWelcome } : null), [welcomeData, refreshWelcome]);
  const { markWelcomed } = onboarding;
  const { openOrganization } = props;
  // One object until something a screen reads changes: the sync's ticking status is not in it (useSyncStatus.ts),
  // and the native stack keeps every screen below the top mounted, so each new `ctx` redraws all of them. Nor is where
  // the stack is: a screen's `params` are its own route's (stackHosts.tsx), and opening one redraws no other.
  const ctx: Ctx = useMemo(() => ({
    language,
    org,
    session,
    params: NO_PARAMS,
    go,
    back,
    home,
    languageId,
    setLanguage,
    languages,
    act,
    toast,
    details,
    openPassage,
    name,
    blocks,
    inbox: inboxView,
    ...(welcomeView ? { welcomeBack: welcomeView } : {}),
    markWelcomed,
    acceptTerms,
    markJoined,
    invite,
    firstContact,
    openOrganization,
    openDev,
    isDev: IS_DEV,
    canSwitchPersona
  }), [language, org, session, go, back, home, languageId, setLanguage, languages, act, toast, details, openPassage,
    name, blocks, inboxView, welcomeView, markWelcomed, acceptTerms, invite, firstContact, openOrganization, openDev, canSwitchPersona]);
  // The app lock's Forgot? signs out as Sign Out does (decisions.md 253).
  useAppLockSignOut(ctx);
  const syncSources = useMemo(() => ({ language: language.syncStatus, org: org.syncStatus }), [language.syncStatus, org.syncStatus]);

  const screen = nav.current.screen;
  // A Global Viewer looking in has a link in every header: where they are, and the way to another
  // organization. It opens the Global Viewer screen as the tabs open theirs, as chrome (decision 71 amended).
  // In an organization of their own too, and before the code is entered: it is also where the code goes.
  const showLink = showsGlobalViewerLink(globalViewer, !!org.state?.org);
  const viewingName = session.viewingAsGlobalViewer ? org.state?.org?.value.name ?? '' : '';
  const navPush = nav.push;
  // The header's sync cloud and Share nearby open their screens from wherever they are, as chrome, like a tab (decisions.md 166).
  const openChrome = useCallback((screen: ScreenId, params?: Record<string, string>) => {
    if (navRef.isReady() && navRef.getCurrentRoute()?.name !== screen) navPush(params ? { screen, params } : { screen });
  }, [navPush]);
  // Every header also has the sync status and then the Share nearby button, on a phone where the switch exists, which
  // open Sync and offline and Share nearby from wherever they are, as chrome. They come before the screen's own button
  // (the bell) and the ? (docs/decisions/2026-11-30-share-nearby-in-every-header.md).
  const statusShown = props.signedIn && !session.hasNoOrg && !!languageId;
  // The Share nearby button is read here once for every header, and again when the screen on top changes: a header
  // drawn for a new screen has it from its first frame, so its title does not move as the screen opens (2026-12-02).
  const nearbyButton = useNearbyButton(ctx, nav.current.key);
  const headerExtra = useMemo(() => (!showLink && !statusShown ? null : (
    <>
      {showLink ? <GlobalViewerLink orgName={viewingName} onPress={() => openChrome('global_viewer')} /> : null}
      {statusShown ? <SyncIndicator ctx={ctx} language={language} onPress={() => openChrome('sync_status')} /> : null}
      {statusShown ? <HeaderNearby ctx={ctx} state={nearbyButton} onOpen={() => openChrome('share_nearby')} /> : null}
    </>
  )), [showLink, viewingName, openChrome, statusShown, ctx, language, nearbyButton]);
  // Phone, tablet or desktop by the window's width alone (decisions.md 55).
  const { width } = useWindowDimensions();
  const kind = layoutKind(width);
  const wide = kind !== 'phone';
  const showTabs = props.signedIn && !session.hasNoOrg && chromeVisible(kind, screen);
  // Reports is a wide window's section (decisions.md 57): a window made narrow while
  // on it has no tab to leave by, so it goes home (RPT-002).
  useEffect(() => {
    if (kind === 'phone' && (screen === 'reports_home' || screen === 'reports_language')) nav.reset({ screen: homeScreenFor(session) });
  }, [kind, screen, nav, session]);
  const tabs = tabsFor(session, { forYou: inbox.forYou, unread: inbox.unread, unreadStale: inbox.unreadStale }, { wide });
  // The lit tab is the one you came from (the bottom of the stack), so a
  // passage opened from My Work stays under My Work.
  const bottom = nav.stack[0]?.screen;
  const activeTab: TabId = tabs.find((t) => t.screen === screen)?.id
    ?? tabs.find((t) => t.screen === bottom)?.id
    ?? ([...MAP_SCREENS, ...PASSAGE_READING].includes(screen) ? 'map' : 'manage');
  const navChrome = (variant: 'bar' | 'rail' | 'sidebar') => (
    <NavChrome variant={variant} tabs={tabs} active={activeTab} onSelect={(t) => { if (screen !== t.screen) nav.reset({ screen: t.screen }); }}
      {...(org.state?.org?.value.name ? { orgName: org.state.org.value.name } : {})} actorId={props.actorId} />
  );

  // A list and what it opened, side by side on a desktop-wide window (panes.ts).
  const found = kind === 'desktop' ? paneFor(nav.stack) : null;
  const listKey = found?.list.key;
  const split = found && listKey ? { ...found, list: { ...found.list, key: listKey } } : null;
  const box = frame(width, { chrome: wide && showTabs, split: !!split });
  const isSplit = !!split;
  // A desktop's sidebar names the organization at its top, so headers beside it leave the name out.
  const orgInChrome = kind === 'desktop' && showTabs;
  const stackLayout = useMemo((): Layout => ({ kind, contentWidth: box.detailWidth, role: isSplit ? 'detail' : 'single', orgInChrome }),
    [kind, box.detailWidth, isSplit, orgInChrome]);
  const paneLayout = useMemo((): Layout => ({ kind, contentWidth: box.paneWidth, role: 'list', orgInChrome }), [kind, box.paneWidth, orgInChrome]);
  const splitKey = split?.list.key;
  const splitEmpty = split?.empty;
  const paneKey = useMemo(() => (splitKey !== undefined ? { key: splitKey, ...(splitEmpty ? { empty: splitEmpty } : {}) } : null),
    [splitKey, splitEmpty]);
  // Kept as the detail beside it changes, so opening one row after another does not redraw the list.
  const { fromRoute } = nav;
  const paneScreen = split?.list.screen;
  const paneParams = split?.list.params;
  const paneCtx = useMemo((): Ctx | null => (paneScreen && splitKey !== undefined ? {
    ...ctx,
    params: paneParams ?? NO_PARAMS,
    go: (to, params) => goFrom(paneScreen, splitKey, to, params),
    back: () => fromRoute(splitKey, 'back', paneParams ? { screen: paneScreen, params: paneParams } : { screen: paneScreen }),
    openPassage: (unitId, inLanguage, extra) => {
      remember(unitId, inLanguage);
      goFrom(paneScreen, splitKey, 'passage_record', { unitId, languageId: inLanguage, ...extra });
    }
  } : null), [ctx, paneScreen, splitKey, paneParams, goFrom, fromRoute, remember]);
  // The toast sits over the content, just above the top screen's footer, so it never covers its buttons.
  const [footers, setFooters] = useState<Record<string, number>>({});
  const reportFooter = useCallback((key: string, height: number) => {
    setFooters((f) => (f[key] === height ? f : { ...f, [key]: height }));
  }, []);
  const topKey = nav.stack[nav.stack.length - 1]?.key;
  const toastAbove = (topKey ? footers[topKey] ?? 0 : 0) + space.lg;
  const toastHost = (bottom: number) => <ToastHost register={registerToast} bottom={bottom} />;
  const openDetail: OpenDetail | null = split?.detail ? { screen: split.detail.screen, params: split.detail.params ?? {} } : null;
  const { PaneSlot } = props.stack;

  return (
    <View style={{ flex: 1 }}>
      <ReadOnlyContext.Provider value={readOnly}>
      <SyncStatusContext.Provider value={syncSources}>
      <SyncEffects orgId={props.orgId} orgPulled={org.pulled} refused={language.refused}
        actorId={props.actorId} signedIn={props.serverSession} org={liveOrg.state} languageId={languageId} online={liveLanguage.online} />
      <PeopleContext.Provider value={people}>
      <HeaderExtraContext.Provider value={headerExtra}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {wide && showTabs ? navChrome(kind === 'tablet' ? 'rail' : 'sidebar') : null}
          {split && paneCtx ? <PaneSlot key={split.list.key} route={split.list} ctx={paneCtx} layout={paneLayout} open={openDetail} /> : null}
          <LayoutContext.Provider value={stackLayout}>
          <PaneKeyContext.Provider value={paneKey}>
          <FooterReportContext.Provider value={reportFooter}>
          <CtxContext.Provider value={ctx}>
          <RecentPassagesContext.Provider value={recent}>
            <StudyPrefetch ctx={ctx} />
            {/* A book's download follows its files and the connection on every screen, and says once when one kept for later finished. */}
            <BookDownloadWatch ctx={ctx} />
            {/* Sharing with teammates nearby while LangQuest is open and offline, on a phone only (docs/nearby-sync-plan.md 15.6). */}
            <NearbyWhileOpen ctx={ctx} />
            {/* Its own box, so the native stack ends where the tab bar begins
                rather than drawing screens underneath it. */}
            <View style={{ flex: 1, overflow: 'hidden' }}>
            {/* The open organization is removed: who did it, Switch Organization and Restore, above every tab's screen
                (docs/decisions/2026-12-03-an-admin-removes-an-organization.md). */}
            {showTabs ? <OrgRemovedBanner org={ctx.org} actorId={props.actorId} name={ctx.name} onSwitch={() => openChrome('org_switcher')} toast={ctx.toast} /> : null}
            {/* The open language is removed: who did it, and Restore (docs/decisions/2026-12-03-an-admin-removes-a-language.md). */}
            {showTabs ? <LanguageRemovedBanner org={ctx.org} languageId={ctx.language.languageId} actorId={props.actorId} name={ctx.name} toast={ctx.toast} /> : null}
            <NavigationContainer ref={navRef} onReady={nav.onReady} onStateChange={nav.onStateChange}
              documentTitle={{ formatter: (_options, route) => (!route ? 'LangQuest' : route.name === 'sync_status' ? titleOf(syncTitle()) : titleFor(route.name as ScreenId)) }}>
              <Stack.Navigator
                initialRouteName={nav.initial.screen}
                // Screens under the top one are frozen: they keep their state but skip renders until shown again (react-native-screens).
                screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, freezeOnBlur: true, contentStyle: { backgroundColor: C.bg } }}
              >
                {SCREEN_IDS.map((id) => (
                  // Tab-level screens are only ever reached by reset, so they
                  // crossfade like a tab switch; everything else slides like a
                  // push. On a wide window everything crossfades: the stack's
                  // box moves as a pane comes and goes, and a slide across it reads as a jump.
                  <Stack.Screen key={id} name={id} component={props.stack.hosts[id]} options={{ animation: wide || TAB_SCREENS.includes(id) ? 'fade' : 'default', fullScreenGestureEnabled: !TASK_SCREENS.includes(id) }} />
                ))}
              </Stack.Navigator>
            </NavigationContainer>
            {/* Signed in but not yet routed: the spinner, not the Sign In the stack starts on (routingModel.ts awaitingFirstScreen).
                Over the stack, not instead of it, so the navigator is ready for routing's reset. */}
            {awaitingFirstScreen(props.signedIn, screen) ? (
              <FirstScreenWait teamUnknown={session.teamUnknown} onTryAgain={props.orgId ? () => void liveOrg.sync() : props.askAgain}
                onSignOut={() => navPush({ screen: 'sign_out_confirm' })} />
            ) : null}
            {toastHost(toastAbove)}
            {/* Feedback from help mode, in the strip a screen leaves at its foot (decisions.md 145). */}
            {/* A local person's feedback waits on the phone as a signed-out person's does, and goes as theirs after first contact. */}
            <FeedbackHost ctx={ctx} screen={screen} signedIn={props.serverSession} />
            </View>
          </RecentPassagesContext.Provider>
          </CtxContext.Provider>
          </FooterReportContext.Provider>
          </PaneKeyContext.Provider>
          </LayoutContext.Provider>
        </View>
        {!wide && showTabs ? navChrome('bar') : null}
      </HeaderExtraContext.Provider>
      </PeopleContext.Provider>
      </SyncStatusContext.Provider>
      </ReadOnlyContext.Provider>
      {/* Files this device deleted behind the app's back (decisions.md 92): over every screen until seen. */}
      <LostFilesAlert state={language.state} whatWere={language.blobs.lost} />
      {canSwitchPersona ? (
        <DevMenu open={devOpen} onClose={() => setDevOpen(false)} language={language} org={org} currentEmail={props.email} actorId={session.actorId} isOwner={session.role === 'owner'} isDev={IS_DEV} jump={(s) => nav.reset({ screen: s })} />
      ) : null}
    </View>
  );
}
