// Is all our content in the app (docs/own-content.md): every part of the
// organization's files is in the app, changed to fit, not included, or left
// out by the admin. Our code counts them; a color opens its parts, the
// reason, and what the admin can do about it.
import { countGroups, tableRuleFor, type Count, type CountGroup, type CountKind, type CountStatus } from '@langquest-next/own-content';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { a11yState } from '../ui/a11yModel';
import { Card, Chip, ChipWrap, EmptyState, GhostBtn, Group, Ico, Row, SectionLabel, Sheet, ShowMore, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, target } from '../ui/theme';
import { useLayout } from '../ui/useLayout';
import { barShares, bringBack, COUNTED, fixFor, idsToLeaveOut, leaveOut, setPlace, toPlace } from './ownContentModel';
import { saveAsFile } from './pickFiles';
import { limitState } from './assistantModel';
import { PassageField, TableRules } from './RulesPanel';
import type { Assistant } from './useAssistant';
import type { OwnContent } from './useOwnContent';
import { reasonText } from './words';

const RULES_FILE = 'langquest-rules.json';
const COLOR: Record<CountStatus, string> = { in: C.green, changed: C.amber, out: C.red, left_out: C.muted };

function statusName(s: CountStatus): string {
  switch (s) {
    case 'in': return t('ownContent.cover.in');
    case 'changed': return t('ownContent.cover.changed');
    case 'out': return t('ownContent.cover.out');
    case 'left_out': return t('ownContent.cover.leftOut');
  }
}
function statusTitle(s: CountStatus, count: number): string {
  switch (s) {
    case 'in': return t('ownContent.cover.inParts', { count });
    case 'changed': return t('ownContent.cover.changedParts', { count });
    case 'out': return t('ownContent.cover.outParts', { count });
    case 'left_out': return t('ownContent.cover.leftOutParts', { count });
  }
}
function kindName(k: CountKind): string {
  switch (k) {
    case 'verse': return t('ownContent.counted.verse');
    case 'bible_note': return t('ownContent.counted.bibleNote');
    case 'bible_heading': return t('ownContent.counted.bibleHeading');
    case 'text': return t('ownContent.counted.text');
    case 'picture': return t('ownContent.counted.picture');
    case 'recording': return t('ownContent.counted.recording');
    case 'note': return t('ownContent.counted.note');
    case 'key_word': return t('ownContent.counted.word');
    case 'video': return t('ownContent.counted.video');
    case 'file': return t('ownContent.counted.file');
  }
}

/** Beside a kind's bar: how much is missing, else what the admin left out, else that all of it is there. */
const kindNote = (by: Count['by']): string => (by.out ? t('ownContent.cover.missing', { count: by.out }) : by.left_out ? `${t('ownContent.cover.leftOut')} · ${formatNumber(by.left_out)}` : t('ownContent.cover.allIn'));

/** One color of a bar: a button that lists its parts. */
function BarColor(props: { status: CountStatus; count: number; share: number; name: string; height: number; on: boolean; onPress: () => void }) {
  const label = `${props.name}: ${statusTitle(props.status, props.count)}`;
  const spot = useHelpSpot(label, t('ownContent.cover.colorHelp'), props.onPress);
  return (
    <Pressable testID={`own-content-${props.name}-${props.status}`} onPress={spot.onPress} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')}
      accessibilityLabel={label} style={{ flex: props.share, justifyContent: 'center' }}>
      <View style={{ height: props.height, backgroundColor: COLOR[props.status], borderWidth: props.on ? 3 : 0, borderColor: C.dark }} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** The bar itself: each color wide enough to click however few parts it has. */
function CountBar(props: { by: Count['by']; height: number; on?: CountStatus | null; name: string; onPick: (s: CountStatus) => void }) {
  return (
    <View style={[styles.bar, { height: Math.max(props.height, target.min) }]}>
      {barShares(props.by).map((s) => (
        <HelpRow key={s.status} of="ownContent.color">
          <BarColor {...s} name={props.name} height={props.height} on={props.on === s.status} onPress={() => props.onPick(s.status)} />
        </HelpRow>
      ))}
    </View>
  );
}

export function CoverStep(props: { own: OwnContent; assistant: Assistant; onAskAssistant: () => void }) {
  const { own } = props;
  const count = own.made!.count;
  const wide = useLayout().contentWidth >= 1000;
  const [pick, setPick] = useState<{ status: CountStatus; kind?: CountKind }>(() => ({ status: count.by.out ? 'out' : count.by.changed ? 'changed' : 'in' }));
  const kinds = COUNTED.filter((k) => Object.values(count.kinds[k]).some((n) => n > 0));
  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.xl }}>
      <View style={{ flex: wide ? 3 : undefined, gap: space.lg }}>
        <Text style={txt.h2}>{t('ownContent.cover.title')}</Text>
        <Text style={txt.body}>{t('ownContent.cover.found', { parts: t('ownContent.cover.parts', { count: count.total }), files: t('ownContent.files', { count: count.files }) })}</Text>
        <CountBar by={count.by} height={40} name={t('ownContent.cover.all')} on={pick.kind ? null : pick.status} onPick={(status) => setPick({ status })} />
        <ChipWrap>
          {barShares(count.by).map((s) => (
            <HelpRow key={s.status} of="ownContent.color">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <View style={[styles.dot, { backgroundColor: COLOR[s.status] }]} />
                <Chip label={statusName(s.status)} count={s.count} on={!pick.kind && pick.status === s.status} help={t('ownContent.cover.colorHelp')} onPress={() => setPick({ status: s.status })} />
              </View>
            </HelpRow>
          ))}
        </ChipWrap>
        <Card>
          <View style={{ gap: space.md }}>
            {kinds.map((k) => (
              <HelpRow key={k} of="ownContent.kind"><View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Text style={[txt.sm, { width: 130 }]}>{kindName(k)}</Text>
                <View style={{ flex: 1 }}><CountBar by={count.kinds[k]} height={16} name={kindName(k)} on={pick.kind === k ? pick.status : null} onPick={(status) => setPick({ status, kind: k })} /></View>
                <Text style={[txt.sm, { width: 130, color: count.kinds[k].out ? C.red : C.muted }]}>{kindNote(count.kinds[k])}</Text>
              </View></HelpRow>
            ))}
          </View>
        </Card>
        <Group>
          {own.request ? null : <Row icon="chat" label={t('ownContent.ask.row')} sub={t('ownContent.ask.rowSub')} onPress={() => own.setStage('ask')} />}
          <Row icon="download" label={t('ownContent.panel.save')} last help={t('ownContent.panel.saveHelp')} onPress={() => saveAsFile(RULES_FILE, JSON.stringify({ ...own.rules, language: own.language }))} />
        </Group>
        <Text style={txt.smMuted}>{t('ownContent.cover.again')}</Text>
      </View>
      <View style={{ flex: wide ? 2 : undefined, gap: space.md }}>
        {pick.status === 'out' && count.by.out && props.assistant.use && limitState(props.assistant.use) !== 'full' ? (
          <GhostBtn full={false} icon="sparkle" label={t('ownContent.assistant.askOut')} help={t('ownContent.assistant.askOutHelp')} onPress={props.onAskAssistant} />
        ) : null}
        <PartsList key={`${pick.status}/${pick.kind ?? ''}`} own={own} count={count} status={pick.status} kind={pick.kind} />
      </View>
    </View>
  );
}

const SHOWN = 8;

function PartsList(props: { own: OwnContent; count: Count; status: CountStatus; kind: CountKind | undefined }) {
  const { own, count, status, kind } = props;
  const groups = countGroups(count, status, kind);
  const n = kind ? count.kinds[kind][status] : count.by[status];
  const plain = status === 'in' ? count.parts.filter((p) => p.status === 'in' && (!kind || p.kind === kind)) : [];
  const [more, setMore] = useState(SHOWN);
  return (
    <>
      {n === 0 ? <EmptyState icon="check" title={statusTitle(status, n)} /> : <Text style={txt.h3}>{statusTitle(status, n)}</Text>}
      {plain.length ? (
        <Group>
          {plain.slice(0, more).map((p, i, all) => <HelpRow key={p.id} of="ownContent.counted"><Row label={p.label} sub={`${kindName(p.kind)} · ${p.file}`} last={i === all.length - 1} /></HelpRow>)}
        </Group>
      ) : null}
      {plain.length ? <ShowMore remaining={plain.length - more} step={SHOWN * 3} onMore={() => setMore(more + SHOWN * 3)} /> : null}
      {groups.map((g) => <HelpRow key={g.key} of="ownContent.group"><GroupCard own={own} group={g} status={status} /></HelpRow>)}
    </>
  );
}

function GroupCard(props: { own: OwnContent; group: CountGroup; status: CountStatus }) {
  const { own, group: g, status } = props;
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(SHOWN);
  const [fixing, setFixing] = useState(false);
  const fix = fixFor(g);
  // A table no rule is for: its columns are chosen here, where its red parts are.
  const table = g.reason === 'no_rule' ? own.files.find((f) => f.columns && g.parts.some((p) => p.file === f.path) && !tableRuleFor(own.rules, f)) : undefined;
  return (
    <Card>
      <View style={{ gap: space.sm }}>
        <Text style={txt.xsStrong}>{`${kindName(g.kind)} · ${formatNumber(g.parts.length)}`}</Text>
        <Text style={txt.body}>{reasonText(g.reason, g.detail)}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {status === 'out' && fix ? <SmallBtn tone="primary" label={fix === 'passage' ? t('ownContent.fix.passage') : t('ownContent.fix.place')} help={fix === 'passage' ? t('ownContent.fix.passageHelp') : t('ownContent.fix.placeHelp')} onPress={() => setFixing(true)} /> : null}
          {status === 'out' && table ? <SmallBtn tone="primary" label={t('ownContent.table.columns')} help={t('ownContent.table.columnHelp')} onPress={() => setFixing(true)} /> : null}
          <SmallBtn label={open ? t('ownContent.fix.hide') : t('ownContent.fix.show')} help={t('ownContent.fix.showHelp')} onPress={() => setOpen(!open)} />
          {status === 'out' || status === 'changed' ? <SmallBtn label={t('ownContent.leaveOut')} help={t('ownContent.fix.leaveOutHelp')} onPress={() => own.setRules(leaveOut(own.rules, idsToLeaveOut(g)))} /> : null}
          {status === 'left_out' && g.reason === 'left_out' ? <SmallBtn label={t('ownContent.fix.bringBack')} help={t('ownContent.fix.bringBackHelp')} onPress={() => own.setRules(bringBack(own.rules, g.parts.flatMap((p) => [p.id, p.file])))} /> : null}
        </View>
        {open ? (
          <View style={{ gap: space.xs }}>
            {g.parts.slice(0, more).map((p) => (
              <View key={p.id} style={styles.shown}>
                <Ico name={status === 'changed' ? 'check' : 'warning'} size={16} color={COLOR[status]} />
                <View style={{ flex: 1 }}><Text style={txt.sm}>{p.label}</Text><Text style={txt.xs}>{p.file}</Text></View>
              </View>
            ))}
            <ShowMore remaining={g.parts.length - more} step={SHOWN * 3} onMore={() => setMore(more + SHOWN * 3)} />
          </View>
        ) : null}
      </View>
      {fixing && fix === 'passage' ? (
        <Sheet visible title={t('ownContent.fix.passage')} onClose={() => setFixing(false)}>
          <View style={{ gap: space.lg }}>
            {toPlace(g).slice(0, more).map((x) => <HelpRow key={x.id} of="ownContent.passage"><PassageField own={own} id={x.id} label={x.label} /></HelpRow>)}
            <ShowMore remaining={toPlace(g).length - more} step={SHOWN} onMore={() => setMore(more + SHOWN)} />
          </View>
        </Sheet>
      ) : null}
      {fixing && fix === 'place' ? <PlaceSheet own={own} group={g} onClose={() => setFixing(false)} /> : null}
      {fixing && table ? <Sheet visible title={table.path} onClose={() => setFixing(false)}><TableRules own={own} file={table} /></Sheet> : null}
    </Card>
  );
}

/** Where a picture, recording or video goes: which file, which guide, which step. */
function PlaceSheet(props: { own: OwnContent; group: CountGroup; onClose: () => void }) {
  const { own, group } = props;
  const parts = toPlace(group);
  const [id, setId] = useState(parts[0]!.id);
  const [ref, setRef] = useState<string | null>(null);
  const [more, setMore] = useState(SHOWN);
  const guides = own.made!.built.guides;
  const guide = guides.find((g) => g.ref === ref);
  const words = own.made!.built.words;
  const put = (step: number) => {
    own.setRules(setPlace(own.rules, id, { guide: ref!, step }));
    const next = parts.find((p) => p.id !== id && !own.rules.places[p.id]);
    if (!next) { props.onClose(); return; }
    setId(next.id);
    setRef(null);
  };
  return (
    <Sheet visible title={parts.find((p) => p.id === id)?.label ?? ''} sub={guide ? t('ownContent.fix.whichStep') : t('ownContent.fix.whichGuide')} onClose={props.onClose}>
      <Group>
        {guide ? guide.steps.map((s, i) => (
          <HelpRow key={s.id} of="ownContent.placeStep"><Row label={`${formatNumber(i + 1)}. ${s.title}`} last={i === guide.steps.length - 1} help={t('ownContent.fix.placeHelp')} onPress={() => put(i + 1)} /></HelpRow>
        )) : guides.slice(0, more).map((g, i, all) => (
          <HelpRow key={g.key} of="ownContent.placeGuide"><Row label={g.title} sub={`${own.names.name(g.ref.slice(0, 3))} ${g.ref.slice(4)}`} last={i === all.length - 1} help={t('ownContent.fix.placeHelp')} onPress={() => setRef(g.ref)} /></HelpRow>
        ))}
      </Group>
      {guide ? <SmallBtn icon="left" label={t('common.back')} help={t('help.stock.goBack')} onPress={() => setRef(null)} /> : <ShowMore remaining={guides.length - more} step={SHOWN * 3} onMore={() => setMore(more + SHOWN * 3)} />}
      {!guide && words.length && group.kind !== 'recording' ? (
        <>
          <SectionLabel label={t('ownContent.fix.orWord')} />
          <ChipWrap>
            {words.slice(0, 60).map((w) => (
              <HelpRow key={w.part} of="ownContent.placeWord"><Chip label={w.term} on={false} help={t('ownContent.fix.placeHelp')} onPress={() => { own.setRules(setPlace(own.rules, id, { word: w.term })); props.onClose(); }} /></HelpRow>
            ))}
          </ChipWrap>
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  dot: { width: 14, height: 14, borderRadius: 7 },
  bar: { flexDirection: 'row', borderRadius: radius.md, overflow: 'hidden', gap: 2 },
  shown: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', paddingVertical: space.xs }
});
