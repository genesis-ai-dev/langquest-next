// The top half of the back translation workspace (btWorkspace.tsx).
import type { ReviewView, Version } from '@langquest-next/core';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import { ClipPlayer } from '../audio/clipPlayer';
import type { Ctx } from '../shell/ctx';
import { HelpClip } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Banner } from '../ui/kit';
import { RevealScroll } from '../ui/RevealScroll';
import { txt } from '../ui/textStyles';
import { CheckNotes } from '../passage/checkNotes';
import type { PassageView } from '../passage/passageView';
import { checkName } from '../flows/kindsModel';
import { space } from '../ui/theme';
import { RefChips } from './blocks';
import { BiblePane, EarlierPane, KeyWordsPane, NotesPane } from '../helps/reference';
import { GuideNav, GuideStep } from '../study/guide';
import type { BackTranslating } from './useBackTranslation';
import type { BackTop } from './useBackTranslationTop';

/** The version (or the content it is made from) to listen to, a part at a time, or what the check shows beside it. */
export function BackTranslationTop(props: {
  ctx: Ctx; v: PassageView; of: Version; b: BackTranslating; top: BackTop; what: string; language: string; title: string;
  /** What is above the version: feedback on what was made before, what the request asks, and who it goes on. */
  above: ReactNode; sub: string; onNote: (atMs: number) => void;
}) {
  const { ctx, v, of, b, top: x } = props;
  const { part, recording, blocked } = b;
  const { top, shows, bible, study, guide, step } = x;
  const partN = part ? part.index + 1 : null;
  return (
    <View style={{ flex: 1 }}>
      <RefChips items={x.chips} value={top} onChange={x.setTop} />
      {top === 'guide' && study ? <GuideNav ctx={ctx} sp={study} index={x.gStep} onIndex={x.setGuideStep} /> : null}
      <HelpClip style={{ flex: 1 }}>
        {/* The Bible scrolls its own words under a player that stays put (LAN-130). */}
        {top === 'bible' ? (
          <BiblePane ctx={ctx} v={v} bible={bible} terms={x.unitTerms} canNote={!recording} selected={x.verse} onSelect={x.setVerse} hear={shows.bibleAudio} read={shows.bibleText}
            scroll={styles.paneBody} />
        ) : (
          <RevealScroll style={{ flex: 1 }} contentContainerStyle={styles.paneBody}
            accessibilityLabel={partN ? t('backTranslation.listenToPart', { n: of.n, part: partN }) : t('backTranslation.listenTo', { n: of.n })}>
            {top === 'guide' && guide && step ? (
              <GuideStep key={step.step.id} ctx={ctx} v={v} guide={guide} status={step} spoken={shows.guideAudio} read={shows.guideText} canContribute={!recording} />
            ) : top === 'terms' ? (
              <KeyWordsPane ctx={ctx} v={v} terms={x.unitTerms} rows={bible.rows} bibleName={bible.option?.abbreviation ?? ''} bibleLanguage={bible.option?.language} draftTakeId={undefined} canTie={false} disabled={blocked}
                canHear={x.chips.some((c) => c.id === 'bible') && bible.timed && !bible.audioAbsent} onHear={x.hearVerse} />
            ) : top === 'notes' ? (
              <NotesPane ctx={ctx} v={v} notes={x.passageNotes} disabled={blocked} />
            ) : top === 'earlier' ? (
              <EarlierPane ctx={ctx} v={v} from={x.earlierFrom} />
            ) : (
              <>
                {props.above}
                {b.madeFrom ? (
                  <Banner icon="history" tone="amber" title={t('backTranslation.madeFrom', { n: b.madeFrom.n })}
                    body={t('backTranslation.madeFromBody', { n: of.n, what: props.what })} />
                ) : null}
                {part && b.heardHashes.length ? (
                  <ClipPlayer language={ctx.language} hashes={b.heardHashes} listen={b.loop.hooks} title={props.title} sub={props.sub}
                    onNote={(s) => props.onNote(Math.round(s * 1000))} />
                ) : part ? <Text style={[txt.smMuted, { textAlign: 'center' }]}>{t('backTranslation.nothingForPart', { language: props.language })}</Text> : null}
              </>
            )}
          </RevealScroll>
        )}
      </HelpClip>
    </View>
  );
}

/**
 * Feedback on what this step made, from a check of it (docs/decisions/2026-12-04-back-translation-in-stages.md):
 * what the checker said, their voice note and the notes sent with it, which can be all there is, above the
 * part being said again.
 */
export function FeedbackBanner({ ctx, v, review }: { ctx: Ctx; v: PassageView; review: ReviewView }) {
  // Notes said at a moment before notes said what they are on went as the review's recordings (decisions.md 149).
  const said = [...(review.commentBlobHash ? [review.commentBlobHash] : []), ...(review.artifacts ?? []).filter((c) => c.atMs !== undefined).map((c) => c.hash)];
  return (
    <View style={{ gap: space.xs }}>
      <Banner icon="chat" tone="amber" title={t('backTranslation.feedbackFrom', { check: checkName(review.kindId, v.kinds), name: ctx.name(review.by) })}
        {...(review.comment ? { body: review.comment } : {})} />
      {said.length ? <AudioClip language={ctx.language} hashes={said} label={t('review.parts.playTheirNote')} /> : null}
      <CheckNotes ctx={ctx} v={v} reviewId={review.id} kindId={review.kindId} readOnly />
    </View>
  );
}

const styles = StyleSheet.create({
  paneBody: { padding: space.lg, gap: space.sm + 2 }
});
