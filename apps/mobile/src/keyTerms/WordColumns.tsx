// Key Words in two columns (Caleb, 2026-12-01, the 11-30 mockups
// list-phone.png and list-web.png; docs/decisions/2026-12-01-key-words-in-two-columns.md):
// a language picker on each side with Swap between, Search, All and No link,
// then one row for each word of the left language with the words of the
// right language linked to it as pills. Every row ends with + (also where it
// has links already, as on the Key Words List page): + opens a picker of the
// right language's words, the suggestions first, where a tap links a word or
// takes the link off, and a typed word that is not there yet is added. A pill
// opens its word. The screen is shared_key_words, opened from Reference
// material (the organization's shared languages) and from a language's
// helps page (its own words as a column too). It loads when first opened
// (lazyShared.tsx), so the web app's first visit does not carry it.
import { randomUUID } from 'expo-crypto';
import {
  commands, keyTermFieldShown, keyTermFieldsFor, keyTermsFor, languageInfo, newCommandId, sharedKeyTerm, sharedKeyTerms,
  type EventSpec, type SharedKeyTerm
} from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { APP_CONTENT_LANGUAGES, readerLanguage } from '../reference/languages';
import { indexesFor } from '../sync/indexes';
import { Card, Chip, ChipWrap, EmptyState, Field, Header, Ico, IconBtn, PrimaryBtn, Row, Group, Screen, SearchField, SectionLabel, Sheet, ShowMore, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, type as T } from '../ui/theme';
import { useOpenDetail } from '../ui/useLayout';
import { defineTermInput } from './model';
import {
  alreadyThere, columnChoices, columnRows, columnWords, defaultColumns, linkIndex, pickColumn, pickOptions, sharedWord, TEAM,
  type ColumnFilter, type ColumnKey, type ColumnRow, type ColumnWord, type PickOption
} from './columnsModel';
import { SaidPill } from './SharedWordPlay';
import { wordName } from './sharedName';
import { SharedWordSheet } from './SharedWordSheet';
import { VoiceNote } from '../audio/voiceNote';
import { inLanguage, inOrg, linkOwn, mayEditShared } from './sharedWrites';
import { SharedLanguageSearch } from './SharedLanguageSearch';
import { languageNameToWrite, sharedLanguageLabel } from './sharedLanguageNames';
import { KeyMarkCount } from './KeyMarks';
import { keyMarksByTerm } from './keyMarksModel';
import { useKeyMarks } from './useKeyMarks';

const STEP = 60;
const compare = (a: string, b: string) => a.localeCompare(b);

export function WordColumnsPage(props: { ctx: Ctx }) {
  const { ctx } = props;
  const org = ctx.org.state;
  const languageId = ctx.params['languageId'] ?? null;
  // A language opened from its helps page: its own words are a column too.
  const state = languageId ? ctx.language.state : null;
  const teamName = state && languageId ? ctx.languages.find((l) => l.languageId === languageId)?.name ?? '' : '';
  const words = useMemo(() => sharedKeyTerms(org?.sharedKeyTerms), [org]);
  const terms = useMemo(() => (state ? keyTermsFor(state) : []), [state]);
  const [picked, setPicked] = useState<[ColumnKey, ColumnKey] | null>(null);
  // A language picked from the language list or typed in stays in the choice while the list is open.
  const choices = useMemo(() => columnChoices(words, [
    'eng', readerLanguage(), ...ctx.languages.map((l) => languageInfo(org, l.languageId)?.sourceCode), ...(picked ?? [])
  ], ['eng'], !!state), [words, ctx.languages, org, state, picked]);
  const columns = picked ?? defaultColumns(words, state?.sharedLinks, choices, !!state);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<ColumnFilter>('all');
  const [n, setN] = useState(STEP);
  const [choosing, setChoosing] = useState<0 | 1 | null>(null);
  // More languages in the choice: the app's own languages too, for a column with no words yet.
  const [more, setMore] = useState(false);
  const sheetChoices = useMemo(() => (more ? columnChoices(words, [...choices.filter((c) => c !== TEAM), ...APP_CONTENT_LANGUAGES], ['eng'], !!state) : choices), [more, words, choices, state]);
  const [adding, setAdding] = useState(false);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const beside = useOpenDetail();
  // How many passages have a key mark for each of the team's words (docs/decisions/2026-12-02-key-word-change-flags.md).
  const keyMarks = useKeyMarks(ctx);
  const marksOf = useMemo(() => keyMarksByTerm(keyMarks), [keyMarks]);
  const marked = (w: ColumnWord) => (w.team && state ? marksOf.get(w.termId) ?? 0 : 0);

  const name = (key: ColumnKey) => (key === TEAM ? teamName : key ? sharedLanguageLabel(org, key) : '');
  const left = useMemo(() => columnWords(columns[0], words, terms, compare), [columns, words, terms]);
  const right = useMemo(() => columnWords(columns[1], words, terms, compare), [columns, words, terms]);
  const index = useMemo(() => linkIndex(org?.sharedKeyTerms, state?.sharedLinks), [org, state]);
  const { rows, all, noLink } = columnRows(left, right, index, q, filter);
  const byId = useMemo(() => new Map([...columnWords(TEAM, words, terms, compare), ...words.filter((w) => !w.archived).map(sharedWord)].map((w) => [w.termId, w])), [words, terms]);
  // Status marks show where the language shows Status (docs/decisions/2026-11-30-key-word-fields.md).
  const showStatus = keyTermFieldShown(keyTermFieldsFor(org?.keyTermFields, state?.keyTermFields), 'status');

  const canShared = mayEditShared(ctx);
  const canTeam = !!state && (ctx.session.canChange('fill_reference') || ctx.session.canChange('manage_reference'));
  // A link between two shared words is the organization's; one with a team word is the language's.
  const canLink = columns[0] !== columns[1] && (columns.includes(TEAM) ? canTeam : canShared);
  // New adds a shared word in the left column's language, else the right's.
  const newIn = columns[0] !== TEAM ? columns[0] : columns[1];
  const pickRow = pickFor ? rows.find((r) => r.left.termId === pickFor) ?? columnRows(left, right, index, '', 'all').rows.find((r) => r.left.termId === pickFor) ?? null : null;

  const open = (w: ColumnWord) => (w.team
    ? ctx.go('key_term_detail', { termId: w.termId, ...(languageId ? { languageId } : {}) })
    : ctx.go('shared_key_word', { termId: w.termId, ...(languageId ? { languageId } : {}) }));
  const current = (w: ColumnWord) => !!beside && beside.params['termId'] === w.termId && beside.screen === (w.team ? 'key_term_detail' : 'shared_key_word');

  return (
    <Screen header={<Header title={t('config.keyTerms.title')} sub={state ? teamName : t('wordColumns.orgList')} onBack={ctx.back}
      action={canShared && newIn !== TEAM ? <SmallBtn label={t('wordColumns.new')} icon="plus" help={t('wordColumns.newHelp', { language: name(newIn) })} onPress={() => setAdding(true)} /> : undefined} />}>
      <View style={styles.pickers}>
        <ColumnSelect label={name(columns[0])} side={0} onPress={() => setChoosing(0)} />
        <IconBtn name="swap" label={t('wordColumns.swap')} help={t('wordColumns.swapHelp')} bg="transparent" color={C.primary}
          onPress={() => { setPicked([columns[1], columns[0]]); setN(STEP); }} />
        <ColumnSelect label={name(columns[1])} side={1} onPress={() => setChoosing(1)} />
      </View>
      <SearchField value={q} onChangeText={(v) => { setQ(v); setN(STEP); }} placeholder={t('wordColumns.search')} />
      <ChipWrap>
        <Chip label={t('wordColumns.all')} count={all} on={filter === 'all'} help={t('wordColumns.allHelp')} onPress={() => { setFilter('all'); setN(STEP); }} />
        <Chip label={t('wordColumns.noLink')} count={noLink} on={filter === 'noLink'} help={t('wordColumns.noLinkHelp', { language: name(columns[1]) })}
          onPress={() => { setFilter('noLink'); setN(STEP); }} />
      </ChipWrap>
      {left.length === 0 ? (
        <EmptyState icon="key" title={t('wordColumns.empty', { language: name(columns[0]) })} />
      ) : (
        <View style={styles.table}>
          <View style={[styles.row, styles.head]}>
            <View style={styles.cell}><Text style={txt.label} numberOfLines={1}>{name(columns[0])}</Text></View>
            <View style={[styles.cell, styles.rightCell]}><Text style={txt.label} numberOfLines={1}>{name(columns[1])}</Text></View>
          </View>
          {rows.length === 0 ? (
            <View style={styles.cell}><Text style={txt.smMuted}>{q.trim() ? t('common.nothingMatches', { query: q.trim() }) : t('wordColumns.allLinked')}</Text></View>
          ) : rows.slice(0, n).map((row) => (
            // help-each: each row is another word and its links
            <HelpRow key={row.left.termId} of="wordColumns.row">
              <View testID={`kw-row-${row.left.termId}`} style={styles.row}>
                <View style={styles.cell}>
                  <ColumnPill ctx={ctx} word={row.left} on={current(row.left)} status={showStatus} marks={marked(row.left)} onPress={() => open(row.left)} />
                </View>
                <View style={[styles.cell, styles.rightCell]}>
                  {row.right.map((w) => (
                    <HelpRow key={w.termId} of="wordColumns.linked">
                      <ColumnPill ctx={ctx} word={w} on={current(w)} status={showStatus} marks={marked(w)} onPress={() => open(w)} />
                    </HelpRow>
                  ))}
                  {canLink ? <PlusPill word={nameOf(row.left)} language={name(columns[1])} testID={`kw-plus-${row.left.termId}`} onPress={() => setPickFor(row.left.termId)} /> : null}
                </View>
              </View>
            </HelpRow>
          ))}
        </View>
      )}
      <ShowMore remaining={rows.length - n} step={STEP} onMore={() => setN(n + STEP)} />

      {choosing !== null ? (
        <Sheet visible title={choosing === 0 ? t('wordColumns.leftTitle') : t('wordColumns.rightTitle')} onClose={() => setChoosing(null)}>
          {/* Type to find a language here, any other in the language list, or one of the person's own (Caleb, 2026-12-03). */}
          <SharedLanguageSearch choices={sheetChoices} selected={columns[choosing]} name={name} testID="kw-lang"
            onPick={(key) => { setPicked(pickColumn(columns, choosing, key)); setChoosing(null); setN(STEP); }} />
          {more ? null : <ChipWrap><Chip label={t('sharedWords.edit.more')} icon="plus" on={false} help={t('sharedWords.edit.moreHelp')} onPress={() => setMore(true)} /></ChipWrap>}
        </Sheet>
      ) : null}
      {adding ? <SharedWordSheet ctx={ctx} word={null} words={words} language={newIn} onClose={() => setAdding(false)} /> : null}
      {pickRow ? (
        <PickSheet ctx={ctx} row={pickRow} rightKey={columns[1]} rightName={name(columns[1])} leftName={name(columns[0])} right={right} all={byId} index={index}
          shared={words} canAdd={columns[1] === TEAM ? canTeam : canShared} onClose={() => setPickFor(null)} />
      ) : null}
    </Screen>
  );
}

/** One column's language: a box that opens the choice of languages. */
function ColumnSelect(props: { label: string; side: 0 | 1; onPress: () => void }) {
  const help = props.side === 0 ? t('wordColumns.leftHelp') : t('wordColumns.rightHelp');
  const spot = useHelpSpot(props.label, help, props.onPress);
  return (
    <Pressable testID={`kw-column-${props.side}`} onPress={spot.onPress} accessibilityRole="button"
      accessibilityLabel={`${props.side === 0 ? t('wordColumns.leftTitle') : t('wordColumns.rightTitle')}: ${props.label}`}
      style={({ pressed }) => [styles.select, pressed && styles.pressed]}>
      <Text style={styles.selectText} numberOfLines={2}>{props.label}</Text>
      <Ico name="down" size={20} color={C.muted} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A word as a pill: a green star for its Preferred status, a red mark for Do not use. */
/** What a word is called where only text fits: a shared word that is only said is named by its recording. */
const nameOf = (w: ColumnWord) => wordName(w.label, w.recording);

/** A word's pill: a word that is only said plays from it, and opens its page when pressed and held (Caleb, 2026-12-03). */
function ColumnPill(props: { ctx: Ctx; word: ColumnWord; on: boolean; status: boolean; onPress: () => void; marks?: number }) {
  const { word } = props;
  return !word.label && word.recording
    ? <SaidPill ctx={props.ctx} termId={word.termId} word={nameOf(word)} recording={word.recording} on={props.on} onOpen={props.onPress} style={styles.pill} onStyle={styles.pillOn} color={C.dark} />
    : <WordPill word={word} on={props.on} status={props.status} marks={props.marks ?? 0} onPress={props.onPress} />;
}

function WordPill(props: { word: ColumnWord; on: boolean; status: boolean; onPress: () => void; /** Passages with a key mark for the word. */ marks?: number }) {
  const { word } = props;
  const marks = props.marks ?? 0;
  const spot = useHelpSpot(nameOf(word), marks ? `${t('wordColumns.openHelp')} ${t('keyTerms.marks.countHelp')}` : t('wordColumns.openHelp'), props.onPress);
  const mark = props.status && word.status === 'preferred' ? 'star' : props.status && word.status === 'doNotUse' ? 'block' : null;
  const markLabel = mark === 'star' ? t('keyWordFields.status.preferred') : mark ? t('keyWordFields.status.doNotUse') : '';
  return (
    <Pressable testID={`kw-word-${word.termId}`} onPress={spot.onPress} accessibilityRole="button"
      accessibilityLabel={[nameOf(word), markLabel, marks ? t('keyTerms.marks.count', { n: marks }) : ''].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.pill, props.on && styles.pillOn, pressed && styles.pressed]}>
      {mark ? <Ico name={mark} size={16} color={props.on ? C.white : mark === 'star' ? C.green : C.red} fill={mark === 'star' ? (props.on ? C.white : C.green) : 'none'} /> : null}
      <Text style={[styles.pillText, props.on && { color: C.white }]}>{word.label}</Text>
      {marks ? <KeyMarkCount count={marks} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** + at the end of every row. */
function PlusPill(props: { word: string; language: string; testID: string; onPress: () => void }) {
  const label = t('wordColumns.plus', { language: props.language, word: props.word });
  const spot = useHelpSpot(label, t('wordColumns.plusHelp', { language: props.language }), props.onPress);
  return (
    <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.plus, pressed && styles.pressed]}>
      <Ico name="plus" size={20} color={C.primary} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * The picker + opens: the suggestions, then the right language's words, the
 * linked ones ticked; a tap links a word or takes the link off at once. A
 * typed word that is not there is added with Add, and linked. Say a new word
 * adds one said aloud, typed too or not (LAN-373), and links it.
 */
function PickSheet(props: { ctx: Ctx; row: ColumnRow; rightKey: ColumnKey; leftName: string; rightName: string; right: readonly ColumnWord[];
  all: ReadonlyMap<string, ColumnWord>; index: ReturnType<typeof linkIndex>; shared: readonly SharedKeyTerm[]; canAdd: boolean; onClose: () => void }) {
  const { ctx, row } = props;
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [saying, setSaying] = useState(false);
  const { suggested, rest } = pickOptions(row, props.right, props.all, props.index, q);
  const typed = q.trim();
  const canAddTyped = props.canAdd && !alreadyThere(props.right, typed);

  async function toggle(o: PickOption) {
    if (busy) return;
    setBusy(true);
    await setLink(ctx, row.left, o.word, !o.linked);
    setBusy(false);
  }
  async function add() {
    if (busy || !canAddTyped) return;
    setBusy(true);
    const done = await addAndLink(ctx, row.left, props.rightKey, typed);
    setBusy(false);
    if (done) setQ('');
  }
  const option = (o: PickOption) => (
    <Row key={o.word.termId} testID={`kw-pick-${o.word.termId}`} label={nameOf(o.word)} role="checkbox" checked={o.linked}
      leading={<View style={[styles.box, o.linked && styles.boxOn]}>{o.linked ? <Ico name="check" size={18} color={C.white} strokeWidth={3} /> : null}</View>} right={<View />}
      {...(o.via.length ? { sub: t('sharedWords.word.through', { words: o.via.map(nameOf).join(', ') }) } : o.word.gloss ? { sub: o.word.gloss } : {})}
      highlight={typed || undefined} disabled={busy}
      help={o.linked ? t('wordColumns.unlinkHelp', { word: nameOf(row.left) }) : t('wordColumns.linkHelp', { word: nameOf(row.left) })}
      onPress={() => void toggle(o)} />
  );
  return (
    <Sheet visible title={nameOf(row.left)} sub={t('wordColumns.pickSub', { left: props.leftName, right: props.rightName })} onClose={props.onClose}>
      <SearchField value={q} onChangeText={setQ} placeholder={props.canAdd ? t('wordColumns.findOrAdd') : t('wordColumns.find')} testID="kw-find" />
      {props.canAdd ? (
        <Group>
          <Row testID="kw-say" icon="mic" label={t('sharedWords.say.newWord')} last disabled={busy}
            help={t('sharedWords.say.newWordHelp', { language: props.rightName, word: nameOf(row.left) })} onPress={() => setSaying(true)} />
        </Group>
      ) : null}
      {suggested.length ? (
        <>
          <SectionLabel label={t('sharedWords.word.suggested')} />
          {/* help-each: each row is another suggested word */}
          <Group>{suggested.map(option)}</Group>
        </>
      ) : null}
      {rest.length ? (
        <>
          <SectionLabel label={props.rightName} />
          {/* help-each: each row is another word to link */}
          <Group>{rest.map(option)}</Group>
        </>
      ) : null}
      {canAddTyped && typed ? (
        <Group>
          <Row testID="kw-add" icon="plus" label={t('wordColumns.add', { word: typed })} last disabled={busy}
            help={t('wordColumns.addHelp', { language: props.rightName, word: nameOf(row.left) })} onPress={() => void add()} />
        </Group>
      ) : null}
      {!suggested.length && !rest.length && !(canAddTyped && typed) ? (
        <Card><Text style={txt.smMuted}>{typed ? t('common.nothingMatches', { query: typed }) : t('wordColumns.noWords', { language: props.rightName })}</Text></Card>
      ) : null}
      {saying && props.rightKey !== TEAM ? (
        <SharedWordSheet ctx={ctx} word={null} words={props.shared} language={props.rightKey} languageFixed term={typed} onClose={() => setSaying(false)}
          onAdded={async (w) => { await setLink(ctx, row.left, sharedWord(w), true); setQ(''); }} />
      ) : null}
      {saying && props.rightKey === TEAM ? (
        <TeamWordSheet ctx={ctx} left={row.left} language={props.rightName} term={typed} onClose={() => setSaying(false)} onAdded={() => setQ('')} />
      ) : null}
    </Sheet>
  );
}

// ─── The writes ───────────────────────────────────────────────────────────

/** Link two words, or take the link off: two shared words in the organization's log, else in the language's. */
function setLink(ctx: Ctx, a: ColumnWord, b: ColumnWord, linked: boolean): Promise<boolean> {
  if (a.team || b.team) {
    const [own, other] = a.team ? [a, b] : [b, a];
    return linkOwn(ctx, own.termId, sharedKeyTerm(ctx.org.state?.sharedKeyTerms, other.termId), linked);
  }
  return inOrg(ctx, 'link shared key words', () => ctx.org.append('v1.OrgKeyTermLinked', { termId: a.termId, otherTermId: b.termId, linked }), // i18n-ignore: log label
    linked ? t('sharedWords.toast.linked', { a: nameOf(a), b: nameOf(b) }) : t('sharedWords.toast.unlinked'));
}

/**
 * Add a typed word to the right column and link it to the row's word. A
 * shared word goes in the organization's log first. A team word is a key
 * term named by the row's word, with the typed word as the team's word, and
 * its link in the same write.
 */
async function addAndLink(ctx: Ctx, left: ColumnWord, rightKey: ColumnKey, typed: string, said?: string): Promise<boolean> {
  if (rightKey === TEAM) {
    const state = ctx.language.state;
    return inLanguage(ctx, 'add key word and link', () => { // i18n-ignore: log label
      const termId = `kt-${randomUUID()}`;
      const input = defineTermInput(state!, { term: left.label || left.gloss || nameOf(left), gloss: left.gloss, rendering: typed, context: '' }, undefined,
        { commandId: newCommandId(ctx.session.actorId, randomUUID()), termId });
      // Said and not typed: its first note says so, as Add a key word's does (helps/reference.tsx).
      const define = commands(state!, indexesFor(state!)).defineKeyTerm({ ...input, ...(said ? { blobHash: said } : {}),
        ...(said && !typed ? { note: 'Said in a voice note.' } : {}) }); // i18n-ignore: the term's first note is stored in the event log
      // The term is not in the state yet, so its link is written here, as linkSharedKeyTerm would write it.
      const link: EventSpec = { id: `${newCommandId(ctx.session.actorId, randomUUID())}:0`, type: 'v1.KeyTermSharedLinked', payload: { termId, sharedTermId: left.termId, linked: true } };
      return [...define, link];
    }, t('sharedWords.toast.linked', { a: typed || nameOf(left), b: nameOf(left) }));
  }
  const word: SharedKeyTerm = { termId: `sk-${randomUUID()}`, language: rightKey, term: typed, gloss: '', archived: false };
  // A language picked from the language list or typed in is named first, so every phone reads its name (docs/decisions/2026-12-03-shared-words-in-any-language.md).
  const name = languageNameToWrite(ctx.org.state, rightKey);
  const added = await inOrg(ctx, 'add shared key word', async () => { // i18n-ignore: log label
    if (name) await ctx.org.append('v1.OrgKeyTermLanguageNamed', { language: rightKey, name });
    await ctx.org.append('v1.OrgKeyTermDefined', { termId: word.termId, language: word.language, term: word.term, gloss: '' });
  },
    t('sharedWords.toast.added', { word: typed }));
  if (!added) return false;
  return setLink(ctx, left, { termId: word.termId, label: typed, gloss: '', team: false, status: '' }, true);
}

/** + on a row, with the open language on the right: its word for the row's word, said or typed, added and linked. */
function TeamWordSheet(props: { ctx: Ctx; left: ColumnWord; language: string; term: string; onClose: () => void; onAdded: () => void }) {
  const { ctx } = props;
  const [typed, setTyped] = useState(props.term);
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !!hash || !!typed.trim();
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    const done = await addAndLink(ctx, props.left, TEAM, typed.trim(), hash ?? undefined);
    setBusy(false);
    if (!done) return;
    props.onAdded();
    props.onClose();
  }
  return (
    <Sheet visible title={nameOf(props.left)} sub={props.language} onClose={props.onClose}
      footer={<PrimaryBtn label={t('common.save')} help={t('wordColumns.addHelp', { language: props.language, word: nameOf(props.left) })} onPress={() => void save()} disabled={!ready} busy={busy} />}>
      <VoiceNote ctx={ctx} label={t('reference.keyWords.sayItIn', { language: props.language })} hash={hash} onChange={(h) => setHash(h)} />
      <Field testID="kw-team-typed" value={typed} onChangeText={setTyped} placeholder={t('common.orTypeIt')} help={t('reference.keyWords.typeHelp', { language: props.language })} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pickers: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  select: {
    flex: 1, minHeight: target.min, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.card
  },
  selectText: { flex: 1, fontSize: T.base, fontWeight: '700', color: C.dark },
  table: { borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' },
  head: { backgroundColor: C.bg },
  row: { flexDirection: 'row', borderTopWidth: 1, borderColor: C.border },
  cell: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, padding: space.md },
  rightCell: { borderStartWidth: 1, borderColor: C.border },
  // A long word, or a word with its key mark count, wraps inside the pill rather than past the column's edge.
  pill: {
    minHeight: target.min, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md,
    borderRadius: radius.full, borderWidth: 1, borderColor: C.border, backgroundColor: C.card
  },
  pillOn: { backgroundColor: C.primary, borderColor: C.primary },
  pillText: { flexShrink: 1, fontSize: T.base, fontWeight: '600', color: C.dark },
  plus: {
    width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.full, borderWidth: 1, borderStyle: 'dashed', borderColor: C.faint, backgroundColor: C.card
  },
  box: { width: 28, height: 28, borderRadius: radius.sm, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  boxOn: { backgroundColor: C.primary, borderColor: C.primary },
  pressed: { opacity: 0.7 }
});
