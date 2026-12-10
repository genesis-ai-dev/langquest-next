// The Reports section (decision 57): app-only, not in the partner demo.
// Shown on tablets and the web (768 and wider) to people with view_status:
// the organization's figures across every language, from the app's
// Worker (decision 44), which a phone could not total itself (decision 37).
// Ports the old web dashboard's shell and language page (apps/web/src/screens:
// shell, Language); the sections and their parts are in src/reports/.
import { NotSavedError } from '@langquest-next/sync';
import {
  clustersOf, dayPercents, orgClusters, paceOf, percent, privilegesFor, recencyOf, TARGET_SCOPES,
  type LanguageReport, type LanguageRow, type TargetScope
} from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { mayViewReports } from '../shell/session';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t, Trans } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import { contractsFor } from '../shell/screenContracts';
import { Chip, ChipRow, ChipWrap, EmptyState, Field, Header, IconBtn, Screen, SearchField, Sheet, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { filterByCluster, type ClusterFilter } from '../clusters/model';
import { saveLanguageSetting } from '../reports/languageSettings';
import { C, measure, space } from '../ui/theme';
import { ActivityChart, DayBars, ProgressLine, WorkBar } from '../reports/charts';
import { countryCodes, countryName } from '../reports/countries';
import { useLibrary } from '../library/useLibrary';
import { useReports } from '../reports/useReports';
import { bottleneckText, milestoneText, paceAdvice, paceLabel, PACE_TONE, recencyAdvice, recencyLabel, RECENCY_TONE, scopeLabel, stageName } from '../reports/labels';
import { Activity, Alerts, FieldReport, Geography, Languages, Ledger, Overview, Pace, type SectionProps } from '../reports/sections';
import { openAlerts, sectionLabel, SECTIONS, type SectionId, sectionHelp } from '../reports/sectionsModel';
import { AttentionPanel, Bar, Columns, CoverageRows, Freshness, HeadlineStats, ListLine, NoReports, Notice, Panel, ProgressPair, Stat, Stats, ToneBadge } from '../reports/ui';
import { bookOf, dayYear, num, pctText, shortDate, signed, type Tone } from '../reports/format';
import { languageCsv } from '../reports/csvModel';
import { canPrint, exportCsv, fileName, printPage } from '../reports/exportFiles';
import { useOrgInChrome } from '../ui/useLayout';
import { a11yState } from '../ui/a11yModel';

const COLUMN = measure.report;
/** No rows yet: one list, so what is worked out from it is not worked out again on every draw. */
const NO_ROWS: LanguageRow[] = [];

export function ReportsHome(ctx: Ctx) {
  const orgId = ctx.language.orgId;
  const orgName = ctx.org.state?.org?.value.name ?? '';
  // The sidebar names the organization on a desktop; the subtitle then need not (downloads keep it).
  const orgInChrome = useOrgInChrome();
  const reports = useReports(orgId);
  const [section, setSection] = useState<SectionId>(SECTIONS.some((s) => s.id === ctx.params['section']) ? ctx.params['section'] as SectionId : 'overview');
  const [country, setCountry] = useState(ctx.params['country'] ?? '');
  const [days, setDays] = useState<7 | 14>(7);
  // One cluster's languages, those in none, or all (decision 108): the organization's own record says which are in which.
  const [cluster, setCluster] = useState<ClusterFilter>(ctx.params['cluster'] ? { kind: 'cluster', clusterId: ctx.params['cluster'] } : { kind: 'all' });
  const now = Date.now();
  const spec = SECTIONS.find((s) => s.id === section)!;
  const every = reports.status === 'ready' ? reports.rows : NO_ROWS;
  const org = ctx.org.state;
  // The clusters among the languages this person sees, each with only those.
  const clusters = useMemo(() => {
    const seen = new Set(every.map((r) => r.languageId));
    return orgClusters(org).map((c) => ({ ...c, languageIds: c.languageIds.filter((id) => seen.has(id)) })).filter((c) => c.languageIds.length > 0);
  }, [org, every]);
  const filter: ClusterFilter = cluster.kind === 'cluster' && !clusters.some((c) => c.clusterId === cluster.clusterId) ? { kind: 'all' } : cluster;
  const kept = new Set(filterByCluster(org, every.map((r) => r.languageId), filter));
  const outside = filterByCluster(org, every.map((r) => r.languageId), { kind: 'none' }).length;
  const all = filter.kind === 'all' ? every : every.filter((r) => kept.has(r.languageId));
  const rows = spec.filterCountry && country ? all.filter((r) => (r.report.country ?? '') === country) : all;
  const countries = useMemo(() => [...new Set(all.map((r) => r.report.country ?? ''))]
    .sort((a, b) => countryName(a || null).localeCompare(countryName(b || null))), [all]);
  const alerts = reports.status === 'ready' ? openAlerts(all, reports.asOf, now) : 0;
  const clusterName = filter.kind === 'cluster' ? clusters.find((c) => c.clusterId === filter.clusterId)?.name ?? ''
    : filter.kind === 'none' ? t('clusters.status.none') : '';
  // A country chosen narrows every section's figures: it is named where they are (UI audit, finding 73).
  const countryShown = spec.filterCountry && country ? countryName(country) : '';
  // A cluster's report is named for it too: the field report's heading and the files it downloads.
  const reportName = [orgName, clusterName, countryShown].filter(Boolean).join(' · ');
  // Who may set a language's country and target (decision 41): the advice to set them is theirs to follow (finding 77).
  const maySet = (languageId: string) => !!org && privilegesFor(org, ctx.session.actorId, languageId).has('manage_structure');
  const props: SectionProps = {
    rows, all, now, orgName: reportName, asOf: reports.status === 'ready' ? reports.asOf : new Date(now).toISOString(), alerts,
    open: (row) => ctx.go('reports_language', { languageId: row.languageId }),
    maySet,
    openSettings: (row) => ctx.go('reports_language', { languageId: row.languageId, focus: 'settings' }),
    show: (to, c) => { setSection(to); if (c !== undefined) setCountry(c); },
    clusters: filter.kind === 'all' ? clusters : [],
    clustersOf: (languageId) => clustersOf(org, languageId).map((c) => c.name),
    pickCluster: (clusterId) => { setCluster({ kind: 'cluster', clusterId }); setCountry(''); }
  };
  const header = (
    <Header title={sectionLabel(section)} sub={[orgInChrome ? '' : orgName, clusterName, countryShown, t('reports.title')].filter(Boolean).join(' · ')} columnWidth={COLUMN}
      // A worded Refresh: the round arrow alone read as undo (UI audit, finding 76).
      action={<SmallBtn label={t('reports.home.refresh')} icon="restart" help={t('reports.home.catchUpHelp')} onPress={reports.refresh} disabled={reports.status === 'ready' && reports.refreshing} />} />
  );
  return (
    <Screen header={header} columnWidth={COLUMN}>
      {/* Every section in sight, Alerts and its count too, not past the edge of a sideways row (decision 139, UI audit finding 71). */}
      <ChipWrap>
        {/* help-each: each section shows a different report */}
        {SECTIONS.map((s) => (
          <Chip key={s.id} label={sectionLabel(s.id)} help={sectionHelp(s.id)} on={s.id === section} onPress={() => setSection(s.id)}
            {...(s.id === 'alerts' && alerts > 0 ? { count: alerts, accessibilityLabel: t('reports.home.alertsChip', { count: alerts }) } : {})} />
        ))}
      </ChipWrap>
      {/* The filters are named, so they read as filters and not as more sections (finding 73). */}
      {clusters.length ? (
        <FilterRow label={t('reports.home.clusterFilter')}>
          <Chip label={t('reports.home.allLanguages')} icon="globe" count={every.length} help={t('reports.home.allLanguagesHelp')} on={filter.kind === 'all'} onPress={() => { setCluster({ kind: 'all' }); setCountry(''); }} />
          {clusters.map((c) => (
            <HelpRow key={c.clusterId} of="reports.clusterChip">
              <Chip label={c.name} icon="layers" count={c.languageIds.length} help={t('reports.home.clusterHelp')} on={filter.kind === 'cluster' && filter.clusterId === c.clusterId}
                onPress={() => { setCluster({ kind: 'cluster', clusterId: c.clusterId }); setCountry(''); }} />
            </HelpRow>
          ))}
          {outside ? <Chip label={t('clusters.status.none')} count={outside} help={t('reports.home.noClusterHelp')} on={filter.kind === 'none'} onPress={() => { setCluster({ kind: 'none' }); setCountry(''); }} /> : null}
        </FilterRow>
      ) : null}
      {spec.filterCountry && countries.length > 1 ? (
        <FilterRow label={t('reports.settings.country')}>
          <Chip label={t('reports.home.allCountries')} icon="globe" help={t('reports.home.allCountriesHelp')} on={!country} onPress={() => setCountry('')} />
          {countries.map((c) => (
            <HelpRow key={c || 'none'} of="reports.countryChip">
              <Chip label={countryName(c || null)} help={t('reports.home.countryHelp')} on={country === c} onPress={() => setCountry(c)} />
            </HelpRow>
          ))}
        </FilterRow>
      ) : null}
      {reports.status === 'loading' ? <EmptyState icon="progress" title={t('reports.home.loading')} /> : null}
      {reports.status === 'error' ? (
        <Notice tone={reports.offline ? 'amber' : 'red'} title={reports.offline ? t('reports.offlineTitle') : t('reports.home.couldNotRead')} body={reports.message}>
          <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><SmallBtn label={t('common.tryAgain')} icon="restart" help={t('help.details.tryAgain')} onPress={reports.reload} /></View>
        </Notice>
      ) : null}
      {/* A big language the server has not worked a report out for yet (decisions.md 147): named, so it is not just missing. */}
      {reports.status === 'ready' && reports.preparing.length ? (
        <Notice tone="gray" icon="progress" title={t('reports.home.preparingTitle')}
          body={t('reports.home.preparingBody', { names: reports.preparing.map((p) => p.name).join(', ') })} />
      ) : null}
      {reports.status === 'ready' && all.length === 0 && reports.preparing.length === 0 ? <NoReports what="languages" /> : null}
      {all.length > 0 ? (
        section === 'overview' ? <Overview {...props} />
          : section === 'activity' ? <Activity {...props} days={days} setDays={setDays} />
          : section === 'languages' ? <Languages {...props} />
          : section === 'geography' ? <Geography {...props} />
          : section === 'field' ? <FieldReport {...props} />
          : section === 'ledger' ? <Ledger {...props} />
          : section === 'pace' ? <Pace {...props} />
          : <Alerts {...props} />
      ) : null}
    </Screen>
  );
}

/** A row of filter chips with its name before it ("Country"). */
function FilterRow(props: { label: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <Text style={txt.xsStrong}>{props.label}</Text>
      <View style={{ flex: 1, minWidth: 0 }}><ChipRow>{props.children}</ChipRow></View>
    </View>
  );
}

/** One language's report: coverage, uploads, pace, its flow, books, and its settings for admins. */
export function ReportsLanguage(ctx: Ctx) {
  const orgId = ctx.language.orgId;
  const orgName = ctx.org.state?.org?.value.name ?? '';
  // The sidebar names the organization on a desktop; the subtitle then need not (downloads keep it).
  const orgInChrome = useOrgInChrome();
  const reports = useReports(orgId);
  const languageId = ctx.params['languageId'] ?? '';
  // The list was read when Reports opened; the organization's own record on
  // this device is newer when a role changed since, so a language the role no
  // longer covers is not shown from the old list (RPT-016).
  const mayView = mayViewReports(ctx.session, ctx.org.state, languageId);
  const row = reports.status === 'ready' && mayView ? reports.rows.find((r) => r.languageId === languageId) : undefined;
  const title = row?.report.name ?? t('reports.language.fallbackTitle');
  const org = ctx.org.state;
  const mayEdit = !!org && privilegesFor(org, ctx.session.actorId, languageId).has('manage_structure');
  // Sent from an alert to set a country or a target: the settings come first (UI audit, finding 77).
  const settingsFirst = ctx.params['focus'] === 'settings';
  const settings = row && mayEdit ? <SettingsPanel ctx={ctx} row={row} refresh={reports.refresh} /> : null;
  const header = (
    <Header title={title} sub={[orgInChrome ? '' : orgName, ...clustersOf(ctx.org.state, languageId).map((c) => c.name)].filter(Boolean).join(' · ')} columnWidth={COLUMN}
      onBack={ctx.back} crumbs={[{ label: t('reports.title'), onPress: ctx.back }]}
      action={row ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <IconBtn name="download" label={t('reports.language.downloadBooks')} help={t('reports.language.downloadBooksHelp')} onPress={() => exportCsv(fileName(t('reports.files.books', { name: row.report.name })), languageCsv(row.report))} />
          {canPrint ? <IconBtn name="print" label={t('reports.printOrSave')} help={t('reports.printOrSaveHelp')} onPress={() => printPage(PRINT_LANGUAGE, title)} /> : null}
        </View>
      ) : undefined} />
  );
  return (
    <Screen header={header} columnWidth={COLUMN}>
      {reports.status === 'loading' ? <EmptyState icon="progress" title={t('reports.language.loading')} /> : null}
      {reports.status === 'error' ? (
        <Notice tone={reports.offline ? 'amber' : 'red'} title={reports.offline ? t('reports.offlineTitle') : t('reports.language.couldNotRead')} body={reports.message}>
          <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><SmallBtn label={t('common.tryAgain')} icon="restart" help={t('help.details.tryAgain')} onPress={reports.reload} /></View>
        </Notice>
      ) : null}
      {reports.status === 'ready' && !row ? (
        reports.rows.length === 0 ? <NoReports what="languageReport" /> : (
          <Notice tone="gray" title={t('reports.language.notVisible')} body={t('reports.language.notVisibleBody')} />
        )
      ) : null}
      {settingsFirst ? settings : null}
      {/* What Print copies: the report, not the settings form. */}
      {row ? <View nativeID={PRINT_LANGUAGE} style={{ gap: space.md }}><LanguageBody ctx={ctx} row={row} /></View> : null}
      {settingsFirst ? null : settings}
    </Screen>
  );
}

const bold = <Text style={{ fontWeight: '700' }} />;

/** The language report's view, for Print (exportFiles.ts). */
const PRINT_LANGUAGE = 'print-language';

function LanguageBody(props: { ctx: Ctx; row: LanguageRow }) {
  const { ctx, row } = props;
  const r = row.report;
  const now = Date.now();
  const recency = recencyOf(r, now);
  const pace = paceOf(r, now);
  const sevenAgo = new Date(now - 6 * 86_400_000).toISOString().slice(0, 10);
  const bottleneck = bottleneckText(r);
  const templateName = useLibrary(ctx).item(r.templateItemId ?? '')?.name ?? null;
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
        <ToneBadge tone="brand" label={r.code.toUpperCase()} />
        <Text style={txt.sm}>{countryName(r.country)}</Text>
        {templateName ? <Text style={txt.sm}>· <Trans i18nKey="reports.language.template" values={{ template: templateName }} components={{ b: bold }} /></Text> : null}
        <Text style={txt.sm}>· <Trans i18nKey="reports.language.reviewFlow" values={{ flow: r.flowName }} components={{ b: bold }} /></Text>
        {bottleneck ? <Text style={txt.sm}>· <Trans i18nKey="reports.language.bottleneck" values={{ bottleneck }} components={{ b: bold }} /></Text> : null}
        <ToneBadge tone={RECENCY_TONE[recency.band]} label={recencyLabel(recency.band)} />
        {pace ? <ToneBadge tone={PACE_TONE[pace.band]} label={paceLabel(pace.band)} /> : null}
      </View>
      <Freshness updatedAt={row.updatedAt} now={now} />
      <HeadlineStats total={r.progress.total} recorded={r.progress.recorded} done={r.progress.done} />
      <Columns>
        <Panel title={t('reports.coverage.title')}>
          <CoverageRows recorded={r.coverage.recorded} done={r.coverage.done} />
          {r.milestones.length ? (
            <>
              <Text style={txt.h3}>{t('reports.milestones')}</Text>
              {[...r.milestones].reverse().map((m) => (
                <ListLine key={`${m.scope}-${m.threshold}`} right={<Text style={txt.xs}>{dayYear(m.at)}</Text>}>
                  <Text style={txt.sm}>{milestoneText({ ...m, row })}</Text>
                </ListLine>
              ))}
            </>
          ) : null}
        </Panel>
        <Panel title={t('reports.language.uploads')} sub={recencyAdvice(recency.band)}>
          <Stats>
            <Stat label={t('reports.recordingsOnServer')} value={num(r.uploads.cards)} />
            <Stat label={t('reports.language.chaptersWithAudio')} value={num(r.uploads.chapters)} />
            <Stat label={t('reports.language.sinceLastUpload')} value={recency.days === null ? '—' : t('reports.daysShort', { count: recency.days })}
              sub={r.uploads.lastAt ? dayYear(r.uploads.lastAt) : undefined} />
          </Stats>
          {r.alerts.stuckCards > 0 ? (
            <Notice tone="red" title={t('reports.language.stuck', { count: r.alerts.stuckCards })}
              body={r.alerts.stuckSince ? t('reports.language.stuckBody', { date: shortDate(r.alerts.stuckSince) }) : t('reports.language.stuckBodyUndated')} />
          ) : null}
          <DayBars days={r.uploads.daily.map((d) => ({ day: d.day, value: d.cards }))} highlightFrom={sevenAgo} label={t('reports.last7Days')} unit="uploads" />
        </Panel>
      </Columns>
      {r.target && pace ? (
        <Panel title={t('reports.sections.pace')} right={<ToneBadge tone={PACE_TONE[pace.band]} label={t('reports.pace.badge', { label: paceLabel(pace.band), gap: signed(pace.gap) })} />}
          sub={t('reports.language.paceSub', { scope: scopeLabel(r.target.scope), from: dayYear(r.target.startDate), to: dayYear(r.target.targetDate), advice: paceAdvice(pace.band) })}>
          <Bar value={pace.actual} tick={pace.expected} tone={PACE_TONE[pace.band]} label={t('reports.pace.bar', { actual: pctText(pace.actual), expected: pctText(pace.expected) })} />
          <Text style={txt.sm}>
            <Trans i18nKey="reports.language.paceLine" values={{ actual: pctText(pace.actual), scope: scopeLabel(r.target.scope), expected: pctText(pace.expected) }} components={{ b: bold }} />
            {pace.projectedFinish && pace.band !== 'complete' ? ` ${t('reports.language.paceFinishes', { date: dayYear(pace.projectedFinish) })}` : ''}
            {!pace.projectedFinish ? ` ${t('reports.language.paceNoProgress')}` : ''}
          </Text>
        </Panel>
      ) : null}
      <AttentionPanel attention={r.attention} onShow={(filter) => ctx.go('map_home', { languageId: row.languageId, filter })} />
      <Columns>
        <FlowPanel report={r} />
        <Panel title={t('reports.whereStand.title')} sub={t('reports.whereStand.once')}><WorkBar work={r.work} /></Panel>
      </Columns>
      <Columns>
        <Panel title={t('reports.language.activity')} sub={t('reports.language.byWeek')}><ActivityChart weeks={r.activity.slice(-12)} withCards /></Panel>
        <Panel title={t('reports.language.progressOverTime')} sub={t('reports.language.progressOverTimeSub')}>
          <ProgressLine points={dayPercents(r)} />
        </Panel>
      </Columns>
      <Panel title={t('reports.language.books')}>
        {r.books.length === 0 ? <Text style={txt.smMuted}>{t('reports.charts.noPassages')}</Text> : r.books.map((b) => (
          <ListLine key={b.bookId ?? b.label} right={<Text style={txt.xs}>{t('reports.counts.passages', { count: b.total })}</Text>}>
            <Text style={[txt.sm, { fontWeight: '700' }]}>{bookOf(b)}</Text>
            <ProgressPair total={b.total} recorded={b.recorded} done={b.done} />
          </ListLine>
        ))}
      </Panel>
    </>
  );
}

function FlowPanel(props: { report: LanguageReport }) {
  const r = props.report;
  if (r.stages.length === 0) {
    return <Panel title={t('reports.flow.title')}><Text style={txt.smMuted}>{t('reports.flow.noSteps')}</Text></Panel>;
  }
  return (
    <Panel title={t('reports.flow.title')} sub={t('reports.flow.sub')}>
      {r.stages.map((s, i) => {
        const cleared = r.progress.steps[i]?.cleared ?? 0;
        const name = stageName(s.name);
        return (
          <View key={s.stepId} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
              <Text style={[txt.sm, { fontWeight: '700' }]}>{name}</Text>
              {s.checkpoint ? <ToneBadge tone="amber" label={t('reports.flow.checkpoint')} /> : null}
              <Text style={[txt.xs, { marginStart: 'auto' }]}>
                {s.passages > 0 ? t('reports.flow.clearedWaiting', { cleared: num(cleared), waiting: num(s.passages) }) : t('reports.flow.cleared', { cleared: num(cleared) })}
              </Text>
            </View>
            <Bar value={percent(cleared, r.progress.total)} tone="green" label={t('reports.flow.bar', { name, share: pctText(percent(cleared, r.progress.total)) })} />
          </View>
        );
      })}
    </Panel>
  );
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/** Why a setting was not saved, by the client's reason (its own message is English). */
function notSavedText(e: unknown): string {
  if (!(e instanceof NotSavedError)) return t('reports.settings.notSaved');
  switch (e.reason) {
    case 'offline': return t('reports.settings.offline');
    case 'refused': return t('reports.settings.refused');
    case 'unconfirmed': return t('reports.settings.unconfirmed');
    case 'failed': return t('reports.settings.failed');
  }
}

/**
 * Country and target, for people who manage the organization's structure
 * (decision 41). Saved online straight to the organization's stream on the
 * server, which checks again, so the page can catch up with it at once.
 */
function SettingsPanel(props: { ctx: Ctx; row: LanguageRow; refresh: () => void }) {
  const { ctx, row } = props;
  const r = row.report;
  const now = Date.now();
  const [country, setCountry] = useState(r.country ?? '');
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<TargetScope>(r.target?.scope ?? 'nt');
  // No target yet: the dates start empty, so nothing made up is saved by a tap; 18 months is offered, not filled in (UI audit, finding 74).
  const [start, setStart] = useState(r.target?.startDate ?? '');
  const [end, setEnd] = useState(r.target?.targetDate ?? '');
  const [busy, setBusy] = useState<'' | 'country' | 'target'>('');
  const [status, setStatus] = useState<{ tone: Tone; text: string } | null>(null);
  const datesOk = validDay(start) && validDay(end) && end > start;
  const typed = start !== '' && end !== '';
  const suggestedEnd = new Date(Date.parse(`${validDay(start) ? start : new Date(now).toISOString().slice(0, 10)}T00:00:00Z`) + 548 * 86_400_000).toISOString().slice(0, 10);
  const changed = start !== (r.target?.startDate ?? '') || end !== (r.target?.targetDate ?? '') || scope !== (r.target?.scope ?? 'nt');
  const codes = useMemo(() => countryCodes(), []);
  const q = search.trim().toLowerCase();
  const choices = q ? codes.filter((c) => countryName(c).toLowerCase().includes(q) || c.toLowerCase() === q) : codes;
  const countrySpot = useHelpSpot(country ? countryName(country) : t('reports.settings.chooseCountry'), t('reports.settings.countryHelp'), () => setPicking(true));

  async function save(what: 'country' | 'target') {
    setBusy(what);
    setStatus(null);
    try {
      await saveLanguageSetting(row.orgId, ctx.session.actorId, what === 'country'
        ? { type: 'v1.LanguageCountrySet', payload: { languageId: r.languageId, country } }
        : { type: 'v1.LanguageTargetSet', payload: { languageId: r.languageId, scope, startDate: start, targetDate: end } });
      setStatus({ tone: 'green', text: t('reports.settings.saved') });
      props.refresh();
    } catch (e) {
      // The client's reason is expected and said; anything else is a fault.
      if (e instanceof NotSavedError) noteExpected('reports: language setting', e, e.reason);
      else reportError('reports: language setting', e);
      setStatus({ tone: e instanceof NotSavedError && e.reason === 'offline' ? 'amber' : 'red', text: notSavedText(e) });
    } finally {
      setBusy('');
    }
  }

  return (
    <Panel title={t('reports.settings.title')} sub={t('reports.settings.sub')}>
      <Text style={txt.xsStrong}>{t('reports.settings.country')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
        <Pressable onPress={countrySpot.onPress} accessibilityRole="button"
          accessibilityLabel={country ? t('reports.settings.countryButton', { country: countryName(country) }) : t('reports.settings.countryButtonNone')}
          style={({ pressed }) => [{ minHeight: 48, paddingHorizontal: space.md, borderRadius: 12, borderWidth: 1, borderColor: C.border, justifyContent: 'center', backgroundColor: C.card }, pressed && { opacity: 0.6 }]}>
          <Text style={txt.body}>{country ? countryName(country) : t('reports.settings.chooseCountry')}</Text>
          <HelpBadge spot={countrySpot} />
        </Pressable>
        <SmallBtn label={busy === 'country' ? t('common.saving') : t('reports.settings.saveCountry')} tone="primary" help={t('reports.settings.saveCountryHelp')} onPress={() => void save('country')}
          disabled={busy !== '' || !country || country === r.country} />
      </View>
      <Text style={[txt.xsStrong, { marginTop: space.sm }]}>{t('reports.settings.target')}</Text>
      {/* help-each: each scope sets a different target */}
      <ChipRow>{TARGET_SCOPES.map((s) => <Chip key={s} label={scopeLabel(s)} help={t('reports.settings.scopeHelp')} on={scope === s} onPress={() => setScope(s)} />)}</ChipRow>
      <Columns min={200}>
        <Field label={t('reports.settings.start')} value={start} onChangeText={setStart} autoCapitalize="none" help={t('reports.settings.startHelp')} />
        <Field label={t('reports.settings.finishBy')} value={end} onChangeText={setEnd} autoCapitalize="none" help={t('reports.settings.finishByHelp')} />
      </Columns>
      {!end ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <SmallBtn label={t('reports.settings.suggestEnd', { date: dayYear(suggestedEnd) })} icon="clock" help={t('reports.settings.suggestEndHelp')}
            onPress={() => { if (!start) setStart(new Date(now).toISOString().slice(0, 10)); setEnd(suggestedEnd); }} />
        </View>
      ) : null}
      {typed && !datesOk ? <Text style={txt.error} accessibilityRole="alert">{t('reports.settings.datesInvalid')}</Text> : null}
      <View style={{ alignSelf: 'flex-start' }}>
        <SmallBtn label={busy === 'target' ? t('common.saving') : t('reports.settings.saveTarget')} tone="primary" help={t('reports.settings.saveTargetHelp')}
          onPress={() => void save('target')} disabled={busy !== '' || !datesOk || !changed} />
      </View>
      {status ? <Notice tone={status.tone} title={status.text} /> : null}
      <Sheet visible={picking} title={t('reports.settings.country')} sub={r.name} onClose={() => setPicking(false)}>
        <SearchField value={search} onChangeText={setSearch} placeholder={t('reports.settings.findCountry')} />
        {choices.slice(0, 60).map((c) => (
          <HelpRow key={c} of="reports.countryChoice">
            <CountryChoice code={c} chosen={c === country} onPick={() => { setCountry(c); setPicking(false); setSearch(''); }} />
          </HelpRow>
        ))}
        {choices.length > 60 ? <Text style={txt.xs}>{t('reports.settings.typeToFind', { count: choices.length - 60 })}</Text> : null}
      </Sheet>
    </Panel>
  );
}

/** One country in the country sheet; the chosen one is in bold purple, as help mode says. */
function CountryChoice(props: { code: string; chosen: boolean; onPick: () => void }) {
  const name = countryName(props.code);
  const spot = useHelpSpot(name, props.chosen ? t('reports.settings.chosenCountryHelp') : t('reports.settings.pickCountryHelp'), props.onPick);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" {...a11yState({ selected: props.chosen }, 'button')}
      style={({ pressed }) => [{ minHeight: 48, justifyContent: 'center', paddingHorizontal: space.sm, borderBottomWidth: 1, borderColor: C.border }, pressed && { opacity: 0.6 }]}>
      <Text style={[txt.body, props.chosen ? { color: C.primary, fontWeight: '700' } : null]}>{name}</Text>
      <HelpBadge spot={spot} inset />
    </Pressable>
  );
}

export const contracts = contractsFor('reports_home', 'reports_language');
