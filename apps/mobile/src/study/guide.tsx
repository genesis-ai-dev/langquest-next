// A guide's step, as the study reader and the recording workspace's Guide
// chip show it (decision 71; demo ADR-035; demo simple/translator.tsx Study,
// StudyLesson, Workspace's guide): the step spoken (Back 10 s, Note at a
// moment) when it has audio, its text with glossary words dotted-underlined
// (tap for the meaning), pictures and maps as cards where the text links or
// names them and the rest after it (picturesModel.ts, LAN-222), and its
// callouts ("Stop here." on amber). Any part takes a note or an answer
// (STUDY-7). Nothing here depends on which method wrote the guide.
import { keyTermsFor, type CalloutKind, type KeyWordDoc, type PassageNote } from '@langquest-next/core';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { useHelpOn, useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Ico, SmallBtn, type IconName } from '../ui/kit';
import { Opened } from '../ui/RevealScroll';
import { txt } from '../ui/textStyles';
import type { PassageView } from '../passage/passageView';
import type { StudyGuide, StudyResource } from './guides';
import { glossaryEntryOf } from './libraryGuides';
import { guidePictures } from './picturesModel';
import { useStudyFileUri } from './useStudyFileUri';
import type { StudyProgress, StudyStepStatus } from './progress';
import { clock, inlineParts, isCallout, isQuestion, secondsOf, sectionLabel, studySections, type StudySection } from './text';
import { ContributeSheet, GlossarySheet, MediaSheet, StudyNote } from './ui';
import { calloutLabel, shownClock } from './studyText';
import { placeNotes, sectionAnchor, sectionDraftAt } from './sectionNotesModel';
import { saveNote } from './studyActions';
import { useStudyAudio } from './useStudyAudio';
import { C, radius, space, target, TINT, type as T } from '../ui/theme';
import { Callout, MiniPlayer, StepNav, StepsSheet } from '../recording/blocks';
import { styles as ps } from '../recording/blockStyles';
import { guideLanguage } from './guideText';
import { useNoteStep } from '../checks/useNoteStep';
import { useKeyWordLists } from '../keyTerms/useKeyWordLists';
import { guideTermWord, ownTermId, ownWordOf, shortName, type KeyWordList } from '../keyTerms/listsModel';
import { AddWordSheet } from '../helps/reference';
import { a11yState } from '../ui/a11yModel';
import { useKnownLanguages } from '../account/useKnownLanguages';
import { languageLabel } from '../reference/languages';
import { sameLanguage } from '../reference/languageCodesModel';

/** ‹ 2/6 Setting the stage ▾ ›, and the sheet of every step it opens. */
export function GuideNav(props: { ctx: Ctx; sp: StudyProgress; index: number; onIndex: (i: number) => void; sheetFooter?: React.ReactNode }) {
  const { sp } = props;
  const [listing, setListing] = useState(false);
  const step = sp.steps[props.index] ?? sp.steps[0]!;
  const people = sp.people.map((p) => props.ctx.name(p));
  const progress = { done: sp.doneCount, total: sp.steps.length };
  const sub = people.length === 0 ? t('study.guide.progress', progress)
    : people.length === 1 ? t('study.guide.progressByOne', { ...progress, name: people[0] })
    : people.length === 2 ? t('study.guide.progressByTwo', { ...progress, first: people[0], second: people[1] })
    : t('study.guide.progressByMore', { ...progress, first: people[0], second: people[1] });
  return (
    <>
      <StepNav index={props.index} count={sp.steps.length} title={step.step.title}
        onPrev={() => props.onIndex(Math.max(0, props.index - 1))} onNext={() => props.onIndex(Math.min(sp.steps.length - 1, props.index + 1))}
        onList={() => setListing(true)} />
      {listing ? (
        <StepsSheet title={t('study.guide.stepsTitle', { count: sp.steps.length })} sub={sub}
          steps={sp.steps.map((s) => ({ title: s.step.title, ...(s.step.phase ? { phase: s.step.phase } : {}), done: !!s.done }))}
          current={props.index} onPick={(i) => { setListing(false); props.onIndex(i); }} onClose={() => setListing(false)}>
          {props.sheetFooter}
        </StepsSheet>
      ) : null}
    </>
  );
}

/** One step. Keyed by step, so moving on starts its audio fresh. */
export function GuideStep(props: {
  ctx: Ctx; v: PassageView; guide: StudyGuide; status: StudyStepStatus; canContribute: boolean;
  /** The step spoken, at the top: the study shows it; the workspace keeps to the text. */
  spoken: boolean;
  /** The step's words: false when the step hears the guide but does not read it (decisions.md 130). */
  read?: boolean;
  hidden?: boolean;
  /** Open a key term (an edge from this screen). */
  onTerm?: (termId: string) => void;
}) {
  const { ctx, v, guide, status } = props;
  const noteStep = useNoteStep();
  const step = status.step;
  const sections = useMemo(() => studySections(step.text), [step.text]);
  const hasAudio = !!(step.audio.url || step.audio.file);
  const { uri: audioUri, failed: notHere } = useStudyFileUri(ctx.language.orgId, step.audio.file, step.audio.url);
  const audio = useStudyAudio(audioUri, step.audio.seconds, ctx.language);
  const [selected, setSelected] = useState<string | null>(null);
  // The part just tapped: the note button it opens is brought into view (LAN-646).
  const tapped = useRef<string | null>(null);
  // A note or answer being added. Its draft is kept per part of the step, and one for the step's moments (whichever moment it is noted at).
  const [adding, setAdding] = useState<{ sectionId?: string; at?: string; quote: string; answer: boolean } | null>(null);
  const [resource, setResource] = useState<StudyResource | null>(null);
  const pictures = useMemo(() => guidePictures(guide), [guide]);
  const placed = pictures.step(step.id, props.read !== false);
  useEffect(() => () => audio.pause(), []); // eslint-disable-line react-hooks/exhaustive-deps -- it reads only refs, so the first draw's copy is enough on unmount
  useEffect(() => { if (props.hidden) audio.pause(); }, [props.hidden]); // eslint-disable-line react-hooks/exhaustive-deps -- pause reads only refs; this runs when the screen hides, not on every draw

  const momentOf = (n: PassageNote) => (n.anchor.kind === 'study' && n.anchor.at ? secondsOf(n.anchor.at) : -1);
  const atMoment = status.notes.filter((n) => momentOf(n) >= 0).sort((a, b) => momentOf(a) - momentOf(b));
  const onSections = useMemo(() => placeNotes(sections, status.notes), [sections, status.notes]);
  const onStep = status.notes.filter((n) => n.anchor.kind === 'study' && !n.anchor.sectionId && momentOf(n) < 0);
  const open = (r: StudyResource) => { audio.pause(); setResource(r); };
  // A glossary word the team's key-word list holds by the same id (FIA's guides and FIA's key words, decision 172).
  const { lists } = useKeyWordLists(ctx);
  const listWord = resource?.kind === 'term' ? guideTermWord(lists, guide.pattern, resource.ref) : null;
  const [addingWord, setAddingWord] = useState<{ list: KeyWordList; word: KeyWordDoc } | null>(null);
  const term = (() => {
    const state = ctx.language.state;
    if (!state || resource?.kind !== 'term') return null;
    const own = keyTermsFor(state);
    const name = resource.title.trim().toLowerCase();
    return (listWord ? ownWordOf(listWord.list, listWord.word, own) : null) ?? own.find((k) => k.term.trim().toLowerCase() === name) ?? null;
  })();
  const canAdd = ctx.session.can('fill_reference') || ctx.session.can('manage_reference');
  const entry = resource?.kind === 'term' ? glossaryEntryOf(guide, resource.ref) : null;
  const lang = guideLanguage(guide);

  return (
    <View style={{ gap: space.md }}>
      <NotInYours ctx={ctx} guide={guide} />
      {props.spoken && hasAudio ? (
        <MiniPlayer title={t('study.guide.spoken')} sub={audio.failed ? t('study.guide.couldNotLoad') : notHere ? t('recording.player.notOnDeviceYet') : !audioUri ? t('study.guide.gettingRecording') : [shownClock(audio.playing || audio.time > 0 ? audio.time : audio.duration), lang].filter(Boolean).join(' · ')}
          playing={audio.playing} available={!audio.failed && !!audioUri} onToggle={audio.toggle} onBack10={() => audio.seek(audio.time - 10)} backDisabled={audio.time <= 0}
          {...(props.canContribute ? { onNote: () => { audio.pause(); setAdding({ at: clock(audio.time), quote: t('study.guide.recordingAt', { time: shownClock(audio.time) }), answer: false }); } } : {})} />
      ) : null}

      {atMoment.length > 0 ? (
        <View style={{ gap: space.sm }}>
          {atMoment.map((n) => <HelpRow key={n.id} of="study.note"><StudyNote ctx={ctx} note={n} label={t('study.guide.at', { time: shownClock(momentOf(n)) })} /></HelpRow>)}
        </View>
      ) : null}

      {props.read === false ? null : sections.map((sec) => (
        <HelpRow key={sec.id} of="study.section">
          <SectionView ctx={ctx} section={sec} resolve={pictures.resolve} media={placed.bySection[sec.id] ?? []} notes={onSections.bySection[sec.id] ?? []} orgId={ctx.language.orgId}
            selected={selected === sec.id} canContribute={props.canContribute}
            tapped={tapped} onSelect={() => { tapped.current = selected === sec.id ? null : sec.id; setSelected(tapped.current); }}
            onAdd={() => setAdding({ sectionId: sec.id, quote: sectionLabel(sec, 120), answer: isQuestion(sec) })}
            onOpen={open} />
        </HelpRow>
      ))}

      {placed.end.length > 0 ? (
        <View style={{ gap: space.sm }}>
          {placed.end.map((r) => <HelpRow key={r.ref} of="study.picture"><MediaCard resource={r} orgId={ctx.language.orgId} onPress={() => open(r)} /></HelpRow>)}
        </View>
      ) : null}

      {props.read !== false && onSections.gone.length > 0 ? (
        <View style={{ gap: space.sm }}>
          {onSections.gone.map(({ note, was }) => (
            <HelpRow key={note.id} of="study.note">
              <StudyNote ctx={ctx} note={note} label={was ? t('study.guide.noLongerHere', { words: was }) : undefined} />
            </HelpRow>
          ))}
        </View>
      ) : null}

      {onStep.length > 0 ? <View style={{ gap: space.sm }}>{onStep.map((n) => <HelpRow key={n.id} of="study.note"><StudyNote ctx={ctx} note={n} /></HelpRow>)}</View> : null}

      {adding ? (
        <ContributeSheet ctx={ctx} unitId={v.unitId} languageId={v.languageId} title={adding.answer ? t('study.guide.yourAnswer') : t('common.addNote')}
          where={`${step.title} · ${adding.quote}`} answer={adding.answer}
          draftAt={`study:${guide.id}:${step.id}:${adding.sectionId ? sectionDraftAt(sectionAnchor(sections, adding.sectionId)) : adding.at ? 'moment' : 'step'}`}
          {...(adding.sectionId ? { draftWasAt: `study:${guide.id}:${step.id}:${adding.sectionId}` } : {})}
          onClose={() => { setAdding(null); setSelected(null); }}
          onSave={(c) => saveNote(ctx, v, {
            kind: 'study', guideId: guide.id, stepId: step.id,
            ...(adding.sectionId ? sectionAnchor(sections, adding.sectionId) : {}), ...(adding.at ? { at: adding.at } : {})
          }, c, adding.at ? t('study.guide.noteAddedAt', { time: shownClock(secondsOf(adding.at)) }) : t('study.guide.added'), noteStep)} />
      ) : null}
      {resource && resource.kind !== 'term' ? <MediaSheet resource={resource} source={lang ? t('study.guide.mediaSourceLanguage', { language: lang }) : t('study.guide.mediaSource')} orgId={ctx.language.orgId} onClose={() => setResource(null)} /> : null}
      {resource && entry ? (
        <GlossarySheet entry={entry} source={lang ? t('study.guide.glossarySourceLanguage', { language: lang }) : t('study.guide.glossarySource')} orgId={ctx.language.orgId} hasKeyTerm={!!term && !!props.onTerm} onClose={() => setResource(null)}
          onOpenTerm={() => { if (!term || !props.onTerm) return; setResource(null); props.onTerm(term.termId); }}
          {...(listWord && !term && canAdd && props.canContribute ? {
            add: {
              language: v.language, help: t('keyTerms.sheet.addHelp', { language: v.language, name: shortName(listWord.list) }),
              onPress: () => { setResource(null); setAddingWord(listWord); }
            }
          } : {})} />
      ) : null}
      {addingWord ? (
        <AddWordSheet ctx={ctx} v={v} draftTakeId={v.p.draftTakeId} bibleName="" onClose={() => setAddingWord(null)}
          prefill={{ term: addingWord.word.term, gloss: addingWord.word.gloss, taken: { termId: ownTermId(addingWord.list, addingWord.word), term: addingWord.word.term } }} />
      ) : null}
    </View>
  );
}

/**
 * The guide is not in a language this person knows (Me → Languages I know):
 * this passage has none in theirs, so the team's shows (Caleb, 2026-12-08).
 * A mark, not words: their language struck through, then the one shown.
 */
function NotInYours(props: { ctx: Ctx; guide: StudyGuide }) {
  const { chosen } = useKnownLanguages(props.ctx.session.actorId);
  const shown = props.guide.language;
  const wanted = chosen[0];
  const label = wanted && shown ? t('study.guide.notInYours', { wanted: languageLabel(wanted), shown: languageLabel(shown) }) : '';
  const spot = useHelpSpot(label, t('study.guide.notInYoursHelp'), undefined);
  if (!wanted || !shown || chosen.some((c) => sameLanguage(c, shown))) return null;
  return (
    <View accessible accessibilityLabel={label} style={ms.mark}>
      <Ico name="globe" size={16} color={TINT.amberText} />
      <Text style={[txt.xsStrong, ms.struck]}>{languageLabel(wanted)}</Text>
      <Ico name="arrowR" size={14} color={TINT.amberText} />
      <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{languageLabel(shown)}</Text>
      <HelpBadge spot={spot} />
    </View>
  );
}

const ms = StyleSheet.create({
  mark: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.full, backgroundColor: TINT.amber },
  struck: { color: TINT.amberText, textDecorationLine: 'line-through' }
});

/** Each callout kind's icon and tone; its word is study/ui's `calloutLabel`. */
const CALLOUTS: Record<CalloutKind, { icon: IconName; tone: 'amber' | 'brand' | 'green' | 'gray' }> = {
  action: { icon: 'clock', tone: 'amber' },
  warning: { icon: 'flag', tone: 'amber' },
  note: { icon: 'note', tone: 'gray' },
  question: { icon: 'help', tone: 'brand' },
  culture: { icon: 'globe', tone: 'green' }
};

/** Inline text: bold, glossary words dotted-underlined, pictures and maps as links. A link the guide has nothing for reads as plain words. */
function Inline(props: { text: string; resolve: Resolve; onOpen: (r: StudyResource) => void }) {
  // While help is on a link does not open: the part around it explains it instead.
  const helpOn = useHelpOn();
  return (
    <>
      {inlineParts(props.text).map((p, i) => {
        if (p.type === 'text') return <Text key={i}>{p.text}</Text>;
        if (p.type === 'bold') return <Text key={i} style={{ fontWeight: '800' }}>{p.text}</Text>;
        const r = props.resolve(p.ref, p.text);
        if (!r) return <Text key={i}>{p.text}</Text>;
        return (
          <Text key={i} onPress={helpOn ? undefined : () => props.onOpen(r)} accessibilityRole="link" suppressHighlighting={false}
            accessibilityHint={r.kind === 'term' ? t('study.guide.tapForMeaning') : t('study.guide.opensPicture')}
            style={r.kind === 'term' ? styles.word : styles.link}>{p.text}</Text>
        );
      })}
    </>
  );
}

type Resolve = (ref: string, label: string) => StudyResource | null;

/** A part that only explains itself, while help is on: its marks, for whoever cannot note it. */
const NOTHING = () => undefined;

/**
 * One section: tap to select it, then note it. A question shows its Answer
 * button without a tap first, and a tap on it answers too: hidden until
 * selected, most went unanswered (UI audit, finding 39). Pictures and maps
 * it links or names follow as cards (`media`, picturesModel.ts).
 */
export function SectionView(props: {
  ctx: Ctx; section: StudySection; resolve: Resolve; media: StudyResource[]; notes: StudyStepStatus['notes']; orgId: string | null;
  selected: boolean; canContribute: boolean; tapped: RefObject<string | null>; onSelect: () => void; onAdd: () => void; onOpen: (r: StudyResource) => void;
}) {
  const sec = props.section;
  const question = isQuestion(sec);
  const links = inlineParts(sec.text).flatMap((p) => (p.type === 'link' && props.resolve(p.ref, p.text) ? [p] : []));
  const inline = <Inline text={sec.text} resolve={props.resolve} onOpen={props.onOpen} />;
  // What a tap does, then what its marks mean: underlined words that open, and the count of its notes.
  const marked = links.length > 0 || props.notes.length > 0;
  const detail = [
    props.canContribute ? (question ? t('study.guide.help.tapToAnswer') : t('study.guide.help.tapToNote')) : null,
    links.length ? t('study.guide.help.links') : null,
    props.notes.length && !props.selected ? t('study.guide.help.noteCount') : null
  ].filter(Boolean).join(' ');
  const select = useHelpSpot(question ? t('study.guide.help.question') : t('study.guide.help.part'), detail || undefined,
    props.canContribute ? (question ? props.onAdd : props.onSelect) : marked ? NOTHING : undefined);
  const on = props.selected && !question;
  const body = isCallout(sec.kind) ? (
    <Callout {...CALLOUTS[sec.kind]} label={calloutLabel(sec.kind)}>{inline}</Callout>
  ) : sec.kind === 'item' ? (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <Text style={[styles.reading, styles.itemMark]}>{sec.n ? `${sec.n}.` : '•'}</Text>
      <Text style={[styles.reading, { flex: 1 }, question && { fontWeight: '600' }]}>{inline}</Text>
    </View>
  ) : sec.kind === 'heading' ? <Text style={txt.h3}>{inline}</Text> : <Text style={styles.reading}>{inline}</Text>;
  return (
    <View style={{ gap: space.sm }}>
      <Pressable disabled={!props.canContribute && !select.id} onPress={props.canContribute || select.id ? select.onPress : undefined} accessibilityRole={props.canContribute ? 'button' : undefined}
        {...a11yState(question ? undefined : { selected: on }, props.canContribute ? 'button' : undefined, 'current')} style={[styles.section, on && styles.sectionOn]}>
        {body}
        {props.notes.length > 0 && !on ? <View style={styles.count}><Text style={styles.countText}>{formatNumber(props.notes.length)}</Text></View> : null}
        <HelpBadge spot={select} />
      </Pressable>
      {(on || question) && props.canContribute ? (
        <Opened id={sec.id} tapped={props.tapped}>
          <View style={{ flexDirection: 'row' }}>
            <SmallBtn label={question ? t('study.guide.answer') : t('common.addNote')} icon={question ? 'mic' : 'note'} tone="primary" onPress={props.onAdd}
              help={question ? t('study.guide.answerHelp') : t('study.guide.addNoteHelp')} />
          </View>
        </Opened>
      ) : null}
      {props.media.map((r) => <HelpRow key={r.ref} of="study.picture"><MediaCard resource={r} orgId={props.orgId} onPress={() => props.onOpen(r)} /></HelpRow>)}
      {props.notes.map((n) => <HelpRow key={n.id} of="study.note"><StudyNote ctx={props.ctx} note={n} label={question ? t('study.guide.answerNote') : undefined} /></HelpRow>)}
    </View>
  );
}

/** A picture or map the text links to (demo Picture): a thumbnail and its title; a tap shows it full width. */
export function MediaCard(props: { resource: StudyResource; orgId: string | null; onPress: () => void }) {
  // FIA's first picture of a set sometimes has no file: the thumbnail is the first one that does.
  const first = props.resource.media?.find((m) => m.url || m.file) ?? props.resource.media?.[0];
  const { uri } = useStudyFileUri(props.orgId, first?.file, first?.url);
  const [failed, setFailed] = useState(false);
  const spot = useHelpSpot(props.resource.title, t('study.guide.help.picture'), props.onPress);
  const picture = uri && !failed && first?.kind !== 'video';
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('study.guide.picture', { title: props.resource.title })}
      style={({ pressed }) => [styles.media, pressed && ps.pressed]}>
      <View style={styles.thumb}>
        {picture ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} />
          : <Ico name={props.resource.kind === 'map' ? 'map' : first?.kind === 'video' ? 'video' : 'media'} size={26} color={C.faint} />}
      </View>
      <Text style={[txt.body, { flex: 1, fontWeight: '700' }]} numberOfLines={2}>{props.resource.title}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  reading: { fontSize: T.base, lineHeight: 26, color: C.dark },
  itemMark: { width: 24, textAlign: 'right', fontWeight: '700', color: C.primary },
  word: { fontWeight: '700', color: C.primary, textDecorationLine: 'underline', textDecorationStyle: 'dotted' },
  link: { fontWeight: '700', color: C.primary, textDecorationLine: 'underline' },
  section: { borderRadius: radius.md, borderWidth: 1.5, borderColor: 'transparent', minHeight: target.min - 8, justifyContent: 'center' },
  sectionOn: { borderColor: C.soft, backgroundColor: C.light, padding: space.xs },
  count: { position: 'absolute', right: -4, top: -6, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: TINT.amberText, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: T.xs, fontWeight: '800', color: C.white },
  media: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.md + 2, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  thumb: { width: 72, height: 54, borderRadius: radius.sm + 2, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }
});
