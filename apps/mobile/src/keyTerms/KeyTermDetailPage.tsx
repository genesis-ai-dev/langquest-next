// A key term's page (TERM-1..6): the screen's body (screens/config.tsx KeyTermDetail).
import {
  derivePassage, keyTermDefinition, keyTermFieldShown, keyTermFieldsFor, keyTermsFor, keyTermView, languageName, unitTitle,
  type KeyTermField, type KeyWordDoc
} from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import { TermExamples } from './TermExamples';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { Card, Disclosure, EmptyState, Field, GhostBtn, Group, Header, Ico, PrimaryBtn, Row, Screen, SectionLabel, Sheet, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { LookItUp } from '../helps/lazyDictionary';
import { when } from '../passage/passageView';
import { draftToTie } from '../study/keyTermDraft';
import { draftKey } from '../drafts/draftModel';
import { EMPTY_RENDERING, isRenderingDraft, type RenderingDraft } from '../drafts/editorDrafts';
import { useDraft } from '../drafts/useDraft';
import { C, space, TINT } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { VoiceNote } from '../recording/voiceNote';
import { noteIn } from '../recording/notePlace';
import { BibleChip, OthersSay, OwnWord, WhereItIs } from '../helps/helps';
import { AddWordSheet, ListWordSheet, type WordPlace } from '../helps/reference';
import { useKeyWordLists } from './useKeyWordLists';
import { ownTermId, ownWordOf, shortName, wordOfTermId, type KeyWordList } from './listsModel';
import { useWordPage, type WordPage } from './useWordPage';
import { useTermPassages } from './useTermPassages';
import { WordNotesSection, WordPassagesSection } from './WordPageSections';
import { WordChangeChoice, type WordChange } from './WordChangeChoice';
import { passagesToMark } from './keyMarksModel';
import { useKeyMarks } from './useKeyMarks';
import { AskAgainButton } from './AskAgain';
import { FieldEditor, FieldHistory, WordFields } from './lazyFields';
import { WordPictures } from './lazyPictures';
import { WordLinks } from './lazyShared';
import { plainMeaning } from './searchModel';
import { othersSay, bibleMissing } from '../helps/helpsModel';
import { bookOf } from '../recording/model';
import { useBible } from '../helps/useBible';
import { useOtherLanguageTerms } from '../reference/useOtherLanguageTerms';
import { HelpRow } from '../helpMode/helpBadge';
import { adjustDuringTake, adjustmentNote, adjustmentReady, termUsedIn, tieState, versionOfTake, termWords, isFiaTerm } from './model';
import { addKeyTermAudioEvents, adjustKeyTermEvents, linkKeyTermEvents } from './termCommands';
import { languageLabel } from '../reference/languages';
import { actCommand, listOf } from '../config/screenHelpers';

export function KeyTermDetailPage({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  // A key-word list's word opens here too (`listId`, `wordId`; decision 172): its own page once the team takes it.
  const { lists } = useKeyWordLists(ctx);
  const listPage = useMemo(() => {
    const list = lists.find((l) => l.itemId === ctx.params['listId']);
    const word = list?.words.find((w) => w.id === ctx.params['wordId']);
    return list && word ? { list, word } : null;
  }, [lists, ctx.params]);
  const taken = useMemo(() => (state && listPage ? ownWordOf(listPage.list, listPage.word, keyTermsFor(state)) : null), [state, listPage]);
  const termId = ctx.params['termId'] ?? taken?.termId ?? '';
  const unitId = ctx.params['unitId'];
  const term = useMemo(() => (state ? keyTermView(state, termId) : null), [state, termId]);
  const languageId = ctx.language.languageId;
  const passage = useMemo(() => (state && unitId && state.units[unitId] ? derivePassage(state, unitId, indexesFor(state)) : null), [state, unitId]);
  // The versions that tied the term in, and those its changes were made during, may be in passages not in memory (decisions.md 143).
  const uses = useTermPassages(ctx, termId, term);
  const usedIn = useMemo(() => (uses ? termUsedIn(uses, termId) : []), [uses, termId]);
  const [adjusting, setAdjusting] = useState(false);
  // A new rendering, or a change and why, is kept on this phone as it is made, there when the sheet opens again (decision 127).
  const adjust = useDraft<RenderingDraft>(languageId ? draftKey('word', ctx.session.actorId, languageId, 'adjust', termId) : null, EMPTY_RENDERING, isRenderingDraft);
  const { rendering, context, note, hash } = adjust.value;
  const change = (patch: Partial<RenderingDraft>) => adjust.set((d) => ({ ...d, ...patch }));
  // A new word beside older ones is said instead of one of them or as well (docs/decisions/2026-12-02-key-word-change-flags.md).
  const [replaces, setReplaces] = useState<WordChange>(null);
  const [busy, setBusy] = useState(false);
  const why = ctx.details(`term:${termId}:why`);
  const marks = useKeyMarks(ctx);
  // Opened on a passage: the word in its verses, in a Bible you choose, and how the
  // organization's other languages say it, before this language's own (demo ADR-042).
  const bible = useBible(ctx, passage ? passage.unitId : null, languageId, {});
  const others = useOtherLanguageTerms(ctx, !!term);
  const say = useMemo(() => (term ? othersSay(others.languages, term) : []), [others.languages, term]);
  // A word the team made from a key-word list's word shows the list's meaning too (decision 172).
  const [listWord, setListWord] = useState<KeyWordDoc | null>(null);
  const fromList = useMemo(() => (term ? wordOfTermId(lists, term.termId) : null) ?? listPage, [term, lists, listPage]);
  // Every passage it is in, and the notes and reviews about it (decision 172).
  const page = useWordPage(ctx, { term, from: fromList, uses: usedIn });
  // The fields its language shows (docs/decisions/2026-11-30-key-word-fields.md), and the one being set.
  const fields = useMemo(() => keyTermFieldsFor(ctx.org.state?.keyTermFields, state?.keyTermFields), [ctx.org.state, state]);
  const allTerms = useMemo(() => (state ? keyTermsFor(state) : []), [state]);
  const [editing, setEditing] = useState<KeyTermField | null>(null);
  const olderWords = useMemo(() => (term ? termWords(term, [], () => null) : []), [term]);
  const openPassage = (p: { unitId: string; takeId: string | null }) => (p.takeId
    ? ctx.go('version_detail', { unitId: p.unitId, languageId: ctx.language.languageId, takeId: p.takeId })
    : ctx.go('passage_record', { unitId: p.unitId, languageId: ctx.language.languageId }));

  if (state && !term && listPage) {
    return <ListWordPage ctx={ctx} list={listPage.list} word={listPage.word} page={page} onOpen={openPassage} pictures={keyTermFieldShown(fields, 'picture')} />;
  }
  if (!state || !term) {
    return <Screen header={<Header title={t('config.keyTerm.title')} onBack={ctx.back} />}><EmptyState icon="book" title={state ? t('config.keyTerm.gone') : t('common.loading')} /></Screen>;
  }
  const language = languageName(ctx.org.state, languageId);
  const canEdit = ctx.session.can('fill_reference') || ctx.session.can('manage_reference');
  // The draft this person has open, never the passage's first draft by anyone (STUDY-025, decision 83).
  const draftTakeId = draftToTie(passage, ctx.session.actorId, ctx.params['draftId']);
  const { canTie, isLinked } = tieState(state, termId, draftTakeId, ctx.params['takeId'], { translate: ctx.session.can('translate'), edit: canEdit });
  const passageLabel = passage ? unitTitle(state, passage.unitId) : null;
  const adjustments = [...term.adjustments].reverse();
  const versionOf = (takeId?: string) => versionOfTake(uses ?? state, takeId);
  const openVersion = (v: { unitId: string; takeId: string }) => ctx.go('version_detail', { unitId: v.unitId, languageId, takeId: v.takeId });

  async function tie() {
    if (!draftTakeId || isLinked || busy) return;
    setBusy(true);
    await actCommand(ctx, 'tie key term', () => linkKeyTermEvents(state!, ctx.session.actorId, draftTakeId, [termId]), // i18n-ignore: log label
      t('config.keyTerm.tied', { term: term!.term }));
    setBusy(false);
  }

  const choosing = !!rendering.trim() && olderWords.length > 0;
  async function addAdjustment() {
    if (!canEdit || busy || !adjustmentReady(note, hash) || (choosing && replaces === null)) return;
    const duringTakeId = adjustDuringTake(draftTakeId, passage);
    const instead = choosing && replaces ? replaces : null;
    setBusy(true);
    const saved = await actCommand(ctx, 'adjust key term', () => adjustKeyTermEvents(state!, ctx.session.actorId, { // i18n-ignore: log label
      termId, rendering, context, note,
      // "Instead of": the versions the page lists that may say the older word get a key mark.
      ...(instead ? {
        replacesWordId: instead,
        unitIds: passagesToMark(state!, { termId, replacedWordId: instead, passages: page.passages, uses: usedIn, latest: (u) => ctx.language.lines.get(u).latest })
      } : {}),
      ...(hash ? { blobHash: hash } : {}), ...(duringTakeId ? { duringTakeId } : {}),
      // TERM-5: an adjustment made while drafting ties the term to the draft.
      ...(canTie && !isLinked && draftTakeId ? { tieToTakeId: draftTakeId } : {})
    }), rendering.trim() ? t('config.keyTerm.added', { rendering: rendering.trim() }) : t('config.keyTerm.changeRecorded'));
    if (saved) {
      adjust.set(EMPTY_RENDERING);
      setReplaces(null);
      await adjust.clear();
      setAdjusting(false);
    }
    setBusy(false);
  }

  async function saveExample(hash: string, durationMs: number, wayId: string) {
    setBusy(true);
    const duringTakeId = adjustDuringTake(draftTakeId, passage);
    await actCommand(ctx, 'record key term example', () => addKeyTermAudioEvents(state!, ctx.session.actorId, termId, hash, durationMs, wayId, duringTakeId), // i18n-ignore: log label
      t('config.keyTerm.exampleSaved'));
    setBusy(false);
  }

  const scopeTitles = term.unitScope.map((u) => unitTitle(state, u));
  const voice = [...term.adjustments].reverse().find((a) => a.blobHash)?.blobHash;
  const definition = fields.find((f) => f.fieldId === 'definition');
  const meaning = definition?.shown ? keyTermDefinition(term) : '';
  const history = keyTermFieldShown(fields, 'history');
  return (
    <Screen header={<Header title={term.term} sub={isFiaTerm(term) ? t('config.keyTerm.fiaSub', { language }) : t('config.keyTerm.sub', { language })} onBack={ctx.back} />}>
      <Card style={{ backgroundColor: C.light }} onPress={canEdit && definition?.shown ? () => setEditing(definition) : undefined}
        accessibilityLabel={t('keyWordFields.builtIn.definition')} help={t('keyWordFields.word.setHelp', { name: t('keyWordFields.builtIn.definition') })}>
        {definition?.shown ? <Text style={txt.body}>{meaning || t('config.keyTerm.noMeaning')}</Text> : null}
        <Text style={[txt.xsStrong, { color: C.primary }]}>{scopeTitles.length ? t('config.keyTerm.appearsIn', { places: listOf(scopeTitles) }) : t('config.keyTerm.everyPassage')}</Text>
      </Card>
      {/* The pictures and videos the key-word list it was made from has for it (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md). */}
      {fromList && keyTermFieldShown(fields, 'picture') ? <WordPictures ctx={ctx} media={fromList.word.media} source={fromList.list.source} /> : null}

      {/* The team's dictionaries' articles for the word (decision 2026-12-07). */}
      <LookItUp ctx={ctx} termId={term.termId} term={term.term} />
      {passageLabel ? (
        <WhereItIs rows={bible.rows} book={bookOf(passageLabel)} word={term.term} bibleName={bible.option?.abbreviation ?? ''} missing={bibleMissing(bible)}
          chip={<BibleChip ctx={ctx} bible={bible} />} />
      ) : null}
      <OthersSay ctx={ctx} items={say} loading={others.loading} word={term.term} />

      {canTie ? (
        <Card onPress={isLinked ? undefined : () => void tie()} accessibilityLabel={isLinked ? t('config.keyTerm.tiedToDraft') : t('config.keyTerm.tieToDraft')}
          help={t('config.keyTerm.tieHelp')}
          style={isLinked ? { backgroundColor: TINT.green } : { borderStyle: 'dashed', borderWidth: 1.5, borderColor: `${C.primary}99` }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={[styles.tieIcon, { backgroundColor: isLinked ? C.green : C.primary }]}>
              <Ico name={isLinked ? 'check' : 'link'} size={20} color={C.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[txt.body, { fontWeight: '700', color: isLinked ? TINT.greenText : C.dark }]}>{isLinked ? t('config.keyTerm.tiedToDraft') : t('config.keyTerm.tieToDraft')}</Text>
              <Text style={[txt.sm, { color: isLinked ? TINT.greenText : C.muted }]}>
                {isLinked ? t('config.keyTerm.tiedBody') : t('config.keyTerm.tieBody', { passage: passageLabel ?? '' })}
              </Text>
            </View>
          </View>
        </Card>
      ) : null}

      <SectionLabel label={t('config.keyTerm.inLanguage', { language })} />
      {term.renderings.length === 0 && !voice ? (
        <Card onPress={canEdit ? () => setAdjusting(true) : undefined} accessibilityLabel={t('config.keyTerm.noRendering')}
          help={t('config.keyTerm.addRenderingHelp', { language })} style={{ backgroundColor: TINT.amber, borderStyle: 'dashed', borderWidth: 1.5, borderColor: `${C.amber}99` }}>
          <Text style={[txt.body, { fontWeight: '700', color: TINT.amberText }]}>{t('config.keyTerm.noRendering')}</Text>
          <Text style={[txt.sm, { color: TINT.amberText }]}>{t('config.keyTerm.addHow', { language })}</Text>
        </Card>
      ) : (
        <Group>
          {/* The word as the team said it (the recorder's Say yours), when it was said. */}
          {voice ? <View style={term.renderings.length > 0 ? styles.rowBorder : null}><OwnWord ctx={ctx} hash={voice} term={term.term} /></View> : null}
          {term.renderings.map((r, i) => (
            <View key={r.renderingId} style={[styles.rendering, i < term.renderings.length - 1 && styles.rowBorder]}>
              <Text style={[txt.h3, { color: C.primary }]}>{r.rendering}</Text>
              {r.context ? <Text style={txt.sm}>{r.context}</Text> : null}
            </View>
          ))}
        </Group>
      )}
      {canEdit ? <GhostBtn label={term.renderings.length ? t('config.keyTerm.adjustOrAdd') : t('config.keyTerm.addRendering')} icon="edit"
        help={t('config.keyTerm.adjustHelp', { language })} onPress={() => setAdjusting(true)} /> : null}

      <WordFields ctx={ctx} term={term} fields={fields} terms={allTerms} {...(canEdit ? { onEdit: setEditing } : {})} />
      {/* Its links to the organization's shared words, and the links a chain suggests (docs/decisions/2026-11-30-shared-key-words.md). */}
      <WordLinks ctx={ctx} term={term} canEdit={canEdit} />

      {keyTermFieldShown(fields, 'recording') && (canEdit || term.audioRenderings.length) ? (
        <TermExamples ctx={ctx} language={language} term={term} canRecord={canEdit} busy={busy}
          onRecorded={(hash, durationMs, wayId) => void saveExample(hash, durationMs, wayId)}
          versionOf={(takeId) => versionOf(takeId)} onOpen={openVersion} />
      ) : null}

      <WordPassagesSection ctx={ctx} passages={page.passages} own loading={page.loading} listName={fromList ? shortName(fromList.list) : null} onOpen={openPassage}
        marks={marks} termId={termId} askAgain={(units) => <AskAgainButton ctx={ctx} unitIds={units} />} />
      {keyTermFieldShown(fields, 'notes') ? (
        <WordNotesSection ctx={ctx} notes={page.notes}
          onOpen={(w) => openPassage({ unitId: w.unitId, takeId: w.note.onTakeId ?? null })} />
      ) : null}
      {fromList && listWord ? (
        <ListWordSheet ctx={ctx} list={fromList.list} word={listWord} onClose={() => setListWord(null)}
          place={passage ? { languageId: languageId ?? '', language, unitId: passage.unitId, title: passageLabel ?? '', p: passage } : { languageId: languageId ?? '', language, unitId: null, title: '', p: null }} />
      ) : null}

      {(history && (adjustments.length || term.fields.history.length)) || fromList ? <SectionLabel label={t('config.keyTerm.details')} /> : null}
      {history && adjustments.length ? (
        <Disclosure icon="history" title={t('config.keyTerm.why')} open={why.open} onToggle={why.onToggle}
          summary={`${t('config.keyTerm.changes', { count: adjustments.length })} · ${t('config.keyTerm.latestBy', { name: ctx.name(adjustments[0]!.actorId), when: when(adjustments[0]!.hlc) })}`}>
          {adjustments.map((a, i) => {
            const v = versionOf(a.duringTakeId);
            return (
              <HelpRow key={a.adjustmentId} of="keyTerm.adjustment">
                <View style={[styles.adjustment, i < adjustments.length - 1 && styles.rowBorder]}>
                  <Text style={txt.xs}>{ctx.name(a.actorId)} · {when(a.hlc)}{v ? ` · ${v.title}` : ''}</Text>
                  <Text style={txt.sm}>{adjustmentNote(a.note)}</Text>
                  {a.blobHash ? <AudioClip language={ctx.language} hashes={[a.blobHash]} label={t('config.keyTerm.playExplanation')} /> : null}
                  {v && v.n !== null ? <SmallBtn label={t('config.keyTerm.openVersion', { n: v.n })} icon="mic" help={t('config.keyTerm.openVersionHelp')} onPress={() => openVersion(v)} /> : null}
                </View>
              </HelpRow>
            );
          })}
        </Disclosure>
      ) : null}
      {history ? <FieldHistory ctx={ctx} term={term} fields={fields} terms={allTerms} /> : null}
      {fromList ? (
        <Group>
          <Row icon="key" iconColor={TINT.amberText} iconBg={TINT.amber} label={t('keyTerms.page.fromList', { name: shortName(fromList.list) })}
            sub={t('keyTerms.page.fromListSub', { name: shortName(fromList.list) })} help={t('keyTerms.page.fromListHelp', { name: shortName(fromList.list) })}
            onPress={() => setListWord(fromList.word)} last />
        </Group>
      ) : null}
      {editing ? <FieldEditor ctx={ctx} term={term} field={editing} terms={allTerms} onClose={() => setEditing(null)} /> : null}
      <Sheet visible={adjusting} title={t('config.keyTerm.adjustTitle', { language, term: term.term })} onClose={() => setAdjusting(false)}
        sub={canTie ? t('config.keyTerm.adjustSubTie', { passage: passageLabel ?? '' }) : t('config.keyTerm.adjustSub')}
        action={<SavedMark status={adjust.status} help={t('saved.draftHelp')} />}
        footer={<PrimaryBtn label={t('reference.keyWords.addYourWord')} help={t('config.keyTerm.saveHelp')} onPress={() => void addAdjustment()} disabled={!adjustmentReady(note, hash) || (choosing && replaces === null)} busy={busy} />}>
        <Field help={t('help.stock.termRendering')} value={rendering} onChangeText={(v) => change({ rendering: v })} placeholder={t('config.keyTerm.newRendering')} />
        {choosing ? <WordChangeChoice ctx={ctx} words={olderWords} value={replaces} onChange={setReplaces} /> : null}
        {rendering.trim() ? <Field help={t('help.stock.termWhen')} value={context} onChangeText={(v) => change({ context: v })} placeholder={t('config.keyTerm.whenToUse')} multiline autoCapitalize="sentences" /> : null}
        {passage ? <VoiceNote ctx={ctx} label={t('config.keyTerm.sayWhy')} hash={hash} at={noteIn(adjust)} onChange={(h) => change({ hash: h })} /> : null}
        <Field help={t('help.stock.termWhy')} value={note} onChangeText={(v) => change({ note: v })} placeholder={passage ? t('config.keyTerm.orTypeWhy') : t('config.keyTerm.typeWhy')} multiline autoCapitalize="sentences" />
      </Sheet>
    </Screen>
  );
}

/**
 * A key-word list's word the team has not taken (decision 172; mock
 * "key-word-page" 3): what the list says it means, Add to our key words at
 * the top, and every passage the list links it to, recorded or not. Once it
 * is added, the word's own page takes its place.
 */
function ListWordPage(props: { ctx: Ctx; list: KeyWordList; word: KeyWordDoc; page: WordPage; onOpen: (p: { unitId: string; takeId: string | null }) => void; pictures: boolean }) {
  const { ctx, list, word } = props;
  const languageId = ctx.language.languageId ?? '';
  const language = languageName(ctx.org.state, languageId);
  const canEdit = ctx.session.can('fill_reference') || ctx.session.can('manage_reference');
  const [sheet, setSheet] = useState<'add' | 'meaning' | null>(null);
  const place: WordPlace = { languageId, language, unitId: null, title: '', p: null };
  const name = shortName(list);
  return (
    <Screen header={<Header title={word.term} sub={t('keyTerms.sheet.sub', { name, language: languageLabel(list.language) })} onBack={ctx.back} />}>
      <Card style={{ backgroundColor: C.light }}>
        <Text style={txt.body}>{word.gloss || plainMeaning(word.body) || t('config.keyTerm.noMeaning')}</Text>
      </Card>
      {props.pictures ? <WordPictures ctx={ctx} media={word.media} source={list.source} /> : null}
      <View style={{ gap: space.sm }}>
        {canEdit ? <PrimaryBtn label={t('keyTerms.sheet.add')} icon="plus" help={t('keyTerms.sheet.addHelp', { language, name })} onPress={() => setSheet('add')} /> : null}
        <Text style={[txt.smMuted, { textAlign: 'center' }]}>{t('keyTerms.page.notOurs', { language })}</Text>
      </View>
      <WordPassagesSection ctx={ctx} passages={props.page.passages} own={false} loading={props.page.loading} listName={name} onOpen={props.onOpen} />
      <Group>
        <Row icon="key" iconColor={TINT.amberText} iconBg={TINT.amber} label={t('keyTerms.page.fromList', { name })}
          sub={t('keyTerms.page.fromListSub', { name })} help={t('keyTerms.page.fromListHelp', { name })} onPress={() => setSheet('meaning')} last />
      </Group>
      {sheet === 'add' ? (
        <AddWordSheet ctx={ctx} v={place} draftTakeId={undefined} bibleName="" onClose={() => setSheet(null)}
          prefill={{ term: word.term, gloss: word.gloss, taken: { termId: ownTermId(list, word), term: word.term } }} />
      ) : null}
      {sheet === 'meaning' ? <ListWordSheet ctx={ctx} list={list} word={word} place={place} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  rendering: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 4, backgroundColor: C.card },
  adjustment: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  tieIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }
});
