// What is attached to a passage, as the recording workspace's top pane and
// the study reader show it (decision 71; demo ADR-035, ADR-036; demo
// simple/translator.tsx Workspace, TermsRef, EarlierRef, StudyDoc): the
// Bible (play, Back 10 s, a Bible picker, the verses with the one playing
// lit, a note on a verse or a moment, the team's words after the key words
// when switched on), key words (a tile for each with the team's word, its
// sheet, add a word), notes, and everything recorded so far.
import { clockMs, newCommandId, commands, keyTermsFor, keyTermsForUnit, notePart, noteHelp, RECORD_STEP, replyOf, unitParent, type KeyTermView, type KeyWordDoc, type NoteAnchor, type PassageNote, type PassageState } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, type ScrollViewInstance, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { useHelpOn, useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber, formatStoredClock, joinAnd } from '../i18n/format';
import { indexesFor } from '../sync/indexes';
import { Opened, RevealScroll } from '../ui/RevealScroll';
import { Field, Group, Ico, LinkBtn, PrimaryBtn, Row, SectionLabel, Sheet, ShowMore } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { versionTitle, when, type PassageView } from '../passage/passageView';
import { markTerms } from '../recording/workspaceModel';
import { Authored, ReportFlag } from '../moderation/reportSheet';
import { recordTarget } from '../moderation/reportTargets';
import { RequestBanner } from '../reviewing/parts';
import { openContentLink } from '../ui/share';
import { creditText, DBP_TERMS, optionCredit } from '../sources/licence';
import { CopyrightButton } from '../sources/LicenceSheet';
import { emptyBibleText, type VerseRow } from '../sources/model';
import { saveNote } from '../study/studyActions';
import { C, onColor, radius, space, target, TINT, type as T } from '../ui/theme';
import { VoiceNote } from '../recording/voiceNote';
import { noteIn } from '../recording/notePlace';
import { languageLabel } from '../reference/languages';
import { BibleSheet, type Bible } from './BibleSheet';
import { OthersSay, WhereItIs, WordChip } from './helps';
import { keyLabel, keyTouches, othersSay, suggestedWords } from './helpsModel';
import { useOtherLanguageTerms } from '../reference/useOtherLanguageTerms';
import { bookOf, mmss, verseRefs } from '../recording/model';
import { Back10, DashedBtn, MiniPlayer, PlayBtn, PlayRow } from '../recording/blocks';
import { styles as ps } from '../recording/blockStyles';
import { lengthClock } from '../audio/clipTime';
import { useClip } from '../audio/useClip';
import { noteLabel } from './referenceText';
import { useNoteStep } from '../checks/useNoteStep';
import { draftKey, EMPTY_NOTE, isNoteDraft, isRecord } from '../drafts/draftModel';
import { useDraft } from '../drafts/useDraft';
import { SavedMark } from '../ui/SavedMark';
import { usePassageKeyWords } from '../keyTerms/usePassageKeyWords';
import { AddWordRows, KeyTermSheet, KeyWordSheet } from '../keyTerms/lazySheets';
import { KeyTermTiles } from '../keyTerms/KeyTermTiles';
import { addedByTeam, ourWord, type OurWord } from '../keyTerms/model';
import type { ListenHooks } from '../recording/useListenLoop';
import { ListWordRow } from '../keyTerms/KeyWordRows';
import { ownTermId, shortName, wordOfTermId, type KeyWordList, type WordHere } from '../keyTerms/listsModel';
import { a11yState } from '../ui/a11yModel';
import { useFollowVerse } from './useFollowVerse';


// ---- the Bible --------------------------------------------------------------------------

/** The Bible chip: the player card, then the verses with the one playing lit (a-wsHalf). */
export function BiblePane(props: {
  ctx: Ctx; v: PassageView; bible: Bible; terms?: readonly Pick<KeyTermView, 'termId' | 'term'>[]; tied?: ReadonlySet<string>;
  onTerm?: (termId: string) => void;
  /** The team's word after each key word it has one for (LAN-233): a small green chip, which plays when the word was only said. */
  ours?: ReadonlyMap<string, OurWord>;
  /** A voice played from a chip pauses the microphone first. */
  listen?: ListenHooks;
  canNote: boolean; onMoreBibles?: () => void; selected: string | null; onSelect: (key: string | null) => void;
  header?: ReactNode;
  /** Under the text: the passage's own reference recordings. */
  footer?: ReactNode;
  /** What the step shows (decisions.md 130): the player when heard, the verses' words when read; numbers alone otherwise. */
  hear?: boolean;
  read?: boolean;
  /**
   * The pane scrolls itself, with this padding: the player stays at its top
   * and only the words under it scroll (LAN-130), following the verse being
   * read (LAN-131). Else the pane is part of a page that scrolls.
   */
  scroll?: StyleProp<ViewStyle>;
}) {
  const { ctx, v, bible } = props;
  const hear = props.hear ?? true;
  const read = props.read ?? true;
  const { player, option, src } = bible;
  const [picking, setPicking] = useState(false);
  const [noting, setNoting] = useState<{ verse?: string; at?: string } | null>(null);
  const verseNotes = useMemo(() => v.p.notes.filter((n) => n.anchor.kind === 'verse'), [v.p.notes]);
  // A note on a run of verses (demo ADR-042) is on each verse of the run.
  const on = (n: PassageNote, row: VerseRow) => n.anchor.kind === 'verse' && (n.anchor.verse === row.key || keyTouches(n.anchor.verse, row));
  const count = (row: VerseRow) => verseNotes.filter((n) => on(n, row)).length;
  const abbr = option?.abbreviation ?? '';
  const many = bible.passage.options.length > 1;
  // Who owns the Bible and its licence (LAN-2): one short line under the last verse, and the details behind a © beside its name.
  const sourceCredit = useMemo(() => (option && option.kind !== 'builtin' ? optionCredit(option, src?.copyright) : null), [option, src?.copyright]);
  const credit = creditText(sourceCredit);
  const copyrightBtn = sourceCredit ? <CopyrightButton name={option?.name ?? abbr} credit={sourceCredit} /> : null;
  const note = () => {
    player.pause();
    const verse = props.selected ?? player.current?.key;
    // Stored in the note's anchor: plain digits, whatever the language showing.
    const at = player.started && player.current && verse === player.current.key ? clockMs(player.ms) : undefined;
    setNoting({ ...(verse ? { verse } : {}), ...(at ? { at } : {}) });
  };
  // The verse just tapped: the note button it opens is brought into view (LAN-646).
  const tapped = useRef<string | null>(null);
  const tap = (row: VerseRow) => {
    const chosen = props.selected !== row.key;
    tapped.current = chosen && props.canNote ? row.key : null;
    follow.onTap(tapped.current);
    props.onSelect(chosen ? row.key : null);
    if (bible.hasAudio && bible.timed) player.playFrom(row);
  };
  const terms = props.terms ?? [];
  // While help is on a key word does not open: the verse around it explains it instead.
  const helpOn = useHelpOn();
  const onTerm = helpOn ? undefined : props.onTerm;
  const gap = !option
    ? emptyBibleText({ loading: bible.passage.loading, notOnDevice: bible.passage.notOnDevice }, t('sources.reader.noBible'))
    : bible.audioAbsent ? t('recording.player.notOnDeviceYet')
      : src?.loading || !src ? t('common.loading') : src.textProblem;
  const selectedRow = props.selected ? src?.rows?.find((r) => r.key === props.selected) ?? null : null;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const follow = useFollowVerse({ playing: player.playing, verse: player.started ? player.current?.key : undefined, scroll: scrollRef });
  // Under the chosen verse: what a note there is on, with the moment when it is playing there (UI audit, finding 42).
  const noteHereLabel = (key: string) => {
    const at = player.started && player.current?.key === key ? mmss(player.ms) : null;
    return at ? t('study.reader.addNoteOnAt', { verse: key, time: at }) : t('study.reader.addNoteOn', { verse: key });
  };
  const top = (
    <>
      {props.header}
      {hear ? (
        <MiniPlayer title={v.title} sub={bible.line()} playing={player.playing} available={bible.hasAudio && !player.loading} none={!bible.hasAudio && !bible.passage.notOnDevice && !bible.audioAbsent}
          onToggle={player.toggle} onBack10={() => player.skip(-10)} backDisabled={!player.started}
          under={many || copyrightBtn ? (
            <View style={styles.under}>
              {many ? <BiblePick label={abbr} onPress={() => setPicking(true)} /> : null}
              {copyrightBtn}
              <Text style={[txt.smMuted, { flexGrow: 1, flexShrink: 1 }]}>{!many ? bible.line() : bible.audioAbsent ? t('recording.player.notOnDeviceYet') : bible.time()}</Text>
            </View>
          ) : undefined}
          {...(props.canNote ? { onNote: note } : {})}
          {...(player.error ? { error: player.error } : {})} />
      ) : many ? (
        <View style={styles.under}><BiblePick label={abbr} onPress={() => setPicking(true)} />{copyrightBtn}</View>
      ) : null}
    </>
  );
  const words = (
    <>
      {src?.rows && !read ? (
        <VerseDots>
          {src.rows.map((row) => (
            <HelpRow key={row.key} of="reference.verseDot">
              <VerseDot row={row} here={player.started && player.current?.key === row.key} notes={count(row)}
                {...(hear && bible.hasAudio && bible.timed ? { onPress: () => tap(row) } : {})} />
            </HelpRow>
          ))}
        </VerseDots>
      ) : src?.rows ? (
        <View style={{ gap: space.xs }} onLayout={follow.onList}>
          {src.rows.map((row) => {
            const here = player.started && player.current?.key === row.key;
            const sel = props.selected === row.key;
            const n = count(row);
            const parts = markTerms(row.text, terms);
            const termIds = parts.flatMap((p) => (p.termId ? [p.termId] : []));
            return (
              <View key={row.key} onLayout={follow.onRow(row.key)}>
              <HelpRow of="reference.verse">
                <Verse row={row} here={here} selected={sel} notes={n} onPress={() => tap(row)} timed={bible.hasAudio && bible.timed}
                  {...(sel && props.canNote ? { below: <Opened id={row.key} tapped={tapped}><AddNoteHere label={noteHereLabel(row.key)} onPress={note} /></Opened> } : {})}
                  terms={termIds.length === 0 ? null : props.onTerm ? 'open' : 'marked'} tied={termIds.some((id) => props.tied?.has(id))}
                  ours={termIds.some((id) => props.ours?.has(id))}>
                  {parts.map((part, i) => {
                    if (!part.termId) return <Text key={i}>{part.text}</Text>;
                    const tied = props.tied?.has(part.termId) ?? false;
                    const ours = props.ours?.get(part.termId);
                    return (
                      <Fragment key={i}>
                        <Text {...(onTerm ? { onPress: () => onTerm(part.termId!), accessibilityRole: 'link' as const } : {})}
                          accessibilityLabel={tied ? t('reference.bible.keyWordTied', { word: part.text }) : t('reference.bible.keyWord', { word: part.text })}
                          style={[styles.term, tied && { color: TINT.greenText }]}>{part.text}{tied ? `${NBSP}✓` : ''}</Text>
                        {ours ? <OurWordChip ctx={ctx} term={part.text} word={ours} playable={!helpOn} {...(props.listen ? { listen: props.listen } : {})} /> : null}
                      </Fragment>
                    );
                  })}
                </Verse>
              </HelpRow>
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{gap}</Text>
      )}
      {selectedRow ? <VerseNotes ctx={ctx} notes={verseNotes.filter((n) => on(n, selectedRow))} /> : null}
      {option && src ? (
        <View style={{ gap: 2, paddingHorizontal: space.xs }}>
          {option.kind === 'builtin' ? <Text style={txt.xs}>{t('sources.reader.builtIn')}</Text>
            : option.sharedBy ? <Text style={txt.xs}>{t('sources.reader.sharedBy', { org: option.sharedBy })}</Text> : null}
          {credit ? <Text style={txt.xs}>{t('sources.reader.copyright', { abbr, line: credit })}</Text> : null}
          {src.bibleBrain ? <LinkBtn label={t('sources.reader.terms')} style={{ alignSelf: 'flex-start' }} accessibilityLabel={t('sources.reader.termsLabel')} help={t('sources.reader.termsHelp')} onPress={() => openContentLink(DBP_TERMS)} /> : null}
          {props.onMoreBibles && !many && read ? <LinkBtn label={t('reference.bible.otherBibles')} style={{ alignSelf: 'flex-start' }} help={t('reference.bible.moreBiblesSub')} onPress={props.onMoreBibles} /> : null}
        </View>
      ) : null}
      {props.footer}
    </>
  );
  const sheets = (
    <>
      {picking ? <BibleSheet ctx={ctx} bible={bible} onClose={() => setPicking(false)} {...(props.onMoreBibles ? { onMoreBibles: () => { setPicking(false); props.onMoreBibles!(); } } : {})} /> : null}
      {noting ? (
        <NoteSheet ctx={ctx} v={v} title={noting.verse ? t('reference.notes.noteOnRef', { verse: noting.verse }) : t('common.addNote')}
          where={noting.verse ? [t('reference.notes.whereVerse', { passage: v.title, verse: noting.verse }), abbr, noting.at && formatStoredClock(noting.at)].filter(Boolean).join(' · ') : t('reference.notes.whereWhole', { passage: v.title })}
          anchor={noting.verse ? { kind: 'verse', verse: noting.verse, ...(abbr ? { translation: abbr } : {}), ...(noting.at ? { at: noting.at } : {}) } : { kind: 'passage' }}
          onClose={() => setNoting(null)} />
      ) : null}
    </>
  );
  if (props.scroll) {
    return (
      <View style={{ flex: 1 }}>
        {props.header || hear || many ? <View style={[props.scroll, { flexGrow: 0, paddingBottom: space.sm }]}>{top}</View> : null}
        <RevealScroll scroller={scrollRef} onReveal={follow.onReveal} style={{ flex: 1 }} contentContainerStyle={[props.scroll, { paddingTop: 0 }]} keyboardShouldPersistTaps="handled"
          onLayout={follow.onLayout} onScroll={follow.onScroll} onScrollBeginDrag={follow.onScrollBeginDrag} scrollEventThrottle={64}>
          {words}
        </RevealScroll>
        {sheets}
      </View>
    );
  }
  return (
    <View style={{ gap: space.md }}>
      {top}
      {words}
      {sheets}
    </View>
  );
}

/** "Add a note on 15:20", under the verse chosen. */
function AddNoteHere(props: { label: string; onPress: () => void }) {
  const spot = useHelpSpot(props.label, t('study.reader.addNoteHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" style={({ pressed }) => [styles.addHere, pressed && ps.pressed]}>
      <Ico name="note" size={16} color={C.white} />
      <Text style={[txt.sm, { fontWeight: '700', color: C.white, flexShrink: 1 }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * The team's word, as a small green chip right after the key word in a verse
 * (LAN-233): the word as written, or for a word that was only said a chip that
 * plays it. It sits in the verse's own line of text, so it is no bigger than
 * its words; the key word's tile holds the big tap target.
 */
function OurWordChip(props: { ctx: Ctx; term: string; word: OurWord; playable: boolean; listen?: ListenHooks }) {
  if (props.word.kind === 'voice') return <OurVoiceChip ctx={props.ctx} term={props.term} hash={props.word.voice} playable={props.playable} {...(props.listen ? { listen: props.listen } : {})} />;
  if (props.word.kind === 'text') return <Text style={styles.ourChip} accessibilityLabel={t('reference.bible.ourWord', { word: props.word.text })}>{`${NBSP}${props.word.text}${NARROW_NBSP}`}</Text>;
  return null;
}

/** Keeps a key word, its tick and its chip on one line; the punctuation after them joins the chip. */
const NBSP = '\u00A0';
/** The chip's narrow end, which no line breaks after. */
const NARROW_NBSP = '\u202F';
const PLAY = '\u25B6';
const PAUSE = '\u275A\u275A';

function OurVoiceChip(props: { ctx: Ctx; term: string; hash: string; playable: boolean; listen?: ListenHooks }) {
  const clip = useClip(props.ctx.language, [props.hash], props.listen ? { listen: props.listen } : undefined);
  return (
    <Text onPress={props.playable && clip.available ? clip.toggle : undefined} accessibilityRole="button"
      accessibilityLabel={clip.playing ? t('reference.keyWords.pauseYourWord', { term: props.term }) : t('reference.keyWords.playYourWord', { term: props.term })}
      style={styles.ourChip}>{`${NBSP}${clip.playing ? PAUSE : PLAY}${NBSP}${t('keyTerms.tiles.recorded')}${NARROW_NBSP}`}</Text>
  );
}

function Verse(props: {
  row: VerseRow; here: boolean; selected: boolean; notes: number; timed: boolean; onPress: () => void; children: ReactNode;
  /** Drawn under the verse: Add a note here, when it is chosen. */
  below?: ReactNode;
  /** Key words in it: `open` when a tap opens one, `marked` when they are only underlined. */
  terms?: 'open' | 'marked' | null; tied?: boolean;
  /** The team's word shows after a key word in it (LAN-233). */
  ours?: boolean;
}) {
  const r = props.row;
  const verse = r.key.includes(':') ? r.key.slice(r.key.indexOf(':') + 1) : r.key;
  // What it does, then what its marks mean: underlined key words, a tick on one tied to the draft, the count of notes.
  const detail = [
    props.timed ? t('reference.bible.verseHelpTimed') : t('reference.bible.verseHelp'),
    props.terms === 'open' ? t('reference.bible.verseTermsHelp') : props.terms === 'marked' ? t('reference.bible.verseTermsMarkedHelp') : null,
    props.tied ? t('reference.bible.verseTiedHelp') : null,
    props.ours ? t('reference.bible.verseOursHelp') : null,
    props.notes ? t('reference.bible.verseNotesHelp') : null
  ].filter(Boolean).join(' ');
  const spot = useHelpSpot(t('reference.bible.verse', { verse }), detail, props.onPress);
  return (
    <>
      <Pressable onPress={spot.onPress} accessibilityRole="button" {...a11yState({ selected: props.here || props.selected }, 'button')}
        accessibilityLabel={props.notes ? t('reference.bible.verseLabelNotes', { verse: r.key, text: r.text, count: props.notes }) : t('sources.reader.verseLabel', { verse: r.key, text: r.text })}
        style={({ pressed }) => [styles.verse, props.here && styles.versePlaying, props.selected && styles.verseSelected, pressed && ps.pressed]}>
        <Text style={styles.verseText}>
          <Text style={styles.verseNum}>{verse} </Text>
          {props.children}
          {props.notes ? <Text style={styles.verseNotes}>  ● {formatNumber(props.notes)}</Text> : null}
        </Text>
        <HelpBadge spot={spot} />
      </Pressable>
      {props.below}
    </>
  );
}

/** Verses as their numbers, side by side. */
export function VerseDots(props: { children: ReactNode }) {
  return <View style={styles.dots}>{props.children}</View>;
}

/** A verse as its number alone, when the step hears the Bible but does not read it: lit while it plays, a tap plays from it when the audio is timed. */
export function VerseDot(props: { row: VerseRow; here: boolean; notes: number; onPress?: () => void }) {
  const r = props.row;
  const verse = r.key.includes(':') ? r.key.slice(r.key.indexOf(':') + 1) : r.key;
  const spot = useHelpSpot(t('reference.bible.verse', { verse }), t('reference.bible.verseDotHelp'), props.onPress);
  const body = (
    <>
      <Text style={[styles.dotText, props.here && { color: C.white }]}>{verse}</Text>
      {props.notes ? <View style={styles.dotNotes} /> : null}
    </>
  );
  if (!props.onPress) return <View style={[styles.dot, props.here && styles.dotHere]}>{body}</View>;
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('reference.bible.verse', { verse })}
      style={({ pressed }) => [styles.dot, props.here && styles.dotHere, pressed && ps.pressed]}>
      {body}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

function VerseNotes(props: { ctx: Ctx; notes: PassageNote[] }) {
  if (props.notes.length === 0) return null;
  return <View style={{ gap: space.sm }}>{props.notes.map((n) => (
    <HelpRow key={n.id} of="reference.note"><NoteItem ctx={props.ctx} note={n} label={noteLabel(props.ctx, n)} /></HelpRow>
  ))}</View>;
}

function BiblePick(props: { label: string; onPress: () => void }) {
  const spot = useHelpSpot(t('reference.bible.choose'), t('reference.bible.chooseHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('reference.bible.pickLabel', { bible: props.label })}
      style={({ pressed }) => [styles.pick, pressed && ps.pressed]}>
      <Text style={[txt.sm, { fontWeight: '700', color: TINT.amberText }]} numberOfLines={1}>{props.label}</Text>
      <Ico name="down" size={16} color={TINT.amberText} strokeWidth={2.6} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** The reference at one line (a-wsPeek): the Bible still plays, and the rest is a drag away. */
export function BibleBar(props: { bible: Bible; onOpen: () => void }) {
  const { bible } = props;
  const open = useHelpSpot(t('reference.bible.barHelpTitle'), t('reference.bible.barHelp'), props.onOpen);
  return (
    <View style={styles.bar}>
      <PlayBtn playing={bible.player.playing} available={bible.hasAudio && !bible.player.loading} none={!bible.hasAudio && !bible.passage.notOnDevice && !bible.audioAbsent} label={t('reference.bible.play')} onPress={bible.player.toggle} />
      <Pressable onPress={open.onPress} accessibilityRole="button" accessibilityLabel={t('reference.bible.openReference')} style={({ pressed }) => [{ flex: 1, minWidth: 0 }, pressed && ps.pressed]}>
        {/* The bar is 80 pt tall: the Bible's name only. How to open the rest is help mode's to say, where it has room. */}
        <Text style={ps.miniTitle} numberOfLines={2}>{bible.option ? t('reference.bible.barTitleWith', { abbr: bible.option.abbreviation }) : t('reference.bible.barTitle')}</Text>
        <HelpBadge spot={open} />
      </Pressable>
      <Back10 onPress={() => bible.player.skip(-10)} disabled={!bible.player.started} />
    </View>
  );
}

// ---- key words --------------------------------------------------------------------------

/** The words the team made itself show 8 at a time on the Key words chip. */
const ADDED_STEP = 8;

/**
 * The Key words chip (a-wsTerms; LAN-233, docs/decisions/2026-11-17-key-words-tiles-sheet-in-place.md): the team's words as
 * tiles that wrap, each with the key word, the team's word and ▶ for its
 * voice ("no word yet" in amber when there is none). A tap on a tile opens
 * its sheet over the recorder (keyTerms/KeyTermSheet.tsx), where it is used,
 * the team's words, other languages' words and the rest; it never leaves the
 * screen, so a recording goes on. A word played here pauses the microphone
 * first (`listen`). Under the tiles, when this step shows the Bible's text, a
 * switch puts the team's word after each key word in it. Under the team's
 * words, a section per key-word list the team uses ("From FIA · English",
 * decision 172): its words on this passage, each with its short meaning, the
 * verses it is in and ▶ for the list's recording; a tap opens the word's
 * sheet, where it can be made the team's own. A list's word the team already
 * has shows with the team's words. The words the team made itself (not a
 * list's, not FIA's) for this passage's book come first, newest first, in
 * their own group "Added by your team", also when the Bible's text does not
 * have them, so a word just added is there at once (Caleb, 2026-12-11).
 */
export function KeyWordsPane(props: {
  ctx: Ctx; v: PassageView; terms: KeyTermView[]; rows: VerseRow[] | null; draftTakeId: string | undefined;
  canTie: boolean; allTerms?: () => void; disabled?: boolean;
  /**
   * Plays the Bible from a verse and shows it; false when it cannot (no
   * timed audio for that verse), and the pane stays and says so.
   * `canHear` is false when the Bible has no timed audio here at all: then
   * no word offers the headphones (UI audit, finding 41).
   */
  onHear: (verseKey: string) => boolean; canHear: boolean;
  /** Opens a list word's own page (decision 172). */
  onWordPage?: (list: KeyWordList, word: KeyWordDoc) => void;
  /** The Bible the verses are in ("WEB"), for Add a key word's verses. */
  bibleName?: string;
  /** ISO 639-3: the language of `rows`, so a list in that language finds its words in them. */
  bibleLanguage?: string;
  /** The recorder's listen loop: a word played here pauses the microphone first, and it carries on after. */
  listen?: ListenHooks;
  /** Recording now: a word's sheet stays over the recorder, and what would leave the screen waits for Done. */
  recording?: boolean;
  /** The switch that puts the team's words in the Bible's text; left out where the step does not show the text. */
  ourWordsInBible?: { on: boolean; onChange: (on: boolean) => void };
}) {
  const { ctx, v } = props;
  const canEdit = ctx.session.can('fill_reference') || ctx.session.can('manage_reference');
  const hearAt = (key: string) => { if (!props.onHear(key)) ctx.toast(t('reference.keyWords.noVerseAudio')); };
  const [saying, setSaying] = useState<KeyTermView | null>(null);
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<WordHere | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const book = bookOf(v.title);
  const where = (term: KeyTermView): string[] => (props.rows ?? []).filter((r) => markTerms(r.text, [term]).some((p) => p.termId)).map((r) => r.key);
  const fromLists = usePassageKeyWords(ctx, v.unitId, { rows: props.rows, rowsLanguage: props.bibleLanguage ?? null });
  // The words the team made itself for this book, newest first, whether the Bible's text has them or not (Caleb, 2026-12-11).
  const state = ctx.language.state;
  const added = useMemo(() => (state ? addedByTeam(keyTermsForUnit(state, v.unitId), (id) => !!wordOfTermId(fromLists.lists, id)) : []), [state, v.unitId, fromLists.lists]);
  const [addedShown, setAddedShown] = useState(ADDED_STEP);
  // The team's other words here, and those a list places here that the team made its own elsewhere.
  const here = useMemo(() => {
    const shown = new Set(added.map((x) => x.termId));
    const out: KeyTermView[] = [];
    for (const x of [...props.terms, ...fromLists.own]) {
      if (shown.has(x.termId)) continue;
      shown.add(x.termId);
      out.push(x);
    }
    return out;
  }, [added, props.terms, fromLists.own]);
  const terms = useMemo(() => [...added, ...here], [added, here]);
  const sections = fromLists.lists
    .map((list) => ({ list, words: fromLists.words.filter((w) => w.list === list) }))
    .filter((s) => s.words.length > 0);
  const viewed = viewing ? terms.find((x) => x.termId === viewing) ?? null : null;
  const viewedKeys = viewed ? where(viewed) : [];
  const hereLine = (w: WordHere): string => {
    if (!w.verses.length) return t('keyTerms.lists.inPassage');
    const verses = `${book} ${verseRefs(w.verses)}`;
    return w.form ? t('keyTerms.lists.saidAs', { verses, form: w.form }) : verses;
  };
  return (
    <View style={{ gap: space.md }}>
      {canEdit ? <DashedBtn label={t('reference.keyWords.add')} onPress={() => setAdding(true)} disabled={props.disabled} hint={t('reference.keyWords.addHint')} /> : null}
      {terms.length === 0 ? (
        sections.length ? null : <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{canEdit ? t('reference.keyWords.noneAdd') : t('reference.keyWords.none')}</Text>
      ) : (
        <View style={{ gap: space.sm }}>
          {added.length ? (
            <>
              <SectionLabel label={t('keyTerms.lists.added')} />
              <KeyTermTiles ctx={ctx} terms={added.slice(0, addedShown)} onOpen={(term) => setViewing(term.termId)} {...(props.listen ? { listen: props.listen } : {})} />
              <ShowMore remaining={added.length - addedShown} step={ADDED_STEP} onMore={() => setAddedShown((n) => n + ADDED_STEP)} />
            </>
          ) : null}
          {here.length ? (
            <>
              {sections.length || added.length ? <SectionLabel label={t('keyTerms.lists.here')} /> : null}
              <KeyTermTiles ctx={ctx} terms={here} onOpen={(term) => setViewing(term.termId)} {...(props.listen ? { listen: props.listen } : {})} />
            </>
          ) : null}
          {props.ourWordsInBible && terms.some((x) => ourWord(x).kind !== 'none') ? (
            <Group>
              <Row testID="toggle-our-words-in-bible" label={t('keyTerms.tiles.inBible')} sub={t('keyTerms.tiles.inBibleHelp')} role="switch" checked={props.ourWordsInBible.on}
                onPress={() => props.ourWordsInBible!.onChange(!props.ourWordsInBible!.on)} last />
            </Group>
          ) : null}
        </View>
      )}
      {sections.map((s) => (
        <View key={s.list.itemId} style={{ gap: space.sm }}>
          <SectionLabel label={t('keyTerms.lists.from', { name: shortName(s.list), language: languageLabel(s.list.language) })}
            action={<Text style={[txt.xsStrong, { color: C.primary }]}>{t('keyTerms.lists.words', { count: s.words.length })}</Text>} />
          <View style={styles.card}>
            {s.words.map((w, i) => (
              <HelpRow key={w.word.id} of="reference.listWord">
                <ListWordRow ctx={ctx} list={w.list} word={w.word} refs={hereLine(w)} last={i === s.words.length - 1} onOpen={() => setOpened(w)} />
              </HelpRow>
            ))}
          </View>
        </View>
      ))}
      {props.allTerms ? <LinkBtn label={t('reference.keyWords.all')} style={{ alignSelf: 'center' }} help={t('reference.keyWords.allHelp')} onPress={props.allTerms} /> : null}
      {viewed ? (
        <KeyTermSheet ctx={ctx} term={viewed} recording={!!props.recording} {...(props.listen ? { listen: props.listen } : {})}
          verses={{ keys: viewedKeys, book, refs: verseRefs(viewedKeys), ...(props.canHear && viewedKeys.length ? { onPlay: (key: string) => { setViewing(null); hearAt(key); } } : {}) }}
          {...(canEdit && !props.disabled && !props.recording ? { onSay: () => { setViewing(null); setSaying(viewed); } } : {})}
          {...(props.recording ? {} : {
            onPage: () => { setViewing(null); ctx.go('key_term_detail', { unitId: v.unitId, languageId: v.languageId, termId: viewed.termId, ...(props.draftTakeId ? { draftId: props.draftTakeId } : {}) }); },
            onOpenPassage: (p: { unitId: string; takeId: string | null }) => {
              setViewing(null);
              if (p.takeId) ctx.go('version_detail', { unitId: p.unitId, languageId: v.languageId, takeId: p.takeId });
              else ctx.go('passage_record', { unitId: p.unitId, languageId: v.languageId });
            }
          })}
          onClose={() => setViewing(null)} />
      ) : null}
      {saying ? <SayYoursSheet ctx={ctx} v={v} term={saying} draftTakeId={props.draftTakeId} canTie={props.canTie} onClose={() => setSaying(null)} /> : null}
      {adding ? <AddWordSheet ctx={ctx} v={v} draftTakeId={props.draftTakeId} rows={props.rows} bibleName={props.bibleName ?? ''} onClose={() => setAdding(false)} /> : null}
      {opened ? (
        <ListWordSheet ctx={ctx} list={opened.list} word={opened.word} place={v} draftTakeId={props.draftTakeId} rows={props.rows} bibleName={props.bibleName ?? ''}
          disabled={props.disabled} onClose={() => setOpened(null)}
          {...(props.onWordPage ? { onPage: (word: KeyWordDoc) => { setOpened(null); props.onWordPage!(opened.list, word); } } : {})}
          {...(opened.verses.length ? { verses: { keys: opened.verses, book, onPlay: (key: string) => { setOpened(null); hearAt(key); } } } : {})} />
      ) : null}
    </View>
  );
}

/**
 * A key-word list's word in its sheet (keyTerms/KeyWordSheet.tsx), with Add
 * to our key words for someone who may edit key words (decision 172): the
 * sheet gives way to Add a key word with the word, its short meaning and
 * the list's id for it, so the team's word and the list's stay one word
 * (`ownTermId`: FIA's t104 becomes `fia:t104`). `place` is the passage it is
 * added on, or none.
 */
export function ListWordSheet(props: {
  ctx: Ctx; list: KeyWordList; word: KeyWordDoc; place: WordPlace; onClose: () => void;
  verses?: Parameters<typeof KeyWordSheet>[0]['verses'];
  /** For Add a key word: the draft it may be tied to, and the passage's verses in a Bible ("WEB"). */
  draftTakeId?: string | undefined; rows?: VerseRow[] | null; bibleName?: string;
  /** Recording now: nothing can be added. */
  disabled?: boolean;
  /** Opens the word's own page, where the screen can (decision 172). */
  onPage?: (word: KeyWordDoc) => void;
}) {
  const { ctx, list } = props;
  const canEdit = (ctx.session.can('fill_reference') || ctx.session.can('manage_reference')) && !props.disabled;
  const [adding, setAdding] = useState<KeyWordDoc | null>(null);
  if (adding) {
    return (
      <AddWordSheet ctx={ctx} v={props.place} draftTakeId={props.draftTakeId} rows={props.rows} bibleName={props.bibleName ?? ''} onClose={props.onClose}
        prefill={{ term: adding.term, gloss: adding.gloss, taken: { termId: ownTermId(list, adding), term: adding.term } }} />
    );
  }
  return <KeyWordSheet ctx={ctx} list={list} word={props.word} onClose={props.onClose} {...(props.verses ? { verses: props.verses } : {})} {...(canEdit ? { onAdd: setAdding } : {})} {...(props.onPage ? { onPage: props.onPage } : {})} />;
}

/** Say (or type) the language's word for a key term: kept as a draft only you see until Add your word (decision 127). */
function SayYoursSheet(props: { ctx: Ctx; v: PassageView; term: KeyTermView; draftTakeId: string | undefined; canTie: boolean; onClose: () => void }) {
  const { ctx, v, term } = props;
  const draft = useDraft(draftKey('word', ctx.session.actorId, v.languageId, v.unitId, term.termId), EMPTY_NOTE, isNoteDraft);
  const { hash, text } = draft.value;
  const [busy, setBusy] = useState(false);
  async function add() {
    const state = ctx.language.state;
    if (!state || busy || (!hash && !text.trim())) return;
    setBusy(true);
    const duringTakeId = props.draftTakeId ?? v.p.latest?.takeId;
    try {
      // TERM-5: a rendering said (and, when typed, written), recorded with this passage; tied to the draft when there is one.
      await ctx.act(commands(state, indexesFor(state)).adjustKeyTermRendering({
        // i18n-ignore: the rendering's note is stored in the event log
        commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), termId: term.termId, rendering: text, note: hash ? '' : `Rendered “${text.trim()}” in ${v.title}.`,
        ...(hash ? { blobHash: hash } : {}), ...(duringTakeId ? { duringTakeId } : {}),
        ...(props.canTie && props.draftTakeId ? { tieToTakeId: props.draftTakeId } : {})
      }), t('reference.keyWords.saved', { term: term.term }));
      await draft.clear();
      props.onClose();
    } catch { /* ctx.act said what went wrong */ }
    finally { setBusy(false); }
  }
  return (
    <Sheet visible title={t('reference.keyWords.sayTitle', { term: term.term })}
      sub={term.gloss ? t('reference.keyWords.saySubGloss', { gloss: term.gloss, language: v.language }) : t('reference.keyWords.saySub', { language: v.language })}
      action={<SavedMark status={draft.status} help={t('saved.draftHelp')} />}
      onClose={props.onClose} footer={<PrimaryBtn help={t('help.stock.addWord')} label={t('reference.keyWords.addYourWord')} icon="check" busy={busy} disabled={!hash && !text.trim()} onPress={() => void add()} />}>
      <VoiceNote ctx={ctx} label={t('common.sayIt')} hash={hash} at={noteIn(draft)} onChange={(h) => draft.set((d) => ({ ...d, hash: h }))} />
      <Field value={text} onChangeText={(x) => draft.set((d) => ({ ...d, text: x }))} placeholder={t('common.orTypeIt')} help={t('reference.keyWords.typeHelp', { language: v.language })} />
    </Sheet>
  );
}

/** A new key word as it is being made: the word, its meaning, how the language says it, and the other language's word it was taken from. */
interface NewWordDraft {
  term: string;
  gloss: string;
  rendering: string;
  hash: string | null;
  taken: { termId: string; term: string } | null;
}

const EMPTY_WORD: NewWordDraft = { term: '', gloss: '', rendering: '', hash: null, taken: null };

function isNewWordDraft(x: unknown): x is NewWordDraft {
  if (!isRecord(x)) return false;
  const taken = x['taken'];
  return typeof x['term'] === 'string' && typeof x['gloss'] === 'string' && typeof x['rendering'] === 'string'
    && (x['hash'] === null || typeof x['hash'] === 'string')
    && (taken === null || (isRecord(taken) && typeof taken['termId'] === 'string' && typeof taken['term'] === 'string'));
}

/**
 * Where a key word is added: the passage it is added on (the recorder, a
 * study, a passage's helps), or, from the Key words screen, none (`unitId`
 * null): then it is for every passage.
 */
export type WordPlace = Pick<PassageView, 'languageId' | 'language'> & {
  unitId: string | null;
  /** "Luke 13:31–35"; '' for none. */
  title: string;
  p: Pick<PassageState, 'latest'> | null;
};

/**
 * Add a key word (TERM-6; demo ADR-042 `KeyWord`): the word, with what the
 * organization's other languages already use in these verses offered first
 * (principle 14); then where it is in the passage, marked, and how other
 * languages say it, before saying or typing this language's own. A word
 * taken from another language keeps that language's id, so the two stay
 * one key term. `prefill` opens it with a key-word list's word in it
 * (decision 172), its draft kept apart from a word typed from nothing.
 */
export function AddWordSheet(props: {
  ctx: Ctx; v: WordPlace; draftTakeId: string | undefined; bibleName: string; onClose: () => void;
  /** The passage's verses in a Bible (null while they load); not given where no Bible is open (a study guide). */
  rows?: VerseRow[] | null;
  prefill?: { term: string; gloss: string; taken: { termId: string; term: string } };
}) {
  const { ctx, v, prefill } = props;
  // What is typed, said or taken is kept as a draft only you see until Add the word (decision 127).
  const draft = useDraft(draftKey('word', ctx.session.actorId, v.languageId, v.unitId, prefill ? `new:${prefill.taken.termId}` : 'new'),
    prefill ? { ...EMPTY_WORD, ...prefill } : EMPTY_WORD, isNewWordDraft);
  const { term, gloss, hash, rendering, taken } = draft.value;
  const put = (change: Partial<NewWordDraft>) => draft.set((d) => ({ ...d, ...change }));
  const [busy, setBusy] = useState(false);
  const others = useOtherLanguageTerms(ctx, true);
  const own = useMemo(() => (ctx.language.state ? keyTermsFor(ctx.language.state) : []), [ctx.language.state]);
  const suggestions = useMemo(() => suggestedWords(others.languages, props.rows ?? null, own).slice(0, 6), [others.languages, props.rows, own]);
  const word = term.trim();
  // A word taken from another language and not changed since.
  const from = taken && taken.term.toLowerCase() === word.toLowerCase() ? taken : null;
  const say = useMemo(() => (word.length > 1 ? othersSay(others.languages, { termId: from?.termId ?? '', term: word }) : []), [others.languages, word, from?.termId]);
  const ready = !!word && (!!hash || !!rendering.trim());
  // The row in Key Words the new word goes in (AddWordRows.tsx), if one is picked.
  const [inRow, setInRow] = useState<string | null>(null);
  async function save() {
    const state = ctx.language.state;
    if (!state || busy || !ready) return;
    const book = v.unitId ? unitParent(state, v.unitId) ?? v.unitId : null;
    const duringTakeId = props.draftTakeId ?? v.p?.latest?.takeId;
    setBusy(true);
    try {
      // TERM-6: the word, how the language says it (said, typed or both), recorded as its first adjustment.
      const termId = from?.termId ?? `kt-${Crypto.randomUUID()}`;
      const c = commands(state, indexesFor(state));
      await ctx.act([...c.defineKeyTerm({
        commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), termId, term, gloss, unitScope: book ? [book] : [],
        // i18n-ignore: the term's first note is stored in the event log
        rendering, note: rendering.trim() ? `First rendering: ${rendering.trim()}.` : 'Said in a voice note.',
        ...(hash ? { blobHash: hash } : {}), ...(duringTakeId ? { duringTakeId } : {})
      }),
      // With the row picked in Key Words, in the same write (docs/decisions/2026-12-07-key-words-in-rows.md).
      ...(inRow ? c.joinKeyTermRow({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), rowId: inRow, termIds: [termId], joined: true }) : [])
      ], t('reference.keyWords.added', { term: word }));
      await draft.clear();
      props.onClose();
    } catch { /* ctx.act said what went wrong */ }
    finally { setBusy(false); }
  }
  return (
    <Sheet visible title={t('reference.keyWords.add')} sub={t('reference.keyWords.addSub', { language: v.language })}
      action={<SavedMark status={draft.status} help={t('saved.draftHelp')} />}
      onClose={props.onClose} footer={<PrimaryBtn label={t('reference.keyWords.addWord')} icon="plus" busy={busy} disabled={!ready} help={t('reference.keyWords.addWordHelp', { language: v.language })} onPress={() => void save()} />}>
      {suggestions.length && !word ? (
        <View style={{ gap: space.xs }}>
          <Text style={txt.xsStrong}>{t('keyTerms.others.suggest')}</Text>
          <View style={styles.wordRow}>
            {suggestions.map((x) => (
              <HelpRow key={x.termId} of="reference.suggestedWord">
                <WordChip label={x.term} help={t('keyTerms.others.suggestHelp', { languages: joinAnd(x.languages) })}
                  onPress={() => put({ term: x.term, gloss: x.gloss, taken: { termId: x.termId, term: x.term } })} />
              </HelpRow>
            ))}
          </View>
        </View>
      ) : null}
      <Field help={t('help.stock.keyWord')} value={term} onChangeText={(x) => put({ term: x })} placeholder={t('reference.keyWords.wordPlaceholder')} />
      <Field help={t('help.stock.keyMeaning')} value={gloss} onChangeText={(x) => put({ gloss: x })} placeholder={t('reference.keyWords.meaningPlaceholder')} autoCapitalize="sentences" />
      {word.length > 1 ? <AddWordRows ctx={ctx} typed={word} rendering={rendering} language={v.language} picked={inRow} onPick={setInRow} /> : null}
      {word.length > 1 ? (
        <>
          {v.unitId && props.rows !== undefined ? <WhereItIs rows={props.rows} book={bookOf(v.title)} word={word} bibleName={props.bibleName} missing={t('common.loading')} max={3} /> : null}
          <OthersSay ctx={ctx} items={say} loading={others.loading} word={word} />
        </>
      ) : null}
      {/* The one part Add the word needs, named as such: it sat unlabelled under the optional ones (UI audit, finding 43). */}
      <SectionLabel label={t('reference.keyWords.howSays', { language: v.language })} />
      <VoiceNote ctx={ctx} label={t('reference.keyWords.sayItIn', { language: v.language })} hash={hash} at={noteIn(draft)} onChange={(h) => put({ hash: h })} />
      <Field value={rendering} onChangeText={(x) => put({ rendering: x })} placeholder={t('common.orTypeIt')} help={t('reference.keyWords.typeHelp', { language: v.language })} />
    </Sheet>
  );
}

// ---- notes --------------------------------------------------------------------------------

function NoteItem(props: { ctx: Ctx; note: PassageNote; label: string; older?: string }) {
  const { ctx, note: n } = props;
  return (
    <Authored ctx={ctx} by={n.by}>
      <View style={styles.noteCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={[txt.label, { flex: 1, letterSpacing: 0.6 }]}>{props.label}{props.older ? ` · ${props.older}` : ''}</Text>
          <ReportFlag ctx={ctx} target={recordTarget(ctx, 'note', n.id, n.by, n.unitId)} size={36} />
        </View>
        {n.text ? <Text style={styles.noteText}>{n.text}</Text> : null}
        {n.blobHash ? <VoiceClip ctx={ctx} hash={n.blobHash} sub={when(n.hlc)} /> : null}
        {!n.blobHash ? <Text style={txt.xs}>{when(n.hlc)}</Text> : null}
      </View>
    </Authored>
  );
}

/** A voice note as the small player: its length, when, and Back 10 s. */
function VoiceClip(props: { ctx: Ctx; hash: string; sub: string }) {
  const clip = useClip(props.ctx.language, [props.hash]);
  return (
    <MiniPlayer title={clip.total ? mmss(clip.total * 1000) : t('common.voiceNote')} sub={props.sub} playing={clip.playing} loading={clip.loading} available={clip.available}
      onToggle={clip.toggle} onBack10={clip.back10} backDisabled={!clip.available || clip.elapsed <= 0} {...(clip.error ? { error: clip.error } : {})} />
  );
}

/** The Notes chip (a-studyDoc): the passage's notes, newest first, and Add a note. */
/** `canAdd` false: the notes to read, without "Add a note" (a viewer, whose note the server would refuse; STUDY-006). */
export function NotesPane(props: { ctx: Ctx; v: PassageView; notes: PassageNote[]; disabled?: boolean; top?: ReactNode; canAdd?: boolean }) {
  const { ctx, v } = props;
  const [adding, setAdding] = useState(false);
  const versionN = useMemo(() => new Map(v.p.versions.map((x) => [x.takeId, x.n])), [v.p.versions]);
  const latestId = v.p.latest?.takeId;
  const newest = [...props.notes].reverse();
  return (
    <View style={{ gap: space.md }}>
      {props.top}
      {newest.length === 0 && !props.top ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.notes.empty')}</Text>
      ) : null}
      {newest.map((n) => {
        const older = n.onTakeId && n.onTakeId !== latestId ? versionN.get(n.onTakeId) : undefined;
        return (
          <HelpRow key={n.id} of="reference.note">
            <NoteItem ctx={ctx} note={n} label={noteLabel(ctx, n, (id) => versionN.get(id))} {...(older ? { older: t('reference.notes.madeWith', { version: versionTitle(older) }) } : {})} />
          </HelpRow>
        );
      })}
      {props.canAdd !== false ? <DashedBtn label={t('common.addNote')} onPress={() => setAdding(true)} disabled={props.disabled} hint={t('reference.notes.addHint')} /> : null}
      {adding && props.canAdd !== false ? <NoteSheet ctx={ctx} v={v} title={t('common.addNote')} where={t('reference.notes.whereWhole', { passage: v.title })} anchor={{ kind: 'passage' }} onClose={() => setAdding(false)} /> : null}
    </View>
  );
}

/** What someone asked of this passage, at the top of Notes. */
export function RequestNote(props: { ctx: Ctx; request: Parameters<typeof RequestBanner>[0]['request'] }) {
  return <RequestBanner ctx={props.ctx} request={props.request} />;
}

/**
 * Where a note's draft is kept: the note it answers, the verse it is on (at
 * whatever moment, in whichever Bible), the part, help or key word it is on
 * (decisions.md 149), else what it is on.
 */
function noteDraftAt(anchor: NoteAnchor): string {
  const reply = replyOf(anchor);
  if (reply) return `reply:${reply}`;
  const part = notePart(anchor);
  if (part) return `part:${part.part}`;
  const help = noteHelp(anchor);
  if (help) return `help:${help}`;
  return anchor.kind === 'verse' ? `verse:${anchor.verse}` : anchor.kind === 'term' ? `term:${anchor.termId}` : anchor.kind;
}

/**
 * A note by voice or text on the passage, a verse or a moment. What is said
 * or typed is kept as a draft only you see (decision 127): closing keeps it
 * for the next note there, Add a note puts it on the record and drops it.
 */
export function NoteSheet(props: { ctx: Ctx; v: Pick<PassageView, 'unitId'>; title: string; where: string; anchor: NoteAnchor; onClose: () => void; message?: string;
  /** The line under the title, in place of where the note goes. */ sub?: string;
  /**
   * Keep the note in the review instead of putting it on the record (decisions.md
   * 149): Add a note hands it over, and it is sent with the verdict.
   */
  onAdd?: (c: { text: string; hash: string | null }) => void;
  /**
   * What the sheet shows of the thing above the note (a part's verse chips, a key word's word), and what the note is
   * saved on: a verse of the part when one is picked; its draft stays the one of `anchor`
   * (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
   */
  on?: { top: ReactNode; anchor: NoteAnchor } }) {
  const { ctx } = props;
  const step = useNoteStep();
  const draft = useDraft(draftKey('note', ctx.session.actorId, ctx.language.languageId, props.v.unitId, noteDraftAt(props.anchor)), EMPTY_NOTE, isNoteDraft);
  const { text, hash } = draft.value;
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (props.onAdd) {
      props.onAdd({ text: text.trim(), hash });
      await draft.clear();
      props.onClose();
      return;
    }
    setBusy(true);
    const ok = await saveNote(ctx, props.v, props.on?.anchor ?? props.anchor, { text, blobHash: hash }, props.message ?? t('reference.notes.added'), step);
    if (ok) await draft.clear();
    setBusy(false);
    if (ok) props.onClose();
  };
  return (
    <Sheet visible title={props.title} sub={props.sub ?? t('reference.notes.sheetSub')} onClose={props.onClose}
      action={<SavedMark status={draft.status} help={t('saved.draftHelp')} />}
      footer={<PrimaryBtn help={t('help.stock.addNote')} label={t('common.addNote')} busy={busy} disabled={!text.trim() && !hash} onPress={() => void add()} />}>
      <View style={styles.where}><Text style={txt.smMuted}>{props.where}</Text></View>
      {props.on?.top}
      <VoiceNote ctx={ctx} label={t('common.sayIt')} hash={hash} at={noteIn(draft)} onChange={(h) => draft.set((d) => ({ ...d, hash: h }))} />
      <Field value={text} onChangeText={(x) => draft.set((d) => ({ ...d, text: x }))} placeholder={t('common.orTypeIt')} help={t('reference.notes.typeHelp')} multiline />
    </Sheet>
  );
}

// ---- earlier ------------------------------------------------------------------------------

interface EarlierItem { key: string; hlc: string; title: string; sub: string; hashes: string[]; text?: string; focus?: boolean; after?: string }

/**
 * The Earlier chip (a-wsPast): everything recorded for this passage so far,
 * oldest first: its versions (and what changed), the feedback on them, and
 * voice notes. Each plays where it is.
 */
export function EarlierPane(props: { ctx: Ctx; v: PassageView; focusReviewId?: string;
  /** Which steps' work shows (decisions.md 130): `record` for versions and notes written while recording, else a check. */ from?: (step: string) => boolean }) {
  const { ctx, v } = props;
  const me = ctx.session.actorId;
  const items = useMemo<EarlierItem[]>(() => {
    const out: EarlierItem[] = [];
    const from = props.from ?? (() => true);
    for (const x of from(RECORD_STEP) ? v.p.versions : []) {
      const who = x.by === me ? t('reference.earlier.yours') : ctx.name(x.by);
      out.push({ key: x.takeId, hlc: x.hlc, title: versionTitle(x.n), sub: who, after: when(x.hlc), hashes: x.cardHashes });
      if (x.changeBlobHash || (x.changeNote && x.n > 1)) {
        out.push({ key: `${x.takeId}:change`, hlc: x.hlc, title: t('reference.earlier.whatChanged', { version: versionTitle(x.n) }), sub: who, hashes: x.changeBlobHash ? [x.changeBlobHash] : [], ...(x.changeNote ? { text: x.changeNote } : {}) });
      }
    }
    for (const r of v.p.reviews) {
      if (!from(r.kindId)) continue;
      const kind = v.kind(r.kindId);
      const mine = r.by === me;
      const name = ctx.name(r.by);
      const made = kind.produces && r.artifacts?.length;
      const hashes = made ? r.artifacts!.map((c) => c.hash) : r.commentBlobHash ? [r.commentBlobHash] : [];
      if (!hashes.length && !r.comment) continue;
      const version = versionTitle(r.versionN);
      const outcome = made ? null : r.outcome === 'needs_changes' ? t('reference.earlier.needsChanges') : r.outcome === 'looks_good' ? t('reference.earlier.looksGood') : null;
      out.push({
        key: r.id, hlc: r.hlc, hashes, ...(r.comment ? { text: r.comment } : {}), focus: r.id === props.focusReviewId,
        title: made
          ? (mine ? t('reference.earlier.yourMade', { what: kind.produces!.what, version }) : t('reference.earlier.theirMade', { name, what: kind.produces!.what, version }))
          : (mine ? t('reference.earlier.yourFeedback', { version }) : t('reference.earlier.theirFeedback', { name, version })),
        sub: outcome ? [kind.name, outcome].join(' · ') : kind.name
      });
      if (r.response?.blobHash || r.response?.note) {
        out.push({ key: `${r.id}:response`, hlc: r.response.hlc,
          title: r.response.by === me ? t('reference.earlier.yourAnswer') : t('reference.earlier.theirAnswer', { name: ctx.name(r.response.by) }),
          sub: r.response.decision === 'kept' ? t('reference.earlier.keptIt') : t('reference.earlier.revised'), hashes: r.response.blobHash ? [r.response.blobHash] : [], ...(r.response.note ? { text: r.response.note } : {}) });
      }
    }
    for (const n of v.p.notes) {
      if (!n.blobHash || n.anchor.kind === 'study' || (n.anchor.kind === 'version' && n.anchor.role === 'change') || !from(n.kindId ?? RECORD_STEP)) continue;
      const verse = n.anchor.kind === 'verse' ? keyLabel(n.anchor.verse.slice(n.anchor.verse.indexOf(':') + 1)) : null;
      const title = n.by === me
        ? (verse ? t('reference.earlier.yourNoteOnVerse', { verse }) : t('reference.earlier.yourNote'))
        : (verse ? t('reference.earlier.theirNoteOnVerse', { name: ctx.name(n.by), verse }) : t('reference.earlier.theirNote', { name: ctx.name(n.by) }));
      out.push({ key: n.id, hlc: n.hlc, title, sub: when(n.hlc), hashes: [n.blobHash], ...(n.text ? { text: n.text } : {}) });
    }
    return out.sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0));
  }, [v, ctx, me, props.focusReviewId, props.from]);
  if (items.length === 0) return <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.earlier.empty')}</Text>;
  return (
    <View style={styles.card}>
      {items.map((it, i) => <HelpRow key={it.key} of="reference.earlier"><EarlierRow ctx={ctx} item={it} last={i === items.length - 1} /></HelpRow>)}
    </View>
  );
}

function EarlierRow(props: { ctx: Ctx; item: EarlierItem; last: boolean }) {
  const it = props.item;
  const clip = useClip(props.ctx.language, it.hashes);
  const whole = lengthClock(clip.lengths);
  const length = `${whole ? ` · ${whole}` : ''}${it.after ? ` · ${it.after}` : ''}`;
  if (it.hashes.length === 0) {
    return (
      <View style={[ps.playRow, !props.last && ps.rowBorder, it.focus && styles.focus]}>
        <View style={ps.playTile}><Ico name="chat" size={20} color={C.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={ps.rowTitle}>{it.title}</Text>
          <Text style={txt.smMuted}>{it.sub}</Text>
          {it.text ? <Text style={[txt.sm, { marginTop: 2 }]}>{t('reference.earlier.quoted', { text: it.text })}</Text> : null}
        </View>
      </View>
    );
  }
  return (
    <View style={[it.focus && styles.focus, !props.last && ps.rowBorder]}>
      <PlayRow title={it.title} sub={`${it.sub}${length}`} playing={clip.playing} loading={clip.loading} available={clip.available} onToggle={clip.toggle}
        last {...(clip.error ? { error: clip.error } : {})} />
      {it.text ? <Text style={[txt.sm, styles.earlierText]}>{t('reference.earlier.quoted', { text: it.text })}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  addHere: { alignSelf: 'flex-start', minHeight: target.min, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, marginLeft: 36, marginTop: space.xs, marginBottom: space.xs, backgroundColor: onColor.amber },
  verse: { borderRadius: radius.md, paddingHorizontal: space.xs, paddingVertical: 2, borderWidth: 1.5, borderColor: 'transparent', minHeight: target.min, justifyContent: 'center' },
  versePlaying: { backgroundColor: C.light, paddingHorizontal: space.sm },
  verseSelected: { borderColor: C.soft },
  verseText: { fontSize: T.base, lineHeight: 25, color: C.dark },
  verseNum: { fontSize: T.xs, fontWeight: '700', color: C.muted },
  verseNotes: { fontSize: T.xs, fontWeight: '800', color: TINT.amberText },
  dots: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.xs },
  dot: { minWidth: target.min, height: target.min, borderRadius: target.min / 2, paddingHorizontal: space.sm, backgroundColor: C.card,
    borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  dotHere: { backgroundColor: C.primary, borderColor: C.primary },
  dotText: { fontSize: T.sm, fontWeight: '800', color: C.muted },
  dotNotes: { position: 'absolute', top: 4, right: 4, width: 8, height: 8, borderRadius: 4, backgroundColor: TINT.amberText },
  term: { fontWeight: '700', color: C.primary, textDecorationLine: 'underline', textDecorationStyle: 'dotted' },
  under: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: 2 },
  pick: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.full, borderWidth: 1.5, borderColor: TINT.noteBorder, backgroundColor: TINT.note,
    flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 110 },
  bar: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm + 2, paddingHorizontal: space.lg, backgroundColor: C.card, borderBottomWidth: 1, borderColor: C.border },
  ourChip: { fontSize: T.xs, fontWeight: '700', color: TINT.greenText, backgroundColor: TINT.green },
  noteCard: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: 1, borderColor: C.border, padding: space.md + 2, gap: space.sm },
  noteText: { fontSize: T.base, lineHeight: 25, color: C.dark },
  where: { backgroundColor: C.card, borderLeftWidth: 3, borderColor: C.primary, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  focus: { backgroundColor: TINT.amber },
  wordRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  earlierText: { paddingLeft: 68, paddingRight: space.lg, paddingBottom: space.md, marginTop: -space.sm }
});
