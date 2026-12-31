// The level homes' building blocks (screens/org.tsx OrgHome and LanguageHome, clusters/ClusterHomePage.tsx).
//
// Every home follows one shape (ADR-029; Hick's law, progressive
// disclosure): one main button at the top, then what people open most (the
// languages, then People), then everything set up once and rarely touched in
// one collapsed "Setup" card, never nested deeper than that.
import { keyTermsFor, libraryItems, libraryItemView, materialsFor, type LibraryKind, type ScopeLevel } from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { currentLanguage, t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Disclosure, EmptyState, Group, HelpInfo, Header, PrimaryBtn, ProgressBar, Row, Screen, SectionLabel, ShowMore, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useOpenDetail } from '../ui/useLayout';
import { useLabels } from '../library/useLabels';
import { itemName } from '../library/labelsModel';
import { flowName } from '../flows/kindsModel';
import { membersAt, memberEntries, progressLine, type HomeProgress } from './orgAdmin';
import { liveRoles } from './model';
import { C, space } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import type { LanguageGroup } from '../clusters/model';
import { LanguageGroupCard } from '../clusters/parts';
import type { useOrgView } from './useOrgView';
import { APP_URL } from '../web/appUrl';
import { noteExpected } from '../diagnostics/report';

/** A home section: label, a card of rows, and an add row. Always open (ADR-029). */
export type AddRow = { label: string; onPress: () => void; help?: string; icon?: IconName };

export function HomeSection(props: { label: string; add?: AddRow | undefined; more?: AddRow | undefined; children?: ReactNode }) {
  return (
    <View>
      <SectionLabel label={props.label} />
      <Group>
        {props.children}
        {props.add ? <Row icon="plus" label={props.add.label} help={props.add.help} onPress={props.add.onPress} last={!props.more} /> : null}
        {props.more ? <Row icon={props.more.icon ?? 'plus'} label={props.more.label} help={props.more.help} onPress={props.more.onPress} last /> : null}
      </Group>
    </View>
  );
}

/** The one main button at the top of a home. */
export function HomePrimary(props: { label: string; icon: IconName; onPress: () => void; help?: string }) {
  return <PrimaryBtn label={props.label} icon={props.icon} help={props.help} onPress={props.onPress} />;
}

/** Demo HomeProgressBars: recorded and done, each with its count. */
export function HomeProgressBars(props: { p: HomeProgress }) {
  const pct = (n: number) => (props.p.total === 0 ? 0 : Math.round((n / props.p.total) * 100));
  // Bars and bare counts: help says what they count.
  return (
    <HelpInfo label={t('org.progress.label')} detail={t('org.progress.help')} style={{ gap: space.sm }}>
      {([[t('org.progress.recorded'), props.p.recorded, C.primary], [t('org.progress.done'), props.p.done, C.green]] as const).map(([label, n, color]) => (
        <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={[txt.xsStrong, { minWidth: 72 }]}>{label}</Text>
          <View style={{ flex: 1 }}><ProgressBar value={pct(n)} color={color} /></View>
          <Text style={[txt.xsStrong, { color: C.dark, minWidth: 72, textAlign: 'right' }]}>
            {formatNumber(n)}/{formatNumber(props.p.total)}
          </Text>
        </View>
      ))}
    </HelpInfo>
  );
}

type HomeId = 'org_home' | 'language_home';

/**
 * Setup (ORG-1, ADR-029): content templates, reference material, review
 * flows and roles, together behind one tap, and at the organization the page
 * that connects another app.
 * Only the rows this person may open, each saying what the languages under
 * this home use. Open state is kept across Back.
 */
export function HomeSetup(props: { ctx: Ctx; from: HomeId; level: ScopeLevel; languageId?: string }) {
  const { ctx } = props;
  const state = ctx.language.state;
  const can = ctx.session.can;
  const params = { level: props.level, ...(props.languageId ? { languageId: props.languageId } : {}) };
  // Only the open language is on this phone; the others are their own streams (decision 63).
  const labels = useLabels();
  const counts = useMemo(() => {
    if (!state || !ctx.language.languageId) return { study: 0, questions: 0, terms: 0, template: null as string | null, flow: null as string | null };
    const mats = materialsFor(state);
    const template = state.template?.value;
    const templateItem = template ? libraryItemView(ctx.org.state?.library ?? {}, template.itemId) : null;
    return {
      study: mats.filter((m) => m.kind === 'fia_study').length,
      questions: mats.filter((m) => m.kind === 'questions').length,
      terms: keyTermsFor(state).length,
      template: template ? (templateItem ? itemName(labels, templateItem) : t('org.setup.aTemplate')) : null,
      flow: state.flow ? flowName(state) : null
    };
  }, [state, ctx.language.languageId, ctx.org.state, labels]);
  // At the organization, what its library holds: the open language's choices, said there, read as every language's (UI audit, finding 51).
  const library = ctx.org.state?.library ?? {};
  const inLibrary = (kind: LibraryKind) => t('org.setup.inLibrary', { count: libraryItems(library, kind).filter((i) => !i.archived).length });
  /** What the open language uses ("FIA passages applied"); at the organization, how many its library holds. */
  const applied = (name: string | null, kind: LibraryKind) => props.level === 'language'
    ? (name ? t('org.setup.applied', { name }) : t('org.setup.noneApplied'))
    : inLibrary(kind);
  const referenceSub = props.level === 'language'
    ? [t('org.setup.counts.study', { count: counts.study }), t('org.setup.counts.questions', { count: counts.questions }), t('org.setup.counts.terms', { count: counts.terms })].join(' · ')
    : inLibrary('material');
  const templates = can('manage_templates');
  const reference = can('manage_reference');
  const flows = can('manage_flows');
  const open = ctx.details(`home:${props.from}:setup`);
  // The page that makes an access token for another app (docs/agent-api.md): on the web the address this app is on, on a phone the app's own.
  const appAt = Platform.OS === 'web' ? '' : APP_URL;
  const connectUrl = props.level === 'org' && appAt !== null ? `${appAt}/connect?lang=${currentLanguage()}` : null;
  // What is behind the tap, the first one said as a list starts ("Content templates, reference, …").
  const parts: [string, string][] = [
    ...(templates ? [[t('org.setup.summary.templates'), t('org.setup.summary.templates')] as [string, string]] : []),
    ...(reference ? [[t('org.setup.summary.referenceFirst'), t('org.setup.summary.reference')] as [string, string]] : []),
    ...(flows ? [[t('org.setup.summary.flowsFirst'), t('org.setup.summary.flows')] as [string, string]] : []),
    [t('org.setup.summary.rolesFirst'), t('org.setup.summary.roles')]
  ];
  const summary = parts.map(([first, later], i) => (i === 0 ? first : later)).join(t('admin.list.separator'));
  // A language's page has its own setup now (LanguageHome: the four questions, then More).
  return (
    <View style={{ paddingTop: space.md }}>
      <Disclosure icon="settings" title={t('org.setup.title')} summary={summary} open={open.open} onToggle={open.onToggle}
        {...(open.open ? {} : { help: t('org.setup.titleHelp') })}>
        {templates ? <Row icon="template" label={t('org.setup.templates')} sub={applied(counts.template, 'template')} help={t('org.setup.templatesHelp')} onPress={() => ctx.go('templates_home', params)} /> : null}
        {reference ? <Row icon="listen" label={t('org.setup.reference')} help={t('org.setup.referenceHelp')} onPress={() => ctx.go('reference_home', params)}
          sub={referenceSub} /> : null}
        {flows ? <Row icon="flow" label={t('org.setup.flows')} sub={applied(counts.flow, 'flow')} help={t('org.setup.flowsHelp')} onPress={() => ctx.go('flows_home', params)} /> : null}
        <Row icon="star" label={t('org.setup.roles')} sub={t('org.setup.rolesSub', { count: liveRoles(ctx.org.state?.roles).length })} help={t('org.setup.rolesHelp')} onPress={() => ctx.go('roles_home', params)}
          last={!connectUrl} />
        {connectUrl ? <Row icon="link" label={t('org.setup.connect')} sub={t('org.setup.connectSub')} help={t('org.setup.connectHelp')} last
          onPress={() => { Linking.openURL(connectUrl).catch((e: unknown) => noteExpected('connect page', e)); }} /> : null}
      </Disclosure>
    </View>
  );
}

/**
 * People: who is assigned here (Members). A check's people are on the check
 * itself (decision 91). `invite`, where Invite people is not the screen's
 * main button, is a row of its own above them.
 */
export function PeopleRows(props: { ctx: Ctx; level: ScopeLevel; languageId?: string; invite?: () => void }) {
  const { ctx } = props;
  const entries = useMemo(() => memberEntries(ctx.org.state), [ctx.org.state]);
  const here = membersAt(entries, props.level, props.languageId).length;
  const people = new Set(entries.map((e) => e.profileId)).size;
  const sub = props.level === 'language' ? t('org.people.assignedHere', { count: here }) : t('org.people.orgSub', { here: formatNumber(here), total: formatNumber(people) });
  const params = { level: props.level, ...(props.languageId ? { languageId: props.languageId } : {}) };
  return (
    <HomeSection label={t('org.people.title')}>
      {props.invite ? <Row icon="plus" label={t('org.home.invite')} help={t('org.home.inviteHelp')} onPress={props.invite} /> : null}
      <Row icon="people" label={t('org.people.members')} sub={sub} help={t('org.people.membersHelp')} onPress={() => ctx.go('members_list', params)} last />
    </HomeSection>
  );
}

export function Loading(props: { title: string; onBack?: () => void }) {
  return (
    <Screen header={<Header title={props.title} onBack={props.onBack} />}>
      <EmptyState icon="cloud" title={t('org.loading.title')} sub={t('org.loading.sub')} />
    </Screen>
  );
}

/**
 * A group of the organization's languages on its home: a cluster's, or
 * those in none. Open or closed is kept across Back; a group starts open
 * while the whole list is short (GROUPS_OPEN_UP_TO). A long group shows 20
 * rows at a time.
 */
export function OrgLanguageGroup(props: { ctx: Ctx; v: ReturnType<typeof useOrgView>; group: LanguageGroup; openAtFirst: boolean }) {
  const { ctx, v, group } = props;
  const beside = useOpenDetail();
  const [shown, setShown] = useState(20);
  // What was toggled is kept; it flips the group's first state.
  const toggled = ctx.details(`home:org_home:group:${group.key}`);
  const open = props.openAtFirst !== toggled.open;
  const ids = group.languageIds;
  const clusterId = group.kind === 'cluster' ? group.clusterId : null;
  return (
    <LanguageGroupCard group={group} open={open} onToggle={toggled.onToggle}
      {...(clusterId ? { onOpenCluster: () => ctx.go('cluster_home', { clusterId }), current: beside?.screen === 'cluster_home' && beside.params['clusterId'] === clusterId } : {})}>
      {ids.slice(0, shown).map((languageId, i) => (
        <HelpRow key={languageId} of="org.language">
          <LanguageListRow ctx={ctx} v={v} languageId={languageId} last={i === Math.min(shown, ids.length) - 1} />
        </HelpRow>
      ))}
      <ShowMore remaining={ids.length - shown} step={20} onMore={() => setShown((n) => n + 20)} />
    </LanguageGroupCard>
  );
}

/** A language in a home's list: its name, its flow when it is open here, and its progress. */
export function LanguageListRow(props: { ctx: Ctx; v: ReturnType<typeof useOrgView>; languageId: string; bar?: boolean; last?: boolean }) {
  const { ctx, v, languageId } = props;
  const beside = useOpenDetail();
  const p = v.progressOf(languageId);
  // Only the open language's flow is on this phone.
  const flow = languageId === v.openId && v.state?.flow ? `${flowName(v.state)} · ` : '';
  return (
    <Row icon="globe" label={v.label(languageId)} onPress={() => ctx.go('language_home', { languageId })} last={!!props.last}
      help={props.bar && p && p.total > 0 ? t('clusters.home.languageHelp') : t('org.home.languageHelp')}
      current={beside?.screen === 'language_home' && beside.params['languageId'] === languageId}
      sub={p ? `${flow}${progressLine(p)}` : t('org.home.openToBring')}
      below={props.bar && p && p.total > 0 ? <ProgressBar value={Math.round((p.recorded / p.total) * 100)} color={C.primary} /> : undefined} />
  );
}
