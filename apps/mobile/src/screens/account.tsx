// The Inbox and the Me tab. Ports the demo's src/screens/account.tsx
// (InboxHomeScreen, SettingsHomeScreen, OrgSwitcherScreen,
// SignOutConfirmScreen; its ProfileEditScreen is profileEdit.tsx, Edit Account, LAN-304); Settings is Me in the simple
// redesign (decision 71; ng-langquest-ux src/simple/translator.tsx, Me), with
// every setting on it since More settings was folded in (decision 71, amended
// 2026-12-01). SyncStatus is app only (the
// local log, realtime state and transfers), as are the Send diagnostics
// switch (docs/diagnostics.md), Delete Account (store rules, decisions.md
// 46; opened from Edit Account), and reports in the Inbox and Blocked people (store rules,
// decisions.md 48).
// Requirements INBOX-1, INBOX-2, AUTH-7, AUTH-8, ONB-2 (the Me rows back to
// them), CORE-12 (sign-out never strands work).
import { CommonActions } from '@react-navigation/native';
import { OrgName } from '../verified/VerifiedSeal';
import { readHelp, type SignInHelp } from '../auth/signInHelp';
import { lostPhoneRowShown } from '../auth/model';
import { askResetLink } from '../auth/signInFlow';
import { decodeHlc, languageName, membershipsOf, unitTitle, type Update } from '@langquest-next/core';
import * as Updates from 'expo-updates';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { accountOutbox } from '../account/accountData';
import { groupByRead, outboxErrorText, ownName, remoteTitle, updateText } from '../account/accountText';
import { roleWords } from '../roles/model';
import { deriveKinds, kindOf } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { canGo, homeScreenFor } from '../shell/session';
import { Bell } from '../work/home';
import { meSyncLine } from '../account/meModel';
import { updateTarget } from '../work/homeModel';
import { t } from '../i18n';
import { formatAgo, formatDayTime, formatNumber, formatShortDate } from '../i18n/format';
import { useOnlyHereNote } from '../nearby/useOnlyHereNote';
import { useBackupTrouble } from '../backup/useBackupTrouble';
import { OFFERS_OFFLINE, syncTitle } from '../sync/offersOffline';
import { useOfflineSummary } from '../sync/useOfflineSummary';
import { useHelpSpot, useScreenShowing } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { reasonLabel, reportSummary, reportTitle, type ReportGroup } from '../moderation/model';
import { decideRequest, type PendingRequest } from '../invites/invites';
import { Banner, Card, EmptyState, GhostBtn, Group, HelpTop, Header, Ico, LinkBtn, PrimaryBtn, Row, Screen, SectionLabel, Sheet, ShowMore, SmallBtn, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { RemoveMeRow } from '../shell/RemoveMeRow';
import { useOpenDetail } from '../ui/useLayout';
import type { RemoteNotification } from '../notifications/notifications';
import { notificationTarget, openAfterSwitch } from '../notifications/notificationTarget';
import { personLook } from '../ui/people';
import { usePerson } from '../ui/usePerson';
import { noteExpected, failureMessage } from '../diagnostics/report';
import { storeBuildParts } from '../diagnostics/storeBuild';
import { runningBuildLines } from '../appVersion/updateStatus';
import { ReportActions } from '../moderation/reportSheet';
import { dispatchMove } from '../shell/nav';
import { contractsFor } from '../shell/screenContracts';
import { FORGETS_ON_SIGN_OUT } from '../web/forgetBrowser';
import { HANDS_OVER } from '../sync/handOver';
import { isPattern, MIN_DOTS, PICTURES } from '../session/lockModel';
import { ChosenPicture, PatternPad, PictureGrid } from '../auth/patternPad';
import { useLockWays } from '../auth/useLockWays';
import { LOCKS_ON_SIGN_OUT, leaveThisDevice, setLockPattern } from '../account/accountAuth';
import { C, radius, space, target, tile, TINT, type as T } from '../ui/theme';
import { useLocalPerson } from '../shell/useLocalPerson';
import { membershipOf } from '../session/localPersonModel';
import { firstContactOpen } from '../session/identityModel';
import { firstContactWords } from '../session/firstContactWords';
import { useAccountActions, useDisplayNames } from '../account/useAccount';
import { AppIconRow } from '../shell/AppIconRow';
import { AppLockRow } from '../shell/AppLockRow';
import { useNotificationsOffered } from '../shell/useNotificationsOffered';
import { PersonAvatar } from '../ui/UserChip';
import { useUploadState } from '../sync/useUploadState';
import { LanguageRow } from '../account/uiLanguage';
import { KnownRow } from '../account/KnownLanguages';
import { inSeveral, remoteRowView, unsentThings } from '../account/model';
import { useDiagnosticsSwitch } from '../account/useDiagnosticsSwitch';
import { useNotificationSwitch } from '../account/useNotificationSwitch';
import { useHasPassword } from '../account/useHasPassword';
import { useJoinRequests, useOpenReports, useServerInbox } from '../account/useInboxSources';
import { useInviterName } from '../account/useInviterName';
import { useOrganizations } from '../account/useOrganizations';
import { RemovedOrgs, RemoveOrgCard } from '../org/lazyRemoval';
import { useUnsent } from '../account/useUnsent';
import { unsentAfterSaves } from '../account/unsentAfterSaves';
import { useUnsentElsewhere } from '../account/useUnsentElsewhere';
import { UnsentLanguages } from '../account/UnsentLanguages';
import { deleteThisAccount } from '../account/deleteThisAccount';
import { reportLink } from '../passage/reportLinkModel';

// ---- Inbox (INBOX-1, INBOX-2) ---------------------------------------------------------------

interface InboxItem {
  id: string;
  icon: IconName;
  title: string;
  body: string;
  time?: string;
  read: boolean;
  onPress: () => void;
  /** What help mode says tapping it does. */
  help: string;
  /** The passage it opens, so the row is marked while that passage shows beside the Inbox. */
  unitId?: string;
}

const INBOX_STEP = 25;

/**
 * What to say when something fails (error-tracking): a command's own reason,
 * or, for a fault, a code a tester can read out, having reported it.
 */
const failure = failureMessage;

/** The org's role and name for the signed-in person: "Translator · Wycliffe Associates". */
function useAccountLine(ctx: Ctx) {
  const org = ctx.org.state;
  const me = ctx.session.actorId;
  const mine = org ? membershipsOf(org, me) : [];
  const roleName = mine.map((m) => org?.roles[m.roleId.value]?.name.value).find(Boolean)
    ?? (ctx.session.role ? roleWords(ctx.session.role) : t('account.more.noRole'));
  // Before the org's name has synced, a neutral phrase: never its id.
  const orgName = org?.org?.value.name ?? t('entry.welcome.yourOrganization');
  return { roleName, orgName };
}

/**
 * What happened that concerns you, grouped Unread / Earlier (INBOX-1): one
 * about a passage opens its record and is marked read. Join requests offer
 * Assign role & accept, or Decline (INBOX-2). Updates from another
 * organization open it.
 */
export function InboxHome(ctx: Ctx) {
  const { state } = ctx.language;
  const me = ctx.session.actorId;
  const orgId = ctx.language.orgId;
  const accountActions = useAccountActions(me).filter((a) => a.status !== 'sent');
  const names = useDisplayNames(me);
  const { orgName } = useAccountLine(ctx);

  // Join requests for this organization, for those who may admit people.
  const canAdmit = ctx.session.can('invite_members');
  const { requests, reload: reloadRequests } = useJoinRequests(orgId, canAdmit);
  const [openRequest, setOpenRequest] = useState<PendingRequest | null>(null);
  const [declining, setDeclining] = useState(false);

  // Open reports for those who act on them (decisions.md 48): content for
  // whoever manages the language, people for whoever admits members.
  const canModerate = ctx.session.can('manage_structure') || canAdmit;
  const { reports, reload: reloadReports } = useOpenReports(orgId, canModerate);
  const [openReport, setOpenReport] = useState<ReportGroup | null>(null);

  // Server notifications about other organizations (and join requests when the list above is unavailable).
  const { remote, seen, markSeen } = useServerInbox(me);

  // Looking at the Inbox clears the bell, as in most apps; each row stays unread until it is opened.
  // Only while it is the screen showing: a passage opened over it does not see what arrives meanwhile.
  const showing = useScreenShowing();
  const { unread: bellCount, seeAll } = ctx.inbox;
  useEffect(() => { if (showing && bellCount > 0) seeAll(); }, [showing, bellCount, seeAll]);
  async function openRemote(row: RemoteNotification) {
    await markSeen(row.id);
    // The row opens what it is about: the passage, in its language and organization (design principle 11).
    const to = notificationTarget(row);
    if (to.orgId !== orgId) {
      await ctx.openOrganization(to.orgId, openAfterSwitch(to))
        .catch((e: unknown) => ctx.toast(failure('inbox open organization', e), 'problem'));
    } else if (to.kind === 'passage') ctx.openPassage(to.unitId, to.languageId);
    else if (to.kind === 'join') ctx.go('members_list');
    else if (to.kind === 'own_content') ctx.go('own_content', to.params);
    else if (to.kind === 'report') ctx.toast(t('account.inbox.reportsNeedConnection'));
  }

  // The words for each record-derived update, memoized on the fold. Updates are the open language's.
  const languageId = ctx.language.languageId;
  const language = languageName(ctx.org.state, languageId);
  const words = useMemo(() => {
    if (!state) return null;
    const kinds = deriveKinds(state);
    const kindName = (id: string | undefined) => (id ? (kinds.find((k) => k.id === id) ?? kindOf(state, id)).name : t('account.updates.reviewFallback'));
    const produces = (id: string) => !!(kinds.find((k) => k.id === id) ?? kindOf(state, id)).produces;
    return {
      text: (u: Update) => updateText(u, { name: ctx.name, passage: unitTitle(state, u.unitId), language, kindName, produces }),
      produces
    };
  }, [state, language, ctx.name]);

  /** A check still asked of them opens the check, as on My Work; the rest open the passage (UI audit, finding 111). */
  function openUpdate(u: Update) {
    const to = words ? updateTarget(u, words.produces, ctx.session.can('review')) : 'passage';
    const screen = to === 'review' ? 'review_capture' : to === 'back_translation' ? 'back_translation' : null;
    if (screen && canGo(ctx.session, 'inbox_home', screen) && u.request) {
      return ctx.go(screen, { unitId: u.unitId, languageId, requestId: u.request.id, ...(u.request.kindId ? { kindId: u.request.kindId } : {}) });
    }
    ctx.openPassage(u.unitId, languageId);
  }

  // Built each render: only the shown rows are drawn, and the words are memoized above.
  const items: InboxItem[] = [];
  const decided = ctx.org.state?.joinDecisions ?? {};
  for (const r of requests ?? []) {
    if (decided[r.id]) continue;
    items.push({
      id: `join:${r.id}`, icon: 'people', title: t('account.inbox.joinRequest'), read: false,
      body: t('account.inbox.askedToJoin', { name: r.name ?? names[r.profileId] ?? t('shell.person.someone'), org: orgName }),
      time: formatShortDate(r.createdAt), onPress: () => setOpenRequest(r), help: t('account.inbox.joinHelp')
    });
  }
  // Someone in more than one language is told which one each row is about.
  const manyLanguages = ctx.languages.length > 1;
  for (const g of reports ?? []) {
    const target = g.target;
    const where = target.unitId && target.languageId === languageId && state?.units[target.unitId] ? ` · ${unitTitle(state, target.unitId)}`
      : target.languageId && target.languageId !== languageId ? ` · ${languageName(ctx.org.state, target.languageId)}` : '';
    items.push({
      id: `report:${g.key}`, icon: 'flag', title: reportTitle(target, ctx.name), read: false,
      body: `${reportSummary(g)}${where}`, time: formatShortDate(g.latest), onPress: () => setOpenReport(g), help: t('account.inbox.reportHelp')
    });
  }
  if (words) {
    for (const u of ctx.inbox.updates) {
      const w = words.text(u);
      // Requests and finished checks name the language in their own words.
      const named = u.kind === 'request' || (u.kind === 'request_done' && u.request?.what !== 'record');
      items.push({
        id: u.id, icon: w.icon, title: w.title, body: w.body, time: manyLanguages && !named ? `${language} · ${ago(u.hlc)}` : ago(u.hlc), read: ctx.inbox.isRead(u.id), unitId: u.unitId,
        onPress: () => { ctx.inbox.markRead([u.id]); openUpdate(u); }, help: t('account.inbox.updateHelp')
      });
    }
  }
  for (const row of remote) {
    const view = remoteRowView(row, {
      orgId, languageId, requestsListed: requests !== null, reportsListed: reports !== null,
      mayAdmitAndAssign: canAdmit && ctx.session.can('assign_work'), mayModerate: canModerate
    });
    if (!view) continue;
    items.push({
      id: `remote:${row.id}`, icon: row.kind === 'join_request' ? 'people' : row.kind === 'content_report' ? 'flag' : row.kind === 'content_request' ? 'chat' : row.kind === 'content_key' || row.kind === 'content_new' ? 'globe' : 'notif', title: remoteTitle(row),
      body: view === 'otherOrg' ? t('account.inbox.otherOrg')
        : view === 'otherLanguage' ? t('account.inbox.inLanguage', { language: languageName(ctx.org.state, row.language_id!) })
        : view === 'connectToSee' ? t('account.inbox.connectToSee') : view === 'openOwnContent' ? t('screens.own_content') : t('account.inbox.openMembers'),
      read: seen.has(row.id), onPress: () => void openRemote(row), help: t('account.inbox.remoteHelp')
    });
  }

  const { unread, earlier } = groupByRead(items, (i) => i.read);
  const beside = useOpenDetail();
  const [shownUnread, setShownUnread] = useState(INBOX_STEP);
  const [shownEarlier, setShownEarlier] = useState(INBOX_STEP);

  async function decline(r: PendingRequest) {
    setDeclining(true);
    try {
      await decideRequest(r.id, false);
      ctx.toast(t('account.inbox.declined'));
      setOpenRequest(null);
      reloadRequests();
    } catch (e) {
      // Offline or refused (the server's answer, in English, goes to the log).
      noteExpected('decline join request', e);
      ctx.toast(t('account.inbox.notDeclined'), 'problem');
    } finally {
      setDeclining(false);
    }
  }

  const list = (rows: InboxItem[], shown: number) => (
    <Group>
      {rows.slice(0, shown).map((n, i, a) => (
        <HelpRow key={n.id} of="inbox.item">
          <Row icon={n.icon} iconBg={n.read ? C.bg : C.light} label={n.title}
            sub={n.time ? `${n.body} · ${n.time}` : n.body} last={i === a.length - 1} onPress={n.onPress}
            help={n.read ? n.help : t('account.inbox.unreadHelp', { line: n.help })}
            current={!!n.unitId && beside?.screen === 'passage_record' && beside.params['unitId'] === n.unitId}
            right={
              <View style={styles.rowEnd}>
                {!n.read ? <View style={styles.dot} accessibilityLabel={t('account.inbox.unread')} /> : null}
                <Ico name="right" size={22} color={C.muted} />
              </View>
            } />
        </HelpRow>
      ))}
    </Group>
  );

  const canAssign = ctx.session.can('assign_work');
  return (
    // Reached from the bell on My Work or Me (no Inbox tab there): Back returns to it.
    <Screen header={<Header title={t('account.inbox.title')} {...(ctx.params['from'] === 'my_work' || ctx.params['from'] === 'settings_home' ? { onBack: ctx.back } : {})} />}>
      {accountActions.length ? (
        <>
          <SectionLabel label={t('account.inbox.savedChanges')} />
          <Group>
            {accountActions.map((a, i, all) => (
              <HelpRow key={a.id} of="inbox.savedChange">
                <Row icon={a.status === 'failed' ? 'flag' : 'cloud'} iconColor={a.status === 'failed' ? TINT.redText : C.primary}
                  label={a.kind === 'join_request' ? t('account.inbox.actions.joinRequest') : a.kind === 'profile' ? t('account.inbox.actions.profile')
                    : a.kind === 'report' ? t('account.inbox.actions.report')
                    : a.kind === 'feedback' ? t('account.inbox.actions.feedback')
                    : a.kind === 'block' ? (a.payload.blocked ? t('account.inbox.actions.block') : t('account.inbox.actions.unblock')) : t('account.inbox.actions.onboarding')}
                  sub={a.status === 'failed' ? t('account.inbox.failedSub', { reason: outboxErrorText(a.error) }) : t('account.inbox.waiting')}
                  badge={a.status === 'failed' ? t('account.inbox.badgeNotSent') : t('account.inbox.badgeSaved')} last={i === all.length - 1}
                  onPress={a.status === 'failed' ? () => { void accountOutbox(me).retry(a.id).catch((e: unknown) => ctx.toast(failure('account retry', e), 'problem')); } : undefined} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}
      {unread.length ? (
        <>
          <SectionLabel label={t('account.inbox.unreadCount', { n: unread.length })} />
          {list(unread, shownUnread)}
          <ShowMore remaining={unread.length - shownUnread} step={INBOX_STEP} onMore={() => setShownUnread(shownUnread + INBOX_STEP)} />
        </>
      ) : null}
      {earlier.length ? (
        <>
          <SectionLabel label={t('account.inbox.earlier')} />
          {list(earlier, shownEarlier)}
          <ShowMore remaining={earlier.length - shownEarlier} step={INBOX_STEP} onMore={() => setShownEarlier(shownEarlier + INBOX_STEP)} />
        </>
      ) : null}
      {!items.length ? <EmptyState icon="inbox" title={t('account.inbox.emptyTitle')} sub={t('account.inbox.emptySub')} /> : null}

      {openReport ? (
        <Sheet visible title={reportTitle(openReport.target, ctx.name)} sub={`${reportSummary(openReport)} · ${formatShortDate(openReport.latest)}`}
          onClose={() => setOpenReport(null)}
          footer={<ReportActions ctx={ctx} target={openReport.target}
            onDone={() => { setOpenReport(null); reloadReports(); }}
            onOpen={() => {
              const target = openReport.target;
              setOpenReport(null);
              // The person reported, where they can be removed; the list for those who may not edit members.
              if (target.kind === 'person') ctx.go(canAssign ? 'edit_member' : 'members_list', canAssign ? { memberId: target.profileId } : undefined);
              // A version or review opens itself, over its passage (UI audit, finding 113); a note or request, the passage.
              else if (target.unitId && target.languageId) {
                ctx.openPassage(target.unitId, target.languageId, target.kind === 'version' || target.kind === 'review' ? { reported: reportLink(target.kind, target.id) } : undefined);
              }
            }} />}>
          <View style={styles.requestBody}>
            <Text style={txt.body}>
              {openReport.target.kind === 'person'
                ? t('account.inbox.reportedPerson', { name: ctx.name(openReport.target.profileId), reasons: openReport.reasons.map((r) => reasonLabel(r)).join(', ') })
                : t('account.inbox.reportedContent', { name: ctx.name(openReport.target.profileId), reasons: openReport.reasons.map((r) => reasonLabel(r)).join(', ') })}
            </Text>
            {openReport.details.slice(0, 5).map((d, i) => <Text key={i} style={[txt.sm, { fontStyle: 'italic' }]}>"{d}"</Text>)}
          </View>
          <Text style={txt.xs}>{t('account.inbox.reportsAnonymous')}</Text>
        </Sheet>
      ) : null}
      <Sheet visible={!!openRequest} title={t('account.inbox.joinRequest')} sub={openRequest ? formatDayTime(openRequest.createdAt) : undefined}
        onClose={() => setOpenRequest(null)}
        footer={openRequest ? (
          <>
            {canAssign ? (
              <PrimaryBtn label={t('account.inbox.assignAccept')} icon="check" help={t('account.inbox.assignAcceptHelp')} onPress={() => {
                const r = openRequest;
                setOpenRequest(null);
                ctx.go('edit_member', { memberId: r.profileId, requestId: r.id, ...(r.name ? { name: r.name } : {}) });
              }} />
            ) : null}
            <GhostBtn label={t('account.inbox.decline')} tone="red" disabled={declining} help={t('account.inbox.declineHelp')} onPress={() => void decline(openRequest)} />
          </>
        ) : undefined}>
        {openRequest ? (
          <View style={styles.requestBody}>
            <Text style={txt.body}>
              {t('account.inbox.askedToJoin', { name: openRequest.name ?? names[openRequest.profileId] ?? t('shell.person.someone'), org: orgName })}
            </Text>
            {openRequest.message ? <Text style={[txt.sm, { fontStyle: 'italic' }]}>"{openRequest.message}"</Text> : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

/** When an update happened, as people say it: "Just now", "5 min ago", "Oct 1". */
function ago(hlc: string): string {
  return hlc ? formatAgo(decodeHlc(hlc).wallMs) : '';
}

// ---- Getting back in, for an account without email (decisions.md 59) ---------------------------------

// ---- Me (AUTH-7, AUTH-8, ONB-2; decision 71) -------------------------------------------------------

/**
 * Me (the simple redesign, demo ADR-032), every setting on one screen since
 * More settings was folded in (decision 71, amended 2026-12-01): who is signed
 * in, on one card that opens Edit Account (name, email, password, and
 * deleting the account); the tour, sync, the app's language and
 * notifications; switching organization, which also starts a new one; what
 * this device does; the lost-phone link; then Sign out and the running build.
 * Nothing about running the org is here (that lives under Manage).
 */
export function SettingsHome(ctx: Ctx) {
  const s = ctx.session;
  const name = useOwnName(ctx);
  const offline = useOfflineSummary();
  const orgs = useOrganizations(s.actorId).rows;
  const { orgName } = useAccountLine(ctx);
  const notify = useNotificationSwitch();
  const diag = useDiagnosticsSwitch(ctx);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const blocked = ctx.blocks.ids.length;
  // Sync needs noticing when work is waiting to upload or was refused: Sync and offline's row says so, else
  // how ready this device is for offline. The organization's changes count too (a language or
  // organization made offline), as they do before sign-out. The line is the only place Me says it: its number
  // stood beside it in a badge as well, and is the sync icon's on every other screen.
  const p = ctx.language;
  const syncLine = meSyncLine({ refused: p.refused, refusedEvents: p.refusedEvents, work: useUploadState(ctx).work, offline, offersOffline: OFFERS_OFFLINE });
  // Offline, this person's recordings no teammate's phone holds come before what waits; a phone only (docs/nearby-sync-plan.md 15.5).
  const onlyHere = useOnlyHereNote(ctx);
  // The kept backup's card is out or full: after what was refused, before what waits; a phone only (docs/backups.md).
  const trouble = useBackupTrouble(ctx);
  const local = s.isLocal;
  // Joined has a session but first contact is still open: the card stays, and Sign out does not come yet.
  const finishing = firstContactOpen(useLocalPerson(), s.actorId);
  // No push on the web yet, nor on a disguised Android phone (useNotificationsOffered.ts); someone let in
  // offline has no account yet: no switching, notifications or deleting until first contact (14.1, 5 "Me").
  const notifications = useNotificationsOffered() && !local;
  // The bell, as on My Work, for someone with a My Work, whose Inbox has no tab (2026-11-30).
  const bell = homeScreenFor(s) === 'my_work' && !s.readOnly && canGo(s, 'settings_home', 'inbox_home')
    ? <Bell count={ctx.inbox.unread} stale={ctx.inbox.unreadStale} onPress={() => ctx.go('inbox_home', { from: 'settings_home' })} /> : null;
  return (
    <Screen header={<Header title={t('account.me.title')} {...(bell ? { action: bell } : {})} />}>
      {local || finishing ? <LocalPersonCard ctx={ctx} name={name} /> : null}
      <AccountCard ctx={ctx} name={name} />
      <Group>
        <Row icon="help" label={t('account.me.tour')} sub={t('account.me.tourSub')} help={t('account.me.tourHelp')} onPress={() => ctx.go('vision')} />
        {/* What is sent, and what comes along to the field, seen before a trip (decisions.md 61, docs/decisions/2026-11-18-sync-and-offline-one-screen.md). */}
        <Row icon="cloud" label={syncTitle()} sub={trouble ?? onlyHere?.line ?? syncLine} help={onlyHere?.help ?? (OFFERS_OFFLINE ? t('account.sync.rowHelp') : t('account.sync.rowHelpWeb'))}
          onPress={() => ctx.go('sync_status', trouble ? { open: 'backup' } : {})}
          {...(trouble ? { iconColor: TINT.amberText, iconBg: TINT.amber } : {})} />
        <LanguageRow />
        {/* The languages this person knows: their helps and Bibles come first in a review (2026-12-04-each-person-sees-their-languages-first). */}
        <KnownRow ctx={ctx} last={!notifications} />
        {/* A switch that shows its state and turns off too (UI audit, finding 114). */}
        {notifications ? (
          <Row icon="notif" label={t('account.more.notifications')}
            sub={notify.message || (notify.blocked && !notify.on ? t('account.more.notificationsBlocked') : t('account.more.notificationsSub'))}
            role="switch" checked={notify.on === true} disabled={notify.on === null || notify.busy} onPress={notify.toggle} last />
        ) : null}
      </Group>
      {/* Refused for good: only the phone's settings can allow them, one tap away. */}
      {notifications && notify.blocked && notify.on === false ? (
        <LinkBtn label={t('account.more.openPhoneSettings')} help={t('account.more.openPhoneSettingsHelp')} onPress={notify.openSettings} style={{ alignSelf: 'flex-start' }} />
      ) : null}
      {/* Switching, or starting a new organization; for everyone with an account (decision 71, amended 2026-12-01). */}
      {local ? null : <Group><SwitchOrgRow ctx={ctx} orgName={orgName} several={orgs === null || inSeveral(orgs.filter((o) => !o.removed))} last /></Group>}
      <SectionLabel label={t('account.more.thisDevice')} />
      <Group>
        {/* Android only: a calculator or notepad in front of the app, opened with a code (decisions.md 171). */}
        <AppIconRow ctx={ctx} />
        {/* Phones only: the person's own pattern each time the app opens (decisions.md 253). */}
        <AppLockRow ctx={ctx} />
        {/* docs/diagnostics.md, decisions.md 39: on by default, off here. */}
        <Row icon="progress" label={t('account.more.diagnostics')} sub={t('account.more.diagnosticsSub')}
          role="switch" checked={diag.on === true} disabled={diag.on === null} onPress={diag.toggle} last={blocked === 0} />
        {/* Store rules, decisions.md 48: shown once someone is blocked (blocking starts from the flag on what they made). */}
        {blocked > 0 ? (
          <Row icon="block" label={t('account.more.blocked')} sub={t('account.more.blockedCount', { count: blocked })} help={t('account.more.blockedHelp')} onPress={() => setBlockedOpen(true)} last />
        ) : null}
      </Group>
      {/* A lost or taken phone (decisions.md 200): the link's New password has the choice that revokes its nearby keys. */}
      {lostPhoneRowShown(s) && s.email ? <Group><LostPhoneRow ctx={ctx} email={s.email} /></Group> : null}
      {ctx.canSwitchPersona ? (
        <>
          <SectionLabel label={t('account.more.testing')} />
          <Group>
            <Row icon="people" label={t('entry.signIn.switchPersona')} sub={t('account.more.personaSub')} onPress={ctx.openDev} last />
          </Group>
        </>
      ) : null}
      {/* Someone let in offline cannot sign out: their work has no account to wait under until first contact (14.1, 5 "Me"),
          and in joined a session gone leaves the phone running as them with no lock (security review, 2026-11-10).
          Remove me from this phone takes the place of Sign out and of Edit Account's Delete account for them. */}
      {local ? <RemoveMeRow ctx={ctx} name={name} /> : finishing ? null : <DangerLink label={t('account.me.signOut')} onPress={() => ctx.go('sign_out_confirm')} />}
      <RunningBuild />
      {blockedOpen ? <BlockedPeople ctx={ctx} onClose={() => setBlockedOpen(false)} /> : null}
    </Screen>
  );
}

/**
 * Who is signed in, on one card (decision 71, amended 2026-12-01): their
 * picture, name, email and role here, and for a looked-after account who can
 * help them sign in on a new device. It opens Edit Account, where the name,
 * email and password change and the account is deleted. A looked-after
 * account's address means nothing to the person (decisions.md 59).
 */
function AccountCard(props: { ctx: Ctx; name: string }) {
  const { ctx, name } = props;
  const s = ctx.session;
  const { roleName, orgName } = useAccountLine(ctx);
  const inviter = useInviterName(ctx);
  const [help, setHelp] = useState<SignInHelp | null>(null);
  useEffect(() => {
    let live = true;
    void readHelp(s.actorId).then((h) => { if (live) setHelp(h); });
    return () => { live = false; };
  }, [s.actorId]);
  const noEmail = s.isManaged || !s.email;
  const email = noEmail ? t('account.more.noEmail') : s.email!;
  const where = `${roleName} · ${orgName}`;
  return (
    <Card testID="me-account" onPress={() => ctx.go('profile_edit')} accessibilityLabel={`${name}, ${email}, ${where}`} help={t('account.me.accountHelp')}>
      <View style={styles.profile}>
        <PersonAvatar look={personLook(s.actorId, name)} size={52} />
        <View style={styles.names}>
          <Text style={txt.h3}>{name}</Text>
          <Text style={[txt.xs, noEmail && { color: TINT.amberText }]}>{email}</Text>
          <Text style={[txt.xs, { color: C.primary, fontWeight: '600' }]}>{where}</Text>
        </View>
        <Ico name="right" size={22} color={C.muted} />
      </View>
      {s.isManaged ? (
        <View style={{ gap: 2 }}>
          <Text style={txt.xs}>{inviter ? t('account.more.newDevice', { name: inviter }) : t('account.more.newDeviceNoName')}</Text>
          {help ? (
            <Text style={txt.xs}>
              {help.helper ? t('account.more.helpedBy', { name: help.helper, date: formatShortDate(help.at) }) : t('account.more.helpedBySomeone', { date: formatShortDate(help.at) })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

/**
 * The running build, last on Me (moved from Sync and offline's details, decision 71, amended
 * 2026-12-01): the store build and the update on top of it, which a tester reads out.
 */
function RunningBuild() {
  const lines = runningBuildLines({ store: storeBuildParts(), updateId: Updates.updateId ?? undefined, createdAt: Updates.createdAt ?? undefined, isEmbeddedLaunch: Updates.isEmbeddedLaunch });
  return <Text testID="running-build" style={[txt.xs, { textAlign: 'center' }]} selectable>{lines.join('\n')}</Text>;
}

/**
 * Someone let in offline (docs/nearby-sync-plan.md 14.1, 5 and 6): who let them in, where first
 * contact stands with Try now, why the join route refused in words, and for a refusal or an account
 * that needs a helper's code, the scanner, which takes an invite from someone with Invite or the
 * helper's code. Their work stays on this phone whatever the server says.
 */
function LocalPersonCard(props: { ctx: Ctx; name: string }) {
  const { ctx } = props;
  const local = useLocalPerson();
  const inviter = membershipOf(local)?.inviter;
  const status = ctx.firstContact.status;
  const words = firstContactWords(status);
  const stopped = status.kind === 'refused' || status.kind === 'needsCode';
  return (
    <Card>
      <View style={{ gap: space.xs }}>
        <Text style={[txt.body, { fontWeight: '700' }]}>{t('account.me.local.title', { name: props.name })}</Text>
        <Text style={txt.sm}>{inviter ? t('account.me.local.letInBy', { name: ctx.name(inviter) }) : t('account.me.local.letIn')}</Text>
        {words ? <Text style={[txt.sm, stopped || status.kind === 'blocked' ? { color: TINT.amberText } : null]}>
          {status.kind === 'needsCode' ? t('account.me.local.needsCode', { name: status.signInName }) : t(words)}</Text> : null}
        {status.kind === 'refused' ? <Text style={txt.smMuted}>{t('account.me.local.refusedLine')}</Text> : null}
        {status.kind === 'needsCode' ? <Text style={txt.smMuted}>{t('account.me.local.needsCodeLine')}</Text> : null}
        <Text style={txt.smMuted}>{t('account.me.local.workSafe')}</Text>
      </View>
      {status.kind === 'waiting' ? <GhostBtn label={t('account.me.local.retry')} icon="restart" help={t('account.me.local.retryHelp')} onPress={ctx.firstContact.retry} /> : null}
      {stopped ? <GhostBtn label={t('account.me.local.scan')} icon="qr" help={t('account.me.local.scanHelp')} onPress={() => ctx.go('scan_qr')} /> : null}
    </Card>
  );
}

/**
 * Your own name as you last saved it (ACCT-015, ACCT-017): a change still
 * waiting to send first, so it shows at once offline, then the server's,
 * read again each time a change has gone. A change the server turned down
 * is left out (Edit Account and the Inbox say why).
 */
function useOwnName(ctx: Ctx): string {
  const me = ctx.session.actorId;
  const profiles = useAccountActions(me).filter((a) => a.kind === 'profile');
  const names = useDisplayNames(me, String(profiles.filter((a) => a.status === 'sent').length));
  return ownName(profiles, names[me], ctx.session.email, t('common.you'));
}

/** A red line of text for leaving (Sign out): plain, centred, 56pt, never louder than the card above it. */
function DangerLink(props: { label: string; onPress: () => void }) {
  const spot = useHelpSpot(props.label, t('account.me.signOutHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label}
      style={({ pressed }) => [styles.dangerLink, pressed && { opacity: 0.7 }]}>
      <Text style={styles.dangerText}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * "A phone of mine was lost or taken": only emails a Forgot password link,
 * since the mailbox, not this session, is what may revoke the person's
 * nearby keys (docs/nearby-sync-plan.md section 6). The choice is on New password.
 */
function LostPhoneRow(props: { ctx: Ctx; email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  async function send() {
    if (state === 'sending') return;
    setState('sending');
    const result = await askResetLink(props.email);
    if (result.kind === 'error') { setState('idle'); props.ctx.toast(result.text, 'problem'); } else setState('sent');
  }
  const sub = state === 'sending' ? t('entry.forgot.sending') : state === 'sent' ? t('account.more.lostPhoneSent', { email: props.email }) : t('account.more.lostPhoneSub');
  return <Row icon="phone" label={t('entry.newPassword.lost')} sub={sub} help={t('account.more.lostPhoneSub')} onPress={() => void send()} disabled={state === 'sending'} last />;
}

/**
 * Switch Organization as a row on Me, for everyone with an account: it also
 * starts a new one (decision 71, amended 2026-12-01). `several` false: the
 * only organization they are in, so it says so.
 */
function SwitchOrgRow(props: { ctx: Ctx; orgName: string; several: boolean; last?: boolean }) {
  const sub = props.several ? t('account.more.switchActive', { org: props.orgName }) : t('account.more.switchOrStart', { org: props.orgName });
  return <Row icon="building" label={t('account.more.switchOrg')} sub={sub} help={t('account.more.switchOrgHelp')} onPress={() => props.ctx.go('org_switcher')} last={props.last} />;
}

/**
 * Who this account blocked, each with Unblock. Blocking happens from the
 * flag on something they made. Someone unblocked here stays listed, with
 * Block again, until the sheet closes: a toast would sit behind the sheet.
 */
function BlockedPeople(props: { ctx: Ctx; onClose: () => void }) {
  const { ctx } = props;
  const person = usePerson();
  // The list as the sheet opened, so a row keeps its place when its button is used.
  const [listed] = useState(() => ctx.blocks.ids);
  async function set(id: string, blocked: boolean) {
    try {
      await ctx.blocks.set(id, blocked);
    } catch (e) {
      // i18n-ignore: log labels for the report, not words on screen
      ctx.toast(failure(blocked ? 'block person' : 'unblock person', e), 'problem');
    }
  }
  const shown = [...listed, ...ctx.blocks.ids.filter((id) => !listed.includes(id))];
  return (
    <Sheet visible title={t('account.more.blocked')} sub={t('account.blocked.sub')} onClose={props.onClose}>
      {shown.length ? (
        <Group>
          {shown.map((id, i, all) => {
            const blocked = ctx.blocks.has(id);
            return (
              <HelpRow key={id} of="account.blockedPerson">
                <Row leading={<PersonAvatar look={person(id)} size={36} />} label={ctx.name(id)}
                  {...(blocked ? {} : { sub: t('account.blocked.unblocked') })} last={i === all.length - 1}
                  right={blocked
                    ? <SmallBtn label={t('account.blocked.unblock')} help={t('account.blocked.unblockHelp')} onPress={() => void set(id, false)} />
                    : <SmallBtn label={t('account.blocked.blockAgain')} tone="plain" help={t('account.blocked.blockAgainHelp')} onPress={() => void set(id, true)} />} />
              </HelpRow>
            );
          })}
        </Group>
      ) : (
        <EmptyState icon="block" title={t('account.blocked.emptyTitle')} sub={t('account.blocked.emptySub')} />
      )}
    </Sheet>
  );
}

// ---- Switch Organization (AUTH-8) --------------------------------------------------------------------------

export function OrgSwitcher(ctx: Ctx) {
  const { rows: listed, error: listError, reload } = useOrganizations(ctx.session.actorId);
  // A removed organization is under Removed, not in the list (decision 2026-12-03, an admin removes an organization).
  const rows = (listed ?? []).filter((r) => !r.removed);
  const removed = (listed ?? []).filter((r) => !!r.removed);
  const openOrg = (orgId: string) => void ctx.openOrganization(orgId).catch((e: unknown) => setError(failure('switch organization', e)));
  const [switchError, setError] = useState('');
  const error = switchError || listError;
  return (
    <Screen header={<Header title={t('account.more.switchOrg')} onBack={ctx.back} />}>
      {error ? <Banner icon="cloud" tone="amber" title={error} /> : null}
      {rows.map((r) => {
        const active = r.org_id === ctx.language.orgId;
        return (
          <HelpRow key={r.org_id} of="account.organization">
            <Card accessibilityLabel={active ? t('account.orgs.activeLabel', { name: r.name }) : r.name}
              help={active ? t('account.orgs.activeHelp') : t('account.orgs.openHelp')}
              onPress={() => openOrg(r.org_id)}>
              <View style={styles.profile}>
                <View style={styles.tile}><Ico name="building" size={24} color={active ? C.primary : C.muted} /></View>
                <View style={styles.names}>
                  <OrgName name={r.name} orgId={r.org_id} style={[txt.body, { fontWeight: '600' }]} />
                </View>
                {active ? <View style={styles.check}><Ico name="check" size={16} color={C.white} strokeWidth={3} /></View> : null}
                {/* An admin removes it from here too (decision 2026-12-03, an admin removes an organization). */}
                {r.mayRestore ? <RemoveOrgCard row={r} onRemoved={reload} toast={ctx.toast} /> : null}
              </View>
            </Card>
          </HelpRow>
        );
      })}
      {!rows.length && !removed.length && !error ? <EmptyState icon="building" title={t('account.orgs.loading')} /> : null}
      {/* App only: someone already in an organization joins another with this account, by its code or from the list (LAN-197). */}
      <OrgWay icon="qr" label={t('entry.intent.scanTitle')} sub={t('entry.intent.scanSub')} help={t('entry.intent.scanHelp')} onPress={() => ctx.go('scan_qr')} />
      <OrgWay icon="search" label={t('entry.intent.findTitle')} sub={t('entry.intent.findSub')} help={t('entry.intent.findHelp')} onPress={() => ctx.go('request_access', { from: 'org_switcher' })} />
      {/* App only: someone already in an organization starts another, and is its Organization Admin. */}
      <Card onPress={() => ctx.go('create_org')} accessibilityLabel={t('account.orgs.newOrg')} help={t('account.orgs.newOrgHelp')}>
        <View style={styles.profile}>
          <View style={styles.tile}><Ico name="plus" size={24} color={C.primary} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[txt.body, { fontWeight: '600', color: C.primary }]}>{t('account.orgs.newOrg')}</Text>
            <Text style={txt.xs}>{t('account.orgs.newOrgSub')}</Text>
          </View>
        </View>
      </Card>
      <RemovedOrgs rows={removed} onOpen={openOrg} onRestored={reload} toast={ctx.toast} />
    </Screen>
  );
}

/** Another way into an organization, under the ones this person is in: a card like New organization's. */
function OrgWay(props: { icon: IconName; label: string; sub: string; help: string; onPress: () => void }) {
  return (
    <Card onPress={props.onPress} accessibilityLabel={`${props.label}. ${props.sub}`} help={props.help}>
      <View style={styles.profile}>
        <View style={styles.tile}><Ico name={props.icon} size={24} color={C.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.body, { fontWeight: '600', color: C.primary }]}>{props.label}</Text>
          <Text style={txt.xs}>{props.sub}</Text>
        </View>
      </View>
    </Card>
  );
}

// ---- Sign Out (AUTH-8, CORE-12) -----------------------------------------------------------------------------

/**
 * One rule, and the screen says it: signing out is refused only while this
 * device holds something this session can still deliver (PLAN.md invariant
 * 1: no event is ever lost): work events, organization events, audio
 * waiting to upload, or saved account changes (terms, profile, a request to
 * join). Offline with nothing queued is fine, and so is a server refusal of
 * the organization: those events can never go out under this session, so they
 * stay in the local log and go out if this account signs in again here with
 * membership. An account change the server already turned down (shown in
 * the Inbox) cannot be delivered either, so it does not hold sign-out.
 *
 * A phone locks the sign-in as it signs out (decisions.md 168), so its owner
 * comes back with their password or a pattern, online or not. Someone with
 * neither here first chooses a picture and draws a pattern twice.
 */
export function SignOutConfirm(ctx: Ctx) {
  const { online, refused } = ctx.language;
  // Reached from a scanner's "Not me" as well as Me: someone whose first contact is still open does not sign out (14.1, 5 "Me").
  const finishing = firstContactOpen(useLocalPerson(), ctx.session.actorId);
  const here = useUnsent(ctx);
  // A phone keeps the work of its other languages for the person's return; a browser forgets it, so it waits for all of it (LAN-682).
  const elsewhere = useUnsentElsewhere(ctx, FORGETS_ON_SIGN_OUT);
  const waiting = [...here, ...unsentThings(elsewhere.rows)];
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Without an email or a password, getting back in takes a helper's code (decisions.md 59); Edit Account adds either (LAN-304).
  const inviter = useInviterName(ctx);
  const [hasPassword] = useHasPassword();
  const needsHelp = ctx.session.isManaged && hasPassword === false;
  // A phone hands unsent work over and sends it as you later (decisions.md 60); a browser waits for it.
  const handsOver = HANDS_OVER && waiting.length > 0;
  const lock = useLockWays(ctx.session.actorId);
  // A picture whose pattern opened an older key (a password changed since) is drawn again with its pattern.
  const needsPattern = LOCKS_ON_SIGN_OUT && lock.ways !== null && (lock.ways.length === 0 || (lock.picture !== null && !lock.ways.includes('pattern')));
  const [choosing, setChoosing] = useState<'picture' | 'pattern' | null>(null);
  const [picture, setPicture] = useState<number | null>(null);
  // The pattern drawn once, waiting to be drawn again; the pad clears when its key changes.
  const [first, setFirst] = useState<number[] | null>(null);
  const [padKey, setPadKey] = useState(0);
  function choose() {
    setPicture(lock.picture);
    setFirst(null);
    setError('');
    setChoosing('picture');
  }
  /**
   * Leave, unless a change shown a moment ago turns out unsent once its write lands (LAN-540): a browser then stays, and
   * the screen says what waits; a phone hands it over. False when it stayed.
   */
  async function leave(): Promise<boolean> {
    const { orgId, languageId, blobs } = ctx.language;
    const late = waiting.length === 0 && await unsentAfterSaves({
      actorId: ctx.session.actorId, org: ctx.org, language: ctx.language, ...(FORGETS_ON_SIGN_OUT ? { elsewhere: elsewhere.ask } : {})
    });
    if (late && !HANDS_OVER) return false;
    await leaveThisDevice(ctx.session.actorId, handsOver || late, { orgId, languageId, unsent: blobs.unsent, orgUnsent: ctx.org.unsentFiles });
    return true;
  }
  async function signOut() {
    if (finishing) return;
    if (needsPattern) { choose(); return; }
    setBusy(true);
    setError('');
    try { if (!await leave()) setBusy(false); } catch (e) { setError(failure('sign out', e)); setBusy(false); }
  }
  /** Drawn once, then again to be sure; the second time saves it and signs out. */
  async function drew(dots: number[]) {
    setPadKey((k) => k + 1);
    if (!isPattern(dots)) { setError(t('account.lock.tooShort', { n: formatNumber(MIN_DOTS) })); return; }
    if (first === null) { setFirst(dots); setError(''); return; }
    if (first.join() !== dots.join()) { setFirst(null); setError(t('account.lock.patternsDiffer')); return; }
    setBusy(true);
    setError('');
    try {
      // Someone took that picture meanwhile: choose again.
      if ((await setLockPattern(ctx.session.actorId, dots, picture ?? -1)).kind !== 'ok') { setBusy(false); choose(); return; }
      if (!await leave()) { setBusy(false); setChoosing(null); }
    } catch (e) { setError(failure('sign out', e)); setBusy(false); }
  }
  const blocked = waiting.length > 0 && !handsOver;
  const helpLine = inviter ? t('account.signOut.helpLine', { name: inviter }) : t('account.signOut.helpLineNoName');
  const things = waiting.join(', ');
  // On a phone the lock brings you back here, so a helper's code is only for another phone.
  const askHelper = needsHelp && !LOCKS_ON_SIGN_OUT;
  // Two whole sentences side by side where both apply.
  const reason = handsOver
    ? [t('account.signOut.handsOver', { things }), ...(askHelper ? [helpLine] : [])].join(' ')
    : blocked
      ? online === false ? t('account.signOut.blockedOffline', { things }) : t('account.signOut.blocked', { things })
      : refused
        ? t('account.signOut.refused')
        : askHelper
          ? `${helpLine} ${t('account.signOut.setPasswordFirst')}`
          : FORGETS_ON_SIGN_OUT
            ? t('account.signOut.forgets')
            : online === false && !LOCKS_ON_SIGN_OUT ? '' : t('account.signOut.anytime');
  // A browser needs the server to let you back in, so offline it says so; a phone has the lock.
  const why = finishing ? t('account.me.local.finishing')
    : !blocked && online === false && !LOCKS_ON_SIGN_OUT ? [reason, t('account.signOut.offlineBackIn')].filter(Boolean).join(' ') : reason;
  if (choosing === 'picture') {
    return (
      <Screen header={<HelpTop />} bodyStyle={styles.centered}
        footer={
          <>
            <PrimaryBtn label={t('common.next')} help={t('account.lock.nextHelp')} onPress={() => setChoosing('pattern')} disabled={picture === null} />
            <GhostBtn label={t('common.back')} help={t('help.details.back')} onPress={() => setChoosing(null)} />
          </>
        }>
        <Text style={[txt.h2, { textAlign: 'center' }]} accessibilityRole="header">{t('account.lock.pictureTitle')}</Text>
        <PictureGrid pictures={PICTURES.map((_, i) => i).filter((i) => !lock.taken.includes(i))} selected={picture} onPick={setPicture}
          help={t('account.lock.pictureHelp')} />
      </Screen>
    );
  }
  if (choosing === 'pattern') {
    return (
      <Screen header={<HelpTop />} bodyStyle={styles.centered}
        footer={<GhostBtn label={t('common.back')} help={t('help.details.back')} onPress={() => { setChoosing('picture'); setFirst(null); setError(''); }} disabled={busy} />}>
        {picture !== null ? <ChosenPicture picture={picture} /> : null}
        <Text style={[txt.h2, { textAlign: 'center' }]} accessibilityRole="header">
          {busy ? t('account.signOut.signingOut') : first === null ? t('account.lock.drawTitle') : t('account.lock.drawAgain')}
        </Text>
        <PatternPad onDone={(dots) => void drew(dots)} disabled={busy} error={!!error} resetKey={padKey} />
        {error ? <Text style={[txt.error, { textAlign: 'center' }]} accessibilityRole="alert">{error}</Text> : null}
      </Screen>
    );
  }
  const mine = LOCKS_ON_SIGN_OUT && lock.picture !== null && lock.ways?.includes('pattern') ? lock.picture : null;
  return (
    <Screen header={<HelpTop />} bodyStyle={styles.centered}
      footer={
        <>
          <PrimaryBtn help={t('account.me.signOutHelp')} label={busy ? t('account.signOut.signingOut') : t('account.signOut.button')} tone="red" onPress={() => void signOut()}
            disabled={finishing || blocked || busy || (LOCKS_ON_SIGN_OUT && lock.ways === null)} />
          <GhostBtn label={t('common.cancel')} help={t('help.details.cancel')} onPress={ctx.back} />
        </>
      }>
      {mine !== null ? (
        <ChosenPicture picture={mine} />
      ) : (
        <View style={[styles.bigTile, { backgroundColor: waiting.length > 0 ? TINT.amber : TINT.red }]}>
          <Ico name={waiting.length > 0 ? 'cloud' : 'user'} size={32} color={waiting.length > 0 ? TINT.amberText : C.red} />
        </View>
      )}
      <Text style={[txt.h2, { textAlign: 'center' }]} accessibilityRole="header">{blocked ? t('account.signOut.notYet') : t('account.signOut.question')}</Text>
      {why ? <Text style={[txt.bodyMuted, { textAlign: 'center' }]}>{why}</Text> : null}
      {blocked ? <UnsentLanguages ctx={ctx} rows={elsewhere.rows} name={nameLanguage} /> : null}
      {/* Held back by unsent work: show it going, and where to see it (UI audit, finding 115). Sign Out enables itself once it has gone. */}
      {blocked && here.length > 0 && online !== false ? (
        <View style={styles.sending} accessibilityLiveRegion="polite">
          <ActivityIndicator color={C.primary} accessibilityLabel={t('account.signOut.sending')} />
          <Text style={txt.bodyMuted}>{t('account.signOut.sending')}</Text>
        </View>
      ) : null}
      {blocked && ctx.language.orgId ? <LinkBtn label={t('account.signOut.seeWaiting')} help={t('account.signOut.seeWaitingHelp')} onPress={() => ctx.go('sync_status', { open: 'uploads' })} /> : null}
      {/* Someone with a password may still want a pattern, and a pattern can be changed. */}
      {LOCKS_ON_SIGN_OUT && lock.ways && !needsPattern ? (
        <LinkBtn label={lock.ways.includes('pattern') ? t('account.lock.newPattern') : t('account.lock.drawTitle')}
          help={t('account.lock.choosePatternHelp')} onPress={choose} />
      ) : null}
      {error ? <Text style={[txt.error, { textAlign: 'center' }]} accessibilityRole="alert">{error}</Text> : null}
    </Screen>
  );
}


// ---- Delete Account (app only: store rules; decisions.md 46) -------------------------------------------------

/** Make this screen about a language, which opens it. */
const nameLanguage = (languageId: string) => dispatchMove(CommonActions.setParams({ languageId }));

/**
 * Deletes the sign-in and everything that names the person, and takes them
 * out of every organization. The work they recorded stays with the
 * organization, no longer linked to them. It waits for unsent work, as
 * sign-out does, so the organization gets it first, and it needs the
 * server, so it says so offline. The work of every language holds it, not
 * the open one's alone: a deleted account can never send any (LAN-682).
 */
export function DeleteAccount(ctx: Ctx) {
  const elsewhere = useUnsentElsewhere(ctx);
  const waiting = [...useUnsent(ctx), ...unsentThings(elsewhere.rows)];
  const offline = ctx.language.online === false;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const name = useOwnName(ctx);
  async function remove() {
    setBusy(true);
    try {
      // A change shown a moment ago may still be on its way to disk: a deleted account could never send it (LAN-540).
      if (await unsentAfterSaves({ actorId: ctx.session.actorId, org: ctx.org, language: ctx.language, elsewhere: elsewhere.ask })) { setBusy(false); setConfirming(false); return; }
      await deleteThisAccount(ctx.session.actorId);
    } catch (e) {
      // The sheet closes so the error shows on the screen, not behind it.
      setError(failure('delete account', e)); setBusy(false); setConfirming(false);
    }
  }
  const blocked = waiting.length > 0 || offline;
  // What cannot be undone is never the easy tap: Cancel leads, and deleting asks once more by name (UI audit, finding 112).
  return (
    <Screen header={<Header title={t('account.delete.title')} onBack={ctx.back} />}
      footer={
        <>
          <PrimaryBtn label={t('common.cancel')} help={t('help.details.cancel')} onPress={ctx.back} />
          <GhostBtn label={t('account.delete.button')} icon="trash" tone="red" help={t('account.delete.buttonHelp')}
            onPress={() => { setError(''); setConfirming(true); }} disabled={blocked || busy} />
        </>
      }>
      <ConfirmDelete visible={confirming && !blocked} name={name} title={t('account.delete.confirmTitle', { name })} sub={t('account.delete.cannotUndo')}
        confirmLabel={busy ? t('account.delete.deleting') : t('account.delete.button')} busy={busy}
        onConfirm={() => void remove()} onClose={() => { if (!busy) setConfirming(false); }} />
      {waiting.length > 0 ? (
        <Banner icon="cloud" tone="amber" title={t('account.delete.sendFirstTitle')}
          body={t('account.delete.sendFirstBody', { things: waiting.join(', ') })} />
      ) : offline ? (
        <Banner icon="cloud" tone="amber" title={t('account.delete.offlineTitle')} body={t('account.delete.offlineBody')} />
      ) : null}
      <UnsentLanguages ctx={ctx} rows={elsewhere.rows} name={nameLanguage} />
      <Text style={txt.h2} accessibilityRole="header">{t('account.delete.question')}</Text>
      <Group>
        <Row icon="user" label={t('account.delete.deleted')} sub={t('account.delete.deletedSub')} />
        <Row icon="people" label={t('account.delete.kept')} sub={t('account.delete.keptSub')} last />
      </Group>
      <Text style={txt.bodyMuted}>{t('account.delete.cannotUndo')}</Text>
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sending: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  rowEnd: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.primary },
  requestBody: { backgroundColor: C.light, borderRadius: radius.lg, padding: space.lg, gap: space.sm },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  // Each line as wide as its words, at the start: a browser aligns a line by its own first letter, so on an Arabic page
  // a name in Latin letters sat at the far left, away from its picture (LAN-621). Phones align it by the app's direction.
  names: { flex: 1, minWidth: 0, alignItems: Platform.OS === 'web' ? 'flex-start' : 'stretch' },
  tile: { width: tile.md, height: tile.md, borderRadius: 16, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  check: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  centered: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.lg },
  bigTile: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dangerLink: { minHeight: target.primary, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', paddingHorizontal: space.xl },
  dangerText: { fontSize: T.base, fontWeight: '700', color: TINT.redText }
});

export const contracts = contractsFor('inbox_home', 'settings_home', 'org_switcher', 'sign_out_confirm', 'delete_account');
