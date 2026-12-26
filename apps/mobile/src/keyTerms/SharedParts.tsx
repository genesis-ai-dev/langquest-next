// The organization's shared key words and the rows they are in
// (docs/decisions/2026-11-30-shared-key-words.md, rows since
// docs/decisions/2026-12-07-key-words-in-rows.md), in one module that loads
// when first needed (lazyShared.tsx), so the web app's first visit does not
// carry it (decision 123). The list of them is WordColumns.tsx.
// - SharedWordPage: one shared word. Its meaning, and the rows it is in as a
//   small table, with a language open its words too; "Link to a shared word"
//   and "Link a <language> word".
// - WordLinks: on a language's own word's page, the rows it is in, and
//   "Link to a shared word".
// - RowSheet: one row. Its words in every language (each opens its page),
//   the notes on it (written; a language's note may be a voice note too),
//   and Remove link, which takes the page's word out of the row.
// All the words in a row are linked to each other: a row is one thing that
// each word names (Caleb, 2026-12-04). Each write says what it did in a
// toast, or "Not saved" and why.
import { randomUUID } from 'expo-crypto';
import {
  archiveSharedKeyTerm, commands, keyTermFieldShown, keyTermFieldsFor, newCommandId, rowNotesOf,
  sharedKeyTerm, type KeyTermView, type OrgState, type SharedKeyTerm
} from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { AudioClip } from '../audio/audioClip';
import { sharedWordName, wordName } from './sharedName';
import { VoiceNote } from '../recording/voiceNote';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { when } from '../passage/passageView';
import { readerLanguage } from '../reference/languages';
import { Card, EmptyState, Field, GhostBtn, Group, Header, PrimaryBtn, Row, Screen, SearchField, SectionLabel, Sheet, ShowMore } from '../ui/kit';
import { C, space } from '../ui/theme';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { linkChoices } from './sharedModel';
import { linkTarget, rowsTable, TEAM, type ColumnKey, type ColumnRow, type ColumnWord, type PlacedWord, type RowIndex } from './columnsModel';
import { useKeyWordRows, type KeyWordRows } from './useKeyWordRows';
import { SharedWordClip } from './SharedWordPlay';
import { SharedWordSheet } from './SharedWordSheet';
import { sharedLanguageLabel } from './sharedLanguageNames';
import { inLanguage, inOrg } from './keyMarkWrites';
import { mayEditShared, newRowId, setInRow, type RowWord } from './sharedWrites';
import { appendOrgSpecs } from '../org/orgCommands';
import { RowTable } from './RowTable';

// The list in columns loads with these parts, in the same chunk (lazyShared.tsx).
export { WordColumnsPage } from './WordColumns';

const STEP = 25;

/** The language a shared word is in, as people read it ("English"), with its meaning after it. */
const wordSub = (org: OrgState | null | undefined, w: Pick<SharedKeyTerm, 'language' | 'gloss'>) =>
  (w.gloss ? `${sharedLanguageLabel(org, w.language)} · ${w.gloss}` : sharedLanguageLabel(org, w.language));

const nameOf = (w: ColumnWord) => wordName(w.label, w.recording);

function Capped<T>(props: { items: readonly T[]; render: (item: T, last: boolean) => ReactNode }) {
  const [n, setN] = useState(STEP);
  const shown = props.items.slice(0, n);
  return (
    <>
      <Group>{shown.map((item, i) => props.render(item, i === shown.length - 1))}</Group>
      <ShowMore remaining={props.items.length - n} step={STEP} onMore={() => setN(n + STEP)} />
    </>
  );
}

/** Link two words: the picked word joins the row the other is in, or both make a new row (columnsModel.ts linkTarget). */
function link(ctx: Ctx, index: RowIndex, word: RowWord & { name: string }, picked: RowWord & { name: string }, languageOpen: boolean): Promise<boolean> {
  // From a team word's page the row is the language's (sharedWrites.ts).
  const target = linkTarget(index, word.termId, picked.termId);
  const words = target.words.map((id) => (id === word.termId ? word : picked));
  if (!words.length) return Promise.resolve(true);
  return setInRow(ctx, target.row ?? newRowId(), words, true, languageOpen, t('sharedWords.toast.linked', { a: word.name, b: picked.name }), [], word.team);
}

/** The rows a word is in, as a small table; a line opens its row. */
function WordRows(props: { ctx: Ctx; termId: string; team: boolean; name: string; languageOpen: boolean; empty: string; rows: KeyWordRows }) {
  const { ctx, rows } = props;
  const table = useMemo(() => rowsTable(rows.index.of(props.termId), rows.placed, ['eng', readerLanguage()]), [rows.index, rows.placed, props.termId]);
  const [open, setOpen] = useState<ColumnRow | null>(null);
  const mark = table.columns.findIndex((k) => k === (props.team ? TEAM : rows.placed.get(props.termId)?.key));
  const live = open ? table.rows.find((r) => r.rowId === open.rowId) ?? null : null;
  return (
    <>
      {table.rows.length ? (
        <RowTable columns={table.columns.map(rows.name)} rows={table.rows.map((r) => r.cells)} mark={mark >= 0 ? mark : undefined} testID="word-rows"
          onOpen={(i) => setOpen(table.rows[i] ?? null)} openHelp={t('sharedWords.word.openLinkHelp')} />
      ) : <Card><Text style={txt.smMuted}>{props.empty}</Text></Card>}
      {live ? <RowSheet ctx={ctx} row={live} columns={table.columns} word={{ termId: props.termId, team: props.team, name: props.name }} languageOpen={props.languageOpen}
        rows={rows} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

// ─── One shared word ──────────────────────────────────────────────────────

export function SharedWordPage(props: { ctx: Ctx }) {
  const { ctx } = props;
  const org = ctx.org.state;
  const termId = ctx.params['termId'] ?? '';
  const word = useMemo(() => sharedKeyTerm(org?.sharedKeyTerms, termId), [org, termId]);
  // With a language open: its words show in the rows too, as it sees them.
  const languageOpen = !!ctx.params['languageId'] && !!ctx.language.state;
  const rows = useKeyWordRows(ctx, languageOpen);
  const canEdit = mayEditShared(ctx);
  const canLinkOwn = languageOpen && (ctx.session.canChange('fill_reference') || ctx.session.canChange('manage_reference'));
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState<'shared' | 'own' | null>(null);
  if (!word) {
    return <Screen header={<Header title={t('screens.shared_key_word')} onBack={ctx.back} />}><EmptyState icon="key" title={org ? t('sharedWords.word.gone') : t('common.loading')} /></Screen>;
  }
  const self = { termId, team: false, name: sharedWordName(word) };
  // The words already in a row with this one are not offered again.
  const together = new Set(rows.index.of(termId).flatMap((r) => r.termIds));
  return (
    <Screen header={<Header title={sharedWordName(word)} sub={sharedLanguageLabel(org, word.language)} onBack={ctx.back} />}>
      <Card onPress={canEdit ? () => setEditing(true) : undefined} accessibilityLabel={t('sharedWords.edit.meaning')} help={canEdit ? t('sharedWords.word.editHelp') : undefined}>
        <Text style={word.gloss ? txt.body : txt.smMuted}>{word.gloss || t('sharedWords.word.noMeaning')}</Text>
      </Card>
      {/* The word said aloud (docs/decisions/2026-12-03-shared-key-words-are-recorded.md): ▶, or Say the word for whoever may change it. */}
      {word.recording ? <SharedWordClip ctx={ctx} word={sharedWordName(word)} recording={word.recording} />
        : canEdit ? <VoiceNote ctx={ctx} label={t('sharedWords.say.record')} hash={null} onChange={(hash, card) => {
          if (!hash || !card) return;
          void inOrg(ctx, 'record shared key word', () => ctx.org.append('v1.OrgKeyTermRecordingSet', { // i18n-ignore: log label
            termId, blobHash: hash, format: card.format, durationMs: Math.max(1, Math.min(30_000, Math.round(card.durationMs)))
          }), t('sharedWords.toast.saved', { word: sharedWordName(word) }));
        }} /> : null}

      <SectionLabel label={t('sharedWords.word.links')} />
      <WordRows ctx={ctx} termId={termId} team={false} name={self.name} languageOpen={languageOpen} empty={t('sharedWords.word.noLinks')} rows={rows} />
      {canEdit || canLinkOwn ? <GhostBtn label={t('sharedWords.word.linkShared')} icon="link" help={t('sharedWords.word.linkSharedHelp')} onPress={() => setPicking('shared')} /> : null}
      {canLinkOwn && rows.terms.length ? <GhostBtn label={t('sharedWords.word.linkOwn', { language: rows.team })} icon="link" help={t('sharedWords.word.linkOwnHelp', { language: rows.team })} onPress={() => setPicking('own')} /> : null}

      {editing ? <SharedWordSheet ctx={ctx} word={word} words={rows.words} onClose={() => setEditing(false)} putAway={async () => {
        const done = await inOrg(ctx, 'put away shared key word', () => appendOrgSpecs(ctx.org, archiveSharedKeyTerm(ctx.org.state, word.termId, true)), // i18n-ignore: log label
          t('sharedWords.toast.putAway', { word: sharedWordName(word) }));
        if (done) ctx.back();
        return done;
      }} /> : null}
      {picking === 'shared' ? (
        <PickShared org={org} words={linkChoices(rows.words, { except: [termId, ...together], notLanguage: word.language, query: '' })}
          title={t('sharedWords.pick.title', { word: sharedWordName(word) })} onClose={() => setPicking(null)}
          onPick={(w) => { setPicking(null); void link(ctx, rows.index, self, { termId: w.termId, team: false, name: sharedWordName(w) }, languageOpen); }} />
      ) : null}
      {picking === 'own' ? (
        <PickOwn terms={rows.terms.filter((x) => !together.has(x.termId))} language={rows.team} title={t('sharedWords.pick.title', { word: sharedWordName(word) })}
          onClose={() => setPicking(null)} onPick={(x) => { setPicking(null); void link(ctx, rows.index, self, { termId: x.termId, team: true, name: x.term }, true); }} />
      ) : null}
    </Screen>
  );
}

/** Choose a shared word: found by what is typed, in its word or its meaning. */
function PickShared(props: { org: OrgState | null | undefined; words: readonly SharedKeyTerm[]; title: string; onClose: () => void; onPick: (w: SharedKeyTerm) => void }) {
  const [q, setQ] = useState('');
  const shown = linkChoices(props.words, { except: [], query: q });
  return (
    <Sheet visible title={props.title} sub={t('sharedWords.pick.sub')} onClose={props.onClose}>
      <SearchField value={q} onChangeText={setQ} placeholder={t('sharedWords.list.search')} />
      {shown.length ? (
        <Capped items={shown} render={(w, last) => (
          <Row key={w.termId} testID={`pick-${w.termId}`} icon="key" label={sharedWordName(w)} sub={wordSub(props.org, w)} highlight={q.trim() || undefined} last={last}
            help={t('sharedWords.pick.help', { word: sharedWordName(w) })} onPress={() => props.onPick(w)} />
        )} />
      ) : <Card><Text style={txt.smMuted}>{q.trim() ? t('common.nothingMatches', { query: q.trim() }) : t('sharedWords.pick.none')}</Text></Card>}
    </Sheet>
  );
}

/** Choose one of the language's own key words. */
function PickOwn(props: { terms: readonly KeyTermView[]; language: string; title: string; onClose: () => void; onPick: (x: KeyTermView) => void }) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const shown = props.terms.filter((x) => !query || x.term.toLowerCase().includes(query) || x.renderings.some((r) => r.rendering.toLowerCase().includes(query)));
  return (
    <Sheet visible title={props.title} sub={props.language} onClose={props.onClose}>
      <SearchField value={q} onChangeText={setQ} placeholder={t('config.keyTerms.search')} />
      {shown.length ? (
        <Capped items={shown} render={(x, last) => (
          <Row key={x.termId} icon="book" label={x.term} sub={x.renderings.map((r) => r.rendering).join(' · ') || undefined} highlight={q.trim() || undefined} last={last}
            help={t('sharedWords.pick.help', { word: x.term })} onPress={() => props.onPick(x)} />
        )} />
      ) : <Card><Text style={txt.smMuted}>{t('common.nothingMatches', { query: q.trim() })}</Text></Card>}
    </Sheet>
  );
}

// ─── A language's word's rows ─────────────────────────────────────────────

export function WordLinks(props: { ctx: Ctx; term: KeyTermView; canEdit: boolean }) {
  const { ctx, term } = props;
  const org = ctx.org.state;
  const rows = useKeyWordRows(ctx, true);
  const [picking, setPicking] = useState(false);
  const mine = rows.index.of(term.termId);
  // Nothing to link to and no row: the organization has no shared words yet.
  if (!rows.words.some((w) => !w.archived) && !mine.length) return null;
  const together = new Set(mine.flatMap((r) => r.termIds));
  const self = { termId: term.termId, team: true, name: term.term };
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('sharedWords.word.links')} />
      <WordRows ctx={ctx} termId={term.termId} team name={term.term} languageOpen empty={t('sharedWords.word.noLinksOwn')} rows={rows} />
      {props.canEdit ? <GhostBtn label={t('sharedWords.word.linkShared')} icon="link" help={t('sharedWords.word.linkOwnWordHelp')} onPress={() => setPicking(true)} /> : null}
      {picking ? (
        <PickShared org={org} words={linkChoices(rows.words, { except: [...together], query: '' })} title={t('sharedWords.pick.title', { word: term.term })}
          onClose={() => setPicking(false)} onPick={(w) => { setPicking(false); void link(ctx, rows.index, self, { termId: w.termId, team: false, name: sharedWordName(w) }, true); }} />
      ) : null}
    </View>
  );
}

// ─── One row ──────────────────────────────────────────────────────────────

/**
 * One row: its words in every language, each opening its page; the notes
 * on it and a new note; and Remove link, which takes `word` (the page's
 * word) out of the row. With a language open, a note is the language's and
 * may be said; else it is the organization's, written.
 */
function RowSheet(props: { ctx: Ctx; row: ColumnRow; columns: readonly ColumnKey[]; word: RowWord & { name: string }; languageOpen: boolean;
  rows: KeyWordRows; onClose: () => void }) {
  const { ctx, row, word, languageOpen, rows } = props;
  const org = ctx.org.state;
  const state = languageOpen ? ctx.language.state : null;
  const rowId = row.rowId ?? '';
  const notes = rowNotesOf(org?.sharedKeyTerms, state?.sharedLinks, rowId);
  // Notes show where the language (or, with none open, the organization) shows them.
  const showNotes = keyTermFieldShown(keyTermFieldsFor(org?.keyTermFields, state?.keyTermFields), 'linkNotes');
  const canTeam = !!state && (ctx.session.canChange('fill_reference') || ctx.session.canChange('manage_reference'));
  const canOrg = mayEditShared(ctx);
  const own = canTeam;
  // A note on the row of one of the language's own words is the language's.
  const canNote = word.team ? canTeam : own || canOrg;
  const canRemove = word.team ? canTeam : canOrg || canTeam;
  const [text, setText] = useState('');
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !!text.trim() || !!hash;
  const others = row.cells.flat().filter((w) => w.termId !== word.termId);
  const placed = (w: ColumnWord): PlacedWord | undefined => rows.placed.get(w.termId);
  async function addNote() {
    if (!ready || busy) return;
    setBusy(true);
    const message = t('sharedWords.toast.noted');
    const done = own
      ? await inLanguage(ctx, 'note key word row', () => commands(ctx.language.state!, indexesFor(ctx.language.state!)).noteKeyTermRow({ // i18n-ignore: log label
        commandId: newCommandId(ctx.session.actorId, randomUUID()), rowId, text, ...(hash ? { blobHash: hash } : {})
      }), message)
      : await inOrg(ctx, 'note key word row', () => ctx.org.append('v1.OrgKeyTermRowNoted', { noteId: `rn-${randomUUID()}`, rowId, text: text.trim() }), message); // i18n-ignore: log label
    setBusy(false);
    if (done) { setText(''); setHash(null); }
  }
  async function remove() {
    if (busy || !rowId) return;
    setBusy(true);
    const done = await setInRow(ctx, rowId, [word], false, languageOpen, t('sharedWords.toast.unlinked'));
    setBusy(false);
    if (done) props.onClose();
  }
  const go = (w: ColumnWord) => {
    props.onClose();
    const languageId = ctx.language.languageId;
    ctx.go(w.team ? 'key_term_detail' : 'shared_key_word', { termId: w.termId, ...(languageOpen && languageId ? { languageId } : {}) });
  };
  const mark = props.columns.findIndex((k) => k === (word.team ? TEAM : rows.placed.get(word.termId)?.key));
  return (
    <Sheet visible title={word.name} onClose={props.onClose}
      footer={canNote && showNotes ? <PrimaryBtn label={t('sharedWords.link.addNote')} help={t('sharedWords.link.addNoteHelp')} onPress={() => void addNote()} disabled={!ready} busy={busy} /> : undefined}>
      <RowTable columns={props.columns.map(rows.name)} rows={[row.cells]} mark={mark >= 0 ? mark : undefined} testID="row-sheet-table" />
      {others.length ? (
        <Group>
          {/* help-each: each row is another word in this row */}
          {others.map((w, i) => (
            <Row key={w.termId} testID={`link-${w.termId}`} icon={w.team ? 'book' : 'key'} label={nameOf(w)} sub={rows.name(placed(w)?.key ?? '') || undefined} last={i === others.length - 1}
              help={t('sharedWords.link.openHelp')} onPress={() => go(w)} />
          ))}
        </Group>
      ) : null}
      {showNotes ? (
        <>
          <SectionLabel label={t('keyWordFields.builtIn.linkNotes')} />
          {notes.length ? (
            <Group>
              {/* help-each: each note is another person's note on this row */}
              {notes.map((n, i) => (
                <View key={n.noteId} style={{ padding: space.md, gap: space.xs, borderBottomWidth: i < notes.length - 1 ? 1 : 0, borderColor: C.border }}>
                  <Text style={txt.xs}>{`${ctx.name(n.actorId)} · ${when(n.hlc)}`}</Text>
                  {n.text ? <Text style={txt.body}>{n.text}</Text> : null}
                  {n.blobHash ? <AudioClip language={ctx.language} hashes={[n.blobHash]} label={t('sharedWords.link.play')} /> : null}
                </View>
              ))}
            </Group>
          ) : <Card><Text style={txt.smMuted}>{t('sharedWords.link.noNotes')}</Text></Card>}
          {canNote ? (
            <>
              {own ? <VoiceNote ctx={ctx} label={t('sharedWords.link.sayNote')} hash={hash} onChange={(h) => setHash(h)} /> : null}
              <Field testID="link-note" help={t('help.stock.typeNote')} value={text} onChangeText={setText} placeholder={own ? t('sharedWords.link.orType') : t('sharedWords.link.type')} multiline autoCapitalize="sentences" />
            </>
          ) : null}
        </>
      ) : null}
      {canRemove && rowId ? <GhostBtn label={t('sharedWords.link.remove')} icon="trash" tone="red" help={t('sharedWords.link.removeHelp', { word: word.name })} onPress={() => void remove()} /> : null}
    </Sheet>
  );
}
