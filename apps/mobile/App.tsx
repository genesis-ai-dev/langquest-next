import { HelpModeProvider } from './src/helpMode/helpMode';
import { useKeepHelpAudio } from './src/helpMode/useKeepHelpAudio';
import { usePrefetchLazyScreens } from './src/shell/usePrefetchLazyScreens';
import { languageReady, onLanguageReady } from './src/i18n/start';
import type { Session as AuthSession } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Ctx } from './src/shell/ctx';
import { UpdateBanner } from './src/appVersion/UpdateBanner';
import { useFirstLaunchUpdate } from './src/appVersion/useFirstLaunchUpdate';
import { useUpdateAtStart } from './src/appVersion/useUpdateAtStart';
import { AppVersionPrompt } from './src/appVersion/AppVersionPrompt';
import { useAppVersion } from './src/appVersion/useAppVersion';
import type { ScreenId } from './src/shell/flow';
import { lockPhonesToPortrait } from './src/shell/orientation';
import { installGlobalHandlers } from './src/diagnostics/report';
import { t } from './src/i18n';
import * as Account from './src/screens/account';
import * as Entry from './src/screens/entry';
import * as MapScreens from './src/screens/map';
import * as Onboarding from './src/screens/onboarding';
import * as Review from './src/screens/review';
import * as Translate from './src/screens/translate';
import * as Work from './src/screens/work';
import { lazyScreen } from './src/shell/lazyScreens';
import { StorageGate } from './src/web/storageGate';
import { onAuthChange, savedSignIn, serverConfigError } from './src/server/auth';
import { onUnlocked, signedInHere } from './src/server/lock';
import { afterAuthEvent, savedSession } from './src/session/authState';
import { identityOf } from './src/session/identityModel';
import { localOrgOf } from './src/server/localPerson';
import { useLocalPerson } from './src/shell/useLocalPerson';
import { useForgetLeftRecord } from './src/shell/useForgetLeftRecord';
import { useChainMembership } from './src/nearby/useChainMembership';
import { useFirstContact } from './src/nearby/useFirstContact';
import type { FirstContactView } from './src/session/firstContactModel';
import { noteAuthEvent } from './src/diagnostics/authDiag';
import { nearbyAfterAuthEvent } from './src/nearby/nearbySignOut';
import { backupAfterSignOut } from './src/backup/backupSignOut';
// Backups' words, on a phone from the start; the web's come with its Backup fold.
import './src/backup/backupWordsAtStart';
import { useBackupUpkeep } from './src/backup/useBackupUpkeep';
import { watchRenewals } from './src/server/renewalWatch';
import { watchStoppedRequests } from './src/server/stoppedRequests';
import { C } from './src/ui/theme';
import { useHeldInvite, type InviteHandle } from './src/invites/useHeldInvite';
import { useOrg } from './src/sync/useOrg';
import { useOsNetwork } from './src/sync/useOsNetwork';
import { useHandOvers } from './src/sync/useHandOvers';
import { isFromV2 } from './src/account/welcomeBack';
import { useOpenOrganization, type Arrival } from './src/shell/useOpenOrganization';
import { wireBase } from './src/shell/wiring';
import { AppCover } from './src/shell/AppCover';
import { AppLockGate } from './src/shell/AppLockGate';
import { ErrorBoundary, Fatal, Waiting } from './src/shell/boundaries';
import { OrgWork, type Who } from './src/shell/OrgWork';
import { stackHosts } from './src/shell/stackHosts';

// What the base folders need from folders above them (decisions.md 105), once, before anything draws.
wireBase();

// Screens that load the first time they are opened (src/shell/lazyScreens.tsx): one loader per module.
const loadAskSomeone = () => import('./src/screens/askSomeone');
const loadChecks = () => import('./src/screens/checks');
const loadConfig = () => import('./src/screens/config');
const loadContent = () => import('./src/screens/content');
const loadOrg = () => import('./src/screens/org');
const loadPassage = () => import('./src/screens/passage');
const loadReference = () => import('./src/screens/reference');
const loadStudy = () => import('./src/screens/study');
const loadReports = () => import('./src/screens/reports');
const loadSources = () => import('./src/screens/sources');
const loadGetReady = () => import('./src/screens/getReady');
const loadGlobalViewer = () => import('./src/screens/globalViewer');
const loadGuideEditor = () => import('./src/screens/guideEditor');
const loadNearby = () => import('./src/screens/nearby');
const loadOwnContent = () => import('./src/screens/ownContent');
const loadProfileEdit = () => import('./src/screens/profileEdit');
const loadSync = () => import('./src/screens/sync');

const SCREENS: Record<ScreenId, (ctx: Ctx) => React.JSX.Element | null> = {
  sign_in: Entry.SignIn, terms_privacy: Entry.TermsPrivacy, explore_home: Entry.ExploreHome, create_account: Entry.CreateAccount,
  scan_qr: Entry.ScanQr, forgot_password: Entry.ForgotPassword, new_password: Entry.NewPassword, vision: Entry.Vision, intent_chooser: Entry.IntentChooser, create_org: Entry.CreateOrg,
  request_access: Entry.RequestAccess, welcome: Onboarding.Welcome, welcome_back: Onboarding.WelcomeBack,
  my_work: Work.MyWork,
  status_home: MapScreens.StatusHome, map_home: MapScreens.MapHome, book_map: MapScreens.BookMap,
  passage_record: lazyScreen(loadPassage, 'PassageRecord'), version_detail: lazyScreen(loadPassage, 'VersionDetail'), review_detail: lazyScreen(loadPassage, 'ReviewDetail'),
  ask_someone: lazyScreen(loadAskSomeone, 'AskSomeone'),
  guest_review: Review.GuestReview, add_record: Review.AddRecord, review_capture: Review.ReviewCapture,
  study_guide: lazyScreen(loadStudy, 'StudyGuide'), study_step: lazyScreen(loadStudy, 'StudyStep'), guide_editor: lazyScreen(loadGuideEditor, 'GuideEditor'),
  workspace: Translate.Workspace, back_translation: Translate.BackTranslation,
  key_terms: lazyScreen(loadConfig, 'KeyTerms'), key_term_detail: lazyScreen(loadConfig, 'KeyTermDetail'), key_word_fields: lazyScreen(loadConfig, 'KeyWordFields'),
  shared_key_words: lazyScreen(loadConfig, 'SharedKeyWords'), shared_key_word: lazyScreen(loadConfig, 'SharedKeyWord'), own_content: lazyScreen(loadOwnContent, 'OwnContent'),
  inbox_home: Account.InboxHome, settings_home: Account.SettingsHome, profile_edit: lazyScreen(loadProfileEdit, 'ProfileEdit'),
  org_switcher: Account.OrgSwitcher, sign_out_confirm: Account.SignOutConfirm, delete_account: Account.DeleteAccount, sync_status: lazyScreen(loadSync, 'SyncStatus'),
  org_home: lazyScreen(loadOrg, 'OrgHome'), cluster_home: lazyScreen(loadOrg, 'ClusterHome'), language_home: lazyScreen(loadOrg, 'LanguageHome'),
  new_language: lazyScreen(loadOrg, 'NewLanguage'), members_list: lazyScreen(loadOrg, 'MembersList'), invite_member: lazyScreen(loadOrg, 'InviteMember'), invite_qr: lazyScreen(loadOrg, 'InviteQr'),
  edit_member: lazyScreen(loadOrg, 'EditMember'), check_editor: lazyScreen(loadChecks, 'CheckEditor'),
  roles_home: lazyScreen(loadConfig, 'RolesHome'), role_editor: lazyScreen(loadConfig, 'RoleEditor'), reference_home: lazyScreen(loadConfig, 'ReferenceHome'), material_editor: lazyScreen(loadConfig, 'MaterialEditor'),
  flows_home: lazyScreen(loadConfig, 'FlowsHome'), flow_editor: lazyScreen(loadConfig, 'FlowEditor'),
  templates_home: lazyScreen(loadContent, 'TemplatesHome'), template_editor: lazyScreen(loadContent, 'TemplateEditor'),
  book_structure: lazyScreen(loadContent, 'BookStructure'),
  reports_home: lazyScreen(loadReports, 'ReportsHome'), reports_language: lazyScreen(loadReports, 'ReportsLanguage'),
  reference_bibles: lazyScreen(loadReference, 'ReferenceBibles'), reference_source: lazyScreen(loadReference, 'ReferenceSource'), reference_guides: lazyScreen(loadReference, 'ReferenceGuides'),
  reference_coverage: lazyScreen(loadReference, 'ReferenceCoverage'), passage_reference: lazyScreen(loadReference, 'PassageReference'),
  bible_explore: lazyScreen(loadSources, 'BibleExplore'),
  get_ready: lazyScreen(loadGetReady, 'GetReady'),
  global_viewer: lazyScreen(loadGlobalViewer, 'GlobalViewer'),
  share_nearby: lazyScreen(loadNearby, 'ShareNearby'),
  let_someone_in: lazyScreen(loadNearby, 'LetSomeoneIn'),
  join_offline: lazyScreen(loadNearby, 'JoinOffline'),
  get_install_file: lazyScreen(loadNearby, 'GetInstallFile'),
  give_app: lazyScreen(loadNearby, 'GiveApp')
};

/** Each screen's host on the stack, and a split's list pane (src/shell/stackHosts.tsx). */
const STACK = stackHosts(SCREENS);

export default function App() {
  const [auth, setAuth] = useState<AuthSession | null | undefined>(undefined);
  // In a browser the chosen language's words arrive as a file; draw nothing until they have (src/i18n/start.ts).
  const [wordsReady, setWordsReady] = useState(languageReady);
  useEffect(() => onLanguageReady(() => setWordsReady(true)), []);
  useEffect(() => { installGlobalHandlers(); lockPhonesToPortrait(); }, []);
  // The first launch after install waits up to 5 s for the latest OTA update (decisions.md 153).
  const updateLooked = useFirstLaunchUpdate();
  // Then at each start, unless a teammate's starting copy is held, once a store build stops expo-updates looking by itself (2026-11-24).
  useUpdateAtStart(updateLooked);
  // Work people left unsent when they signed out of this phone goes as them (decisions.md 60).
  useHandOvers(auth === undefined ? undefined : auth?.user.id ?? null);
  // Who was signed in when supabase-js next speaks, for diagnostics of a sign-out the person did not choose.
  const authNow = useRef<AuthSession | null | undefined>(undefined);
  useEffect(() => { authNow.current = auth; }, [auth]);
  useEffect(() => {
    if (serverConfigError) return;
    let active = true;
    // Whoever this phone holds a sign-in for, renewable right now or not
    // (authState.ts, decision 87): offline, supabase-js reports no one once
    // the token is an hour old, and took half a minute to say so.
    const fromStorage = (s: AuthSession | null) => { if (active) setAuth((now) => (now === undefined ? s : now)); };
    savedSignIn().then((raw) => fromStorage(savedSession(raw)), () => fromStorage(null));
    const unsubscribe = onAuthChange((event, s) => {
      noteAuthEvent(event, authNow.current, s);
      // At any sign-out, chosen or forced by the server, nearby leaves no discovery key in the clear and no nearbyPeers (5.12).
      void nearbyAfterAuthEvent(event, authNow.current);
      // And no backup password or folder key stays for them (decisions.md 168 as amended, docs/backups.md).
      if (event === 'SIGNED_OUT' && authNow.current) void backupAfterSignOut(authNow.current.user.id);
      setAuth((now) => afterAuthEvent(now, event, s));
      // In by a password, a code or an invite: an older lock of theirs here is not theirs to come back to (decisions.md 168).
      if (event === 'SIGNED_IN' && s) void signedInHere(s.user.id);
    });
    // Back in from the lock on this phone: supabase-js has no event for that (decisions.md 168).
    const offUnlocked = onUnlocked((s) => setAuth(s));
    const unwatch = watchRenewals();
    const unwatchStops = watchStoppedRequests();
    return () => { active = false; unsubscribe(); offUnlocked(); unwatch(); unwatchStops(); };
  }, []);
  // "New version available", with the day to update by once a coming minimum passes this version; below it "Update now",
  // then from the third day with a connection "Please update the app" with downloads stopped (decisions.md 154,
  // docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md).
  const appVersion = useAppVersion(!!auth);
  // Someone let in offline works as a local person until first contact (docs/nearby-sync-plan.md 14.1, 5): read beside the sign-in.
  const local = useLocalPerson();
  // Its record goes once first contact is over and its person's session has gone from here (2026-12-16).
  useForgetLeftRecord(auth === undefined ? undefined : auth?.user.id ?? null, local);
  const who = identityOf(auth === undefined ? undefined : auth ? { id: auth.user.id, email: auth.user.email ?? null } : null, local);
  return (
    <SafeAreaProvider>
      {/* On Android, a disguised phone opens on its calculator or notepad, before sign-in and everything else (decisions.md 171). */}
      <AppCover>
      {/* On a phone, whoever turned the app lock on draws their pattern each time the app opens (decisions.md 253). */}
      <AppLockGate actorId={who === undefined ? undefined : who.signedIn ? who.actorId : null}>
      <SafeAreaView style={styles.root}>
        <StatusBar style="dark" />
        {/* One bar about updates at a time: the small update's line waits while any store version's bar shows (showsUpdateLine). */}
        <UpdateBanner hidden={!appVersion.showsUpdateLine} />
        <AppVersionPrompt offer={appVersion.offer} updateBy={appVersion.updateBy} onUpdate={appVersion.openStore} />
        {serverConfigError ? (
          <Fatal title={t('shell.errors.notConfigured')} detail={serverConfigError} />
        ) : !updateLooked || !who || !wordsReady ? (
          // Looking for an update, reading the saved sign-in, the local person or the words: the same spinner, not a blank screen.
          <Waiting label={t('common.loading')} />
        ) : (
          <ErrorBoundary>
            {/* Help mode: a ? on every screen's header; while on, taps explain (demo ADR-038). */}
            <HelpModeProvider>
            <StorageGate>
              {/* Keyed on the actor id: first contact keeps the local person's id, so nothing remounts then; a copy finishes before
                  the person is set (docs/nearby-sync-plan.md section 7, phase 6). */}
              <Shell key={who.actorId} actorId={who.actorId} email={who.email} signedIn={who.signedIn} serverSession={who.serverSession}
                local={who.local} fromV2={isFromV2(auth?.user)} />
            </StorageGate>
            </HelpModeProvider>
          </ErrorBoundary>
        )}
      </SafeAreaView>
      </AppLockGate>
      </AppCover>
    </SafeAreaProvider>
  );
}

/**
 * Which organization is open. An organization is the unit people switch
 * between: its own stream plus the open language's (decision 63).
 */
function Shell(props: Who) {
  // A local person's one organization is the one their chain names: the server's list is not theirs to ask yet.
  const { orgId, decided, selectionRevision, noOrganizations, askAgain, arrival, openOrganization } = useOpenOrganization(props.actorId, props.signedIn,
    props.serverSession ? null : localOrgOf(props.local));
  // The held invite is used here, above the organization, so opening the
  // organization it joined cannot interrupt it. It redeems through the server.
  const invite = useHeldInvite(props.serverSession ? props.actorId : null, openOrganization);
  // A local person's first contact, here for the same reason: the session it adopts must not remount what is open (14.1, 6).
  const firstContact = useFirstContact({ serverAs: props.serverSession ? props.actorId : null });
  // Backups' upkeep, for whoever is signed in, whatever is open: the organizations with backups on, a password
  // waiting for the account, and Android's kept folder (docs/backups.md). Here, not in the shell, so no folder ring grows.
  useBackupUpkeep({ actorId: props.actorId, signedIn: props.signedIn });
  // Just signed in on a new install: nothing chosen here, so the server is asked which organizations are theirs.
  if (!decided) return <Waiting label={t('shell.openingOrganization')} />;
  return <Workspace key={`${orgId}:${selectionRevision}`} {...props} orgId={orgId} noOrganizations={noOrganizations} askAgain={askAgain} openOrganization={openOrganization} invite={invite}
    firstContact={firstContact} arrival={arrival?.orgId === orgId ? arrival : null} />;
}

/**
 * One organization: its stream, and the languages it lists there. Until
 * the org fold is read (and, on a device that has never seen this org, until
 * the first sync has had its chance), which languages it has is unknown, so
 * nothing is opened yet.
 */
function Workspace(props: Who & { orgId: string | null; noOrganizations: boolean; askAgain: () => void; openOrganization: Ctx['openOrganization']; invite: InviteHandle; firstContact: FirstContactView;
  arrival: Arrival | null; }) {
  // A local person's membership is their chain's until the fold has any entry for them (docs/nearby-sync-plan.md 14.1, 5).
  const org = useChainMembership(useOrg(props.orgId, props.actorId), props.orgId, props.local);
  // Help audio waits for this organization's first sync, and Wi-Fi or a cable (src/helpMode/useKeepHelpAudio.ts).
  useKeepHelpAudio(org.settled, useOsNetwork().type);
  // So is fetching the screens that load when opened, on the web (src/shell/lazyScreens.tsx).
  usePrefetchLazyScreens(org.settled);
  const known = org.state !== null && (org.state.org !== null || org.settled);
  // An organization this phone has none of: its first sync, which takes seconds.
  if (!known) return <Waiting label={t('shell.openingOrganization')} />;
  // No organization: the screens still need an id for their keys; '' names none.
  return <OrgWork {...props} orgId={props.orgId ?? ''} org={org} stack={STACK} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.card }
});
