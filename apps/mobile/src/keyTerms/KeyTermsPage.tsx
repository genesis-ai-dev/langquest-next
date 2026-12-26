// Key terms (TERM-1..6): the screen's body (screens/config.tsx KeyTerms).
import { derivePassage, keyTermsFor, languageName, unitTitle, type KeyTermView, type KeyWordDoc } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { EmptyState, Field, Header, PrimaryBtn, Row, Screen, SearchField, SectionLabel, Sheet, SmallBtn } from '../ui/kit';
import { useOpenDetail } from '../ui/useLayout';
import { draftKey } from '../drafts/draftModel';
import { isTermDraft } from '../drafts/editorDrafts';
import { useDraft } from '../drafts/useDraft';
import { sourceText } from '../passage/scripture';
import { C, TINT } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { ListWordSheet, type WordPlace } from '../helps/reference';
import { useKeyWordLists } from './useKeyWordLists';
import { KeyWordChips, KeyWordFinder } from './KeyWordFinder';
import { wordOfTermId, type KeyWordList } from './listsModel';
import type { KeyWordFilter } from './searchModel';
import { addedByTeam, EMPTY_TERM_DRAFT, groupTerms, ourWord, termDraftReady, type TermDraft, isFiaTerm, termsInPassage } from './model';
import { OurWordPill } from './KeyTermTiles';
import { defineKeyTermEvents } from './termCommands';
import { actCommand, withCount } from '../config/screenHelpers';
import { Capped, Intro } from '../config/configParts';

/** A key word's row: its word, the team's words (or that it was only said, with a pill that plays it, Caleb 2026-12-11), or none yet in amber. */
function TermRow(props: { ctx: Ctx; term: KeyTermView; language: string; onPress: () => void; last: boolean }) {
  const { term } = props;
  const word = ourWord(term);
  const has = word.kind !== 'none';
  const written = term.renderings.map((r) => r.rendering.trim()).filter(Boolean);
  const beside = useOpenDetail();
  return (
    <Row icon="book" iconColor={has ? C.primary : TINT.amberText} iconBg={has ? undefined : TINT.amber}
      label={term.term} badge={isFiaTerm(term) ? 'FIA' : undefined}
      sub={word.kind === 'text' ? written.join(' · ') : word.kind === 'voice' ? t('keyTerms.tiles.recorded') : t('config.keyTerms.noLanguageRendering', { language: props.language })}
      help={isFiaTerm(term) ? t('config.keyTerms.openFiaTermHelp') : t('config.keyTerms.openTermHelp')}
      {...(word.kind === 'voice' ? { action: <OurWordPill ctx={props.ctx} term={term} hash={word.voice} /> } : {})}
      onPress={props.onPress} last={props.last} current={beside?.screen === 'key_term_detail' && beside.params['termId'] === term.termId} />
  );
}

export function KeyTermsPage({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const languageId = ctx.language.languageId;
  const unitId = ctx.params['unitId'];
  const takeId = ctx.params['takeId'];
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  // A new term is kept on this phone as it is typed, there when the sheet opens again (decision 127); Add Term adds it.
  const termDraft = useDraft<TermDraft>(languageId ? draftKey('word', ctx.session.actorId, languageId, 'new-term', unitId) : null, EMPTY_TERM_DRAFT, isTermDraft);
  const draft = termDraft.value;
  const setDraft = termDraft.set;
  const [busy, setBusy] = useState(false);
  const terms = useMemo(() => (state ? keyTermsFor(state) : []), [state]);
  const here = useMemo(() => (state && unitId && state.units[unitId] ? termsInPassage(state, terms, unitId, sourceText(state, unitId)) : new Set<string>()), [state, terms, unitId]);
  const canAdd = ctx.session.can('fill_reference') || ctx.session.can('manage_reference');
  // One search across the team's words and every key-word list it uses (decision 172).
  const { lists } = useKeyWordLists(ctx);
  const [filter, setFilter] = useState<KeyWordFilter>('all');
  const [opened, setOpened] = useState<{ list: KeyWordList; word: KeyWordDoc } | null>(null);
  const beside = useOpenDetail();
  if (!state || !languageId) {
    return <Screen header={<Header title={t('config.keyTerms.title')} onBack={ctx.back} />}><EmptyState icon="book" title={state ? t('config.keyTerms.chooseLanguage') : t('common.loading')} /></Screen>;
  }
  const language = languageName(ctx.org.state, languageId);
  // The words the team made itself come first, newest first, in their own group (Caleb, 2026-12-11).
  const added = addedByTeam(terms, (id) => !!wordOfTermId(lists, id));
  const addedIds = new Set(added.map((x) => x.termId));
  const { inPassage, rest } = groupTerms(terms.filter((x) => !addedIds.has(x.termId)), here, q);
  const open = (term: KeyTermView) => ctx.go('key_term_detail', { termId: term.termId, languageId, ...(unitId ? { unitId } : {}), ...(takeId ? { takeId } : {}) });
  // The team's words grouped as before, unless a search is typed or one list is chosen.
  const grouped = !q.trim() && (filter === 'all' || filter === 'ours');
  // Where a list's word is added from here: the passage this was opened on, else none.
  const placeOf = (): WordPlace => (unitId && state.units[unitId]
    ? { languageId, language, unitId, title: unitTitle(state, unitId), p: derivePassage(state, unitId, indexesFor(state)) }
    : { languageId, language, unitId: null, title: '', p: null });

  async function add() {
    if (!state || busy || !termDraftReady(draft)) return;
    setBusy(true);
    // TERM-6: the concept, its first rendering, and that as its first adjustment (who, when, which passage).
    const saved = await actCommand(ctx, 'add key term', () => defineKeyTermEvents(state, ctx.session.actorId, draft, unitId), // i18n-ignore: log label
     t('config.keyTerms.added', { term: draft.term.trim() }));
    if (saved) {
      setDraft(EMPTY_TERM_DRAFT);
      await termDraft.clear();
      setAdding(false);
    }
    setBusy(false);
  }

  return (
    <Screen header={<Header title={t('config.keyTerms.title')} sub={unitId && state.units[unitId] ? `${unitTitle(state, unitId)} · ${language}` : t('config.languageRenderings', { language })} onBack={ctx.back}
      action={canAdd ? <SmallBtn label={t('config.keyTerms.newTerm')} icon="plus" help={t('config.keyTerms.newTermHelp', { language })} onPress={() => setAdding(true)} /> : undefined} />}>
      <SearchField value={q} onChangeText={setQ} placeholder={t('config.keyTerms.search')} help={lists.length ? t('keyTerms.search.help') : undefined} />
      {lists.length ? <KeyWordChips lists={lists} filter={filter} onFilter={setFilter} /> : null}
      {!grouped ? null : terms.length === 0 ? (
        filter === 'all' && lists.length ? null : <EmptyState icon="book" title={t('config.keyTerms.empty')} sub={canAdd ? t('config.keyTerms.emptySubCanAdd') : t('config.keyTerms.emptySub')} />
      ) : (
        <>
          {added.length > 0 ? (
            <>
              <SectionLabel label={withCount(t('keyTerms.lists.added'), added.length)} />
              <Capped items={added} render={(term, last) => <TermRow key={term.termId} ctx={ctx} term={term} language={language} onPress={() => open(term)} last={last} />} />
            </>
          ) : null}
          {inPassage.length > 0 ? (
            <>
              <SectionLabel label={withCount(t('config.keyTerms.inPassage'), inPassage.length)} />
              <Capped items={inPassage} render={(term, last) => <TermRow key={term.termId} ctx={ctx} term={term} language={language} onPress={() => open(term)} last={last} />} />
            </>
          ) : null}
          {added.length && !inPassage.length && !rest.length ? null : (
            <>
              <SectionLabel label={withCount(inPassage.length || added.length ? t('config.keyTerms.otherTerms') : t('config.keyTerms.allTerms'), rest.length)} />
              <Capped items={rest} empty={q ? t('common.nothingMatches', { query: q }) : t('config.keyTerms.noOther')} render={(term, last) => <TermRow key={term.termId} ctx={ctx} term={term} language={language} onPress={() => open(term)} last={last} />} />
            </>
          )}
        </>
      )}
      <KeyWordFinder ctx={ctx} terms={terms} lists={lists} query={q} filter={filter} language={language} onOpenOwn={open}
        onOpenWord={(list, word) => setOpened({ list, word })}
        currentTermId={beside?.screen === 'key_term_detail' ? beside.params['termId'] : undefined} />
      <Intro>{t('config.keyTerms.intro', { language })}</Intro>
      {opened ? (
        <ListWordSheet ctx={ctx} list={opened.list} word={opened.word} place={placeOf()} onClose={() => setOpened(null)}
          onPage={(word) => { setOpened(null); ctx.go('key_term_detail', { languageId, listId: opened.list.itemId, wordId: word.id, ...(unitId ? { unitId } : {}), ...(takeId ? { takeId } : {}) }); }} />
      ) : null}

      <Sheet visible={adding} title={t('config.keyTerms.newKeyTerm')} sub={t('config.keyTerms.newSub', { language })} onClose={() => setAdding(false)}
        action={<SavedMark status={termDraft.status} help={t('saved.draftHelp')} />}
        footer={<PrimaryBtn help={t('help.stock.saveTerm')} label={t('config.keyTerms.addTerm')} onPress={() => void add()} disabled={!termDraftReady(draft)} busy={busy} />}>
        <Field help={t('help.stock.termWord')} value={draft.term} onChangeText={(v) => setDraft({ ...draft, term: v })} placeholder={t('config.keyTerms.termPlaceholder')} />
        <Field help={t('help.stock.keyMeaning')} value={draft.gloss} onChangeText={(v) => setDraft({ ...draft, gloss: v })} placeholder={t('config.keyTerms.meaningPlaceholder')} autoCapitalize="sentences" />
        <Field value={draft.rendering} onChangeText={(v) => setDraft({ ...draft, rendering: v })} placeholder={t('config.keyTerms.renderingPlaceholder', { language })}
          help={t('config.keyTerms.renderingHelp', { language })} />
        <Field help={t('help.stock.termContext')} value={draft.context} onChangeText={(v) => setDraft({ ...draft, context: v })} placeholder={t('config.keyTerms.contextPlaceholder')} multiline autoCapitalize="sentences" />
      </Sheet>
    </Screen>
  );
}
