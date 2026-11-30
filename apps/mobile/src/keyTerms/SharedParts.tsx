// The organization's shared key words and the links to them
// (docs/decisions/2026-11-30-shared-key-words.md), in one module that loads
// when first needed (lazyShared.tsx), so the web app's first visit does not
// carry it (decision 123):
// - SharedWordsPage: the Shared key words screen. Every shared word, one
//   section per language (the English list, the Nepali words), found by what
//   is typed; whoever fills in key words for the whole organization adds one.
// - SharedWordPage: one shared word. Its meaning, its links to shared words
//   in other languages and those a chain suggests, and, with a language
//   open, that language's words linked to it.
// - WordLinks: on a language's own word's page, its links to shared words,
//   the links a chain suggests (a person accepts one by linking it), and
//   "Link to a shared word".
// - LinkSheet: one link's two words, the notes on it (written; a language's
//   link may hold a voice note too), and Remove link.
// A link joins exactly two words in two languages; a chain never makes one
// (Caleb, 2026-11-28). Each write says what it did in a toast, or "Not saved"
// and why.
import { randomUUID } from 'expo-crypto';
import {
  commands, keyTermFieldShown, keyTermFieldsFor, keyTermsFor, languageInfo, languageWordsLinkedTo, linkNotesOf, newCommandId, privilegesFor,
  sharedKeyTerm, sharedKeyTerms, type EventSpec, type KeyTermView, type SharedKeyTerm
} from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { AudioClip } from '../audio/audioClip';
import { VoiceNote } from '../audio/voiceNote';
import { languageLabel } from '../admin/adminModel';
import { failureMessage } from '../diagnostics/report';
import { t } from '../i18n';
import { APP_CONTENT_LANGUAGES, readerLanguage } from '../reference/languages';
import { indexesFor } from '../sync/indexes';
import { when } from '../passage/passageView';
import { Card, Chip, ChipWrap, EmptyState, Field, GhostBtn, Group, Header, PrimaryBtn, Row, Screen, SearchField, SectionLabel, Sheet, ShowMore, SmallBtn } from '../ui/kit';
import { useOpenDetail } from '../ui/useLayout';
import { C, space } from '../ui/theme';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { linkChoices, sharedLanguageChoices, sharedSections, sharedWordLinks, wordLinks, type LinkRow, type SuggestionRow } from './sharedModel';

const STEP = 25;
const compare = (a: string, b: string) => a.localeCompare(b);

/** May this person change the organization's shared words: fill_reference at org scope, in a session that may change things. */
function mayEditShared(ctx: Ctx): boolean {
  return !!ctx.org.state && privilegesFor(ctx.org.state, ctx.session.actorId).has('fill_reference') && ctx.session.canChange('fill_reference');
}

/** The language a shared word is in, as people read it ("English"), with its meaning after it. */
const wordSub = (w: Pick<SharedKeyTerm, 'language' | 'gloss'>) => (w.gloss ? `${languageLabel(w.language)} · ${w.gloss}` : languageLabel(w.language));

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

// ─── Shared key words ─────────────────────────────────────────────────────

export function SharedWordsPage(props: { ctx: Ctx }) {
  const { ctx } = props;
  const org = ctx.org.state;
  const words = useMemo(() => sharedKeyTerms(org?.sharedKeyTerms), [org]);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const canEdit = mayEditShared(ctx);
  const beside = useOpenDetail();
  const first = sharedLanguageChoices(words, ['eng']);
  const sections = sharedSections(words, q, first, compare);
  const params: Record<string, string> = ctx.params['languageId'] ? { languageId: ctx.params['languageId'] } : {};
  return (
    <Screen header={<Header title={t('screens.shared_key_words')} sub={t('sharedWords.list.sub')} onBack={ctx.back} />}
      footer={canEdit ? <PrimaryBtn label={t('sharedWords.list.new')} icon="plus" help={t('sharedWords.list.newHelp')} onPress={() => setAdding(true)} /> : undefined}>
      {words.length ? <SearchField value={q} onChangeText={setQ} placeholder={t('sharedWords.list.search')} /> : null}
      {words.length === 0 ? (
        <EmptyState icon="globe" title={t('sharedWords.list.empty')} sub={canEdit ? t('sharedWords.list.emptySub') : t('sharedWords.list.emptySubView')} />
      ) : sections.length === 0 ? (
        <Card><Text style={txt.smMuted}>{t('common.nothingMatches', { query: q.trim() })}</Text></Card>
      ) : sections.map((s) => ( // help-each: each section is another language's words
        <View key={s.language} style={{ gap: space.sm }}>
          <SectionLabel label={languageLabel(s.language)} />
          <Capped items={s.words} render={(w, last) => (
            <Row key={w.termId} testID={`shared-${w.termId}`} icon="key" label={w.term} sub={w.gloss || undefined} highlight={q.trim() || undefined} last={last}
              help={t('sharedWords.list.openHelp')} current={beside?.screen === 'shared_key_word' && beside.params['termId'] === w.termId}
              onPress={() => ctx.go('shared_key_word', { termId: w.termId, ...params })} />
          )} />
        </View>
      ))}
      <Text style={txt.smMuted}>{t('sharedWords.list.note')}</Text>
      {adding ? <SharedWordSheet ctx={ctx} word={null} words={words} onClose={() => setAdding(false)} /> : null}
    </Screen>
  );
}

/** A new shared word (its language, the word, what it means), or a change to one: the word and what it means, or put it away. */
function SharedWordSheet(props: { ctx: Ctx; word: SharedKeyTerm | null; words: readonly SharedKeyTerm[]; onClose: () => void }) {
  const { ctx, word } = props;
  const org = ctx.org.state;
  // The languages in use, the teams' and the reader's first; More languages shows the app's own languages too.
  const [more, setMore] = useState(false);
  const choices = useMemo(() => sharedLanguageChoices(props.words, [
    'eng', readerLanguage(), ...ctx.languages.map((l) => languageInfo(org, l.languageId)?.sourceCode), ...(more ? APP_CONTENT_LANGUAGES : [])
  ]), [props.words, ctx.languages, org, more]);
  const [language, setLanguage] = useState(word?.language ?? choices[0] ?? 'eng');
  const [term, setTerm] = useState(word?.term ?? '');
  const [gloss, setGloss] = useState(word?.gloss ?? '');
  const [busy, setBusy] = useState(false);
  const ready = !!term.trim() && (!word || term.trim() !== word.term || gloss.trim() !== word.gloss);
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    const termId = word?.termId ?? `sk-${randomUUID()}`;
    const done = await inOrg(ctx, 'save shared key word', () => ctx.org.append('v1.OrgKeyTermDefined', { termId, language: word?.language ?? language, term: term.trim(), gloss: gloss.trim() }), // i18n-ignore: log label
      word ? t('sharedWords.toast.saved', { word: term.trim() }) : t('sharedWords.toast.added', { word: term.trim() }));
    setBusy(false);
    if (done) props.onClose();
  }
  async function putAway() {
    if (!word || busy) return;
    setBusy(true);
    const done = await inOrg(ctx, 'put away shared key word', () => ctx.org.append('v1.OrgKeyTermArchived', { termId: word.termId, archived: true }), // i18n-ignore: log label
      t('sharedWords.toast.putAway', { word: word.term }));
    setBusy(false);
    if (done) { props.onClose(); ctx.back(); }
  }
  return (
    <Sheet visible title={word ? t('sharedWords.edit.title', { word: word.term }) : t('sharedWords.list.new')} sub={word ? languageLabel(word.language) : t('sharedWords.edit.newSub')}
      onClose={props.onClose} footer={<PrimaryBtn label={t('common.save')} help={t('sharedWords.edit.saveHelp')} onPress={() => void save()} disabled={!ready} busy={busy} />}>
      {word ? null : (
        <>
          <SectionLabel label={t('sharedWords.edit.language')} />
          <ChipWrap>
            {/* help-each: each chip is another language */}
            {choices.map((code) => <Chip key={code} label={languageLabel(code)} on={language === code} help={t('sharedWords.edit.languageHelp', { language: languageLabel(code) })} onPress={() => setLanguage(code)} />)}
            {more ? null : <Chip label={t('sharedWords.edit.more')} icon="plus" on={false} help={t('sharedWords.edit.moreHelp')} onPress={() => setMore(true)} />}
          </ChipWrap>
        </>
      )}
      <Field testID="shared-term" value={term} onChangeText={setTerm} placeholder={t('sharedWords.edit.word')} help={t('sharedWords.edit.wordHelp')} />
      <Field testID="shared-gloss" value={gloss} onChangeText={setGloss} placeholder={t('sharedWords.edit.meaning')} help={t('sharedWords.edit.meaningHelp')} multiline autoCapitalize="sentences" />
      {word ? <GhostBtn label={t('sharedWords.edit.putAway')} icon="trash" tone="red" help={t('sharedWords.edit.putAwayHelp')} onPress={() => void putAway()} /> : null}
    </Sheet>
  );
}

// ─── One shared word ──────────────────────────────────────────────────────

export function SharedWordPage(props: { ctx: Ctx }) {
  const { ctx } = props;
  const org = ctx.org.state;
  const termId = ctx.params['termId'] ?? '';
  const word = useMemo(() => sharedKeyTerm(org?.sharedKeyTerms, termId), [org, termId]);
  const words = useMemo(() => sharedKeyTerms(org?.sharedKeyTerms), [org]);
  const { links, suggestions } = useMemo(() => sharedWordLinks(org, termId), [org, termId]);
  const canEdit = mayEditShared(ctx);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState<'shared' | 'own' | null>(null);
  const [open, setOpen] = useState<{ a: string; b: string; own: boolean } | null>(null);
  // With a language open: its words linked to this one (sharedKeyTerms.ts).
  const state = ctx.params['languageId'] ? ctx.language.state : null;
  const language = state && ctx.language.languageId ? ctx.languages.find((l) => l.languageId === ctx.language.languageId)?.name ?? '' : '';
  const ownTerms = useMemo(() => (state ? keyTermsFor(state) : []), [state]);
  const ownLinked = useMemo(() => (state ? languageWordsLinkedTo(state.sharedLinks, termId) : []), [state, termId]);
  const canLinkOwn = !!state && (ctx.session.canChange('fill_reference') || ctx.session.canChange('manage_reference'));
  if (!word) {
    return <Screen header={<Header title={t('screens.shared_key_word')} onBack={ctx.back} />}><EmptyState icon="key" title={org ? t('sharedWords.word.gone') : t('common.loading')} /></Screen>;
  }
  const link = (other: string, linked: boolean) => inOrg(ctx, 'link shared key words', () => ctx.org.append('v1.OrgKeyTermLinked', { termId, otherTermId: other, linked }), // i18n-ignore: log label
    linked ? t('sharedWords.toast.linked', { a: word.term, b: sharedKeyTerm(org?.sharedKeyTerms, other)?.term ?? '' }) : t('sharedWords.toast.unlinked'));
  const termName = (id: string) => ownTerms.find((x) => x.termId === id)?.term ?? '';
  return (
    <Screen header={<Header title={word.term} sub={languageLabel(word.language)} onBack={ctx.back} />}>
      <Card onPress={canEdit ? () => setEditing(true) : undefined} accessibilityLabel={t('sharedWords.edit.meaning')} help={canEdit ? t('sharedWords.word.editHelp') : undefined}>
        <Text style={word.gloss ? txt.body : txt.smMuted}>{word.gloss || t('sharedWords.word.noMeaning')}</Text>
      </Card>

      <SectionLabel label={t('sharedWords.word.links')} />
      <LinkRows ctx={ctx} links={links} suggestions={suggestions} canEdit={canEdit} empty={t('sharedWords.word.noLinks')}
        onOpen={(l) => setOpen({ a: termId, b: l.termId, own: false })} onAccept={(s) => void link(s.word.termId, true)} />
      {canEdit ? <GhostBtn label={t('sharedWords.word.linkShared')} icon="link" help={t('sharedWords.word.linkSharedHelp')} onPress={() => setPicking('shared')} /> : null}

      {state ? (
        <>
          <SectionLabel label={t('sharedWords.word.inLanguage', { language })} />
          {ownLinked.length ? (
            <Group>
              {/* help-each: each row is another word linked to this one */}
              {ownLinked.map((l, i) => (
                <Row key={l.termId} icon="book" label={termName(l.termId)} sub={`${ctx.name(l.actorId)} · ${when(l.hlc)}`} last={i === ownLinked.length - 1}
                  help={t('sharedWords.word.openLinkHelp')} onPress={() => setOpen({ a: l.termId, b: termId, own: true })} />
              ))}
            </Group>
          ) : <Card><Text style={txt.smMuted}>{t('sharedWords.word.noneInLanguage', { language })}</Text></Card>}
          {canLinkOwn && ownTerms.length ? <GhostBtn label={t('sharedWords.word.linkOwn', { language })} icon="link" help={t('sharedWords.word.linkOwnHelp', { language })} onPress={() => setPicking('own')} /> : null}
        </>
      ) : null}

      {editing ? <SharedWordSheet ctx={ctx} word={word} words={words} onClose={() => setEditing(false)} /> : null}
      {picking === 'shared' ? (
        <PickShared words={linkChoices(words, { except: [termId, ...links.map((l) => l.termId)], notLanguage: word.language, query: '' })}
          title={t('sharedWords.pick.title', { word: word.term })} onClose={() => setPicking(null)}
          onPick={(w) => { setPicking(null); void link(w.termId, true); }} />
      ) : null}
      {picking === 'own' ? (
        <PickOwn terms={ownTerms.filter((x) => !ownLinked.some((l) => l.termId === x.termId))} language={language} title={t('sharedWords.pick.title', { word: word.term })}
          onClose={() => setPicking(null)} onPick={(x) => { setPicking(null); void linkOwn(ctx, x.termId, word, true); }} />
      ) : null}
      {open ? <LinkSheet ctx={ctx} a={open.a} b={open.b} own={open.own} onClose={() => setOpen(null)} /> : null}
    </Screen>
  );
}

/** Links, then the links a chain suggests, each with Link to accept it. */
function LinkRows(props: { ctx: Ctx; links: readonly LinkRow[]; suggestions: readonly SuggestionRow[]; canEdit: boolean; empty: string;
  onOpen: (l: LinkRow) => void; onAccept: (s: SuggestionRow) => void }) {
  const { ctx, links, suggestions } = props;
  if (!links.length && !suggestions.length) return <Card><Text style={txt.smMuted}>{props.empty}</Text></Card>;
  return (
    <Group>
      {/* help-each: each row is another linked word */}
      {links.map((l, i) => (
        <Row key={l.termId} testID={`link-${l.termId}`} icon="link" label={l.word.term} sub={`${wordSub(l.word)} · ${ctx.name(l.actorId)}, ${when(l.hlc)}`}
          last={i === links.length - 1 && !suggestions.length} help={t('sharedWords.word.openLinkHelp')} onPress={() => props.onOpen(l)} />
      ))}
      {/* help-each: each row is another suggested word */}
      {suggestions.map((s, i) => (
        <Row key={s.word.termId} testID={`suggest-${s.word.termId}`} icon="sparkle" label={s.word.term} badge={t('sharedWords.word.suggested')} badgeTone="amber"
          sub={`${languageLabel(s.word.language)} · ${t('sharedWords.word.through', { words: s.via.map((v) => v.term).join(', ') })}`} last={i === suggestions.length - 1}
          action={props.canEdit ? <SmallBtn label={t('sharedWords.word.accept')} icon="link" help={t('sharedWords.word.acceptHelp', { word: s.word.term })} onPress={() => props.onAccept(s)} /> : undefined} />
      ))}
    </Group>
  );
}

/** Choose a shared word: found by what is typed, in its word or its meaning. */
function PickShared(props: { words: readonly SharedKeyTerm[]; title: string; onClose: () => void; onPick: (w: SharedKeyTerm) => void }) {
  const [q, setQ] = useState('');
  const shown = linkChoices(props.words, { except: [], query: q });
  return (
    <Sheet visible title={props.title} sub={t('sharedWords.pick.sub')} onClose={props.onClose}>
      <SearchField value={q} onChangeText={setQ} placeholder={t('sharedWords.list.search')} />
      {shown.length ? (
        <Capped items={shown} render={(w, last) => (
          <Row key={w.termId} testID={`pick-${w.termId}`} icon="key" label={w.term} sub={wordSub(w)} highlight={q.trim() || undefined} last={last}
            help={t('sharedWords.pick.help', { word: w.term })} onPress={() => props.onPick(w)} />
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

// ─── A language's word's links ────────────────────────────────────────────

export function WordLinks(props: { ctx: Ctx; term: KeyTermView; canEdit: boolean }) {
  const { ctx, term } = props;
  const org = ctx.org.state;
  const state = ctx.language.state;
  const words = useMemo(() => sharedKeyTerms(org?.sharedKeyTerms), [org]);
  const { links, suggestions } = useMemo(() => wordLinks(org, state, term.termId), [org, state, term.termId]);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Nothing to link to and nothing linked: the organization has no shared words yet.
  if (!words.some((w) => !w.archived) && !links.length) return null;
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('sharedWords.word.links')} />
      <LinkRows ctx={ctx} links={links} suggestions={suggestions} canEdit={props.canEdit} empty={t('sharedWords.word.noLinksOwn')}
        onOpen={(l) => setOpen(l.termId)} onAccept={(s) => void linkOwn(ctx, term.termId, s.word, true)} />
      {props.canEdit ? <GhostBtn label={t('sharedWords.word.linkShared')} icon="link" help={t('sharedWords.word.linkOwnWordHelp')} onPress={() => setPicking(true)} /> : null}
      {picking ? (
        <PickShared words={linkChoices(words, { except: links.map((l) => l.termId), query: '' })} title={t('sharedWords.pick.title', { word: term.term })}
          onClose={() => setPicking(false)} onPick={(w) => { setPicking(false); void linkOwn(ctx, term.termId, w, true); }} />
      ) : null}
      {open ? <LinkSheet ctx={ctx} a={term.termId} b={open} own onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

// ─── One link ─────────────────────────────────────────────────────────────

/**
 * One link: its two words, who linked them, the notes on it, a new note
 * and Remove link. `own`: `a` is the open language's word and `b` a shared
 * word (its notes may be voice notes); else both are shared words.
 */
function LinkSheet(props: { ctx: Ctx; a: string; b: string; own: boolean; onClose: () => void }) {
  const { ctx, a, b, own } = props;
  const org = ctx.org.state;
  const state = ctx.language.state;
  const shared = sharedKeyTerm(org?.sharedKeyTerms, b);
  const left = own ? (state?.keyTerms[a]?.term ?? '') : (sharedKeyTerm(org?.sharedKeyTerms, a)?.term ?? '');
  const notes = linkNotesOf(own ? state?.sharedLinks?.notes : org?.sharedKeyTerms?.notes, a, b);
  // Notes on links show where the language (or, between two shared words, the organization) shows them.
  const fields = keyTermFieldsFor(org?.keyTermFields, own ? state?.keyTermFields : null);
  const showNotes = keyTermFieldShown(fields, 'linkNotes');
  const canEdit = own ? ctx.session.canChange('fill_reference') || ctx.session.canChange('manage_reference') : mayEditShared(ctx);
  const [text, setText] = useState('');
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !!text.trim() || !!hash;
  async function addNote() {
    if (!ready || busy) return;
    setBusy(true);
    const message = t('sharedWords.toast.noted');
    const done = own
      ? await inLanguage(ctx, 'note key word link', () => commands(ctx.language.state!, indexesFor(ctx.language.state!)).noteKeyTermLink({ // i18n-ignore: log label
        commandId: newCommandId(ctx.session.actorId, randomUUID()), termId: a, sharedTermId: b, text, ...(hash ? { blobHash: hash } : {})
      }), message)
      : await inOrg(ctx, 'note shared key word link', () => ctx.org.append('v1.OrgKeyTermLinkNoted', { noteId: `on-${randomUUID()}`, termId: a, otherTermId: b, text: text.trim() }), message); // i18n-ignore: log label
    setBusy(false);
    if (done) { setText(''); setHash(null); }
  }
  async function remove() {
    if (busy) return;
    setBusy(true);
    const done = own
      ? await linkOwn(ctx, a, shared, false)
      : await inOrg(ctx, 'unlink shared key words', () => ctx.org.append('v1.OrgKeyTermLinked', { termId: a, otherTermId: b, linked: false }), t('sharedWords.toast.unlinked')); // i18n-ignore: log label
    setBusy(false);
    if (done) props.onClose();
  }
  const sharedSub = shared ? languageLabel(shared.language) : '';
  return (
    <Sheet visible title={t('sharedWords.link.title', { a: left, b: shared?.term ?? '' })} sub={sharedSub} onClose={props.onClose}
      footer={canEdit && showNotes ? <PrimaryBtn label={t('sharedWords.link.addNote')} help={t('sharedWords.link.addNoteHelp')} onPress={() => void addNote()} disabled={!ready} busy={busy} /> : undefined}>
      {shared && shared.gloss ? <Text style={txt.sm}>{shared.gloss}</Text> : null}
      {own && shared ? <SmallBtn label={t('sharedWords.link.open', { word: shared.term })} icon="right" help={t('sharedWords.link.openHelp')}
        onPress={() => { props.onClose(); ctx.go('shared_key_word', { termId: shared.termId, ...(ctx.language.languageId ? { languageId: ctx.language.languageId } : {}) }); }} /> : null}
      {showNotes ? (
        <>
          <SectionLabel label={t('keyWordFields.builtIn.linkNotes')} />
          {notes.length ? (
            <Group>
              {/* help-each: each note is another person's note on this link */}
              {notes.map((n, i) => (
                <View key={n.noteId} style={{ padding: space.md, gap: space.xs, borderBottomWidth: i < notes.length - 1 ? 1 : 0, borderColor: C.border }}>
                  <Text style={txt.xs}>{`${ctx.name(n.actorId)} · ${when(n.hlc)}`}</Text>
                  {n.text ? <Text style={txt.body}>{n.text}</Text> : null}
                  {n.blobHash ? <AudioClip language={ctx.language} hashes={[n.blobHash]} label={t('sharedWords.link.play')} /> : null}
                </View>
              ))}
            </Group>
          ) : <Card><Text style={txt.smMuted}>{t('sharedWords.link.noNotes')}</Text></Card>}
          {canEdit ? (
            <>
              {own ? <VoiceNote ctx={ctx} label={t('sharedWords.link.sayNote')} hash={hash} onChange={(h) => setHash(h)} /> : null}
              <Field testID="link-note" value={text} onChangeText={setText} placeholder={own ? t('sharedWords.link.orType') : t('sharedWords.link.type')} multiline autoCapitalize="sentences" />
            </>
          ) : null}
        </>
      ) : null}
      {canEdit ? <GhostBtn label={t('sharedWords.link.remove')} icon="trash" tone="red" help={t('sharedWords.link.removeHelp')} onPress={() => void remove()} /> : null}
    </Sheet>
  );
}

// ─── The writes ───────────────────────────────────────────────────────────

/** Link the open language's word to a shared word, or take the link off. */
function linkOwn(ctx: Ctx, termId: string, shared: SharedKeyTerm | null, linked: boolean): Promise<boolean> {
  const own = ctx.language.state?.keyTerms[termId]?.term ?? '';
  return inLanguage(ctx, 'link key word', () => commands(ctx.language.state!, indexesFor(ctx.language.state!)).linkSharedKeyTerm({ // i18n-ignore: log label
    commandId: newCommandId(ctx.session.actorId, randomUUID()), termId, sharedTermId: shared?.termId ?? '', linked
  }), linked ? t('sharedWords.toast.linked', { a: own, b: shared?.term ?? '' }) : t('sharedWords.toast.unlinked'));
}

async function inLanguage(ctx: Ctx, where: string, build: () => EventSpec[], message: string): Promise<boolean> {
  let specs: EventSpec[];
  try {
    if (!ctx.language.state) throw new Error('no language open'); // i18n-ignore: a fault, not a refusal
    specs = build();
  } catch (e) {
    ctx.toast(failureMessage(where, e), 'problem');
    return false;
  }
  if (specs.length === 0) return true;
  try {
    await ctx.act(specs, message);
    return true;
  } catch {
    // ctx.act has already said "Not saved" and why.
    return false;
  }
}

async function inOrg(ctx: Ctx, where: string, write: () => Promise<void>, message: string): Promise<boolean> {
  try {
    await write();
  } catch (e) {
    ctx.toast(t('common.notSaved', { reason: failureMessage(where, e) }), 'problem');
    return false;
  }
  ctx.toast(message);
  return true;
}
