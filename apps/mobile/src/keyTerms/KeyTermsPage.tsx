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
import type { KeyWordList } from './listsModel';
import type { KeyWordFilter } from './searchModel';
import { EMPTY_TERM_DRAFT, groupTerms, termDraftReady, type TermDraft } from './model';
import { defineKeyTermEvents } from '../config/configCommands';
import { isFiaTerm, termsInPassage } from '../config/model';
import { actCommand, withCount } from '../config/screenHelpers';
import { Capped, Intro } from '../config/configParts';

function TermRow(props: { term: KeyTermView; language: string; onPress: () => void; last: boolean }) {
  const { term } = props;
  const has = term.renderings.length > 0;
  const beside = useOpenDetail();
  return (
    <Row icon="book" iconColor={has ? C.primary : TINT.amberText} iconBg={has ? undefined : TINT.amber}
      label={term.term} badge={isFiaTerm(term) ? 'FIA' : undefined}
      sub={has ? term.renderings.map((r) => r.rendering).join(' · ') : t('config.keyTerms.noLanguageRendering', { language: props.language })}
      help={isFiaTerm(term) ? t('config.keyTerms.openFiaTermHelp') : t('config.keyTerms.openTermHelp')}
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
  const { inPassage, rest } = groupTerms(terms, here, q);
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
          {inPassage.length > 0 ? (
            <>
              <SectionLabel label={withCount(t('config.keyTerms.inPassage'), inPassage.length)} />
              <Capped items={inPassage} render={(term, last) => <TermRow key={term.termId} term={term} language={language} onPress={() => open(term)} last={last} />} />
            </>
          ) : null}
          <SectionLabel label={withCount(inPassage.length ? t('config.keyTerms.otherTerms') : t('config.keyTerms.allTerms'), rest.length)} />
          <Capped items={rest} empty={q ? t('common.nothingMatches', { query: q }) : t('config.keyTerms.noOther')} render={(term, last) => <TermRow key={term.termId} term={term} language={language} onPress={() => open(term)} last={last} />} />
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
        footer={<PrimaryBtn label={t('config.keyTerms.addTerm')} onPress={() => void add()} disabled={!termDraftReady(draft)} busy={busy} />}>
        <Field value={draft.term} onChangeText={(v) => setDraft({ ...draft, term: v })} placeholder={t('config.keyTerms.termPlaceholder')} />
        <Field value={draft.gloss} onChangeText={(v) => setDraft({ ...draft, gloss: v })} placeholder={t('config.keyTerms.meaningPlaceholder')} autoCapitalize="sentences" />
        <Field value={draft.rendering} onChangeText={(v) => setDraft({ ...draft, rendering: v })} placeholder={t('config.keyTerms.renderingPlaceholder', { language })}
          help={t('config.keyTerms.renderingHelp', { language })} />
        <Field value={draft.context} onChangeText={(v) => setDraft({ ...draft, context: v })} placeholder={t('config.keyTerms.contextPlaceholder')} multiline autoCapitalize="sentences" />
      </Sheet>
    </Screen>
  );
}
