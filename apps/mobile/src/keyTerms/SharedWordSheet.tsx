// A new shared word, or a change to one: its language, the word and what it
// means, or put it away (docs/decisions/2026-11-30-shared-key-words.md).
// Opened from a shared word's page (SharedParts.tsx) and from New on the list
// in two columns (WordColumns.tsx).
import { randomUUID } from 'expo-crypto';
import { languageInfo, type SharedKeyTerm } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { APP_CONTENT_LANGUAGES, readerLanguage } from '../reference/languages';
import { Chip, ChipWrap, Field, GhostBtn, PrimaryBtn, SectionLabel, Sheet } from '../ui/kit';
import { sharedLanguageChoices } from './sharedModel';
import { inOrg } from './sharedWrites';
import { SharedLanguageSearch } from './SharedLanguageSearch';
import { languageNameToWrite, sharedLanguageLabel } from './sharedLanguageNames';

/** A new shared word (its language, the word, what it means), or a change to one: the word and what it means, or put it away. */
export function SharedWordSheet(props: { ctx: Ctx; word: SharedKeyTerm | null; words: readonly SharedKeyTerm[]; onClose: () => void;
  /** A new word's language, chosen first (the list's column). */ language?: string;
  /** Remove from the list, on a word's own page: it writes and says so, true when it did. */ putAway?: () => Promise<boolean> }) {
  const { ctx, word } = props;
  const org = ctx.org.state;
  // The languages in use, the teams' and the reader's first; More languages shows the app's own languages too.
  const [more, setMore] = useState(false);
  // Another language: found in the language list or typed in (Caleb, 2026-12-03), then a chip like the others.
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<string[]>([]);
  const choices = useMemo(() => sharedLanguageChoices(props.words, [
    'eng', props.language, readerLanguage(), ...ctx.languages.map((l) => languageInfo(org, l.languageId)?.sourceCode), ...found, ...(more ? APP_CONTENT_LANGUAGES : [])
  ]), [props.words, props.language, ctx.languages, org, more, found]);
  const label = (code: string) => sharedLanguageLabel(org, code);
  const [language, setLanguage] = useState(word?.language ?? props.language ?? choices[0] ?? 'eng');
  const [term, setTerm] = useState(word?.term ?? '');
  const [gloss, setGloss] = useState(word?.gloss ?? '');
  const [busy, setBusy] = useState(false);
  const ready = !!term.trim() && (!word || term.trim() !== word.term || gloss.trim() !== word.gloss);
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    const termId = word?.termId ?? `sk-${randomUUID()}`;
    const done = await inOrg(ctx, 'save shared key word', async () => {
      // A language picked from the language list or typed in is named first, so every phone reads its name.
      const name = word ? null : languageNameToWrite(org, language);
      if (name) await ctx.org.append('v1.OrgKeyTermLanguageNamed', { language, name });
      await ctx.org.append('v1.OrgKeyTermDefined', { termId, language: word?.language ?? language, term: term.trim(), gloss: gloss.trim() });
    }, // i18n-ignore: log label
      word ? t('sharedWords.toast.saved', { word: term.trim() }) : t('sharedWords.toast.added', { word: term.trim() }));
    setBusy(false);
    if (done) props.onClose();
  }
  async function putAway() {
    if (!props.putAway || busy) return;
    setBusy(true);
    const done = await props.putAway();
    setBusy(false);
    if (done) props.onClose();
  }
  return (
    <Sheet visible title={word ? t('sharedWords.edit.title', { word: word.term }) : t('sharedWords.list.new')} sub={word ? label(word.language) : t('sharedWords.edit.newSub')}
      onClose={props.onClose} footer={<PrimaryBtn label={t('common.save')} help={t('sharedWords.edit.saveHelp')} onPress={() => void save()} disabled={!ready} busy={busy} />}>
      {word ? null : (
        <>
          <SectionLabel label={t('sharedWords.edit.language')} />
          <ChipWrap>
            {/* help-each: each chip is another language */}
            {choices.map((code) => <Chip key={code} label={label(code)} on={language === code} help={t('sharedWords.edit.languageHelp', { language: label(code) })} onPress={() => setLanguage(code)} />)}
            {more ? null : <Chip label={t('sharedWords.edit.more')} icon="plus" on={false} help={t('sharedWords.edit.moreHelp')} onPress={() => setMore(true)} />}
            <Chip label={t('reference.language.another')} icon="search" on={finding} help={t('sharedWords.language.anotherHelp')} onPress={() => setFinding(!finding)} />
          </ChipWrap>
          {finding ? (
            <SharedLanguageSearch choices={[]} selected={language} name={label} testID="shared-language"
              onPick={(code) => { setFound((cur) => (cur.includes(code) ? cur : [...cur, code])); setLanguage(code); setFinding(false); }} />
          ) : null}
        </>
      )}
      <Field testID="shared-term" value={term} onChangeText={setTerm} placeholder={t('sharedWords.edit.word')} help={t('sharedWords.edit.wordHelp')} />
      <Field testID="shared-gloss" value={gloss} onChangeText={setGloss} placeholder={t('sharedWords.edit.meaning')} help={t('sharedWords.edit.meaningHelp')} multiline autoCapitalize="sentences" />
      {word && props.putAway ? <GhostBtn label={t('sharedWords.edit.putAway')} icon="trash" tone="red" help={t('sharedWords.edit.putAwayHelp')} onPress={() => void putAway()} /> : null}
    </Sheet>
  );
}
