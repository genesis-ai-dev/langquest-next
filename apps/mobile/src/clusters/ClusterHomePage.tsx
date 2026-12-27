// A cluster's page: the screen's body (screens/org.tsx ClusterHome).
import { clusterName, mayManageClusters, orgClusters, privilegesFor } from '@langquest-next/core';
import { useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Banner, Card, EmptyState, Field, Group, Header, PrimaryBtn, QuietLinks, Row, Screen, SectionLabel, Sheet, CheckRow } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { sumProgress } from '../org/orgAdmin';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { clusterEvents, liveClusterLanguages, ungroupEvents } from './model';
import { ClusterTile } from './parts';
import { appendClusterEvents } from './clusterActions';
import { useOrgView } from '../org/useOrgView';
import { HomeProgressBars, HomeSection, LanguageListRow, Loading } from '../org/homeParts';

/**
 * A cluster's page (decision 108, demo ADR-045): its languages and their
 * progress together, and what changes it: adding a language, new or
 * already here, renaming it, and ungrouping it. A cluster is only a name:
 * none of this changes a language, its people or its stream.
 */
export function ClusterHomePage({ ctx }: { ctx: Ctx }) {
  const v = useOrgView(ctx);
  const clusterId = ctx.params['clusterId'] ?? '';
  const [sheet, setSheet] = useState<'add' | 'rename' | 'ungroup' | null>(null);
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const [rename, setRename] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!v.org) return <Loading title={t('screens.cluster_home')} onBack={ctx.back} />;
  const c = orgClusters(v.org).find((x) => x.clusterId === clusterId);
  if (!c) {
    // Every language taken out of it, here or on another device: the cluster is gone, its languages are not.
    return (
      <Screen header={<Header title={clusterName(v.org, clusterId) ?? t('screens.cluster_home')} onBack={ctx.back} />}>
        <EmptyState icon="layers" title={t('clusters.home.gone')} sub={t('clusters.home.goneSub', { org: v.orgName })} />
      </Screen>
    );
  }
  const may = mayManageClusters(v.org, ctx.session.actorId);
  // A removed language is under Manage's Removed, not on its cluster's page.
  const ids = liveClusterLanguages(v.org, clusterId);
  const others = v.languages.filter((id) => !c.languageIds.includes(id));
  const known = ids.every((id) => v.progressOf(id));
  const together = known && ids.length ? sumProgress(ids.map((id) => v.progressOf(id)!)) : null;
  const close = () => { setSheet(null); setError(''); };
  async function run(what: string, events: Parameters<typeof appendClusterEvents>[1], done: string, after?: () => void) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await appendClusterEvents(ctx, events);
      close();
      ctx.toast(done);
      after?.();
    } catch (e) {
      setError(failureMessage(what, e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen header={<Header title={c.name} sub={t('clusters.home.sub', { count: ids.length })} onBack={ctx.back} />}
      footer={may ? (
        <>
          <PrimaryBtn help={t('help.stock.addToCluster')} label={t('clusters.home.add')} icon="plus" onPress={() => { setAdding(new Set()); setSheet('add'); }} />
          <QuietLinks items={[
            { label: t('clusters.home.rename'), icon: 'edit', help: t('clusters.home.renameHelp'), onPress: () => { setRename(c.name); setSheet('rename'); } },
            { label: t('clusters.home.ungroup'), icon: 'layers', help: t('clusters.home.ungroupHelp'), onPress: () => setSheet('ungroup') }
          ]} />
        </>
      ) : undefined}>
      {together ? (
        <Card>
          <Text style={txt.xsStrong}>{t('clusters.home.together')}</Text>
          <HomeProgressBars p={together} />
        </Card>
      ) : null}
      <HomeSection label={t('clusters.home.itsLanguages')}>
        {ids.map((languageId, i) => (
          <HelpRow key={languageId} of="cluster.language">
            <LanguageListRow ctx={ctx} v={v} languageId={languageId} bar last={i === ids.length - 1} />
          </HelpRow>
        ))}
      </HomeSection>
      <Sheet visible={sheet === 'add'} title={t('clusters.add.title', { cluster: c.name })} onClose={close}
        problem={error ? <Banner icon="flag" tone="amber" title={t('clusters.home.notSaved')} body={error} /> : undefined}
        footer={others.length ? <PrimaryBtn label={t('clusters.add.button')} icon="check" busy={busy} disabled={adding.size === 0} help={t('clusters.add.buttonHelp')}
          // i18n-ignore: the first argument is a log label
          onPress={() => void run('add to cluster', clusterEvents(v.org, { clusterId, add: [...adding] }), t('clusters.add.done', { count: adding.size, cluster: c.name }))} /> : undefined}>
        {v.org && privilegesFor(v.org, ctx.session.actorId).has('manage_structure') ? (
          <Group>
            <Row leading={<ClusterTile size={40} />} label={t('clusters.add.newLanguage')} sub={t('clusters.add.newLanguageSub', { cluster: c.name })} last
              onPress={() => { close(); ctx.go('new_language', { clusterId }); }} />
          </Group>
        ) : null}
        {others.length ? (
          <View>
            <SectionLabel label={t('clusters.add.alreadyIn', { org: v.orgName })} />
            {others.map((id, i) => (
              <HelpRow key={id} of="cluster.addLanguage">
                <CheckRow label={v.label(id)} checked={adding.has(id)} last={i === others.length - 1}
                  detail={adding.has(id) ? t('clusters.add.pickedHelp') : t('clusters.add.pickHelp')}
                  onToggle={() => setAdding((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; })} />
              </HelpRow>
            ))}
          </View>
        ) : <Text style={txt.smMuted}>{t('clusters.add.none', { org: v.orgName })}</Text>}
      </Sheet>
      <Sheet visible={sheet === 'rename'} title={t('clusters.rename.title', { cluster: c.name })} onClose={close}
        problem={error ? <Banner icon="flag" tone="amber" title={t('clusters.home.notSaved')} body={error} /> : undefined}
        footer={<PrimaryBtn label={t('clusters.rename.save')} icon="check" busy={busy} disabled={!rename.trim() || rename.trim() === c.name} help={t('help.details.save')}
          // i18n-ignore: the first argument is a log label
          onPress={() => void run('rename cluster', clusterEvents(v.org, { clusterId, name: rename }), t('clusters.rename.done', { name: rename.trim() }))} />}>
        <Field help={t('help.stock.clusterRename')} label={t('clusters.rename.label')} value={rename} onChangeText={setRename} autoCapitalize="words" />
      </Sheet>
      <Sheet visible={sheet === 'ungroup'} title={t('clusters.ungroup.title', { cluster: c.name })} onClose={close}
        problem={error ? <Banner icon="flag" tone="amber" title={t('clusters.home.notSaved')} body={error} /> : undefined}
        footer={<>
          <PrimaryBtn label={t('clusters.ungroup.confirm')} icon="layers" busy={busy} help={t('clusters.ungroup.confirmHelp')}
            // i18n-ignore: the first argument is a log label
            onPress={() => void run('ungroup cluster', ungroupEvents(v.org, clusterId), t('clusters.ungroup.done', { cluster: c.name }), ctx.back)} />
          <QuietLinks items={[{ label: t('clusters.ungroup.keep'), icon: 'close', help: t('clusters.ungroup.keepHelp'), onPress: close }]} />
        </>}>
        <Text style={txt.body}>{t('clusters.ungroup.body', { count: ids.length })}</Text>
      </Sheet>
    </Screen>
  );
}
