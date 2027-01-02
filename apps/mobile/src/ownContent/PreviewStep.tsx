// The preview (docs/own-content.md): the organization's file beside what the
// app shows of it, the same number on the same part, and the rules that
// make the one from the other. A trial shows the app's side alone.
import { fileName, tableRuleFor, type BuiltGuide, type SourceFile, type TextPart } from '@langquest-next/own-content';
import { useMemo, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import type { Ctx } from '../shell/ctx';
import { guideFromDoc } from '../study/guideMatch';
import { StepPreview } from '../study/ui';
import { a11yState } from '../ui/a11yModel';
import { Card, Chip, ChipWrap, EmptyState, Ico, SectionLabel, ShowMore, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { useLayout } from '../ui/useLayout';
import { C, radius, space, TINT } from '../ui/theme';
import { GuideShown, PartNumber } from './GuideShown';
import { besideFiles, blockOfSection, fileParts, guideAt, pathOfUrl, stepParts, type FilePart, type PreviewPlace, type PreviewTab as Tab } from './ownContentModel';
import { AssistantPanel } from './AssistantPanel';
import { MoveFiles } from './MoveFiles';
import { BibleCompare } from './BiblePreview';
import { DocumentRules, TableRules } from './RulesPanel';
import type { Assistant } from './useAssistant';
import { useHereUrls, useShownGuide } from './useHereUrls';
import type { OwnContent } from './useOwnContent';
import { FILE_ICON } from './words';

/** What the assistant's panel needs of the page. A request's rules are LangQuest's: there is nobody more to ask. */
const talking = (own: OwnContent) => ({ work: own.work, rules: own.rules, setRules: own.setRules, ...(own.request ? {} : { onTeam: () => own.setStage('ask') }) });
const label = (own: OwnContent, ref: string) => `${own.names.name(ref.slice(0, 3))} ${ref.slice(4)}`;

export function PreviewStep(props: { ctx: Ctx; own: OwnContent; assistant: Assistant; at: PreviewPlace; onAt: (at: PreviewPlace) => void; onTry: () => void; onMove: () => void }) {
  const { own, at, onAt } = props;
  const made = own.made!;
  const counts: [Tab, number, string][] = [
    ['bible', made.built.bible.length, t('ownContent.tabs.bible')], ['guides', made.docs.guides.length, t('ownContent.tabs.guides')], ['notes', made.built.notes.length, t('ownContent.tabs.notes')],
    ['questions', made.built.questions.length, t('ownContent.tabs.questions')], ['words', made.built.words.length, t('ownContent.tabs.words')]
  ];
  const some = counts.filter(([, n]) => n > 0);
  const tab = some.some(([k]) => k === at.tab) ? at.tab : some[0]?.[0] ?? null;
  const guides = made.docs.guides;
  const i = guideAt(at, guides);
  const go = (guide: number) => onAt({ ...at, tab: 'guides', guide, ref: guides[guide]!.ref, step: 0 });
  // A request's files are LangQuest's copy, and a website's are its own: only an upload's go to the other one.
  const move = useMemo(() => (own.request || own.source ? [] : own.move(props.assistant.move)), [own, props.assistant.move]);
  return (
    <View style={{ flex: 1, padding: space.lg, gap: space.md }}>
      <MoveFiles files={move} to="recordings" onMove={props.onMove} />
      <View style={styles.bar}>
        <ChipWrap>
          {some.map(([k, n, name]) => <HelpRow key={k} of="ownContent.tab"><Chip label={name} count={n} on={tab === k} help={t('ownContent.tabs.help')} onPress={() => onAt({ ...at, tab: k })} /></HelpRow>)}
        </ChipWrap>
        {tab === 'guides' ? (
          <View style={styles.actions}>
            <SmallBtn icon="left" label={t('ownContent.preview.before')} disabled={i === 0} help={t('ownContent.preview.beforeHelp')} onPress={() => go(i - 1)} />
            <SmallBtn icon="right" label={t('ownContent.preview.next', { n: i + 1, count: guides.length })} disabled={i >= guides.length - 1} help={t('ownContent.preview.nextHelp')} onPress={() => go(i + 1)} />
            <SmallBtn icon="phone" label={t('ownContent.preview.try')} help={t('ownContent.preview.tryHelp')} onPress={props.onTry} />
          </View>
        ) : null}
      </View>
      {tab === null ? (
        <View style={styles.columns}>
          <View style={{ flex: 1 }}><EmptyState icon="file" title={t('ownContent.preview.none')} sub={t('ownContent.preview.noneBody')} /></View>
          {props.assistant.use ? <View style={styles.panel}><AssistantPanel {...talking(own)} assistant={props.assistant} /></View> : null}
        </View>
      )
        : tab === 'bible' ? <BibleCompare own={own} at={at} onAt={onAt} />
        : tab === 'guides' ? <GuideCompare key={guides[i]!.ref} ctx={props.ctx} own={own} assistant={props.assistant} index={i} step={at.step} onStep={(step) => onAt({ ...at, step })} onAsk={() => onAt({ ...at, guide: i, ref: guides[i]!.ref })} />
          : <RowsCompare key={tab} own={own} assistant={props.assistant} tab={tab} />}
    </View>
  );
}

/**
 * The panel beside the preview: the assistant, or how the file becomes content, by hand. A part of the file that was
 * clicked shows what it is by hand. With no assistant there is only the second.
 */
function SidePanel(props: { own: OwnContent; assistant: Assistant; open: { file: string; step?: number }; onAsk?: () => void; picked?: boolean; onChat?: () => void; children: ReactNode }) {
  const { assistant } = props;
  const chat = !!assistant.use && assistant.panel === 'chat' && !props.picked;
  return (
    <View style={[styles.panel, { gap: space.md }]}>
      {assistant.use ? (
        <ChipWrap>
          <HelpRow of="ownContent.side"><Chip label={t('ownContent.assistant.name')} on={chat} help={t('ownContent.assistant.chatHelp')} onPress={() => { props.onChat?.(); assistant.setPanel('chat'); }} /></HelpRow>
          <HelpRow of="ownContent.side"><Chip label={t('ownContent.assistant.byHand')} on={!chat} help={t('ownContent.assistant.byHandHelp')} onPress={() => assistant.setPanel('hand')} /></HelpRow>
        </ChipWrap>
      ) : null}
      {chat ? <AssistantPanel {...talking(props.own)} assistant={assistant} open={props.open} {...(props.onAsk ? { onAsk: props.onAsk } : {})} /> : <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.xl }}>{props.children}</ScrollView>}
    </View>
  );
}

function GuideCompare(props: { ctx: Ctx; own: OwnContent; assistant: Assistant; index: number; step: number; onStep: (i: number) => void; onAsk: () => void }) {
  const { own } = props;
  const wide = useLayout().contentWidth >= 1240;
  const made = own.made!;
  const doc = made.docs.guides[props.index]!;
  const guide = made.built.guides.find((g) => g.ref === doc.ref)!;
  const step = Math.min(props.step, guide.steps.length - 1);
  const shown = useShownGuide(useMemo(() => guideFromDoc('own-content', doc.doc), [doc]), own.media);
  // A document, or the table whose row this guide is.
  const file = own.files.find((f) => f.path === guide.file) ?? own.files.find((f) => f.parts.some((p) => p.id === guide.file))!;
  const source = useMemo((): SourceFile => (file.path === guide.file ? file : { ...file, parts: made.built.rowParts.get(guide.file) ?? [] }), [file, guide.file, made]);
  const [whole, setWhole] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const parts = useMemo(() => fileParts(source.parts, made.built, guide, step), [source, made, guide, step]);
  const listed = whole ? parts : stepParts(parts);
  const blocks = useMemo(() => blockOfSection(guide, step, doc.doc.steps[step]?.text ?? ''), [guide, step, doc]);
  const beside = useMemo(() => besideFiles(made.built, guide, step, new Set(source.parts.flatMap((p) => (p.kind === 'media' ? [p.file] : [])))), [made, guide, step, source]);
  const part = source.parts.find((p): p is TextPart => p.kind === 'text' && p.id === chosen) ?? null;
  const block = parts.find((p) => p.part.id === chosen)?.block;
  const at = useHereUrls(own.media, useMemo(() => [...listed.flatMap((p) => (p.part.kind === 'media' ? [p.part.file] : [])), ...beside], [listed, beside]));
  const pickBlock = (b: number) => setChosen(parts.find((p) => p.block === b && p.part.kind === 'text')?.part.id ?? null);
  if (!shown) return null;
  return (
    <View style={styles.columns}>
      {wide ? (
        <ScrollView style={styles.steps} contentContainerStyle={{ gap: space.xs }}>
          <SectionLabel label={t('ownContent.preview.steps')} />
          {guide.steps.map((s, i) => (
            <HelpRow key={s.id} of="ownContent.step"><Chip label={`${formatNumber(i + 1)}. ${s.title}`} on={i === step} help={t('ownContent.preview.stepHelp')} onPress={() => { setChosen(null); props.onStep(i); }} /></HelpRow>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.column}>
        <View style={styles.bar}>
          <Text style={[txt.xsStrong, { flex: 1 }]} numberOfLines={1}>{t('ownContent.preview.yours', { file: fileName(file.path) })}</Text>
          <SmallBtn label={whole ? t('ownContent.preview.thisStep') : t('ownContent.preview.whole')} help={t('ownContent.preview.wholeHelp')} onPress={() => setWhole(!whole)} />
        </View>
        <ScrollView style={styles.paper} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
          {beside.map((p) => (
            <View key={p} style={styles.beside}>
              <Ico name={FILE_ICON[own.files.find((f) => f.path === p)?.kind ?? 'other']} size={18} color={C.muted} />
              <Text style={[txt.sm, { flex: 1 }]} numberOfLines={1}>{fileName(p)}</Text>
            </View>
          ))}
          {listed.map((p) => <HelpRow key={p.part.id} of="ownContent.part"><FilePartView at={at} file={p} on={p.part.id === chosen} onPress={() => setChosen(p.part.id === chosen ? null : p.part.id)} /></HelpRow>)}
        </ScrollView>
      </View>
      <View style={styles.column}>
        <View style={styles.bar}><Text style={txt.xsStrong}>{t('ownContent.preview.app')}</Text></View>
        <GuideShown ctx={props.ctx} guide={shown} step={step} title={label(own, guide.ref)} onStep={(i) => { setChosen(null); props.onStep(i); }} blocks={blocks} chosen={block} onChoose={pickBlock} />
      </View>
      <SidePanel own={own} assistant={props.assistant} open={{ file: guide.file, step }} onAsk={props.onAsk} picked={!!part} onChat={() => setChosen(null)}>
        {file.path === guide.file ? <DocumentRules own={own} guide={guide} file={file} part={part} onDone={() => setChosen(null)} /> : <TableRules own={own} file={file} />}
      </SidePanel>
    </View>
  );
}

/** A part as the file has it: its heading, its list mark, its picture; a red edge when the app does not show it. */
function FilePartView(props: { file: FilePart; at: (path: string | undefined) => string | undefined; on: boolean; onPress: () => void }) {
  const { part, status, block } = props.file;
  const label = part.kind === 'text' ? part.text.slice(0, 120) : part.kind === 'media' ? fileName(part.file) : '';
  const spot = useHelpSpot(label, t('ownContent.panel.lookHelp'), part.kind === 'text' ? props.onPress : undefined);
  if (part.kind === 'row') return null;
  const body = part.kind === 'media'
    ? <MediaThumb uri={props.at(part.file)} name={part.label || fileName(part.file)} />
    : (
      <Text style={[part.level === undefined ? txt.body : part.level === 1 ? txt.h3 : { ...txt.body, fontWeight: '700' }, part.bold && { fontWeight: '700' }, status === 'left_out' && styles.gone]}>
        {part.list === 'number' ? `${part.n ?? 1}. ` : part.list === 'bullet' ? '• ' : ''}{part.text.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')}
      </Text>
    );
  return (
    <Pressable onPress={spot.onPress} disabled={part.kind !== 'text'} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')} accessibilityLabel={label}
      style={[styles.part, status === 'out' && styles.out, status === 'other_step' && { opacity: 0.45 }, props.on && styles.on]}>
      <View style={{ flex: 1 }}>{body}</View>
      {block !== undefined ? <PartNumber n={block + 1} on={props.on} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

function MediaThumb(props: { uri: string | undefined; name: string }) {
  return (
    <View style={{ gap: space.xs }}>
      {props.uri ? <Image source={{ uri: props.uri }} style={styles.picture} resizeMode="contain" accessibilityLabel={props.name} /> : null}
      <Text style={txt.smMuted}>{props.name}</Text>
    </View>
  );
}

const PAGE = 20;

/** Notes, questions or key words: each row of the table beside the card the app shows. */
function RowsCompare(props: { own: OwnContent; assistant: Assistant; tab: Exclude<Tab, 'guides' | 'bible'> }) {
  const { own, tab } = props;
  const made = own.made!;
  const [n, setN] = useState(PAGE);
  const rows = tab === 'words' ? made.built.words : tab === 'notes' ? made.built.notes : made.built.questions;
  const tables = [...new Set(rows.map((r) => r.file))].flatMap((p) => own.files.filter((f) => f.path === p));
  const [open, setOpen] = useState(tables[0]?.path ?? '');
  const file = tables.find((f) => f.path === open) ?? tables[0];
  const mine = rows.filter((r) => r.file === file?.path);
  const page = mine.slice(0, n);
  const at = useHereUrls(own.media, useMemo(() => page.flatMap((r) => ('media' in r ? r.media.map((m) => m.file) : [])), [page.length, file, made])); // eslint-disable-line react-hooks/exhaustive-deps -- the page's own rows, by how many are shown
  if (!file) return null;
  const rule = tableRuleFor(own.rules, file);
  const cells = new Map(file.parts.flatMap((p) => (p.kind === 'row' ? [[p.id, p.cells] as const] : [])));
  return (
    <View style={styles.columns}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xl }}>
        {tables.length > 1 ? (
          <ChipWrap>{tables.map((f) => <HelpRow key={f.path} of="ownContent.sheet"><Chip label={fileName(f.path)} on={f === file} help={t('ownContent.preview.sheetHelp')} onPress={() => { setOpen(f.path); setN(PAGE); }} /></HelpRow>)}</ChipWrap>
        ) : null}
        <View style={styles.pair}>
          <Text style={[txt.xsStrong, { flex: 1 }]}>{t('ownContent.preview.yours', { file: fileName(file.path) })}</Text>
          <Text style={[txt.xsStrong, { flex: 1 }]}>{t('ownContent.preview.app')}</Text>
        </View>
        {page.map((r) => (
          <HelpRow key={r.part} of="ownContent.row"><View style={styles.pair}>
            <View style={[styles.paper, { flex: 1, padding: space.md, gap: space.xs }]}>
              {(cells.get(r.part) ?? []).map((c, i) => (c.trim() ? (
                <Text key={file.columns![i]} style={txt.sm}><Text style={{ fontWeight: '700', color: C.muted }}>{file.columns![i]}: </Text>{c.replace(/<[^>]+>/g, ' ').slice(0, 600)}</Text>
              ) : null))}
            </View>
            <View style={{ flex: 1 }}>
              <Card>
                <View style={{ gap: space.sm }}>
                  {'term' in r ? (
                    <>
                      <Text style={txt.h3}>{r.term}</Text>
                      <Text style={txt.body}>{r.gloss}</Text>
                      {r.media.map((m) => <MediaThumb key={m.file} uri={at(pathOfUrl(m.file))} name={fileName(m.file)} />)}
                      {r.body ? <StepPreview text={r.body} /> : null}
                    </>
                  ) : (
                    <>
                      <Text style={txt.xsStrong}>{`${own.names.name(r.book)} ${r.ref}`}</Text>
                      {r.title ? <Text style={txt.h3}>{r.title}</Text> : null}
                      {r.quote ? <Text style={[txt.body, { fontStyle: 'italic' }]}>{r.quote}</Text> : null}
                      <StepPreview text={r.text} />
                      {r.answer ? <StepPreview text={r.answer} /> : null}
                    </>
                  )}
                </View>
              </Card>
            </View>
          </View></HelpRow>
        ))}
        <ShowMore remaining={mine.length - n} step={PAGE} onMore={() => setN(n + PAGE)} />
      </ScrollView>
      {rule || props.assistant.use ? <SidePanel own={own} assistant={props.assistant} open={{ file: file.path }}>{rule ? <TableRules key={file.path} own={own} file={file} /> : null}</SidePanel> : null}
    </View>
  );
}

/** One guide as a translator sees it, and the two answers to it. */
export function TryStep(props: { ctx: Ctx; own: OwnContent; at: PreviewPlace; onAt: (at: PreviewPlace) => void; onStop: () => void; onGood: () => void }) {
  const { own, at } = props;
  const made = own.made!;
  const doc = made.docs.guides[guideAt(at, made.docs.guides)]!;
  const guide: BuiltGuide = made.built.guides.find((g) => g.ref === doc.ref)!;
  const shown = useShownGuide(useMemo(() => guideFromDoc('own-content', doc.doc), [doc]), own.media);
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.trial}>
        <Ico name="eye" size={18} color={TINT.amberText} />
        <Text style={[txt.sm, { flex: 1, color: TINT.amberText, fontWeight: '700' }]}>{t('ownContent.try.line')}</Text>
        <SmallBtn label={t('ownContent.try.stop')} help={t('ownContent.try.stopHelp')} onPress={props.onStop} />
      </View>
      <View style={[styles.columns, { padding: space.lg, justifyContent: 'center' }]}>
        {shown ? <View style={{ width: 420 }}><GuideShown ctx={props.ctx} guide={shown} step={Math.min(at.step, guide.steps.length - 1)} title={label(own, guide.ref)} onStep={(step) => props.onAt({ ...at, step })} /></View> : null}
        <View style={{ gap: space.md, justifyContent: 'center' }}>
          <SmallBtn icon="check" tone="primary" label={t('ownContent.try.good')} help={t('ownContent.try.goodHelp')} onPress={props.onGood} />
          <SmallBtn icon="chat" label={t('ownContent.try.wrong')} help={t('ownContent.try.wrongHelp')} onPress={props.onStop} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap', alignContent: 'center', minHeight: 48 },
  actions: { flexDirection: 'row', gap: space.sm },
  columns: { flex: 1, flexDirection: 'row', gap: space.lg, minHeight: 0 },
  steps: { flexGrow: 0, flexShrink: 0, width: 200 },
  column: { flex: 1, minWidth: 0, gap: space.sm },
  panel: { flexGrow: 0, flexShrink: 0, width: 320 },
  paper: { flex: 1, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, borderRadius: radius.md },
  part: { flexDirection: 'row', gap: space.sm, borderRadius: radius.sm, padding: 6, borderLeftWidth: 3, borderColor: 'transparent' },
  out: { borderColor: C.red, backgroundColor: TINT.red },
  on: { backgroundColor: TINT.note, borderColor: C.amber },
  gone: { textDecorationLine: 'line-through', color: C.muted },
  beside: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: radius.sm, backgroundColor: C.bg },
  picture: { width: '100%', height: 180, borderRadius: radius.sm, backgroundColor: C.bg },
  pair: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  trial: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: TINT.amber }
});
