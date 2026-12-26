// New language's page: name (screens/org.tsx NewLanguageSteps).
import { clusterName, orgClusters, languageName } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Banner, Chip, Field, Group, PrimaryBtn, Row, Screen, SectionLabel, SmallBtn, ChoiceCard, Pills, Question, QuietLink } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { similarLanguages } from './orgAdmin';
import { LanguoidPicker } from './languoidPicker';
import type { useLanguoidSearch } from './useLanguoids';
import { nameAfterPick } from './languoidModel';
import { C } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { NEW_CLUSTER } from './newLanguageModel';
import type { useNewLanguage } from './useNewLanguage';
import { clusterNamed } from '../clusters/model';
import type { StepFrame } from './NewLanguageStages';

/** Its name, found in the language list as it is typed, or a cluster's name and its languages (decision 108). */
export function NewLanguageNameStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; ctx: Ctx; search: ReturnType<typeof useLanguoidSearch>; mayGroup: boolean;
  orgName: string; fromCluster: string | null; alike: ReturnType<typeof similarLanguages>; ready1: boolean; groupOnly: () => Promise<void>
}) {
  const { header, bodyStyle, page } = props.frame;
  const { ctx, search, mayGroup, orgName, fromCluster, alike, ready1, groupOnly } = props;
  const {
    setLanguagePage, name, setName, code, setCode, picked, setPicked, filled, setFilled, many, setMany, joins, setJoins, newCluster,
    setNewCluster, clusterTitle, setClusterTitle, batch, setBatch, existing, setExisting, busy, error
  } = props.w;
  const clusters = orgClusters(ctx.org.state);
  const orgLangs = ctx.languages.map((l) => l.languageId);
  // A new cluster's languages: picked from the language list one after another, or typed when it is not there.
  const addTyped = () => {
    const typed = name.trim();
    if (!typed) return;
    setBatch((cur) => [...cur, { key: Crypto.randomUUID(), name: typed, code: code.trim(), languoidId: null }]);
    setName('');
    setCode('');
  };
  // No new language in the cluster: nothing to set up, so it is made here once it has a name and a language (LAN-140).
  const onlyExisting = many && batch.length === 0;
  return (
    <Screen header={header()} bodyStyle={bodyStyle} page={page}
      footer={onlyExisting
        ? <PrimaryBtn label={t('clusters.newLanguage.make')} icon="layers" busy={busy} disabled={!clusterTitle.trim() || existing.size === 0}
          help={t('clusters.newLanguage.makeHelp')} onPress={() => void groupOnly()} />
        : <PrimaryBtn label={t('org.continue')} icon="right" disabled={!ready1} help={t('org.newLanguage.continueHelp')} onPress={() => setLanguagePage('team')} />}>
      {mayGroup ? (
        <>
          {/* One language, or a cluster of several (decision 108): asked first, with one language picked. */}
          <Question>{t('clusters.newLanguage.what')}</Question>
          <ChoiceCard on={!many} icon="globe" title={t('clusters.newLanguage.one')} sub={t('clusters.newLanguage.oneSub')} onPress={() => setMany(false)} />
          <ChoiceCard on={many} icon="layers" title={t('clusters.newLanguage.cluster')} sub={t('clusters.newLanguage.clusterSub')} onPress={() => { setMany(true); setPicked(null); }}>
            {many ? <Field help={t('help.stock.clusterName')} label={t('clusters.newLanguage.clusterName')} value={clusterTitle} onChangeText={setClusterTitle}
              placeholder={t('clusters.newLanguage.clusterPlaceholder')} autoCapitalize="words" /> : null}
          </ChoiceCard>
        </>
      ) : <Question>{t('org.newLanguage.called')}</Question>}
      {many ? (
        <>
          {clusterNamed(ctx.org.state, clusterTitle) ? (
            <Text style={[txt.sm, { color: C.muted }]}>{t('clusters.newLanguage.joinsNamed', { org: orgName, cluster: clusterNamed(ctx.org.state, clusterTitle)!.name })}</Text>
          ) : null}
          <SectionLabel label={t('clusters.newLanguage.itsLanguages', { number: formatNumber(batch.length + existing.size) })} />
          {batch.length || existing.size ? (
            <Group>
              {batch.map((l) => (
                <HelpRow key={l.key} of="newLanguage.clusterLanguage">
                  <Row icon="globe" label={l.name} sub={l.code ? t('clusters.newLanguage.newWithCode', { code: l.code }) : t('clusters.newLanguage.new')}
                    right={<SmallBtn label={t('clusters.newLanguage.takeOut')} icon="close" tone="plain" help={t('clusters.newLanguage.takeOutHelp')}
                      onPress={() => setBatch((cur) => cur.filter((x) => x.key !== l.key))} />} />
                </HelpRow>
              ))}
              {[...existing].map((id) => (
                <HelpRow key={id} of="newLanguage.clusterLanguage">
                  <Row icon="globe" label={languageName(ctx.org.state, id)} sub={t('clusters.newLanguage.already', { org: orgName })}
                    right={<SmallBtn label={t('clusters.newLanguage.takeOut')} icon="close" tone="plain" help={t('clusters.newLanguage.takeOutHelp')}
                      onPress={() => setExisting((cur) => { const next = new Set(cur); next.delete(id); return next; })} />} />
                </HelpRow>
              ))}
            </Group>
          ) : null}
          <Field label={t('clusters.newLanguage.addOne')} value={name} onChangeText={setName} placeholder={t('org.newLanguage.namePlaceholder')} autoCapitalize="words"
            help={t('org.newLanguage.nameHelp')} />
          <LanguoidPicker search={search} picked={null}
            onPick={(h) => { if (h) { setBatch((cur) => [...cur, { key: h.id, name: h.name, code: h.code, languoidId: h.id }]); setName(''); } }}
            unlisted={t('clusters.newLanguage.unlisted')} unreachable={t('org.newLanguage.unreachable')} />
          {/* Under "Not there?" too, when the search found near matches: the line promised this link (UI audit, finding 46). */}
          {name.trim() && search.status !== 'idle' && search.status !== 'searching' ? (
            <>
              <Field help={t('help.stock.languageCode')} label={t('org.newLanguage.codeLabel')} value={code} onChangeText={setCode} placeholder={t('org.newLanguage.codePlaceholder')} autoCapitalize="none" />
              <QuietLink icon="plus" label={t('clusters.newLanguage.addTyped', { name: name.trim() })} detail={t('clusters.newLanguage.addTypedHelp')} onPress={addTyped} />
            </>
          ) : null}
          {orgLangs.some((id) => !existing.has(id)) ? (
            <>
              <SectionLabel label={t('clusters.add.alreadyIn', { org: orgName })} />
              <Pills>
                {orgLangs.filter((id) => !existing.has(id)).map((id) => (
                  <HelpRow key={id} of="newLanguage.addExisting">
                    <Chip label={languageName(ctx.org.state, id)} on={false} icon="plus" help={t('clusters.newLanguage.addExistingHelp')}
                      onPress={() => setExisting((cur) => new Set(cur).add(id))} />
                  </HelpRow>
                ))}
              </Pills>
            </>
          ) : null}
          <Text style={[txt.sm, { color: C.muted }]}>
            {batch.length === 0 ? t('clusters.newLanguage.onlyExisting') : t('clusters.newLanguage.note', { count: batch.length })}
          </Text>
        </>
      ) : (
        <>
          {mayGroup ? <Question>{t('org.newLanguage.called')}</Question> : null}
          <Field label={t('org.itsName')} value={name} onChangeText={setName} placeholder={t('org.newLanguage.namePlaceholder')} autoCapitalize="words"
            help={t('org.newLanguage.nameHelp')} testID="new-language-name" />
          <LanguoidPicker search={search} picked={picked}
            // Picking fills the name only while it is empty, the last pick's, or typed to find it: a name of the person's own stays (LAN-141).
            onPick={(h) => { setPicked(h); if (h) { const next = nameAfterPick(name, filled, h); setName(next); setFilled(next === h.name ? h.name : filled ?? h.name); } }}
            unlisted={t('org.newLanguage.unlisted')} unreachable={t('org.newLanguage.unreachable')} />
          {picked ? null : <Field help={t('help.stock.languageCode')} label={t('org.newLanguage.codeLabel')} value={code} onChangeText={setCode} placeholder={t('org.newLanguage.codePlaceholder')} autoCapitalize="none" />}
          {mayGroup ? (
            <>
              {/* Which cluster it joins, if any: made right here when it is new (decision 108). */}
              <SectionLabel label={t('clusters.newLanguage.inCluster')} />
              <Pills>
                <Chip label={t('clusters.newLanguage.no')} on={joins === null} help={t('clusters.newLanguage.noHelp')} onPress={() => setJoins(null)} />
                {clusters.map((c) => (
                  <HelpRow key={c.clusterId} of="newLanguage.cluster">
                    <Chip label={c.name} icon="layers" on={joins === c.clusterId} help={t('clusters.newLanguage.joinHelp')}
                      onPress={() => setJoins(c.clusterId)} />
                  </HelpRow>
                ))}
                {fromCluster && !clusters.some((c) => c.clusterId === fromCluster) && clusterName(ctx.org.state, fromCluster) ? (
                  <Chip label={clusterName(ctx.org.state, fromCluster)!} icon="layers" on={joins === fromCluster} help={t('clusters.newLanguage.joinHelp')} onPress={() => setJoins(fromCluster)} />
                ) : null}
                <Chip label={t('clusters.newLanguage.newCluster')} icon="plus" on={joins === NEW_CLUSTER} help={t('clusters.newLanguage.newClusterHelp')} onPress={() => setJoins(NEW_CLUSTER)} />
              </Pills>
              {joins === NEW_CLUSTER ? <Field help={t('help.stock.clusterName')} label={t('clusters.newLanguage.clusterName')} value={newCluster} onChangeText={setNewCluster}
                placeholder={t('clusters.newLanguage.clusterPlaceholder')} autoCapitalize="words" /> : null}
            </>
          ) : null}
          {alike.length ? (
            <Banner icon="flag" tone="amber" title={t('org.newLanguage.alikeTitle', { org: orgName })}
              body={t('org.newLanguage.alikeBody', { count: alike.length, languages: alike.map((l) => `${l.name} (${l.code.toUpperCase()})`).join(t('admin.list.separator')) })} />
          ) : null}
        </>
      )}
      {error ? <Banner icon="flag" tone="amber" title={t('clusters.newLanguage.notMade')} body={error} /> : null}
    </Screen>
  );
}
