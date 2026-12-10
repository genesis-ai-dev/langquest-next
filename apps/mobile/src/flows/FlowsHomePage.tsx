// Review flows (FLOW-1..4): the screen's body (screens/config.tsx FlowsHome).
import { CommandError, CUSTOM_FLOW, deriveFlow, type EventSpec, type FlowDoc, type FlowStep, type KindDef } from '@langquest-next/core';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { deriveKinds, localKind } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Badge, Card, EmptyState, Header, HelpInfo, Ico, Screen, SectionLabel, ShowMore, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { MoveOffers } from '../moves/MoveOffers';
import { sourceLine, type SharedItem } from '../library/model';
import { useLibrary, useLibraryDocs, useLibraryUpdates, useSharedItems } from '../library/useLibrary';
import { C, radius, space, TINT } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { currentFlowLine } from './model';
import { copyFlowEvents } from '../config/configCommands';
import { languageLabel } from '../reference/languages';
import { sameChecks } from './kindsModel';
import { flowLabel, flowUse } from '../config/model';
import { STEP, openLanguageName, orgName, withCount } from '../config/screenHelpers';
import { libraryFailure } from '../library/libraryAct';
import { SharedItems } from '../library/SharedItems';

/**
 * A flow at a glance: steps left to right, parallel kinds stacked, checkpoints locked.
 * `explain`: in help mode it says what the arrows, stacks and locks mean; off where it
 * sits inside a part that says so itself (a flow card that opens).
 */
function FlowStepsInline(props: { steps: Pick<FlowStep, 'kindIds' | 'checkpoint'>[]; kinds: KindDef[]; explain?: boolean }) {
  if (props.steps.length === 0) {
    return (
      <View style={[styles.stepTile, { backgroundColor: TINT.gray, alignSelf: 'flex-start' }]}>
        <Text style={[txt.xsStrong, { color: TINT.grayText }]}>{t('config.flows.noReviews')}</Text>
      </View>
    );
  }
  const name = (id: string) => props.kinds.find((k) => k.id === id)?.name ?? id;
  const steps = (
    <View style={styles.inline}>
      {props.steps.map((st, i) => (
        <View key={i} style={styles.inlineStep}>
          {i > 0 ? <Ico name="arrowR" size={14} color={C.muted} /> : null}
          <View style={[styles.stepTile, st.checkpoint ? { backgroundColor: TINT.amber, borderColor: `${C.amber}99` } : { backgroundColor: C.light }]}>
            {st.kindIds.map((id, j) => (
              <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {st.checkpoint && j === 0 ? <Ico name="lock" size={12} color={TINT.amberText} /> : null}
                <Text style={[txt.xsStrong, { color: st.checkpoint ? TINT.amberText : C.primary }]}>{name(id)}</Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
  return props.explain ? <HelpInfo label={t('config.flows.stepsLabel')} detail={t('config.flows.stepsHelp')}>{steps}</HelpInfo> : steps;
}

/** A flow document's steps inline, or a light line while it loads. */
function DocSteps(props: { doc: FlowDoc | null; kinds: KindDef[]; explain?: boolean }) {
  if (!props.doc) return <Text style={txt.smMuted}>{t('common.loading')}</Text>;
  // A shipped kind the document carries reads in the language showing.
  return <FlowStepsInline steps={props.doc.steps.map((s) => ({ kindIds: s.kindIds, checkpoint: !!s.checkpoint }))} kinds={[...props.doc.kinds.map(localKind), ...props.kinds]}
    explain={props.explain} />;
}

/** The language a flow's words are in, when it says (decision 84). */
const flowLanguage = (doc: FlowDoc | null | undefined) => (doc?.language ? languageLabel(doc.language) : null);

export function FlowsHomePage({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(STEP);
  const current = useMemo(() => (state ? flowUse(state) : null), [state]);
  const kinds = useMemo(() => (state ? deriveKinds(state) : []), [state]);
  // Using a flow copies its checks into the language, the language's own (decision 91); making, following or
  // copying a flow writes the organization's library, at organization scope (library/model.ts `mayWriteLibrary`).
  const canManage = ctx.session.can('manage_flows');
  const canWrite = lib.canWrite('flow');
  const flows = lib.items('flow');
  const shared = useSharedItems('flow', lib.orgId);
  const { updates } = useLibraryUpdates(lib.orgId);
  const docs = useLibraryDocs(lib.orgId, [...flows.map((f) => f.current), ...shared.rows.map((s) => s.latest_hash)]);
  const language = openLanguageName(ctx);

  /**
   * Use a flow for the language: its checks are copied into the language
   * and are the language's own from then on (decision 91). When the
   * language's checks are already its own, it asks first (decision 134):
   * they could not be chosen again afterwards.
   */
  const [replacing, setReplacing] = useState<{ target: { itemId: string } | { shared: SharedItem }; name: string } | null>(null);
  function chooseFlow(target: { itemId: string } | { shared: SharedItem }) {
    if (!state || !language || busy) return;
    const name = 'shared' in target ? target.shared.name : lib.item(target.itemId)?.name ?? '';
    const steps = deriveFlow(state).steps;
    // Checks still as a ready-made set made them can be chosen again: only the language's own are asked about.
    const known = [...flows.map((f) => docs.get<FlowDoc>(f.current)), ...shared.rows.map((s) => docs.get<FlowDoc>(s.latest_hash))];
    const own = state.flow?.value?.flowId === CUSTOM_FLOW && steps.length > 0 && !known.some((d) => !!d && sameChecks(steps, d.steps));
    if (own) setReplacing({ target, name });
    else void adopt(target);
  }
  async function adopt(target: { itemId: string } | { shared: SharedItem }) {
    if (!state || !language || busy) return;
    setBusy(true);
    let specs: EventSpec[];
    let name: string;
    try {
      const hash = 'shared' in target ? target.shared.latest_hash : lib.item(target.itemId)?.current;
      const doc = docs.get<FlowDoc>(hash);
      if (!doc) throw new CommandError(t('config.errors.flowHasNoVersion'));
      name = 'shared' in target ? target.shared.name : lib.item(target.itemId)?.name ?? doc.name;
      specs = copyFlowEvents(state, ctx.session.actorId, { name, doc, kinds });
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: libraryFailure('use flow', e) }), 'problem'); // i18n-ignore: log label
      setBusy(false);
      return;
    }
    try {
      await ctx.act(specs, t('config.flows.nowUses', { language, flow: name }));
    } catch {
      // ctx.act has already said "Not saved" and why.
    }
    setBusy(false);
  }

  const open = (itemId: string) => (canManage ? () => ctx.go('flow_editor', { itemId }) : undefined);
  const currentItem = current?.itemId ? lib.item(current.itemId) : null;

  return (
    <Screen header={<Header title={t('config.flows.title')} sub={language ?? orgName(ctx)} onBack={ctx.back}
      action={canWrite ? <SmallBtn label={t('config.flows.addFlow')} icon="plus" tone="primary" help={t('config.flows.addFlowHelp')} onPress={() => ctx.go('flow_editor', { itemId: 'new' })} /> : undefined} />}>
      {!state ? <EmptyState icon="flow" title={t('common.loading')} /> : (
        <>
          <MoveOffers ctx={ctx} kinds={['flow']} canManage={canWrite} />
          {!language ? <EmptyState icon="globe" title={t('config.flows.noLanguages')} sub={t('config.flows.noLanguagesSub')} /> : null}
          {language && current ? (
            <Card>
              <Text style={txt.xsStrong}>{t('config.flows.languageUses', { language })}</Text>
              <Text style={txt.h3}>{flowLabel(current)}</Text>
              {currentItem ? (
                <Text style={txt.xs}>
                  {currentFlowLine(currentItem, current)}
                </Text>
              ) : null}
              <FlowStepsInline steps={current.steps} kinds={kinds} explain />
              {/* The language's own checks and their people are changed there, not in a library flow (UI audit, finding 102). */}
              {canManage ? (
                <SmallBtn label={t('config.flows.editChecks')} icon="edit" tone="primary" help={t('config.flows.editChecksHelp', { language })}
                  onPress={() => ctx.go('flow_editor', { languageId: ctx.language.languageId, steps: 'language' })} />
              ) : null}
              {canManage && currentItem ? <SmallBtn label={t('config.flows.openFlow')} icon="edit" help={t('config.flows.openFlowHelp')} onPress={() => ctx.go('flow_editor', { itemId: currentItem.itemId })} /> : null}
              {canWrite && !current.itemId && current.chosen && current.steps.length ? (
                <SmallBtn label={t('config.flows.addToFlows')} icon="plus" help={t('config.flows.saveAsFlowHelp')} onPress={() => ctx.go('flow_editor', { itemId: 'new', languageId: ctx.language.languageId })} />
              ) : null}
            </Card>
          ) : null}

          <SectionLabel label={withCount(t('config.flows.yourOrganization'), flows.length)} />
          {flows.length === 0 ? (
            <Card><Text style={txt.smMuted}>{t('config.flows.noFlows')}</Text></Card>
          ) : null}
          {flows.slice(0, shown).map((f) => {
            const on = !!current && current.itemId === f.itemId;
            return (
              <HelpRow key={f.itemId} of="flows.flow">
                <Card onPress={open(f.itemId)} accessibilityLabel={t('config.flows.openNamed', { name: f.name })}
                  help={updates[f.itemId] && !f.archived ? t('config.library.openUpdateHelp') : t('config.flows.flowCardHelp')}
                  style={on ? { borderColor: C.primary, borderWidth: 1.5 } : undefined}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                    <View style={{ flex: 1 }}>
                      <Text style={txt.h3}>{f.name}</Text>
                      <Text style={txt.xs}>{[sourceLine(f), flowLanguage(docs.get<FlowDoc>(f.current))].filter(Boolean).join(' · ')}</Text>
                      {f.description ? <Text style={[txt.smMuted, { marginTop: 2 }]}>{f.description}</Text> : null}
                    </View>
                    {f.archived ? <Badge label={t('config.library.archivedBadge')} />
                      : updates[f.itemId] ? <Badge label={t('config.library.updateBadge')} tone="amber" /> : null}
                    {/* A mark, not a button: it does nothing (UI audit, finding 103). */}
                    {on ? <Badge label={t('config.flows.inUse')} tone="brand" /> : null}
                  </View>
                  {/* Inside a card that opens, the card says what the steps mean. */}
                  <DocSteps doc={docs.get<FlowDoc>(f.current)} kinds={kinds} explain={!canManage} />
                  {/* Use on its own line under the steps, apart from the title the card opens by. */}
                  {!on && language && !f.archived ? (
                    <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: space.sm, marginTop: space.xs, alignItems: 'flex-start' }}>
                      <SmallBtn label={t('config.flows.use')} help={t('config.flows.useHelp', { language })} onPress={() => chooseFlow({ itemId: f.itemId })} disabled={!canManage || busy || !f.current} />
                    </View>
                  ) : null}
                </Card>
              </HelpRow>
            );
          })}
          <ShowMore remaining={flows.length - shown} step={STEP} onMore={() => setShown(shown + STEP)} />

          <SharedItems ctx={ctx} lib={lib} shared={shared} canManage={canWrite}
            detail={(s) => (
              <>
                {flowLanguage(docs.get<FlowDoc>(s.latest_hash)) ? <Text style={txt.xs}>{flowLanguage(docs.get<FlowDoc>(s.latest_hash))}</Text> : null}
                <DocSteps doc={docs.get<FlowDoc>(s.latest_hash)} kinds={kinds} explain />
              </>
            )}
            {...(language && canManage ? { use: { label: t('config.flows.use'), onUse: (s: SharedItem) => chooseFlow({ shared: s }), disabled: busy,
              help: t('config.flows.useHelp', { language }) } } : {})} />
        </>
      )}
      <ConfirmDelete visible={!!replacing} name={replacing?.name ?? ''} replaces
        title={t('checks.flows.replaceAsk', { language: language ?? '', name: replacing?.name ?? '' })} confirmLabel={t('checks.flows.use', { name: replacing?.name ?? '' })}
        onClose={() => setReplacing(null)} onConfirm={() => { const r = replacing; setReplacing(null); if (r) void adopt(r.target); }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  inlineStep: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepTile: { borderRadius: radius.md, paddingHorizontal: space.sm, paddingVertical: 6, gap: 2, borderWidth: 1, borderColor: 'transparent' }
});
