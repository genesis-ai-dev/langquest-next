// Key Words in columns (Caleb, 2026-12-01, the 11-30 mockups
// list-phone.png and list-web.png; docs/decisions/2026-12-01-key-words-in-two-columns.md;
// a third column and more, 2026-12-04, docs/decisions/2026-12-07-key-words-in-rows.md):
// a language in each column, its picker in the column's head, and + after
// the last column for one more; Search, All and No link; then one table row
// for each row of words that mean the same thing, its words as pills in
// their languages' columns. On a narrow screen the table slides to the side
// freely, with no snap, so a column may show in part. Every cell ends with +
// (also where it has words already, as on the Key Words List page): + opens
// a picker of that column's words, each with the other rows it is in, where
// a tap puts a word in the row or takes it out, and a typed word that is not
// there yet is added. A word in more than one row shows how many. A pill
// opens its word. The screen is shared_key_words, opened from Reference
// material (the organization's shared languages) and from a language's
// helps page (its own words as a column too). It loads when first opened
// (lazyShared.tsx), so the web app's first visit does not carry it.
import { randomUUID } from 'expo-crypto';
import {
  commands, defineSharedKeyTerm, keyTermFieldShown, nameSharedLanguage, keyTermFieldsFor, keyTermsFor, languageInfo, newCommandId, sharedKeyTerms,
  type EventSpec, type SharedKeyTerm
} from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatNumber, wholeSentences } from '../i18n/format';
import { APP_CONTENT_LANGUAGES, readerLanguage } from '../reference/languages';
import { indexesFor } from '../sync/indexes';
import { Card, Chip, ChipWrap, EmptyState, Field, GhostBtn, Header, Ico, PrimaryBtn, Row, Group, Screen, SearchField, Sheet, ShowMore, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, type as T } from '../ui/theme';
import { useOpenDetail } from '../ui/useLayout';
import { defineTermInput } from './model';
import {
  alreadyThere, columnChoices, columnRows, columnWords, defaultColumns, pickColumn, pickOptions, removeColumn, rowIndex, rowKey, rowName, sharedWord, TEAM,
  type ColumnFilter, type ColumnKey, type ColumnRow, type ColumnWord, type PickOption, type RowIndex
} from './columnsModel';
import { SaidPill } from './SharedWordPlay';
import { wordName } from './sharedName';
import { SharedWordSheet } from './SharedWordSheet';
import { VoiceNote } from '../recording/voiceNote';
import { inLanguage, inOrg } from './keyMarkWrites';
import { mayEditShared, newRowId, setInRow } from './sharedWrites';
import { appendOrgSpecs } from '../org/orgCommands';
import { SharedLanguageSearch } from './SharedLanguageSearch';
import { languageNameToWrite, sharedLanguageLabel } from './sharedLanguageNames';
import { KeyMarkCount } from './KeyMarks';
import { keyMarksByTerm } from './keyMarksModel';
import { useKeyMarks } from './useKeyMarks';
import { RowTable } from './RowTable';

const STEP = 60;
/** The narrowest a column gets; on a wide screen the columns share its width. */
const COLUMN = 140;
/** The column that holds + for one more column. */
const ADD = target.min + space.md * 2;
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
  const index = useMemo(() => rowIndex(org?.sharedKeyTerms, state?.sharedLinks), [org, state]);
  const [picked, setPicked] = useState<ColumnKey[] | null>(null);
  // A language picked from the language list or typed in stays in the choice while the list is open.
  const choices = useMemo(() => columnChoices(words, [
    'eng', readerLanguage(), ...ctx.languages.map((l) => languageInfo(org, l.languageId)?.sourceCode), ...(picked ?? [])
  ], ['eng'], !!state), [words, ctx.languages, org, state, picked]);
  const columns = useMemo(() => picked ?? defaultColumns(words, index.rows, state ? terms.map((x) => x.termId) : null, choices), [picked, words, index, state, terms, choices]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<ColumnFilter>('all');
  const [n, setN] = useState(STEP);
  // The column whose language is being chosen; columns.length for a new one.
  const [choosing, setChoosing] = useState<number | null>(null);
  // More languages in the choice: the app's own languages too, for a column with no words yet.
  const [more, setMore] = useState(false);
  const sheetChoices = useMemo(() => (more ? columnChoices(words, [...choices.filter((c) => c !== TEAM), ...APP_CONTENT_LANGUAGES], ['eng'], !!state) : choices), [more, words, choices, state]);
  const [adding, setAdding] = useState(false);
  const [pickFor, setPickFor] = useState<{ row: string; at: number } | null>(null);
  const [width, setWidth] = useState(0);
  const beside = useOpenDetail();
  // How many passages have a key mark for each of the team's words (docs/decisions/2026-12-02-key-word-change-flags.md).
  const keyMarks = useKeyMarks(ctx);
  const marksOf = useMemo(() => keyMarksByTerm(keyMarks), [keyMarks]);
  const marked = (w: ColumnWord) => (w.team && state ? marksOf.get(w.termId) ?? 0 : 0);

  const name = (key: ColumnKey) => (key === TEAM ? teamName : key ? sharedLanguageLabel(org, key) : '');
  const lists = useMemo(() => columns.map((c) => columnWords(c, words, terms, compare)), [columns, words, terms]);
  const { rows, all, noLink } = columnRows(lists, index, q, filter);
  const shown = useMemo(() => new Map(lists.flat().map((w) => [w.termId, w])), [lists]);
  const inRows = (w: ColumnWord) => index.of(w.termId).length;
  // Status marks show where the language shows Status (docs/decisions/2026-11-30-key-word-fields.md).
  const showStatus = keyTermFieldShown(keyTermFieldsFor(org?.keyTermFields, state?.keyTermFields), 'status');

  const canShared = mayEditShared(ctx);
  const canTeam = !!state && (ctx.session.canChange('fill_reference') || ctx.session.canChange('manage_reference'));
  // A team word's place in a row is the language's; a shared word's is the organization's, or, with a language open, the language's as it sees it.
  const canPut = (key: ColumnKey) => (key === TEAM ? canTeam : canShared || canTeam);
  // New adds a shared word in the first column's language that is not the team's.
  const newIn = columns.find((c) => c !== TEAM) ?? '';
  const canMore = choices.some((c) => !columns.includes(c)) || !more;
  const pickRow = pickFor ? rows.find((r) => rowKey(r) === pickFor.row) ?? columnRows(lists, index, '', 'all').rows.find((r) => rowKey(r) === pickFor.row) ?? null : null;
  // Columns share a wide screen; on a narrow one each keeps its width and the table slides.
  const columnWidth = Math.max(COLUMN, width ? (width - ADD) / columns.length : COLUMN);

  const open = (w: ColumnWord) => (w.team
    ? ctx.go('key_term_detail', { termId: w.termId, ...(languageId ? { languageId } : {}) })
    : ctx.go('shared_key_word', { termId: w.termId, ...(languageId ? { languageId } : {}) }));
  const current = (w: ColumnWord) => !!beside && beside.params['termId'] === w.termId && beside.screen === (w.team ? 'key_term_detail' : 'shared_key_word');
  const pill = (w: ColumnWord) => (
    <HelpRow key={w.termId} of="wordColumns.linked">
      <ColumnPill ctx={ctx} word={w} on={current(w)} status={showStatus} marks={marked(w)} rows={inRows(w)} onPress={() => open(w)} />
    </HelpRow>
  );

  return (
    <Screen header={<Header title={t('config.keyTerms.title')} sub={state ? teamName : t('wordColumns.orgList')} onBack={ctx.back}
      action={canShared && newIn ? <SmallBtn label={t('wordColumns.new')} icon="plus" help={t('wordColumns.newHelp', { language: name(newIn) })} onPress={() => setAdding(true)} /> : undefined} />}>
      <SearchField value={q} onChangeText={(v) => { setQ(v); setN(STEP); }} placeholder={t('wordColumns.search')} />
      <ChipWrap>
        <Chip label={t('wordColumns.all')} count={all} on={filter === 'all'} help={t('wordColumns.allHelp')} onPress={() => { setFilter('all'); setN(STEP); }} />
        <Chip label={t('wordColumns.noLink')} count={noLink} on={filter === 'noLink'} help={t('wordColumns.noLinkHelp')}
          onPress={() => { setFilter('noLink'); setN(STEP); }} />
      </ChipWrap>
      <View style={styles.table} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {/* Slides freely, with no snap: a column may show in part (Caleb, 2026-12-04). */}
        <ScrollView horizontal testID="kw-table" showsHorizontalScrollIndicator nestedScrollEnabled>
          <View>
            <View style={[styles.row, styles.head]}>
              {/* help-each: each head chooses another column's language */}
              {columns.map((key, at) => (
                <View key={`${at}:${key}`} style={[styles.cell, { width: columnWidth }, at > 0 && styles.nextCell]}>
                  <ColumnSelect label={name(key)} at={at} onPress={() => setChoosing(at)} />
                </View>
              ))}
              <View style={[styles.cell, styles.addCell, styles.nextCell]}>
                {canMore ? <AddColumn onPress={() => setChoosing(columns.length)} /> : null}
              </View>
            </View>
            {all === 0 && !q.trim() ? (
              <View style={[styles.cell, { width: columnWidth * columns.length + ADD }]}>
                <EmptyState icon="key" title={t('wordColumns.empty', { language: name(columns[0] ?? '') })} />
              </View>
            ) : rows.length === 0 ? (
              <View style={[styles.cell, { width: columnWidth * columns.length + ADD }]}>
                <Text style={txt.smMuted}>{q.trim() ? t('common.nothingMatches', { query: q.trim() }) : t('wordColumns.allLinked')}</Text>
              </View>
            ) : rows.slice(0, n).map((row) => (
              // help-each: each row is another row of words that mean the same thing
              <HelpRow key={rowKey(row)} of="wordColumns.row">
                <View testID={`kw-row-${rowKey(row)}`} style={styles.row}>
                  {/* help-each: each cell is another column's language */}
                  {row.cells.map((cell, at) => (
                    <View key={at} style={[styles.cell, { width: columnWidth }, at > 0 && styles.nextCell]}>
                      {cell.map(pill)}
                      {canPut(columns[at]!) ? <PlusPill word={nameOf(rowName(row)!)} language={name(columns[at]!)} testID={`kw-plus-${at}-${rowKey(row)}`}
                        onPress={() => setPickFor({ row: rowKey(row), at })} /> : null}
                    </View>
                  ))}
                  <View style={[styles.cell, styles.addCell, styles.nextCell]} />
                </View>
              </HelpRow>
            ))}
          </View>
        </ScrollView>
      </View>
      <ShowMore remaining={rows.length - n} step={STEP} onMore={() => setN(n + STEP)} />

      {choosing !== null ? (
        <Sheet visible title={t('wordColumns.columnTitle', { n: formatNumber(choosing + 1) })} onClose={() => setChoosing(null)}>
          {/* Type to find a language here, any other in the language list, or one of the person's own (Caleb, 2026-12-03). */}
          <SharedLanguageSearch choices={choosing >= columns.length ? sheetChoices.filter((c) => !columns.includes(c)) : sheetChoices} selected={columns[choosing] ?? ''} name={name} testID="kw-lang"
            onPick={(key) => {
              setPicked(choosing >= columns.length ? (columns.includes(key) ? [...columns] : [...columns, key]) : pickColumn(columns, choosing, key));
              setChoosing(null); setN(STEP);
            }} />
          {more ? null : <ChipWrap><Chip label={t('sharedWords.edit.more')} icon="plus" on={false} help={t('sharedWords.edit.moreHelp')} onPress={() => setMore(true)} /></ChipWrap>}
          {choosing < columns.length && columns.length > 2 ? (
            <GhostBtn label={t('wordColumns.removeColumn')} icon="close" help={t('wordColumns.removeColumnHelp')}
              onPress={() => { setPicked(removeColumn(columns, choosing)); setChoosing(null); }} />
          ) : null}
        </Sheet>
      ) : null}
      {adding ? <SharedWordSheet ctx={ctx} word={null} words={words} language={newIn} onClose={() => setAdding(false)} /> : null}
      {pickRow && pickFor ? (
        <PickSheet ctx={ctx} row={pickRow} at={pickFor.at} columns={columns} name={name} lists={lists} shown={shown} index={index} languageOpen={!!state}
          shared={words} canAdd={columns[pickFor.at] === TEAM ? canTeam : canShared} onNewRow={(rowId) => setPickFor({ row: rowId, at: pickFor.at })} onClose={() => setPickFor(null)} />
      ) : null}
    </Screen>
  );
}

/** One column's language: a box in the column's head that opens the choice of languages. */
function ColumnSelect(props: { label: string; at: number; onPress: () => void }) {
  const title = t('wordColumns.columnTitle', { n: formatNumber(props.at + 1) });
  const spot = useHelpSpot(props.label, t('wordColumns.columnHelp'), props.onPress);
  return (
    <Pressable testID={`kw-column-${props.at}`} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={`${title}: ${props.label}`}
      style={({ pressed }) => [styles.select, pressed && styles.pressed]}>
      <Text style={styles.selectText} numberOfLines={2}>{props.label}</Text>
      <Ico name="down" size={20} color={C.muted} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** + after the last column: one more column. */
function AddColumn(props: { onPress: () => void }) {
  const label = t('wordColumns.addColumn');
  const spot = useHelpSpot(label, t('wordColumns.addColumnHelp'), props.onPress);
  return (
    <Pressable testID="kw-add-column" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.plus, pressed && styles.pressed]}>
      <Ico name="plus" size={20} color={C.primary} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A word as a pill: a green star for its Preferred status, a red mark for Do not use. */
/** What a word is called where only text fits: a shared word that is only said is named by its recording. */
const nameOf = (w: ColumnWord) => wordName(w.label, w.recording);

/** A word's pill: a word that is only said plays from it, and opens its page when pressed and held (Caleb, 2026-12-03). */
function ColumnPill(props: { ctx: Ctx; word: ColumnWord; on: boolean; status: boolean; onPress: () => void; marks?: number; /** The rows the word is in. */ rows?: number }) {
  const { word } = props;
  return !word.label && word.recording
    ? <SaidPill ctx={props.ctx} termId={word.termId} word={nameOf(word)} recording={word.recording} on={props.on} onOpen={props.onPress} style={styles.pill} onStyle={styles.pillOn} color={C.dark} />
    : <WordPill word={word} on={props.on} status={props.status} marks={props.marks ?? 0} rows={props.rows ?? 0} onPress={props.onPress} />;
}

function WordPill(props: { word: ColumnWord; on: boolean; status: boolean; onPress: () => void; /** Passages with a key mark for the word. */ marks?: number; /** The rows the word is in: a number shows from two. */ rows?: number }) {
  const { word } = props;
  const marks = props.marks ?? 0;
  const rows = props.rows ?? 0;
  const help = wholeSentences(t('wordColumns.openHelp'), marks ? t('keyTerms.marks.countHelp') : '', rows > 1 ? t('wordColumns.inRowsHelp') : '');
  const spot = useHelpSpot(nameOf(word), help, props.onPress);
  const mark = props.status && word.status === 'preferred' ? 'star' : props.status && word.status === 'doNotUse' ? 'block' : null;
  const markLabel = mark === 'star' ? t('keyWordFields.status.preferred') : mark ? t('keyWordFields.status.doNotUse') : '';
  return (
    <Pressable testID={`kw-word-${word.termId}`} onPress={spot.onPress} accessibilityRole="button"
      accessibilityLabel={[nameOf(word), markLabel, marks ? t('keyTerms.marks.count', { n: marks }) : '', rows > 1 ? t('wordColumns.inRows', { n: formatNumber(rows) }) : ''].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.pill, props.on && styles.pillOn, pressed && styles.pressed]}>
      {mark ? <Ico name={mark} size={16} color={props.on ? C.white : mark === 'star' ? C.green : C.red} fill={mark === 'star' ? (props.on ? C.white : C.green) : 'none'} /> : null}
      <Text style={[styles.pillText, props.on && { color: C.white }]}>{word.label}</Text>
      {marks ? <KeyMarkCount count={marks} /> : null}
      {rows > 1 ? <View style={[styles.rows, props.on && styles.rowsOn]}><Text style={[styles.rowsText, props.on && { color: C.primary }]}>{formatNumber(rows)}</Text></View> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** + at the end of every cell. */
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
 * The picker + opens for one cell: the row's words on top, then the
 * column's words, the ones in the row ticked, each with the other rows it
 * is in; a tap puts a word in the row or takes it out at once. A typed word
 * that is not there is added with Add, and put in the row. Say a new word
 * adds one said aloud, typed too or not (LAN-373), and puts it in the row.
 */
function PickSheet(props: { ctx: Ctx; row: ColumnRow; at: number; columns: readonly ColumnKey[]; name: (key: ColumnKey) => string;
  lists: readonly (readonly ColumnWord[])[]; shown: ReadonlyMap<string, ColumnWord>; index: RowIndex; languageOpen: boolean;
  shared: readonly SharedKeyTerm[]; canAdd: boolean; /** A word in no row made a new one: the sheet stays on it. */ onNewRow: (rowId: string) => void; onClose: () => void }) {
  const { ctx, row, at, columns } = props;
  const key = columns[at]!;
  const language = props.name(key);
  const column = props.lists[at] ?? [];
  const named = rowName(row);
  const word = named ? nameOf(named) : '';
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [saying, setSaying] = useState(false);
  const options = pickOptions(row, column, props.shown, props.index, q);
  const typed = q.trim();
  const canAddTyped = props.canAdd && !alreadyThere(column, typed);

  async function toggle(o: PickOption) {
    if (busy) return;
    setBusy(true);
    await putInRow(ctx, row, o.word, !o.linked, props.languageOpen, [], props.onNewRow);
    setBusy(false);
  }
  async function add() {
    if (busy || !canAddTyped || !named) return;
    setBusy(true);
    const done = await addToRow(ctx, row, key, typed, props.languageOpen, undefined, props.onNewRow);
    setBusy(false);
    if (done) setQ('');
  }
  const option = (o: PickOption) => {
    const sub = o.elsewhere.length ? o.elsewhere.map((ws) => ws.map(nameOf).join(' · ')).join('; ') : o.word.gloss;
    return (
      <Row key={o.word.termId} testID={`kw-pick-${o.word.termId}`} label={nameOf(o.word)} role="checkbox" checked={o.linked}
        leading={<View style={[styles.box, o.linked && styles.boxOn]}>{o.linked ? <Ico name="check" size={18} color={C.white} strokeWidth={3} /> : null}</View>} right={<View />}
        {...(sub ? { sub } : {})} highlight={typed || undefined} disabled={busy}
        help={o.linked ? t('wordColumns.unlinkHelp', { word }) : t('wordColumns.linkHelp', { word })}
        onPress={() => void toggle(o)} />
    );
  };
  return (
    <Sheet visible title={word} sub={language} onClose={props.onClose}>
      <RowTable columns={columns.map(props.name)} rows={[row.cells]} mark={at} testID="kw-pick-row" />
      <SearchField value={q} onChangeText={setQ} placeholder={props.canAdd ? t('wordColumns.findOrAdd') : t('wordColumns.find')} testID="kw-find" />
      {props.canAdd ? (
        <Group>
          <Row testID="kw-say" icon="mic" label={t('sharedWords.say.newWord')} last disabled={busy}
            help={t('sharedWords.say.newWordHelp', { language, word })} onPress={() => setSaying(true)} />
        </Group>
      ) : null}
      {/* help-each: each row is another word to put in this row */}
      {options.length ? <Group>{options.map(option)}</Group> : null}
      {canAddTyped && typed ? (
        <Group>
          <Row testID="kw-add" icon="plus" label={t('wordColumns.add', { word: typed })} last disabled={busy}
            help={t('wordColumns.addHelp', { language, word })} onPress={() => void add()} />
        </Group>
      ) : null}
      {!options.length && !(canAddTyped && typed) ? (
        <Card><Text style={txt.smMuted}>{typed ? t('common.nothingMatches', { query: typed }) : t('wordColumns.noWords', { language })}</Text></Card>
      ) : null}
      {saying && key !== TEAM ? (
        <SharedWordSheet ctx={ctx} word={null} words={props.shared} language={key} languageFixed term={typed} onClose={() => setSaying(false)}
          onAdded={async (w) => { await putInRow(ctx, row, sharedWord(w), true, props.languageOpen, [], props.onNewRow); setQ(''); }} />
      ) : null}
      {saying && key === TEAM && named ? (
        <TeamWordSheet ctx={ctx} row={row} language={language} term={typed} languageOpen={props.languageOpen} onNewRow={props.onNewRow} onClose={() => setSaying(false)} onAdded={() => setQ('')} />
      ) : null}
    </Sheet>
  );
}

// ─── The writes ───────────────────────────────────────────────────────────

/**
 * Put a word in a table row, or take it out (sharedWrites.ts says in whose
 * log). A word in no row yet makes a new row with the word picked.
 */
function putInRow(ctx: Ctx, row: ColumnRow, word: ColumnWord, joined: boolean, languageOpen: boolean, extra: EventSpec[] = [], onNewRow?: (rowId: string) => void): Promise<boolean> {
  const named = rowName(row);
  const message = joined ? t('sharedWords.toast.linked', { a: named ? nameOf(named) : '', b: nameOf(word) }) : t('sharedWords.toast.unlinked');
  if (row.rowId) return setInRow(ctx, row.rowId, [word], joined, languageOpen, message, extra);
  if (!joined) return Promise.resolve(true);
  const rowId = newRowId();
  return setInRow(ctx, rowId, [...row.cells.flat(), word], true, languageOpen, message, extra).then((done) => {
    if (done) onNewRow?.(rowId);
    return done;
  });
}

/**
 * Add a typed word to a column and put it in the row. A shared word goes in
 * the organization's log first. A team word is a key term named by the
 * row's word, with the typed word as the team's word, written with its place
 * in the row.
 */
async function addToRow(ctx: Ctx, row: ColumnRow, key: ColumnKey, typed: string, languageOpen: boolean, said?: string, onNewRow?: (rowId: string) => void): Promise<boolean> {
  const named = rowName(row)!;
  if (key === TEAM) {
    const state = ctx.language.state;
    if (!state) return false;
    const termId = `kt-${randomUUID()}`;
    let define: EventSpec[];
    try {
      const input = defineTermInput(state, { term: named.label || named.gloss || nameOf(named), gloss: named.gloss, rendering: typed, context: '' }, undefined,
        { commandId: newCommandId(ctx.session.actorId, randomUUID()), termId });
      // Said and not typed: its first note says so, as Add a key word's does (helps/reference.tsx).
      define = commands(state, indexesFor(state)).defineKeyTerm({ ...input, ...(said ? { blobHash: said } : {}),
        ...(said && !typed ? { note: 'Said in a voice note.' } : {}) }); // i18n-ignore: the term's first note is stored in the event log
    } catch (e) {
      return inLanguage(ctx, 'add key word to row', () => { throw e; }, ''); // i18n-ignore: log label
    }
    return putInRow(ctx, row, { termId, label: typed, gloss: named.gloss, team: true, status: '' }, true, languageOpen, define, onNewRow);
  }
  const word: SharedKeyTerm = { termId: `sk-${randomUUID()}`, language: key, term: typed, gloss: '', archived: false };
  // A language picked from the language list or typed in is named first, so every phone reads its name (docs/decisions/2026-12-03-shared-words-in-any-language.md).
  const name = languageNameToWrite(ctx.org.state, key);
  const added = await inOrg(ctx, 'add shared key word', async () => { // i18n-ignore: log label
    if (name) await appendOrgSpecs(ctx.org, nameSharedLanguage(ctx.org.state, key, name));
    await appendOrgSpecs(ctx.org, defineSharedKeyTerm(ctx.org.state, { termId: word.termId, language: word.language, term: word.term, gloss: '' }));
  },
    t('sharedWords.toast.added', { word: typed }));
  if (!added) return false;
  return putInRow(ctx, row, sharedWord(word), true, languageOpen, [], onNewRow);
}

/** + in the open language's column: its word for the row, said or typed, added and put in the row. */
function TeamWordSheet(props: { ctx: Ctx; row: ColumnRow; language: string; term: string; languageOpen: boolean; onNewRow: (rowId: string) => void; onClose: () => void; onAdded: () => void }) {
  const { ctx } = props;
  const named = rowName(props.row);
  const word = named ? nameOf(named) : '';
  const [typed, setTyped] = useState(props.term);
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !!hash || !!typed.trim();
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    const done = await addToRow(ctx, props.row, TEAM, typed.trim(), props.languageOpen, hash ?? undefined, props.onNewRow);
    setBusy(false);
    if (!done) return;
    props.onAdded();
    props.onClose();
  }
  return (
    <Sheet visible title={word} sub={props.language} onClose={props.onClose}
      footer={<PrimaryBtn label={t('common.save')} help={t('wordColumns.addHelp', { language: props.language, word })} onPress={() => void save()} disabled={!ready} busy={busy} />}>
      <VoiceNote ctx={ctx} label={t('reference.keyWords.sayItIn', { language: props.language })} hash={hash} onChange={(h) => setHash(h)} />
      <Field testID="kw-team-typed" value={typed} onChangeText={setTyped} placeholder={t('common.orTypeIt')} help={t('reference.keyWords.typeHelp', { language: props.language })} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  select: {
    flex: 1, minHeight: target.min, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.card
  },
  selectText: { flex: 1, fontSize: T.base, fontWeight: '700', color: C.dark },
  table: { borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' },
  head: { backgroundColor: C.bg, borderTopWidth: 0 },
  row: { flexDirection: 'row', borderTopWidth: 1, borderColor: C.border },
  cell: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'flex-start', gap: space.sm, padding: space.md },
  nextCell: { borderStartWidth: 1, borderColor: C.border },
  addCell: { width: ADD, justifyContent: 'center' },
  rows: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: radius.full, backgroundColor: C.dark, alignItems: 'center', justifyContent: 'center' },
  rowsOn: { backgroundColor: C.white },
  rowsText: { fontSize: T.xs, fontWeight: '700', color: C.white },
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
