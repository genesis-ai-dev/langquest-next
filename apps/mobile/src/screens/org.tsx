// Running the organization (Manage tab). Ports the demo's src/screens/org.tsx:
// OrgHomeScreen, LanguageHomeScreen (with HomeSection, HomePrimary,
// HomeSetup, HomeProgressBars), MembersListScreen, InviteMemberScreen
// (invite and edit), InviteQrScreen and NewStructureItemScreen (new
// language). The demo's review teams are a check's people now, on the check
// itself (screens/checks.tsx, decision 91).
// Requirements ORG-1, ORG-2, ORG-5, ORG-6, ORG-7, NAV-6, FLOW-5; ADR-017
// (admins reach these homes through Manage), ADR-025 (a language owns its
// template, starting from the one its organization suggests). The demo's
// Project Home and New Project are not ported: an organization holds its
// languages directly (docs/decisions.md 63). A cluster (decision 108, demo
// ADR-045) is a name on some of them, with a page of its own (ClusterHome).
// The homes' building blocks are org/homeParts.tsx; a cluster's page is
// clusters/ClusterHomePage.tsx; the invite form, Invite by QR and sign-in
// help are in invites/; New language's pages are org/NewLanguage*Step.tsx,
// its answers held here. Only this file imports them, so they load with it.
import {
  newCommandId, clusterName, mayManageClusters, decodeHlc, languageInfo, languagePeople, leavesNoRoleManager, mayChangeMembership,
  mayRenameLanguage, privilegesFor, SEED_ROLES, type EventSpec, type Scope, type ScopeLevel
} from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatClock, formatNumber } from '../i18n/format';
import { decideRequest, pendingRequests } from '../invites/invites';
import { useJoinRequestList } from '../invites/useJoinRequestList';
import {
  Badge, Banner, Card, Chip, EmptyState, Field, GhostBtn, Group, HelpInfo, Header, Ico, LinkBtn, PrimaryBtn, QuietLinks, Row, Screen,
  SectionLabel, Sheet, ShowMore, SmallBtn, type IconName
} from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { useOpenDetail, useOrgInChrome } from '../ui/useLayout';
import { edgeFor } from '../shell/flow';
import { loadDocs } from '../library/docStore';
import { LibraryWaitContext } from '../library/libraryWaitContext';
import { useLibrary, useSharedItems } from '../library/useLibrary';
import {
  assignableLevels, changeMembership, grantableLanguages, mayGrantAt, membersAbove, membersAt, memberEntries, parseLevel, progressLine,
  removeMembership, similarLanguages, type MemberEntry, type OrgOp
} from '../org/orgAdmin';
import { noteExpected, failureMessage } from '../diagnostics/report';
import { RemoveLanguageButton } from '../org/RemoveLanguageButton';
import { RemovedLanguages } from '../org/lazyRemoval';
import { appendToLanguage } from '../sync/languageWriter';
import { createLanguages, newLanguageParts, type NewOne } from '../org/newLanguage';
import { emailInvite } from '../org/emailInvite';
import { liveRoles, looksLikeEmail, memberJoined } from '../org/model';
import { usePublicListing } from '../org/usePublicListing';
import { contractsFor } from '../shell/screenContracts';
import { useLanguoidSearch } from '../org/useLanguoids';
import { languoidQuery } from '../org/languoidModel';
import { edgeAllowed } from '../shell/session';
import { C, radius, space, tile, TINT } from '../ui/theme';
import { useHelpMode } from '../helpMode/useHelpMode';
import { HelpRow } from '../helpMode/helpBadge';
import { BigTop, CountBadge, DashedRow, IconTile, Pills, QuietLink, RadioRow } from '../admin/admin';
import { inviteFailureText } from '../admin/inviteText';
import { askedAgo, firstName, QUESTIONS, questionLabel } from '../admin/adminModel';
import { useCheckChoices } from '../admin/useChoices';
import { clearDraft, setDraftAnswers, startDraft } from '../checks/draft';
import { draftChanged } from '../checks/languageDraftModel';
import { draftCtx } from '../checks/draftCtx';
import { useChecksDraft } from '../checks/useChecksDraft';
import { useChecksUndo } from '../checks/useChecksUndo';
import { StageBar, StagesPath, type StepFrame } from '../org/NewLanguageStages';
import { stageOf } from '../org/stagesModel';
import { addedToast, backTarget, CHOOSE_STEPS, draftPlan, NEW_CLUSTER, pageOf, startingSpecs } from '../org/newLanguageModel';
import { appendOrgOps, renameLanguage } from '../org/orgCommands';
import { grantableRoles, membersByLanguage, mayInviteAt } from '../org/permissionsModel';
import { useNewLanguage } from '../org/useNewLanguage';
import { useNewLanguageKept } from '../org/useNewLanguageKept';
import { useNewLanguageOffers } from '../org/useNewLanguageOffers';
import { useTranslate } from '../breakup/useTranslate';
import { InviteSomeone } from '../invites/invite';
import { addBibleBrainSource } from '../reference/referenceActions';
import { bibleDetail } from '../sources/bibleBrainAdmin';
import { startingLanguage } from '../reference/languageChoices';
import { readerLanguage } from '../reference/languages';
import { useReferenceLanguages } from '../reference/useReferenceLanguages';
import { useBookNameSets } from '../templates/useBookNames';
import { namesFor } from '../templates/bookNamesModel';
import { ReadyChecklist } from '../admin/ready';
import { howItWorks, plainRoleHelp } from '../admin/readyText';
import { usePendingRequests, usePlainRoles, useReadySummary } from '../admin/useReadySummary';
import { personLook } from '../ui/people';
import { PersonAvatar } from '../ui/UserChip';
import { usePerson } from '../ui/usePerson';
import { clusterEvents, clusterNamed, GROUPS_OPEN_UP_TO, languageGroups, newClusterId } from '../clusters/model';
import { LanguageClustersChip } from '../clusters/parts';
import { appendClusterEvents } from '../clusters/clusterActions';
import { useOrgView } from '../org/useOrgView';
import { HomePrimary, HomeProgressBars, HomeSection, HomeSetup, LanguageListRow, Loading, OrgLanguageGroup, PeopleRows, type AddRow } from '../org/homeParts';
import { ClusterHomePage } from '../clusters/ClusterHomePage';
import { RenameSheet } from '../org/RenameSheet';
import { LanguagesRow, RelinkLanguoids } from '../org/LanguoidLinks';
import { OrgNameAndLicense } from '../org/OrgNameAndLicense';
import { AssignmentForm, type Assignment } from '../invites/MemberForm';
import { HelpSignIn } from '../invites/HelpSignIn';
import { InviteQrPage } from '../invites/InviteQrPage';
import { NewLanguageInviteStep } from '../org/NewLanguageInviteStep';
import { NewLanguageNameStep } from '../org/NewLanguageNameStep';
import { NewLanguageTeamStep } from '../org/NewLanguageTeamStep';
import { NewLanguageTranslateStep } from '../org/NewLanguageTranslateStep';
import { NewLanguageMaterialStep } from '../org/NewLanguageMaterialStep';
import { NewLanguageFlowStep } from '../org/NewLanguageFlowStep';
import { NewLanguageChecksStep } from '../org/NewLanguageChecksStep';
import { NewLanguageMakingStep } from '../org/NewLanguageMakingStep';

/**
 * What to say when something fails (error-tracking): a command's own reason,
 * or, for a fault, a code a tester can read out, having reported it.
 */
const failure = failureMessage;

// ---- shared reading ----------------------------------------------------------------------

function roleName(ctx: Ctx, roleId: string): string {
  return ctx.org.state?.roles[roleId]?.name.value || SEED_ROLES.find((r) => r.roleId === roleId)?.name || roleId;
}

// The level homes' building blocks are org/homeParts.tsx; what they read is org/useOrgView.ts.

// ---- Org Home -----------------------------------------------------------------------------------

/**
 * The organization and its languages (demo OrgHome with ProjectHome's
 * language list folded in): its languages, what they use and who is
 * assigned. Each language is its own stream (decision 63): the open one's
 * progress is folded here, the others' come from the app's Worker.
 */
export function OrgHome(ctx: Ctx) {
  const v = useOrgView(ctx);
  const [shown, setShown] = useState(20);
  // A desktop's sidebar names the organization; its page is then titled as its tab is (Progress is Map's).
  const orgInChrome = useOrgInChrome();
  if (!v.org || !v.state) return <Loading title={t('org.home.title')} />;
  const mine = Object.values(v.org.members[ctx.session.actorId] ?? {}).find((m) => m.removed.value === false && m.scope.level === 'org');
  const memberCount = new Set(memberEntries(v.org).map((e) => e.profileId)).size;
  // Adding a language is the organization's to do: org-scope Manage structure.
  const mayAdd = privilegesFor(v.org, ctx.session.actorId).has('manage_structure');
  // The demo's "Invite people" (gate assigner), and Invite itself, which a role may hold without assigning: it asks both.
  const canInvite = edgeAllowed(edgeFor('org_home', 'invite_member')!, ctx.session) && ctx.session.can('invite_members');
  // With clusters, the languages are grouped under them, then those in none (decision 108, amended 2026-10-20).
  const groups = languageGroups(v.org, v.languages);
  const addLanguage = mayAdd ? { label: t('org.home.newLanguage'), help: t('org.home.newLanguageHelp'), onPress: () => ctx.go('new_language') } : undefined;
  // Languages already here grouped under a name, without adding one (LAN-140): its own row, not found only inside New language.
  const addCluster: AddRow | undefined = mayAdd && v.languages.length > 0
    ? { label: t('org.home.newCluster'), help: t('org.home.newClusterHelp'), icon: 'layers', onPress: () => ctx.go('new_language', { cluster: 'new' }) } : undefined;
  // With no language yet, adding the first is the one big button: an invite then has no work to bring anyone to (UI audit, finding 50).
  const firstLanguage = v.languages.length === 0 && !!addLanguage;
  const invite = canInvite ? () => ctx.go('invite_member', { level: 'org' }) : undefined;
  return (
    <Screen header={<Header title={orgInChrome ? t('account.tabs.manage') : v.orgName} />}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: tile.lg, height: tile.lg, borderRadius: radius.lg, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' }}>
            <Ico name="building" size={28} color={C.primary} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            {/* Its name and license are changed here, where they show, not in Setup. */}
            <OrgNameAndLicense ctx={ctx} />
            <Text style={txt.xs}>{t('org.home.languages', { count: v.languages.length })} · {t('org.home.members', { count: memberCount })}</Text>
            {mine ? (
              <View style={{ flexDirection: 'row' }}>
                <HelpInfo label={roleName(ctx, mine.roleId.value)} detail={t('org.home.roleHelp')}><Badge label={roleName(ctx, mine.roleId.value)} tone="brand" /></HelpInfo>
              </View>
            ) : null}
          </View>
        </View>
        {v.languages.length && v.orgProgress ? <HomeProgressBars p={v.orgProgress} /> : null}
      </Card>
      {firstLanguage ? <HomePrimary label={t('work.lead.addLanguage')} icon="plus" help={t('org.home.newLanguageHelp')} onPress={addLanguage!.onPress} />
        : invite ? <HomePrimary label={t('org.home.invite')} icon="plus" help={t('org.home.inviteHelp')} onPress={invite} /> : null}
      {groups.length ? (
        <View>
          <SectionLabel label={t('org.home.languagesTitle')} />
          <View style={{ gap: space.md }}>
            {groups.map((g) => (
              <HelpRow key={g.key} of="org.languageGroup">
                <OrgLanguageGroup ctx={ctx} v={v} group={g} openAtFirst={v.languages.length <= GROUPS_OPEN_UP_TO} />
              </HelpRow>
            ))}
            {addLanguage ? (
              <Group>
                <Row icon="plus" label={addLanguage.label} help={addLanguage.help} onPress={addLanguage.onPress} last={!addCluster} />
                {addCluster ? <Row icon="layers" label={addCluster.label} help={addCluster.help} onPress={addCluster.onPress} last /> : null}
              </Group>
            ) : null}
          </View>
        </View>
      ) : (
        <>
          <HomeSection label={t('org.home.languagesTitle')} add={firstLanguage ? undefined : addLanguage} more={firstLanguage ? undefined : addCluster}>
            {v.languages.length === 0 ? (
              <View style={{ padding: space.lg }}><Text style={txt.smMuted}>{t('org.home.noLanguages')}</Text></View>
            ) : null}
            {v.languages.slice(0, shown).map((languageId) => (
              <HelpRow key={languageId} of="org.language">
                <LanguageListRow ctx={ctx} v={v} languageId={languageId} />
              </HelpRow>
            ))}
          </HomeSection>
          <ShowMore remaining={v.languages.length - shown} step={20} onMore={() => setShown((n) => n + 20)} />
        </>
      )}
      <RemovedLanguages org={ctx.org} actorId={ctx.session.actorId} name={ctx.name} toast={ctx.toast}
        onOpen={(languageId) => ctx.go('language_home', { languageId })} />
      <PeopleRows ctx={ctx} level="org" {...(firstLanguage && invite ? { invite } : {})} />
      <HomeSetup ctx={ctx} from="org_home" level="org" />
      <RelinkLanguoids ctx={ctx} />
    </Screen>
  );
}

// ---- A cluster -----------------------------------------------------------------------------------

/**
 * A cluster's page (decision 108, demo ADR-045): its languages and their
 * progress together, and what changes it (clusters/ClusterHomePage.tsx).
 */
export function ClusterHome(ctx: Ctx) {
  return <ClusterHomePage ctx={ctx} />;
}

// ---- Language Home ----------------------------------------------------------------------------------

/**
 * A language's page (decision 71, demo ADR-039; the prototype's AdminStart
 * and LangReady): until it is ready for translators, the four questions that
 * get it ready; once it is, seven rows and no More (decision 138): its
 * content template, reference material and review flow, each by the name
 * the organization's page uses with this language's pick as its line, each
 * opening that pick, its other options and the organization's shelf; People
 * and Roles, with join requests under them; its Languages and the public
 * listing. Its name (a pencil) and clusters are at the top, where they show.
 */
export function LanguageHome(ctx: Ctx) {
  const v = useOrgView(ctx);
  // A language's screens are about the open language: navigating with its id opens it.
  const languageId = v.openId;
  const s = useReadySummary(ctx);
  const requests = usePendingRequests(ctx);
  const help = useHelpMode();
  const listing = usePublicListing(ctx);
  const [renaming, setRenaming] = useState(false);
  if (!v.state) return <Loading title={t('org.language.title')} />;
  const info = languageInfo(v.org, languageId);
  if (!info) {
    return (
      <Screen header={<Header title={t('org.language.title')} onBack={ctx.back} />}>
        <EmptyState icon="globe" title={t('org.setup.noLanguages')} sub={t('org.language.addFirst')} />
      </Screen>
    );
  }
  const name = info.name;
  const atRoot = ctx.session.adminScope?.level === 'language';
  const back = atRoot ? undefined : ctx.back;
  const params = { level: 'language', languageId };
  const openMap = () => { ctx.setLanguage(languageId); ctx.go('map_home', { languageId }); };
  const n = s.team.length;
  const joinRows = requests.length === 0 ? null : requests.length === 1 ? (
    <Row leading={<IconTile icon="people" />} label={t('org.join.wantsToJoin', { name: requests[0]!.name ?? ctx.name(requests[0]!.profileId) })} sub={t('org.join.tapToLetIn')} last
      right={<CountBadge n={1} />} help={t('org.join.oneHelp')}
      onPress={() => ctx.go('edit_member', { memberId: requests[0]!.profileId, requestId: requests[0]!.id, level: 'language', asked: requests[0]!.createdAt,
        ...(requests[0]!.message ? { message: requests[0]!.message } : {}), ...(requests[0]!.name ? { name: requests[0]!.name } : {}) })} />
  ) : (
    <Row leading={<IconTile icon="people" />} label={t('org.join.peopleWant', { count: requests.length })} sub={t('org.join.tapToLetIn')} last
      right={<CountBadge n={requests.length} />} help={t('org.join.manyHelp')} onPress={() => ctx.go('members_list', params)} />
  );
  const mayRename = mayRenameLanguage(v.org, ctx.session.actorId, languageId);
  // The name and its clusters are changed where they show, at the top (decision 138).
  const top = {
    // A language lead's Manage tab opens here, with no Back: the organization is one tap up, where Back would be.
    ...(atRoot ? { up: { label: v.orgName, help: t('org.language.upHelp'), onPress: () => ctx.go('org_home') } } : {}),
    ...(mayRename ? { rename: { label: t('org.rename.languageTitle', { name }), help: t('org.rename.rowHelp'), onPress: () => setRenaming(true) } } : {}),
    // Removing it is whoever may add a language (docs/decisions/2026-12-03-an-admin-removes-a-language.md).
    titleExtra: <RemoveLanguageButton org={ctx.org} actorId={ctx.session.actorId} languageId={languageId} name={name} toast={ctx.toast}
      sub={[v.progressOf(languageId) ? progressLine(v.progressOf(languageId)!) : '', t('org.home.members', { count: languagePeople(v.org, languageId).size })].filter(Boolean).join(' · ')} />,
    below: <LanguageClustersChip ctx={ctx} languageId={languageId} language={name} />
  };
  const renameSheet = (
    <RenameSheet ctx={ctx} visible={renaming} onClose={() => setRenaming(false)} current={name}
      title={t('org.rename.languageTitle', { name })} sub={t('org.rename.languageSub', { org: v.orgName, code: info.code.toUpperCase() })}
      what="rename language" // i18n-ignore: log label
      warn={(next) => {
        const alike = similarLanguages(v.org, { code: '', name: next, except: languageId });
        return alike.length ? t('org.rename.takenBody', { languages: alike.map((l) => `${l.name} (${l.code.toUpperCase()})`).join(t('admin.list.separator')) }) : null;
      }}
      save={(next) => renameLanguage(ctx.org, languageId, next).then(() => undefined)} />
  );
  // Roles are the organization's: whoever may change them opens them there (decision 63).
  const rolesRow = (
    <Row leading={<IconTile icon="star" />} label={t('org.setup.roles')} sub={t('org.language.rolesSub', { count: liveRoles(ctx.org.state?.roles).length })} help={t('org.setup.rolesHelp')}
      onPress={() => ctx.go('roles_home', v.org && privilegesFor(v.org, ctx.session.actorId).has('manage_roles') ? { level: 'org' } : params)} last={!joinRows} />
  );
  // The language itself: the languages it is about, and whether the public list shows it.
  const itself = (
    <Group>
      <LanguagesRow ctx={ctx} languageId={languageId} name={name} code={info.code} languoidId={info.languoidId} may={mayRename} last={!listing.may} />
      {listing.may ? (
        <Row leading={<IconTile icon="eye" />} label={t('org.more.publicList')} role="switch" checked={listing.listed} disabled={listing.busy} last
          help={listing.listed ? t('org.more.publicListOnHelp') : t('org.more.publicListOffHelp')} onPress={() => void listing.set(!listing.listed)} />
      ) : null}
    </Group>
  );
  const listingError = listing.error ? <Banner icon="flag" tone="amber" title={t('org.listing.failed')} body={listing.error} /> : null;

  if (!s.readiness.ready) {
    const next = s.readiness.current;
    return (
      <Screen header={<BigTop onBack={back} over={name} title={t('getReady.title', { language: name })} {...top} />} bodyStyle={{ gap: space.md }}
        footer={next >= 0 ? <PrimaryBtn label={questionLabel(QUESTIONS[next]!.id)} icon="right" help={t('getReady.nextQuestionHelp')}
          onPress={() => ctx.go('get_ready', { languageId, step: String(next + 1) })} /> : undefined}>
        <ReadyChecklist ctx={ctx} s={s} />
        {help ? <QuietLink icon="playSolid" label={t('admin.howItWorks.link', { length: formatClock(40_000) })} detail={t('admin.howItWorks.detail')}
          onPress={() => { help.setOn(true); help.tell(t('admin.howItWorks.title'), howItWorks(name)); }} /> : null}
        <Group>
          <Row leading={<IconTile icon="book" />} label={t('org.more.seeWork')} help={t('org.more.seeWorkHelp')} onPress={openMap} />
          {rolesRow}
          {joinRows}
        </Group>
        {itself}
        {listingError}
        {renameSheet}
      </Screen>
    );
  }
  // One name for each thing, everywhere (decision 138): the row is what it is, its line this language's pick, and the
  // pick's page lists the others and the organization's shelf.
  return (
    <Screen header={<BigTop onBack={back} title={name} {...top}
      status={t('org.language.readyStatus', { count: n })} statusTone="green" />} bodyStyle={{ gap: space.md }}
      footer={<PrimaryBtn label={t('org.more.seeWork')} icon="book" help={t('org.more.seeWorkHelp')} onPress={openMap} />}>
      <Group>
        <Row leading={<IconTile icon="template" />} label={t('org.language.contentTemplate')} sub={s.lines[0]} help={t('org.language.contentTemplateHelp')}
          onPress={() => ctx.go('get_ready', { languageId, step: 'template' })} />
        <Row leading={<IconTile icon="listen" />} label={t('org.language.referenceMaterial')} sub={s.lines[1] ?? t('org.language.nothingOffered')} help={t('org.language.referenceMaterialHelp')}
          onPress={() => ctx.go('get_ready', { languageId, step: 'helps' })} />
        <Row leading={<IconTile icon="flow" />} label={t('org.language.reviewFlow')} sub={s.lines[2]} help={t('org.language.reviewFlowHelp')}
          onPress={() => ctx.go('get_ready', { languageId, step: 'flow' })} last />
      </Group>
      <Group>
        <Row leading={<IconTile icon="people" />} label={t('org.people.title')} sub={t('org.language.peopleSub', { count: n })} help={t('org.people.membersHelp')}
          onPress={() => ctx.go('members_list', params)} />
        {rolesRow}
        {joinRows}
      </Group>
      {itself}
      {listingError}
      {renameSheet}
    </Screen>
  );
}

// ---- Members ----------------------------------------------------------------------------------

function Avatar(props: { id: string; name?: string | undefined; size?: number }) {
  const person = usePerson();
  return <PersonAvatar look={props.name ? personLook(props.id, props.name) : person(props.id)} size={props.size ?? 40} />;
}

/** One member: role badge and edit, or view only with a lock (demo MemberRows). */
function MemberRow(props: { ctx: Ctx; e: MemberEntry; target: string; editable: boolean; level: ScopeLevel; last?: boolean }) {
  const { ctx, e } = props;
  const beside = useOpenDetail();
  return (
    <Row testID={`person-${e.profileId}`} leading={<Avatar id={e.profileId} />} label={ctx.name(e.profileId)} muted={!props.editable} last={props.last}
      current={beside?.screen === 'edit_member' && beside.params['memberId'] === e.profileId}
      sub={e.since ? memberJoined(props.target, decodeHlc(e.since).wallMs) : props.target}
      onPress={props.editable ? () => ctx.go('edit_member', { memberId: e.profileId, entry: e.key, level: props.level }) : undefined} help={t('org.members.memberHelp')}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Badge label={roleName(ctx, e.roleId)} tone={props.editable ? 'brand' : 'default'} />
          {props.editable ? <Ico name="right" size={22} color={C.muted} />
            : <HelpInfo label={t('common.viewOnly')} detail={t('org.members.lockedHelp')}><Ico name="lock" size={18} color={C.faint} /></HelpInfo>}
        </View>
      } />
  );
}

export function MembersList(ctx: Ctx) {
  const v = useOrgView(ctx);
  const level = parseLevel(ctx.params['level'] ?? ctx.session.adminScope?.level);
  const languageId = level === 'language' ? v.openId : undefined;
  const mayInvite = ctx.session.can('invite_members');
  const entries = useMemo(() => memberEntries(v.org), [v.org]);
  // The list last read stays shown offline; with none saved, the screen says it needs a connection rather than that nobody asked (UI audit, finding 85).
  const joins = useJoinRequestList(ctx.language.orgId, mayInvite, ctx.inbox.waiting);
  const decided = v.org?.joinDecisions ?? {};
  const requests = joins.rows.filter((r) => !decided[r.id]);
  const [shown, setShown] = useState(30);

  const current = membersAt(entries, level, languageId);
  const higher = membersAbove(entries, level);
  const params = { level, ...(languageId ? { languageId } : {}) };
  // Only at a scope where this person holds Invite (the server checks the same).
  const edit = (e: MemberEntry) => mayInviteAt(mayInvite, v.org, ctx.session.actorId, e.scope);
  const rows = (list: MemberEntry[]) => list.map((e, i) => (
    <HelpRow key={e.key} of="org.member">
      <MemberRow ctx={ctx} e={e} target={v.target(e.scope)} editable={edit(e)} level={level} last={i === list.length - 1} />
    </HelpRow>
  ));
  const group = (by: 'language', label: string) => {
    const { groups, count } = membersByLanguage(entries);
    const d = ctx.details(`members:${level}:${by}`);
    return (
      <View style={{ gap: space.sm }}>
        <Row icon="globe" label={label} sub={t('org.members.count', { count })} last
          help={d.open ? t('help.details.disclosureOpen') : t('org.members.byLanguageHelp')} onPress={d.onToggle} expanded={d.open} right={<Ico name={d.open ? 'up' : 'down'} size={22} color={C.primary} />} />
        {d.open ? [...groups].map(([key, list]) => (
          <View key={key} style={{ gap: space.xs }}>
            <Text style={[txt.label, { paddingHorizontal: space.xs }]}>
              {v.label(key)} · {formatNumber(list.length)}
            </Text>
            <Group>{rows(list)}</Group>
          </View>
        )) : null}
      </View>
    );
  };
  if (!v.org) return <Loading title={t('org.people.members')} onBack={ctx.back} />;
  const total = formatNumber(current.length + requests.length);
  return (
    <Screen header={<Header title={t('org.people.members')} onBack={ctx.back}
      action={mayInvite ? <SmallBtn label={t('org.members.invite')} icon="plus" tone="primary" help={t('org.home.inviteHelp')} onPress={() => ctx.go('invite_member', params)} /> : undefined} />}>
      <Text style={txt.xs}>{level === 'org' ? t('org.members.introOrg') : t('org.members.introLanguage')}</Text>
      <SectionLabel label={level === 'org' ? t('org.members.sectionOrg', { total }) : t('org.members.sectionLanguage', { total })} />
      {joins.offline && requests.length === 0 ? <Banner icon="cloud" title={t('org.members.connectToSee')} /> : null}
      <Group>
        {requests.map((r) => (
          <HelpRow key={r.id} of="org.request">
            <Row leading={<Avatar id={r.profileId} name={r.name} />} label={r.name ?? ctx.name(r.profileId)} sub={r.message || t('admin.asked.toJoin')}
              help={t('org.members.requestHelp')} onPress={() => ctx.go('edit_member', { memberId: r.profileId, requestId: r.id, level, ...(r.name ? { name: r.name } : {}) })}
              right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}><Badge label={t('org.members.pending')} tone="amber" /><Ico name="right" size={22} color={C.muted} /></View>} />
          </HelpRow>
        ))}
        {rows(current.slice(0, shown))}
        {current.length === 0 && requests.length === 0 ? (
          <View style={{ padding: space.lg }}><Text style={txt.smMuted}>{t('org.members.none')}</Text></View>
        ) : null}
      </Group>
      <ShowMore remaining={current.length - shown} step={30} onMore={() => setShown((n) => n + 30)} />
      {level !== 'language' ? (
        <>
          <SectionLabel label={t('org.members.expandBy')} />
          {group('language', t('org.members.byLanguage'))}
        </>
      ) : null}
      {higher.length > 0 ? (
        <>
          <SectionLabel label={t('org.members.higher')} />
          <Group>{higher.map((e, i) => (
            <HelpRow key={e.key} of="org.higherMember">
              <MemberRow ctx={ctx} e={e} target={v.target(e.scope)} editable={false} level={level} last={i === higher.length - 1} />
            </HelpRow>
          ))}</Group>
        </>
      ) : null}
    </Screen>
  );
}

// ---- Invite, and editing a member (one form, as in the demo) ------------------------------------

function scopeOf(value: Assignment): Scope | null {
  if (value.level === 'org') return { level: 'org' };
  return value.languageId ? { level: 'language', languageId: value.languageId } : null;
}

/**
 * Invite someone (decision 71, demo ADR-039; the prototype's Invite): what
 * will they do, in plain words, then a code to scan. The email invite and a
 * code for one person by name (Invite by QR) are one quiet tap away, as are
 * the organization's other roles and a new one.
 */
export function InviteMember(ctx: Ctx) {
  const v = useOrgView(ctx);
  const level = parseLevel(ctx.params['level'] ?? ctx.session.adminScope?.level);
  const me = ctx.session.actorId;
  const granted = grantableLanguages(ctx.org.state, me);
  const mayOrg = level === 'org' && mayGrantAt(ctx.org.state, me, { level: 'org' });
  const scopes = [
    ...granted.map((id) => ({ key: id, label: v.label(id), scope: { level: 'language', languageId: id } as Scope })),
    ...(mayOrg ? [{ key: 'org', label: granted.length ? t('org.invite.allOfThem') : v.orgName, scope: { level: 'org' } as Scope }] : [])
  ];
  const asked = ctx.params['languageId'];
  // The open language first, never every language unless nothing narrower may be granted (UI audit, finding 93).
  const initial = asked && granted.includes(asked) ? asked : granted.includes(ctx.language.languageId) ? ctx.language.languageId : granted.length === 1 ? granted[0]! : mayOrg ? 'org' : granted[0] ?? '';
  const [email, setEmail] = useState<{ roleId: string; scope: Scope } | null>(null);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send() {
    if (!email || !looksLikeEmail(address)) return;
    setBusy(true);
    setError('');
    try {
      const refused = await emailInvite(ctx.language.orgId, email.roleId, email.scope, address);
      if (refused) { setError(refused); return; }
      ctx.toast(t('org.invite.sent', { address: address.trim(), role: roleName(ctx, email.roleId) }));
      setEmail(null);
      ctx.back();
    } catch (e) {
      // Offline, or the server would not make the invite.
      noteExpected('send invite', e);
      setError(inviteFailureText(e));
    } finally {
      setBusy(false);
    }
  }
  const params = (roleId: string | null, s: { scope: Scope } | null) => ({
    level: s?.scope.level ?? level, ...(s?.scope.level === 'language' ? { languageId: s.scope.languageId } : {}), ...(roleId ? { roleId } : {})
  });
  return (
    <>
      <InviteSomeone ctx={ctx} scopes={scopes} initialScope={initial}
        header={(back, s) => <Header title={t('org.invite.title')} sub={!s ? v.orgName : s.scope.level === 'org' ? v.orgName : s.label} onBack={back} />}
        label={(s) => t('admin.invite.teamLabel', { name: s.scope.level === 'org' ? v.orgName : s.label })}
        onDone={ctx.back}
        {...(ctx.session.can('manage_roles') ? { onNewRole: () => ctx.go('role_editor', { roleId: 'new' }) } : {})}
        disabled={scopes.length === 0 ? t('org.invite.cannot') : undefined}
        links={(roleId, s) => [
          { label: t('org.invite.byEmail'), icon: 'send' as const, help: t('org.invite.byEmailHelp'), onPress: () => setEmail({ roleId, scope: s.scope }) },
          { label: t('org.invite.byName'), icon: 'user' as const, help: t('org.invite.byNameHelp'), onPress: () => ctx.go('invite_qr', params(roleId, s)) }
        ]} />
      <Sheet visible={!!email} title={t('org.invite.emailTitle')} sub={email ? `${roleName(ctx, email.roleId)} · ${email.scope.level === 'org' ? v.orgName : v.label(email.scope.languageId)}` : undefined}
        onClose={() => setEmail(null)}
        footer={<PrimaryBtn label={t('org.invite.send')} icon="send" busy={busy} disabled={!looksLikeEmail(address)} onPress={() => void send()} />}>
        <Field label={t('org.invite.emailLabel')} value={address} onChangeText={setAddress} placeholder={t('org.invite.emailPlaceholder')} keyboardType="email-address" autoCapitalize="none" />
        {error ? <Banner icon="flag" tone="amber" title={t('org.invite.notSent')} body={error} /> : null}
      </Sheet>
    </>
  );
}

/**
 * Letting someone in (decision 71, demo ADR-039; the prototype's
 * JoinRequest): what will they do, in the same plain words as inviting, and
 * in which language; then Let them in, or Say no. It decides the request
 * as Members and the Inbox always have (decide_join_request_v2).
 */
function JoinRequest(ctx: Ctx) {
  const v = useOrgView(ctx);
  const requestId = ctx.params['requestId']!;
  const memberId = ctx.params['memberId'] ?? '';
  const who = ctx.params['name'] ?? ctx.name(memberId);
  const me = ctx.session.actorId;
  const granted = grantableLanguages(v.org, me);
  const mayOrg = mayGrantAt(v.org, me, { level: 'org' });
  const [asked, setAsked] = useState(ctx.params['asked']);
  const [message, setMessage] = useState(ctx.params['message'] ?? '');
  useEffect(() => {
    if (asked) return;
    let live = true;
    // Opened from the Inbox or Members: when they asked, and what they said, come with the request.
    void pendingRequests(ctx.language.orgId).then((list) => {
      const r = list.find((x) => x.id === requestId);
      if (live && r) { setAsked(r.createdAt); setMessage(r.message); }
    }).catch((e: unknown) => noteExpected('join request', e));
    return () => { live = false; };
  }, [asked, requestId, ctx.language.orgId]);
  const [choice, setChoice] = useState<string>('translate');
  const [others, setOthers] = useState(false);
  const open = ctx.language.languageId;
  const [where, setWhere] = useState<string>(granted.includes(open) ? open : granted[0] ?? 'org');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allowed = ctx.session.can('invite_members');
  const scope: Scope | null = where === 'org' ? (mayOrg ? { level: 'org' } : null) : { level: 'language', languageId: where };
  // Only roles they may grant where the person is let in (decisions.md 75); with no scope yet, none.
  const roles = usePlainRoles(ctx, scope ?? { level: 'org' });
  const roleId = roles.choices.find((c) => c.id === choice)?.roleId ?? roles.others.find((r) => r.id === choice)?.id ?? null;
  const first = firstName(who);
  async function decide(accept: boolean) {
    if (busy || (accept && (!roleId || !scope))) return;
    setBusy(true);
    setError('');
    try {
      if (accept) await decideRequest(requestId, true, roleId!, scope!);
      else await decideRequest(requestId, false);
      await ctx.org.sync();
      ctx.toast(!accept ? t('org.join.saidNo', { name: who })
        : scope?.level === 'language' ? t('org.join.inAsRoleIn', { name: who, role: roleName(ctx, roleId!), language: v.label(scope.languageId) })
          : t('org.join.inAsRole', { name: who, role: roleName(ctx, roleId!) }));
      ctx.back();
    } catch (e) {
      setError(failure('decide join request', e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen header={<Header title={t('org.join.wantsToJoin', { name: who })} sub={askedAgo(asked, Date.now())} onBack={ctx.back} close />}
      bodyStyle={{ paddingHorizontal: 20, gap: space.md }}
      footer={allowed ? (
        <>
          <PrimaryBtn label={t('org.join.letIn', { name: first })} icon="check" busy={busy} disabled={!roleId || !scope} onPress={() => void decide(true)} />
          <QuietLinks items={[{ label: t('org.join.sayNo'), icon: 'close', help: t('org.join.sayNoHelp'), onPress: () => void decide(false) }]} />
        </>
      ) : undefined}>
      {message ? <Text style={[txt.sm, { color: C.muted, paddingHorizontal: space.xs }]}>{t('org.join.message', { message })}</Text> : null}
      <SectionLabel label={t('admin.invite.whatWillTheyDo')} />
      {ctx.session.can('manage_roles') ? <DashedRow icon="plus" label={t('admin.invite.newRole')} detail={t('admin.invite.newRoleHelp')} onPress={() => ctx.go('role_editor', { roleId: 'new' })} /> : null}
      {/* help-each: each plain role does different work */}
      {roles.choices.map((c) => (
        <RadioRow key={c.id} icon={c.icon as IconName} label={c.label} help={plainRoleHelp(c.id)} on={choice === c.id} onPress={() => setChoice(c.id)} />
      ))}
      {roles.others.length ? (others ? roles.others.map((r) => (
        <HelpRow key={r.id} of="join.otherRole">
          <RadioRow icon="star" label={r.name} help={t('admin.invite.pickRoleHelp')} on={choice === r.id} onPress={() => setChoice(r.id)} />
        </HelpRow>
      )) : <QuietLink icon="down" label={t('admin.invite.otherRoles', { total: formatNumber(roles.others.length) })} detail={t('admin.invite.otherRolesHelp')}
        onPress={() => setOthers(true)} />) : null}
      <SectionLabel label={t('admin.invite.whichLanguage')} />
      <Pills>
        {granted.map((id) => (
          <HelpRow key={id} of="join.language">
            <Chip label={v.label(id)} on={where === id} help={t('admin.invite.scopeLanguageHelp')} onPress={() => setWhere(id)} />
          </HelpRow>
        ))}
        {mayOrg ? <Chip label={granted.length ? t('org.invite.allOfThem') : v.orgName} on={where === 'org'} help={t('admin.invite.scopeOrgHelp')} onPress={() => setWhere('org')} /> : null}
      </Pills>
      {!allowed ? <Banner icon="lock" title={t('common.viewOnly')} body={t('org.join.viewOnly')} /> : null}
      {error ? <Banner icon="flag" tone="amber" title={t('org.notSaved')} body={error} /> : null}
    </Screen>
  );
}

export function EditMember(ctx: Ctx) {
  return ctx.params['requestId'] ? <JoinRequest {...ctx} /> : <MemberEditor {...ctx} />;
}

/** One member's role and where it applies (ORG-7), with their sign-in help and Remove. */
function MemberEditor(ctx: Ctx) {
  const v = useOrgView(ctx);
  const memberId = ctx.params['memberId'] ?? '';
  const requestId = ctx.params['requestId'];
  const viewLevel = parseLevel(ctx.params['level'] ?? ctx.session.adminScope?.level);
  const entries = useMemo(() => memberEntries(v.org).filter((e) => e.profileId === memberId), [v.org, memberId]);
  const entry = entries.find((e) => e.key === ctx.params['entry']) ?? entries[0];
  const pending = !!requestId;
  // The demo's "Assign a role and scope": deciding needs org-scope Invite, so every level is open.
  const levels: ScopeLevel[] = pending ? assignableLevels(v.org, ctx.session.actorId, 'org')
    : [...new Set([...(entry ? [entry.scope.level] : []), ...assignableLevels(v.org, ctx.session.actorId, viewLevel)])];
  const [form, setForm] = useState<Assignment>({
    roleId: entry?.roleId ?? '',
    level: pending ? 'org' : entry?.scope.level ?? 'org',
    languageId: entry?.scope.level === 'language' ? entry.scope.languageId : ''
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Nobody changes or removes a role that holds more than they do (decisions.md 75).
  const outranked = !!entry && !mayChangeMembership(v.org, ctx.session.actorId, memberId, entry.scope);
  const allowed = ctx.session.can('invite_members') && !outranked;
  const scope = scopeOf(form);
  // An organization always keeps someone who can manage roles (decided 2026-10-13, PEOPLE-026; the server holds it).
  const onlyManager = !pending && entry?.scope.level === 'org' && leavesNoRoleManager(v.org, memberId, undefined);
  const keepsManager = !onlyManager || !leavesNoRoleManager(v.org, memberId, scope?.level === 'org' ? form.roleId : undefined);
  // Only roles they could grant at the chosen scope, and the one held now.
  const roles = grantableRoles(v.org, ctx.session.actorId, scope ?? null, entry?.roleId);
  // A requester's name comes with the request (decisions.md 65), not from the members' names.
  const requesterName = pending ? ctx.params['name'] : undefined;
  const who = requesterName ?? ctx.name(memberId);

  async function runOrg(ops: OrgOp[]) {
    await appendOrgOps(ctx.org, ops);
  }
  async function attempt(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await work(); ctx.back(); } catch (e) {
      setError(failure('edit member', e));
    } finally { setBusy(false); }
  }
  const save = () => attempt(async () => {
    if (!scope || !form.roleId) return;
    const role = roleName(ctx, form.roleId);
    if (pending) {
      await decideRequest(requestId!, true, form.roleId, scope);
      await ctx.org.sync();
      ctx.toast(t('org.member.isNow', { name: who, role }));
      return;
    }
    if (!entry) return;
    const plan = changeMembership(entry, { roleId: form.roleId, scope });
    if (plan.apply.length === 0) return;
    await runOrg(plan.apply);
    ctx.toast(t('org.member.isNow', { name: who, role }));
  });
  const remove = () => attempt(async () => {
    if (!entry) return;
    const plan = removeMembership(entry);
    await runOrg(plan.apply);
    ctx.toast(entry.scope.level === 'org' ? t('org.member.removedOrg', { name: who }) : t('org.member.removedLanguage', { name: who }));
  });
  // Removing someone asks first (decision 134): nothing undoes it after, and they come back only by joining again.
  const [asking, setAsking] = useState(false);
  const decline = () => attempt(async () => {
    await decideRequest(requestId!, false);
    await ctx.org.sync();
    ctx.toast(t('org.member.declined', { name: who }));
  });

  if (!entry && !pending) {
    return (
      <Screen header={<Header title={t('org.member.editTitle')} onBack={ctx.back} />}>
        <EmptyState icon="user" title={t('org.member.notMember')} sub={t('org.member.notMemberSub')} />
      </Screen>
    );
  }
  const sub = pending ? (ctx.params['message'] || t('org.member.awaiting')) : `${roleName(ctx, entry!.roleId)} · ${v.target(entry!.scope)}`;
  // Save Assignment waits for a change (a request is decided by choosing, so it is ready at once).
  const changed = pending || (!!entry && !!scope && changeMembership(entry, { roleId: form.roleId, scope }).apply.length > 0);
  const ready = allowed && !!form.roleId && !!scope && changed && keepsManager;
  return (
    <Screen header={<Header title={pending ? t('org.member.assignRole') : who} sub={sub} onBack={ctx.back} />}
      footer={allowed ? (
        <>
          <PrimaryBtn label={pending ? t('org.member.assignRole') : t('org.member.saveAssignment')} disabled={!ready} busy={busy} onPress={() => void save()} />
          {pending ? <GhostBtn label={t('org.member.decline')} tone="red" help={t('org.member.declineHelp')} onPress={() => void decline()} disabled={busy} /> : null}
        </>
      ) : undefined}>
      <Row leading={<Avatar id={memberId} name={requesterName} size={48} />} label={who} sub={pending ? t('admin.asked.toJoin') : v.target(entry!.scope)} />
      {!pending && memberId ? <HelpSignIn memberId={memberId} who={who} /> : null}
      <Text style={txt.xs}>{pending ? t('org.member.introPending') : t('org.member.intro')}</Text>
      {allowed ? <AssignmentForm ctx={ctx} roles={roles} levels={levels} value={form} onChange={setForm} />
        : <Banner icon="lock" title={t('common.viewOnly')} body={outranked ? t('org.member.outranked', { name: who }) : t('org.member.viewOnly')} />}
      {allowed && onlyManager ? <Banner icon="lock" title={memberId === ctx.session.actorId ? t('org.member.onlyManagerYou') : t('org.member.onlyManager', { name: who })} body={t('org.member.onlyManagerSub')} /> : null}
      {error ? <Banner icon="flag" tone="amber" title={t('org.notSaved')} body={error} /> : null}
      {allowed && !pending && !onlyManager ? (
        // The demo has no Remove here; kept as a quiet link below the form, away from Save. It asks first.
        <LinkBtn label={entry!.scope.level === 'org' ? t('org.member.removeFromOrg') : t('org.member.removeFromLanguage')} color={TINT.redText}
          help={t('org.member.removeHelp')} onPress={() => { if (!busy) setAsking(true); }} style={{ alignSelf: 'center' }} />
      ) : null}
      {entry ? (
        <ConfirmDelete visible={asking} name={who} title={t('org.member.removeAsk', { name: who })} sub={sub} busy={busy}
          confirmLabel={entry.scope.level === 'org' ? t('org.member.removeFromOrg') : t('org.member.removeFromLanguage')}
          onClose={() => setAsking(false)} onConfirm={() => { setAsking(false); void remove(); }} />
      ) : null}
    </Screen>
  );
}

// ---- Invite by QR -------------------------------------------------------------------------------------

/** Invite by QR: a role, a name, then the code to scan (invites/InviteQrPage.tsx). */
export function InviteQr(ctx: Ctx) {
  return <InviteQrPage ctx={ctx} />;
}

// ---- New language --------------------------------------------------------------------------

/**
 * A new language (ORG-2, decisions 63, 71, 146; the prototype's NewLang and
 * NewLangFlow): an overview of its six stages, then one question per page,
 * the likely answer picked, the stages lit along the top.
 *   0 the overview: the six stages down one path, then Start
 *   1 its name, found in the language list as it is typed (online), or
 *     a name and code of its own, unlinked until someone links it
 *   2 what it will translate (its template), then how it is broken up and
 *     which part of the Bible
 *   3 its reference material: the languages it is in (decision 130), then
 *     what its team will have in them, ticked
 *   4 its review flow: a ready-made one, or none to start from ("I'll choose
 *     the checks"), then its checks on the pages a ready language sets them
 *     up on, as a draft the language starts with (checks/languageDraftModel.ts);
 *     Continue adds it, saying what it is doing part by part under a bar
 *     that keeps moving
 *   5 time to invite people: each role with what it lets them do, and a code
 *     that can put them on its checks
 * It is listed in the organization's stream first; its own stream then
 * starts with the template, its checks and what it is offered.
 *
 * The library reads the later steps need wait until the six steps are on
 * screen, or a page past them is open (library/libraryWaitContext.ts):
 * started with the overview, they held it 8 s on a slow Android tablet.
 */
export function NewLanguage(ctx: Ctx) {
  const [waiting, setWaiting] = useState(true);
  const ready = useCallback(() => setWaiting(false), []);
  return (
    <LibraryWaitContext.Provider value={waiting}>
      <NewLanguageSteps ctx={ctx} libraryReady={ready} />
    </LibraryWaitContext.Provider>
  );
}

/** New language's pages; `libraryReady` lets the library reads start. */
function NewLanguageSteps({ ctx, libraryReady }: { ctx: Ctx; libraryReady: () => void }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  // A Bible Brain Bible ticked on Reference material is numbered in LangQuest's English versification when added.
  const versifications = useSharedItems('versification', lib.orgId);
  // Opened from a cluster's page, one language already in it.
  const fromCluster = ctx.params['clusterId'] ?? null;
  // Opened as New cluster from Manage (LAN-140).
  const clusterFirst = ctx.params['cluster'] === 'new';
  const wizard = useNewLanguage(fromCluster, clusterFirst);
  const {
    step, setStep, languagePage, setLanguagePage, name, code, picked, filled, many, joins, newCluster,
    clusterTitle, batch, existing, madeRef, scope, chosenBooks,
    materialPage, setMaterialPage, ticked, flowPage, setFlowPage, flowKey,
    setStartAgain, making, setMaking, created, setCreated, busy, setBusy, setError, readsPicked
  } = wizard;
  // A name of the person's own with the picked language in it searches for that language, so Change finds it again (LAN-141).
  const search = useLanguoidSearch(languoidQuery(name, filled), !picked);
  const mayGroup = mayManageClusters(ctx.org.state, ctx.session.actorId);
  const kinds = useMemo(() => (state ? deriveKinds(state) : []), [state]);
  // The languages its translators use, asked right after its name (decisions 84, 193): the admin's own when there is
  // anything in it, else English. Its Bibles, guides, templates, flows and book names follow them.
  const reader = readerLanguage();
  const names = useBookNameSets(ctx);
  const named = useMemo(() => [...new Set(names.sets.map((n) => n.doc.language))], [names.sets]);
  const refs = useReferenceLanguages(ctx, [...(readsPicked ?? []), reader, 'eng'], named);
  // The languages its Bibles and guides may be in, the main one first (decision 130).
  const readsAll = readsPicked ?? [startingLanguage(refs.choices, reader)];
  const reads = readsAll[0]!;
  // What it translates and how the Bible is broken up (decision 74), from templates in those languages or saying none.
  const tq = useTranslate(ctx, null, readsAll);
  // Flows in the languages the team reads, or saying none (decision 84, amended 2026-10-20): asked on the page before.
  const chk = useCheckChoices(ctx, state?.flow?.value.itemId ?? null, kinds, readsAll);
  const material = useNewLanguageOffers(ctx, readsAll, refs.sets);
  const isOn = (key: string) => ticked[key] ?? material.suggested.has(key);
  const offers = material.items.filter((x) => isOn(x.key));
  const offerNames = offers.map((o) => o.label);
  const doc = tq.doc;
  const choosing = flowKey === CHOOSE_STEPS;
  const flow = choosing ? null : chk.entries.find((e) => e.c.key === (flowKey ?? chk.first?.c.key)) ?? null;
  const flowChoice = choosing ? CHOOSE_STEPS : flow?.c.key ?? null;
  // Its checks before it exists (decision 146): the draft its checks pages work on, through a ctx whose language it is.
  const snap = useChecksDraft();
  const draftContext = useMemo(() => (snap ? draftCtx(ctx, snap) : null), [ctx, snap]);
  const undo = useChecksUndo(draftContext ?? ctx);
  // A draft left from an earlier New language is not this one's.
  useEffect(() => { clearDraft(); return () => clearDraft(); }, []);
  const orgName = ctx.org.state?.org?.value.name ?? t('org.newLanguage.theOrganization');
  const title = many ? clusterTitle.trim() || t('clusters.newLanguage.theCluster') : name.trim() || t('org.newLanguage.theLanguage');
  // The draft's pages name it and read its reference languages as they are answered.
  const readsKey = readsAll.join('|');
  useEffect(() => { setDraftAnswers({ name: title, reads: readsKey.split('|') }); }, [title, readsKey]);
  // What Continue adds: the one language, or each new one of the cluster.
  const toMake: NewOne[] = many ? batch : [{ key: 'one', name: name.trim(), code: (picked?.code ?? code).trim(), languoidId: picked?.id ?? null }];
  const ready1 = many ? !!clusterTitle.trim() && batch.length + existing.size > 0 : !!name.trim() && (joins !== NEW_CLUSTER || !!newCluster.trim());
  // Names and codes identify nothing, so a second Dinka is only warned about (decision 76).
  const theCode = picked?.code ?? code;
  const alike = useMemo(() => similarLanguages(ctx.org.state, { code: theCode, name }), [ctx.org.state, theCode, name]);

  /** The checks page, from the flow picked: a new draft when it is another flow than the draft's. */
  function toChecks(again = false) {
    if (!flowChoice) return;
    const plan = draftPlan(snap?.draft, flowChoice, again);
    if (plan === 'open') { setFlowPage('checks'); return; }
    if (plan === 'ask') { setStartAgain(true); return; }
    let specs: EventSpec[];
    try {
      specs = startingSpecs({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), flow: choosing || !flow ? null : { name: flow.c.name, kinds: chk.kindsOf(flow.doc), steps: flow.doc.steps } });
    } catch (e) {
      setError(failure('new language checks', e));
      return;
    }
    startDraft({ name: title, reads: readsAll, actorId: ctx.session.actorId, from: flowChoice, specs, nowMs: Date.now() });
    setStartAgain(false);
    setFlowPage('checks');
  }

  /** The cluster the new languages go in: one already here (by id, or by the same name), or a new one with its name. */
  function clusterTarget(): { clusterId: string; name?: string } | null {
    const org = ctx.org.state;
    const named = (n: string) => {
      const same = clusterNamed(org, n);
      return same ? { clusterId: same.clusterId } : { clusterId: newClusterId(n, Crypto.randomUUID()), name: n.trim() };
    };
    if (many) return named(clusterTitle);
    if (joins === NEW_CLUSTER) return newCluster.trim() ? named(newCluster) : null;
    return joins && clusterName(org, joins) ? { clusterId: joins } : null;
  }

  /** A cluster of languages already here and nothing new: it is made at once, and its page opens. */
  async function groupOnly() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const target = clusterTarget()!;
      await appendClusterEvents(ctx, clusterEvents(ctx.org.state, { ...target, add: [...existing] }));
      ctx.toast(t('clusters.newLanguage.made', { cluster: clusterTitle.trim(), count: existing.size }));
      ctx.go('cluster_home', { clusterId: target.clusterId });
    } catch (e) {
      setError(failure('new cluster', e));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    const list = toMake;
    const checks = snap?.draft.specs;
    if (list.length === 0 || list.some((l) => !l.name) || busy || !tq.ready || !checks) return;
    setBusy(true);
    setError('');
    const target = clusterTarget();
    // Each part is named on screen before it starts, and the screen is drawn before the work goes on.
    const parts = newLanguageParts(offers.length > 0, { ...(many ? { each: list.length } : {}), cluster: !!target });
    try {
      const made = await createLanguages({
        org: ctx.org.state, actorId: ctx.session.actorId, reads, alsoReads: readsAll.slice(1), scope, chosenBooks, checks, offers,
        // Its book names: the library's in the first of its translators' languages that has some (decision 193).
        bookNames: tq.doc?.bible ? namesFor(names.sets, readsAll) : null,
        languages: list, each: many, done: madeRef.current,
        cluster: target ? { ...target, ...(many ? { existing: [...existing] } : {}) } : null
      }, {
        resolveTemplate: () => tq.resolve(),
        loadDoc: async (hash) => (await loadDocs(lib.orgId, [hash])).get(hash) ?? undefined,
        adopt: (shared) => (shared.subscribable ? lib.subscribe(shared, true) : lib.copy(shared)),
        addBibleBrain: async (bibleId) => addBibleBrainSource(lib, await bibleDetail(bibleId), versifications.rows),
        applySpecs: (itemId, opts) => lib.applySpecs(itemId, opts),
        appendOrg: (type, payload) => ctx.org.append(type, payload),
        syncOrg: () => ctx.org.sync(),
        appendToLanguage: (languageId, specs) => appendToLanguage({ orgId: ctx.language.orgId, languageId, actorId: ctx.session.actorId, specs }),
        newId: () => Crypto.randomUUID(),
        onPart: async (now) => {
          setMaking({ parts, now });
          await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));
        },
        note: noteExpected
      });
      const group = target ? target.name ?? clusterName(ctx.org.state, target.clusterId) ?? null : null;
      const first = made.languages[0]!;
      ctx.toast(addedToast({ many, count: made.languages.length, first: first.name, org: orgName, cluster: group ?? title, notOffered: made.notOffered },
        (key, params) => String(t(key as never, params as never))));
      // The language this person works in is the one the app opens: a cluster's first.
      ctx.setLanguage(first.languageId);
      setCreated({ languages: made.languages, cluster: many ? group : null });
      clearDraft();
      setStep(5);
    } catch (e) {
      setError(many ? failure('new cluster', e) : failure('new language', e));
    } finally {
      setBusy(false);
      setMaking(null);
    }
  }

  const stage = stageOf(step, tq.page);
  // Anything answered that leaving would lose: ✕ asks first then (decision 137 amended; UI audit, finding 45).
  const entered = !!name.trim() || !!clusterTitle.trim() || batch.length > 0 || Object.keys(ticked).length > 0
    || readsPicked !== null || flowKey !== null || (!!snap && draftChanged(snap.draft));
  // Kept on this phone as it is set up: after an update's restart (or any other), it opens on the same page with the same answers.
  const kept = useNewLanguageKept({
    actorId: ctx.session.actorId, orgId: ctx.language.orgId, where: clusterFirst ? 'cluster' : fromCluster ?? 'one', w: wizard, entered,
    translate: tq, checks: snap?.draft ?? null
  });
  // Past the overview (Start, or a set-up kept on this phone opening on a later page), the library reads start.
  const pastOverview = kept.loaded && step > 0;
  useEffect(() => { if (pastOverview) libraryReady(); }, [pastOverview, libraryReady]);
  // Leaving the invite page, the last step, finishes it: nothing is left to come back to.
  const finished = useRef(false);
  finished.current = !!created;
  const { clear: clearKept } = kept;
  useEffect(() => () => { if (finished.current) clearKept(); }, [clearKept]);
  const [leaving, setLeaving] = useState(false);
  function leave() {
    // Leaving while it is being added would leave it half made: ✕ says to wait until it is done.
    if (making) { ctx.toast(t('org.newLanguage.making.wait', { language: title })); return; }
    if (entered) setLeaving(true);
    else { kept.clear(); ctx.back(); }
  }
  const header = (action?: ReactNode) => (
    <View style={{ backgroundColor: C.bg }}>
      <Header title={many ? t('org.home.newCluster') : t('org.home.newLanguage')} sub={step > 1 ? title : undefined} onBack={leave} close {...(action ? { action } : {})} />
      <View style={{ paddingHorizontal: 20, paddingBottom: space.sm }}>
        <StageBar stage={stage} />
      </View>
      <Sheet visible={leaving} title={t('org.newLanguage.leaveAsk', { language: title })} onClose={() => setLeaving(false)}
        footer={<>
          <PrimaryBtn label={t('org.newLanguage.keepGoing')} icon="right" help={t('org.newLanguage.keepGoingHelp')} onPress={() => setLeaving(false)} />
          <GhostBtn label={t('org.newLanguage.leave')} tone="red" help={t('org.newLanguage.leaveHelp')} onPress={() => { setLeaving(false); kept.clear(); ctx.back(); }} />
        </>}>{null}</Sheet>
    </View>
  );
  /** One page back: a page of this step's question first, then the step before. */
  function goBack() {
    if (making) { ctx.toast(t('org.newLanguage.making.wait', { language: title })); return; }
    if (step === 2 && tq.retreat()) return;
    const to = backTarget(step, { languagePage, materialPage, flowPage });
    if (to.languagePage) setLanguagePage(to.languagePage);
    if (to.materialPage) setMaterialPage(to.materialPage);
    if (to.flowPage) setFlowPage(to.flowPage);
    if (to.step !== undefined) setStep(to.step);
  }
  const onName = step === 1 && languagePage === 'name';
  const back = (step > 1 && step < 5) || (step === 1 && !onName)
    ? <QuietLinks items={[{ label: t('common.back'), icon: 'arrowL', help: t('org.newLanguage.backHelp'), onPress: goBack }]} /> : null;
  // A phone's Back goes one page back, as the Back under each page does (decision 137). While it is being added, it says to wait, as ✕ does.
  // From the first page it leaves, asking first as ✕ does when something was typed.
  useHardwareBack(!!making || (step > 1 && step < 5) || (step === 1 && (entered || !onName)), () => (onName && !making ? leave() : goBack()));
  const bodyStyle = { paddingHorizontal: 20, gap: 14 } as const;
  // Every page opens at its top, not as far down as the page before was scrolled.
  const page = pageOf(step, { languagePage, materialPage, flowPage }, tq.pageId, !!making);
  const frame: StepFrame = { header, bodyStyle, page };

  // What was kept on this phone is read before the first page is drawn.
  if (!kept.loaded) return <Loading title={t('org.home.newLanguage')} onBack={ctx.back} />;

  // The overview: the six stages, one after another, then Start.
  if (step === 0) {
    return (
      <Screen header={<Header title={t('org.home.newLanguage')} sub={t('org.newLanguage.stagesCount', { count: 6 })} onBack={ctx.back} close />} bodyStyle={bodyStyle} page={page}
        footer={<PrimaryBtn label={t('org.newLanguage.start')} icon="right" help={t('org.newLanguage.startHelp')} onPress={() => setStep(1)} />}>
        <StagesPath onShown={libraryReady} />
      </Screen>
    );
  }

  if (step === 5 && created) {
    return <NewLanguageInviteStep ctx={ctx} languages={created.languages} cluster={created.cluster} top={<StageBar stage="people" />} />;
  }

  // The languages its translators use, right after its name (decision 193): what the next steps offer follows them.
  if (step === 1 && languagePage === 'team') {
    return <NewLanguageTeamStep frame={frame} w={wizard} refs={refs} readsAll={readsAll} reader={reader} title={title} back={back} />;
  }

  // Reference material: what its team will have, in its translators' languages; those can be changed from here too.
  if (step === 3) {
    return <NewLanguageMaterialStep frame={frame} w={wizard} refs={refs} readsAll={readsAll} reader={reader} title={title} back={back}
      doc={doc} material={material} isOn={isOn} />;
  }

  if (step === 1) {
    return <NewLanguageNameStep frame={frame} w={wizard} ctx={ctx} search={search} mayGroup={mayGroup} orgName={orgName}
      fromCluster={fromCluster} alike={alike} ready1={ready1} groupOnly={groupOnly} />;
  }

  if (step === 2) {
    return <NewLanguageTranslateStep frame={frame} w={wizard} ctx={ctx} title={title} tq={tq} doc={doc} goBack={goBack} />;
  }

  if (making) {
    return <NewLanguageMakingStep frame={frame} w={wizard} ctx={ctx} orgName={orgName} title={title} offerNames={offerNames} toMake={toMake} making={making} />;
  }

  // Its checks, on the pages a ready language sets them up on (decision 146): opening one opens its page, on the draft.
  if (flowPage === 'checks' && draftContext) {
    return <NewLanguageChecksStep frame={frame} w={wizard} ready1={ready1} title={title} back={back} tq={tq} draftContext={draftContext}
      undo={undo} create={create} />;
  }

  // Its review flow: a ready-made one, or none to start from; then its checks.
  return <NewLanguageFlowStep frame={frame} w={wizard} ctx={ctx} title={title} back={back} chk={chk} flow={flow} choosing={choosing}
    flowChoice={flowChoice} toChecks={toChecks} />;
}

export const contracts = contractsFor('org_home', 'cluster_home', 'language_home', 'members_list', 'invite_member', 'invite_qr',
  'edit_member', 'new_language');
