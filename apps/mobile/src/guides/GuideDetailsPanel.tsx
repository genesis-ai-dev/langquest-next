// The guide editor's Details panel: name, method, license and where the guide is used (guides/GuideEditor.tsx).
import type { Dispatch } from './GuideEditor';
import { LICENSES, isLicense, unitPrefixOf, unitTitle, type VersificationDoc } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { licenseText } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { HelpRow } from '../helpMode/helpBadge';
import { Banner, Card, Chip, ChipRow, ChipWrap, Field, Group, Ico, IconBtn, Row, SearchField, SectionLabel, Sheet, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useLibrary, useLibraryDocs, useSharedItems } from '../library/useLibrary';
import { LanguageField } from '../reference/LanguageField';
import { C, space } from '../ui/theme';
import type { DraftAction, GuideDraft } from './draftModel';
import { BLANK_METHOD, FIA_METHOD, type Method } from './methods';

/** A license's name, or its id when the app does not know it. */
const licenseName = (license: string) => (isLicense(license) ? licenseText(license).name : license);

/** What a method replacing the steps is called, for Undo. */
function replacedWith(m: Method): string {
  if (m === FIA_METHOD) return t('guides.details.replacedFia');
  if (m === BLANK_METHOD) return t('guides.details.replacedBlank');
  return t('guides.details.replacedStepsOf', { title: m.from ?? m.label });
}

export function DetailsPanel(props: { ctx: Ctx; draft: GuideDraft; dispatch: Dispatch; isNew: boolean; own: Method[] }) {
  const { ctx, draft, dispatch } = props;
  const set = (patch: Extract<DraftAction, { type: 'set' }>['patch']) => dispatch({ type: 'set', patch });
  const written = draft.steps.some((st) => st.text.trim() || st.audio);
  const shareAlike = draft.basis?.shareAlike;
  // Steps already written are replaced, and Undo brings them back.
  const pickMethod = (m: Method) => dispatch({ type: 'useMethod', method: m }, written ? replacedWith(m) : undefined);
  const methodChip = (m: Method) => (
    <HelpRow key={m.id} of="guide.startWith"><Chip label={m.label} on={false} help={t('guides.details.startWithHelp')} onPress={() => pickMethod(m)} /></HelpRow>
  );
  return (
    <View style={{ gap: space.md }}>
      {draft.basis?.adapted ? (
        <Banner icon="share" title={t('guides.details.adapted')}
          body={shareAlike ? t('guides.details.adaptedShareAlike', { license: licenseName(shareAlike) }) : t('guides.details.adaptedCredit')} />
      ) : null}
      <Field label={t('guides.details.title')} value={draft.title} onChangeText={(v) => set({ title: v })} placeholder={t('guides.details.titlePlaceholder')} autoCapitalize="sentences"
        help={t('guides.details.titleHelp')} />
      <SectionLabel label={t('guides.details.method')} />
      <ChipRow>
        {[...new Set(['FIA', ...props.own.map((m) => m.pattern).filter(Boolean), draft.pattern].filter(Boolean))].map((p) => (
          <HelpRow key={p} of="guide.method">
            <Chip label={p} on={draft.pattern === p} help={t('guides.details.methodHelp')} onPress={() => set({ pattern: p })} />
          </HelpRow>
        ))}
      </ChipRow>
      <Field label={t('guides.details.ownMethod')} value={draft.pattern} onChangeText={(v) => set({ pattern: v })} placeholder={t('guides.details.ownMethodPlaceholder')} autoCapitalize="words"
        help={t('guides.details.ownMethodHelp')} />
      {props.isNew ? (
        <>
          <Text style={txt.xsStrong}>{t('guides.details.startWith')}</Text>
          {/* The two every organization has wrap (decision 139); its own guides can be many, so they scroll in a row of their own. */}
          <ChipWrap>{[FIA_METHOD, BLANK_METHOD].map(methodChip)}</ChipWrap>
          {props.own.length ? <ChipRow>{props.own.map(methodChip)}</ChipRow> : null}
          <Text style={txt.xs}>{written ? t('guides.details.choosingReplaces') : t('guides.details.nowSteps', { count: draft.steps.length })}</Text>
        </>
      ) : null}
      <Field label={t('guides.details.about')} value={draft.about} onChangeText={(v) => set({ about: v })} placeholder={t('guides.details.aboutPlaceholder')} autoCapitalize="sentences" multiline
        help={t('guides.details.aboutPlaceholder')} />
      <LanguageField label={t('guides.details.language')} value={draft.language || null} onChange={(code) => set({ language: code })} />

      <SectionLabel label={t('guides.details.whereItApplies')} />
      <Placement ctx={ctx} draft={draft} dispatch={dispatch} />

      <SectionLabel label={t('guides.details.licenseAndCredit')} />
      {shareAlike ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Ico name="lock" size={18} color={C.muted} />
            <Text style={[txt.sm, { fontWeight: '700', flex: 1 }]}>{licenseName(shareAlike)}</Text>
          </View>
          <Text style={txt.xs}>{t('guides.details.shareAlike')}</Text>
        </Card>
      ) : (
        <>
          <ChipWrap>
            {/* help-each: each license means something different */}
            {LICENSES.map((l) => <Chip key={l} label={licenseText(l).name} on={draft.license === l} help={licenseText(l).means} onPress={() => set({ license: l })} />)}
          </ChipWrap>
          {isLicense(draft.license) ? <Text style={txt.xs}>{licenseText(draft.license).means}</Text> : null}
        </>
      )}
      <Field label={t('guides.details.credit')} value={draft.credit} onChangeText={(v) => set({ credit: v })}
        placeholder={t('guides.details.creditPlaceholder', { year: formatNumber(new Date().getFullYear(), { useGrouping: false }) })} autoCapitalize="sentences"
        help={t('guides.details.creditHelp')} />
      <Field help={t('help.stock.guideSource')} label={t('guides.details.source')} value={draft.source} onChangeText={(v) => set({ source: v })} placeholder={t('guides.details.sourcePlaceholder')} autoCapitalize="sentences" />
    </View>
  );
}

/** A verse range in a numbering, or parts of the content templates the languages use. */
function Placement(props: { ctx: Ctx; draft: GuideDraft; dispatch: Dispatch }) {
  const { ctx, draft, dispatch } = props;
  const lib = useLibrary(ctx);
  const state = ctx.language.state;
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const sharedV = useSharedItems('versification', lib.orgId);
  const ownV = lib.items('versification').filter((v) => v.current && !v.archived);
  const docs = useLibraryDocs(lib.orgId, [draft.versification]);
  const choices = [
    ...ownV.map((v) => ({ key: v.itemId, label: v.name, hash: v.current! })),
    ...sharedV.rows.filter((r) => !ownV.some((v) => v.current === r.latest_hash)).map((r) => ({ key: `${r.org_id}/${r.item_id}`, label: `${r.name} · ${r.org_name}`, hash: r.latest_hash }))
  ];
  if (draft.versification && !choices.some((c) => c.hash === draft.versification)) {
    choices.unshift({ key: 'doc', label: docs.get<VersificationDoc>(draft.versification)?.name ?? t('guides.placement.itsNumbering'), hash: draft.versification });
  }
  const units = useMemo(() => {
    if (!state || !picking) return [];
    const needle = q.trim().toLowerCase();
    return Object.keys(state.units)
      .filter((u) => unitPrefixOf(u) !== null)
      .map((u) => ({ unitId: u, label: unitTitle(state, u) }))
      .filter((u) => !needle || u.label.toLowerCase().includes(needle))
      .sort((x, y) => x.label.localeCompare(y.label))
      .slice(0, 60);
  }, [state, picking, q]);
  const partLabel = (p: { template: string; node: string }) => {
    const unitId = `${p.template}/${p.node}`;
    return state?.units[unitId] ? unitTitle(state, unitId) : p.node;
  };
  return (
    <View style={{ gap: space.md }}>
      {/* i18n-ignore: the placeholder is a verse reference in the form the field reads */}
      <Field label={t('guides.placement.verses')} value={draft.ref} onChangeText={(v) => dispatch({ type: 'set', patch: { ref: v } })} placeholder="LUK 15:11-32" autoCapitalize="none"
        help={t('guides.placement.versesHelp')} />
      {draft.ref.trim() ? (
        <>
          <Text style={txt.xsStrong}>{t('guides.placement.numberedAs')}</Text>
          <ChipRow>
            {choices.map((c) => (
              <HelpRow key={c.key} of="guide.numbering">
                <Chip label={c.label} on={draft.versification === c.hash} help={t('guides.placement.numberingHelp')} onPress={() => dispatch({ type: 'set', patch: { versification: c.hash } })} />
              </HelpRow>
            ))}
          </ChipRow>
        </>
      ) : null}
      {draft.parts.length ? (
        <Group>
          {draft.parts.map((p, i) => (
            <HelpRow key={`${p.template}/${p.node}`} of="guide.part">
              <Row icon="template" label={partLabel(p)} sub={t('guides.placement.partSub')} last={i === draft.parts.length - 1}
                right={<IconBtn name="close" label={t('guides.editor.remove', { name: partLabel(p) })} bg={C.light} color={C.primary} help={t('guides.placement.removeHelp')}
                  onPress={() => dispatch({ type: 'set', patch: { parts: draft.parts.filter((_, j) => j !== i) } })} />} />
            </HelpRow>
          ))}
        </Group>
      ) : null}
      <SmallBtn label={t('guides.placement.linkPart')} icon="link" help={t('guides.placement.linkPartHelp')} onPress={() => setPicking(true)} />
      <Text style={txt.xs}>{t('guides.placement.help')}</Text>
      <Sheet visible={picking} title={t('guides.placement.sheetTitle')} sub={t('guides.placement.sheetSub')} onClose={() => setPicking(false)}>
        <SearchField value={q} onChangeText={setQ} placeholder={t('guides.placement.search')} />
        {units.length === 0 ? <Text style={txt.smMuted}>{q ? t('common.nothingMatches', { query: q }) : t('guides.placement.noTemplate')}</Text> : null}
        <Group>
          {units.map((u, i) => (
            <HelpRow key={u.unitId} of="guide.unit">
              <Row icon="template" label={u.label} last={i === units.length - 1} help={t('guides.placement.unitHelp')} onPress={() => {
                const slash = u.unitId.indexOf('/');
                const part = { template: u.unitId.slice(0, slash), node: u.unitId.slice(slash + 1) };
                if (!draft.parts.some((p) => p.template === part.template && p.node === part.node)) dispatch({ type: 'set', patch: { parts: [...draft.parts, part] } });
                setPicking(false);
              }} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </View>
  );
}
