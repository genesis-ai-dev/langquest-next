// A new shared word, or a change to one: its language, the word said or
// typed or both (a language with no writing has only the recording), and what it means, or put it away
// (docs/decisions/2026-11-30-shared-key-words.md; its recording,
// docs/decisions/2026-12-03-shared-key-words-are-recorded.md). Opened from a
// shared word's page (SharedParts.tsx), and from New and + on the list in two
// columns (WordColumns.tsx).
import { randomUUID } from 'expo-crypto';
import { defineSharedKeyTerm, languageInfo, nameSharedLanguage, type SharedKeyTerm, type SharedKeyTermRecording } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { APP_CONTENT_LANGUAGES, readerLanguage } from '../reference/languages';
import { VoiceNote } from '../recording/voiceNote';
import { Chip, ChipWrap, Field, GhostBtn, PrimaryBtn, SectionLabel, Sheet } from '../ui/kit';
import { SharedWordClip } from './SharedWordPlay';
import { sharedWordName, wordName } from './sharedName';
import { sharedLanguageChoices } from './sharedModel';
import { inOrg } from './keyMarkWrites';
import { appendOrgSpecs } from '../org/orgCommands';
import { SharedLanguageSearch } from './SharedLanguageSearch';
import { languageNameToWrite, sharedLanguageLabel } from './sharedLanguageNames';

/** A new shared word (its language, the word, what it means), or a change to one: the word and what it means, or put it away. */
export function SharedWordSheet(props: { ctx: Ctx; word: SharedKeyTerm | null; words: readonly SharedKeyTerm[]; onClose: () => void;
  /** A new word's language, chosen first (the list's column). */ language?: string;
  /** A new word's language may not be changed: + on a row adds a word to the column on the right. */ languageFixed?: boolean;
  /** A new word as typed so far (+ on a row: what was typed in its search). */ term?: string;
  /** After a new word is saved (+ on a row links it). */ onAdded?: (word: SharedKeyTerm) => Promise<void> | void;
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
  const [term, setTerm] = useState(word?.term ?? props.term ?? '');
  const [gloss, setGloss] = useState(word?.gloss ?? '');
  // The word said: the one it has, one recorded here, or none.
  const [recording, setRecording] = useState<SharedKeyTermRecording | null>(word?.recording ?? null);
  const [busy, setBusy] = useState(false);
  const said = (recording?.blobHash ?? '') !== (word?.recording?.blobHash ?? '');
  const typed = !word || term.trim() !== word.term || gloss.trim() !== word.gloss;
  // Typed, said, or both: a word in a language with no writing is only said.
  const ready = (!!term.trim() || !!recording) && (typed || said);
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    const termId = word?.termId ?? `sk-${randomUUID()}`;
    const saved: SharedKeyTerm = { termId, language: word?.language ?? language, term: term.trim(), gloss: gloss.trim(), archived: word?.archived ?? false, ...(recording ? { recording } : {}) };
    const done = await inOrg(ctx, 'save shared key word', async () => { // i18n-ignore: log label
      // A language picked from the language list or typed in is named first, so every phone reads its name.
      const name = word ? null : languageNameToWrite(org, language);
      if (name) await appendOrgSpecs(ctx.org, nameSharedLanguage(ctx.org.state, language, name));
      await appendOrgSpecs(ctx.org, defineSharedKeyTerm(ctx.org.state, { termId, language: saved.language, term: saved.term, gloss: saved.gloss }));
      // The file goes up with the organization's files (useSharedRecordingUploads.ts); none takes it off.
      if (said) await ctx.org.append('v1.OrgKeyTermRecordingSet', recording ? { termId, ...recording } : { termId, blobHash: '', format: 'm4a', durationMs: 0 });
    }, word ? t('sharedWords.toast.saved', { word: sharedWordName(saved) }) : t('sharedWords.toast.added', { word: sharedWordName(saved) }));
    if (done && !word) await props.onAdded?.(saved);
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
    <Sheet visible title={word ? t('sharedWords.edit.title', { word: sharedWordName(word) }) : t('sharedWords.list.new')} sub={word ? label(word.language) : props.languageFixed ? label(language) : t('sharedWords.edit.newSub')}
      onClose={props.onClose} footer={<PrimaryBtn label={t('common.save')} help={t('sharedWords.edit.saveHelp')} onPress={() => void save()} disabled={!ready} busy={busy} />}>
      {word || props.languageFixed ? null : (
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
      <VoiceNote ctx={ctx} label={t('sharedWords.say.record')} hash={recording?.blobHash ?? null}
        player={recording ? <SharedWordClip ctx={ctx} word={wordName(term.trim(), recording)} recording={recording} /> : undefined}
        onChange={(hash, card) => setRecording(hash && card ? { blobHash: hash, format: card.format, durationMs: Math.max(1, Math.min(30_000, Math.round(card.durationMs))) } : null)} />
      <Field testID="shared-gloss" value={gloss} onChangeText={setGloss} placeholder={t('sharedWords.edit.meaning')} help={t('sharedWords.edit.meaningHelp')} multiline autoCapitalize="sentences" />
      {word && props.putAway ? <GhostBtn label={t('sharedWords.edit.putAway')} icon="trash" tone="red" help={t('sharedWords.edit.putAwayHelp')} onPress={() => void putAway()} /> : null}
    </Sheet>
  );
}
