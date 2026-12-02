// Key marks (docs/decisions/2026-12-02-key-word-change-flags.md; the agreed
// mocks "key-word-flags"): the amber key on a passage whose newest version is
// older than a change of a key word's word, and on the passage, a row for
// each such key word that opens the two words beside the version, with
// Record again or Keep.
import { keyTermView, languageName, newCommandId, wordCommand, type KeyWordFlag } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { AudioClip } from '../audio/audioClip';
import { VoiceNote } from '../audio/voiceNote';
import { Badge, Card, Field, GhostBtn, Group, Ico, PrimaryBtn, SectionLabel, Sheet } from '../ui/kit';
import { HelpRow } from '../helpMode/helpBadge';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';
import { VersionRecording } from '../passage/versionParts';
import { versionTitle, type PassageView } from '../passage/passageView';
import { markWords, type MarkWord } from './keyMarksModel';
import { termWords } from './model';
import { useKeyMarks } from './useKeyMarks';
import { newId, writeKeyWordChange } from './keyMarkWrites';

/** How long a sheet takes to fold away before the next screen opens. */
const SHEET_GAP_MS = 400;

/** The amber key after a passage's title: a key word here has a new word, and the passage's newest version is older. */
export function KeyMark(props: { size?: number; /** In a line of text, after a title: a little apart, on the text's line. */ inline?: boolean }) {
  const size = props.size ?? 26;
  return (
    <View accessibilityLabel={t('keyTerms.marks.label')}
      style={[styles.mark, { width: size, height: size, borderRadius: size / 2 }, props.inline && { marginLeft: space.sm, transform: [{ translateY: Math.round(size * 0.22) }] }]}>
      <Ico name="key" size={Math.round(size * 0.6)} color={TINT.amberText} />
    </View>
  );
}

/** The key with how many passages have a mark for one key word: on the word in Key Words. */
export function KeyMarkCount(props: { count: number }) {
  return (
    <View accessibilityLabel={t('keyTerms.marks.count', { n: props.count })} style={styles.count}>
      <Ico name="key" size={14} color={TINT.amberText} />
      <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{formatNumber(props.count)}</Text>
    </View>
  );
}

/**
 * On a passage, first: one amber row for each key word whose word changed
 * after the newest version. A tap opens the two words beside the version.
 */
export function PassageKeyMarks(props: { ctx: Ctx; v: PassageView; onRecord?: () => void }) {
  const { ctx, v } = props;
  const flags = useKeyMarks(ctx).get(v.unitId) ?? [];
  const [open, setOpen] = useState<KeyWordFlag | null>(null);
  const state = ctx.language.state;
  if (!state || !flags.length) return null;
  return (
    <View style={{ gap: space.sm }}>
      {/* help-each: each row is a different key word */}
      {flags.map((f) => {
        const term = state.keyTerms[f.termId]?.term ?? '';
        return (
          <Card key={f.termId} testID={`key-mark-${f.termId}`} onPress={() => setOpen(f)} accessibilityLabel={`${t('keyTerms.marks.label')}: ${term}`}
            help={t('keyTerms.marks.passageHelp')} style={styles.row}>
            <View style={styles.rowInner}>
              <Ico name="key" size={22} color={TINT.amberText} />
              <Text style={[txt.body, { flex: 1, fontWeight: '700', color: TINT.amberText }]}>{term}</Text>
              <Ico name="right" size={22} color={TINT.amberText} />
            </View>
          </Card>
        );
      })}
      {open ? (
        <CompareSheet ctx={ctx} v={v} flag={open} onClose={() => setOpen(null)}
          // The sheet folds away first; the recorder opens after it (as the passage's other sheets do).
          {...(props.onRecord ? { onRecord: () => { setOpen(null); setTimeout(props.onRecord!, SHEET_GAP_MS); } } : {})} />
      ) : null}
    </View>
  );
}

/** The word said before and the word said now, with why, beside the version; Record again, or Keep. */
function CompareSheet(props: { ctx: Ctx; v: PassageView; flag: KeyWordFlag; onClose: () => void; onRecord?: () => void }) {
  const { ctx, v, flag } = props;
  const state = ctx.language.state;
  const term = useMemo(() => (state ? keyTermView(state, flag.termId) : null), [state, flag.termId]);
  const words = useMemo(() => {
    if (!term) return { before: null, now: null };
    const noteOf = (wordId: string) => term.adjustments.find((a) => wordCommand(a.adjustmentId) === wordCommand(wordId))?.note.trim() || undefined;
    return markWords(flag, termWords(term, [], () => null), noteOf);
  }, [term, flag]);
  const [keeping, setKeeping] = useState(false);
  const version = v.p.versions.find((x) => x.takeId === flag.takeId);
  if (!state || !term || !version) return null;
  const language = languageName(ctx.org.state, v.languageId);
  const canKeep = ctx.session.can('translate');
  const title = versionTitle(version.n);
  return (
    <>
      <Sheet visible={!keeping} title={term.term} sub={t('config.keyTerm.sub', { language })} onClose={props.onClose}
        footer={props.onRecord || canKeep ? (
          <View style={{ gap: space.sm }}>
            {props.onRecord ? <PrimaryBtn label={t('keyTerms.marks.recordAgain')} icon="mic" help={t('keyTerms.marks.recordAgainHelp')} onPress={props.onRecord} /> : null}
            {canKeep ? <GhostBtn label={t('keyTerms.marks.keep', { n: version.n })} icon="check" help={t('keyTerms.marks.keepHelp')} onPress={() => setKeeping(true)} /> : null}
          </View>
        ) : undefined}>
        <Group>
          <WordRow ctx={ctx} word={words.before} tag={t('keyTerms.marks.before')} />
          <WordRow ctx={ctx} word={words.now} tag={t('keyTerms.marks.now')} now last />
        </Group>
        <SectionLabel label={title} />
        <VersionRecording ctx={ctx} state={v.state} unitId={v.unitId} title={title} hashes={version.cardHashes} />
      </Sheet>
      {keeping ? (
        <KeepSheet ctx={ctx} unitId={v.unitId} flag={flag} n={version.n} term={term.term}
          onClose={() => setKeeping(false)} onKept={props.onClose} />
      ) : null}
    </>
  );
}

/** One word of a key mark: play it when it was said, the word as written, and Before or Now with why. */
function WordRow(props: { ctx: Ctx; word: MarkWord | null; tag: string; now?: boolean; last?: boolean }) {
  const { word } = props;
  const sub = [props.tag, props.now ? word?.note : null].filter(Boolean).join(' · ');
  return (
    <HelpRow of="keyTerms.markWord">
      <View style={[styles.word, !props.last && styles.rowBorder]}>
        {word?.voice ? <AudioClip language={props.ctx.language} hashes={[word.voice]} label={t('keyTerms.marks.playWord')} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[txt.h3, { color: props.now ? C.primary : C.dark }]}>{word?.rendering || t('keyTerms.marks.saidWord')}</Text>
          <Text style={txt.smMuted}>{sub}</Text>
        </View>
        <Badge label={props.tag} tone={props.now ? 'green' : 'default'} />
      </View>
    </HelpRow>
  );
}

/** Keep the version as it says the key word, with why, said or typed (optional). */
function KeepSheet(props: { ctx: Ctx; unitId: string; flag: KeyWordFlag; n: number; term: string; onClose: () => void; onKept: () => void }) {
  const { ctx, flag } = props;
  const [text, setText] = useState('');
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keep = async () => {
    setBusy(true);
    const ok = await writeKeyWordChange(ctx, (c) => [
      ...c.keepKeyWordUse({ commandId: newCommandId(ctx.session.actorId, newId()), takeId: flag.takeId, termId: flag.termId, wordId: flag.wordId }),
      ...(text.trim() || hash
        ? c.addNote({ commandId: newCommandId(ctx.session.actorId, newId()), unitId: props.unitId, anchor: { kind: 'term', termId: flag.termId },
          ...(text.trim() ? { text: text.trim() } : {}), ...(hash ? { blobHash: hash } : {}) })
        : [])
    ], t('keyTerms.marks.kept', { n: props.n }));
    setBusy(false);
    if (ok) { props.onClose(); props.onKept(); }
  };
  return (
    <Sheet visible title={t('keyTerms.marks.keep', { n: props.n })} sub={props.term} onClose={props.onClose}
      footer={<PrimaryBtn label={t('keyTerms.marks.keepConfirm')} icon="check" help={t('keyTerms.marks.keepConfirmHelp')} busy={busy} onPress={() => void keep()} />}>
      <VoiceNote ctx={ctx} label={t('config.keyTerm.sayWhy')} hash={hash} onChange={(h) => setHash(h)} />
      <Field value={text} onChangeText={setText} placeholder={t('keyTerms.marks.typeWhy')} help={t('keyTerms.marks.typeWhyHelp')} multiline autoCapitalize="sentences" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  mark: { backgroundColor: TINT.amber, borderWidth: 1.5, borderColor: C.amber, alignItems: 'center', justifyContent: 'center' },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: TINT.amber, borderWidth: 1, borderColor: C.amber, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2 },
  row: { backgroundColor: TINT.amber, borderWidth: 1.5, borderColor: C.amber },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 32 },
  word: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: 64 },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border }
});
