// Listen, the first stage of a review (REV-1): the version in the big player,
// its parts, what changed, the key words and study steps the team answered,
// the check's helps, Background one tap away, "Who is listening?", and
// Feedback at the bottom. A hold on any of them notes that one thing.
import { View } from 'react-native';
import { ClipPlayer } from '../audio/clipPlayer';
import { DictionaryPane } from '../helps/lazyDictionary';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { versionTitle } from '../passage/passageView';
import { VersionParts } from '../passage/versionParts';
import type { Ctx } from '../shell/ctx';
import { HoldLine, HoldTip } from '../ui/hold';
import { Card, Chip, Group, Ico, Row, SectionLabel } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { kindInSentence, listenLine, summaryLine } from './capture';
import { CheckHelps } from './CheckHelps';
import { ChangeCard, KeyWordRows, StudyRows } from './lazyListen';
import { Block, CompareCard, RequestBanner } from './parts';
import { ReviewFeedback } from './ReviewFeedback';
import { backgroundLine } from './reviewText';
import { DashedRow } from './reviewVoice';
import type { ReviewNotes } from './useReviewNotes';
import type { Reviewing } from './useReviewing';

export function ListenStage(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes }) {
  const { ctx, r, n } = props;
  const { v, kind, logged, check, checkpoint, version, request, makes, mine, translator, hint, context, shows, anyShown, dictionaries, change, setSheet } = r;
  const { place, evidence } = r.said;
  const directions = request && (request.note || request.noteBlobHash);
  const changed = version.n > 1 && (version.changeNote || version.changeBlobHash);
  return (
    <>
      {logged ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
          {t('review.screen.loggedIntro', { kind: kindInSentence(check) })}
          {checkpoint ? ` ${t('review.screen.loggedCheckpoint')}` : ''}
        </Text>
      ) : null}
      {/* Logged afterwards: who gave it and which version was played come first, as they make the record (screen-path.md). */}
      {logged ? <WhoRow r={r} /> : null}
      {logged && v.p.versions.length > 1 ? (
        <Block label={t('review.screen.whichVersion')}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {[...v.p.versions].reverse().map((x) => (
              <HelpRow key={x.takeId} of="review.version">
                <Chip label={versionTitle(x.n)} on={x.takeId === version.takeId} help={t('review.screen.whichVersionHelp')} onPress={() => change({ takeId: x.takeId })} />
              </HelpRow>
            ))}
          </View>
        </Block>
      ) : null}
      {directions ? <RequestBanner ctx={ctx} request={request} /> : null}
      <ClipPlayer language={ctx.language} hashes={version.cardHashes} big
        title={mine ? t('review.screen.versionByYou', { n: version.n }) : t('review.screen.versionBy', { n: version.n, name: translator })} sub={listenLine(kind.id, logged)}
        onPlay={() => change({ played: true })}
        {...(makes ? {} : { onNote: (s: number) => n.noteMoment(Math.round(s * 1000)) })} />
      {/* A hold on anything here adds a note on it (Caleb, 2026-12-03): said once, small, where every review starts; the first
          time, a line that points at the finger holding Part 1 instead, until the first hold or a tap on it. */}
      {makes ? null : hint.show ? <HoldTip label={t('review.hold.tip')} help={t('review.hold.tipHelp')} onClose={hint.done} />
        : <HoldLine label={t('review.hold.line')} help={t('review.hold.lineHelp')} />}
      {/* Its parts with their verses, so a reviewer can say where (decisions.md 82); a hold on one notes it. */}
      <VersionParts ctx={ctx} state={v.state} unitId={v.unitId} hashes={version.cardHashes}
        {...(makes ? { onlyNumbered: true } : {
          hold: {
            label: t('common.addNote'), help: t('review.hold.andHold', { help: t('passage.versions.partHelp') }), onHold: (i: number) => n.notePart(i),
            count: (hash: string) => n.counts.get(`part:${hash}`) ?? 0, countLabel: (count: number) => t('review.feedback.countLabel', { count }),
            ...(hint.show ? { hint: true } : {})
          }
        })} />
      {changed ? (
        <ChangeCard ctx={ctx} title={t('review.screen.whatChangedIn', { n: version.n })} note={version.changeNote ?? t('review.screen.saidInVoiceNote')}
          {...(version.changeBlobHash ? { hash: version.changeBlobHash } : {})} {...(makes ? {} : { onHold: n.noteChange, count: n.countOf('change') })} />
      ) : null}
      {context?.compare ? <CompareCard ctx={ctx} review={context.compare} kind={v.kind(context.compare.kindId)} version={version} {...(context.madeFrom ? { madeFrom: context.madeFrom } : {})} /> : null}
      {/* The key words tied to this version and the study steps the team answered: a tap opens one, a hold notes it. */}
      {context && shows?.terms ? (
        <KeyWordRows links={context.links} count={n.countOf} onOpen={(termId) => ctx.go('key_term_detail', { termId, unitId: v.unitId, languageId: v.languageId })}
          {...(makes ? {} : { onHold: n.noteTerm })} />
      ) : null}
      {context?.study && shows && (shows.guideAudio || shows.guideText) ? (
        <StudyRows ctx={ctx} study={context.study} count={n.countOf} onOpen={n.openStep} onOpenStudy={n.openStudy} {...(makes ? {} : { onHold: n.noteStep })} />
      ) : null}
      {context && shows?.dictionary && dictionaries.length ? (
        <>
          <SectionLabel label={t('translate.chips.dictionary')} />
          <Card><DictionaryPane ctx={ctx} unitId={v.unitId} /></Card>
        </>
      ) : null}
      <CheckHelps ctx={ctx} r={r} n={n} />
      {context && anyShown ? (
        <Group>
          <Row leading={<Ico name="layers" size={28} color={C.primary} />} label={t('review.parts.background')} sub={backgroundLine(context, { id: version.by, name: translator, you: mine })}
            help={t('review.screen.backgroundHelp')} onPress={() => setSheet('background')} last />
        </Group>
      ) : null}
      {logged ? null : <WhoRow r={r} />}
      {logged ? (
        <DashedRow icon="edit" label={t('review.screen.addDetails')}
          sub={summaryLine([
            place.trim() || t('review.screen.where'),
            !makes && (evidence ? t('review.screen.retellingRecorded') : t('review.screen.retelling'))
          ])} help={t('review.screen.addDetailsHelp')} onPress={() => setSheet('details')} />
      ) : null}
      <ReviewFeedback ctx={ctx} r={r} n={n} />
    </>
  );
}

/** "Who is listening?", or who gave it: optional, one tap from its sheet. */
function WhoRow(props: { r: Reviewing }) {
  const { logged, group, whoTitle, whoLine, setSheet } = props.r;
  return (
    <DashedRow icon="people" label={whoTitle} help={!logged ? t('review.screen.whoHelp') : group ? t('review.screen.howManyHelp') : t('review.screen.whoReviewedHelp')}
      {...(whoLine ? { sub: whoLine, done: true } : {})} right={whoLine ? t('review.shared.change') : t('review.shared.optional')} onPress={() => setSheet('who')} />
  );
}
