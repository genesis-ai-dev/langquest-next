// Pieces of the reviewing screens (UX demo src/screens/review.tsx and
// screens/shared.tsx): answer inputs for Yes/No, 1–5 and text questions
// (REV-2), who asked, the content a checking kind compares against (REV-5)
// and the count of who listened in a session that already happened (REV-6).
// A review that already happened goes on its one passage (decision 128), so the demo's
// "Also covered in this session" picker is not here. Built from kit.tsx only.
import type { KindDef, RequestView, ReviewView, SourcedQuestion, Version } from '@langquest-next/core';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { Banner, Card, Field, Ico, SectionLabel } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { t } from '../i18n';
import { nameInSentence } from '../i18n/format';
import { feedbackSource, when } from '../passage/passageView';
import { Authored, ReportFlag } from '../moderation/reportSheet';
import { authoredText, recordTarget } from '../moderation/reportTargets';
import { C, radius, space, target, type as T, withAlpha } from '../ui/theme';
import {
  ratingLabel, RATINGS, YES_NO, yesNoLabel
} from './capture';
import { a11yState } from '../ui/a11yModel';

// ---- answers --------------------------------------------------------------------------

/**
 * One 56pt choice in a row of equal choices (Yes/No, 1–5). No kit primitive
 * is an equal-width 56pt segment (Chip is a 48pt pill sized to its label),
 * so this stays; a screen reader hears it as one radio of the set.
 */
function Choice(props: { label: string; on: boolean; onPress: () => void; big?: boolean }) {
  const spot = useHelpSpot(props.label, t('review.simple.yourAnswerHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="radio" {...a11yState({ checked: props.on }, 'radio')} aria-checked={props.on} accessibilityLabel={props.label}
      style={({ pressed }) => [styles.choice, props.on ? { backgroundColor: C.primary } : null, pressed && { opacity: 0.7 }]}>
      <Text style={[props.big ? styles.choiceBig : styles.choiceLabel, { color: props.on ? C.white : C.dark }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

export function AnswerInput(props: { type: SourcedQuestion['q']['type']; value?: string; onChange: (v: string) => void }) {
  if (props.type === 'rating') {
    return (
      <View style={styles.choices} accessibilityRole="radiogroup">
        {/* help-each: each score is a different answer */}
        {RATINGS.map((n) => <Choice key={n} label={ratingLabel(n)} big on={props.value === n} onPress={() => props.onChange(n)} />)}
      </View>
    );
  }
  if (props.type === 'yesno') {
    return (
      <View style={styles.choices} accessibilityRole="radiogroup">
        {/* help-each: yes and no are different answers */}
        {YES_NO.map((v) => <Choice key={v} label={yesNoLabel(v)} on={props.value === v} onPress={() => props.onChange(v)} />)}
      </View>
    );
  }
  return <Field help={t('help.stock.typeAnswer')} value={props.value ?? ''} onChangeText={props.onChange} placeholder={t('review.parts.yourAnswer')} multiline />;
}

/** Who asked, by when, and their note. */
export function RequestBanner(props: { ctx: Ctx; request: RequestView }) {
  const r = props.request;
  const who = r.by ? props.ctx.name(r.by) : t('common.someone');
  return (
    <View style={{ gap: space.sm }}>
      <Banner icon={r.guest ? 'link' : 'assign'} title={t('review.parts.asked', { name: who })}
        {...(r.note ? { body: authoredText(props.ctx, r.by, r.note) } : {})} />
      {r.noteBlobHash ? (
        <Authored ctx={props.ctx} by={r.by}>
          <AudioClip language={props.ctx.language} hashes={[r.noteBlobHash]} label={t('review.parts.playDirections')} />
        </Authored>
      ) : null}
      {r.by && (r.note || r.noteBlobHash) ? (
        <View style={{ alignSelf: 'flex-end' }}>
          <ReportFlag ctx={props.ctx} target={recordTarget(props.ctx, 'request', r.id, r.by, r.unitId)} size={36} />
        </View>
      ) : null}
    </View>
  );
}

/** A kind that makes a back translation: the shipped one (its words may be in another language now), or one that says so. */
function makesBackTranslation(k: KindDef): boolean {
  return k.id === 'bt' || k.produces?.what === 'back translation';
}

/**
 * Content made for this check (a back translation for the Consultant
 * Check), at the top as the material to compare with the source, warned
 * when it was made from an older version (REV-5, ADR-015).
 */
export function CompareCard(props: {
  ctx: Ctx; review: ReviewView; kind: KindDef; version: Version;
  /** The content it was made from, and that content's language: the Swahili an English back translation was said from (docs/decisions/2026-12-04-back-translation-in-stages.md). */
  madeFrom?: { review: ReviewView; language: string };
}) {
  const r = props.review;
  const k = props.kind;
  const recordings = (r.artifacts ?? []).map((c) => c.hash);
  const bt = makesBackTranslation(k);
  const into = k.produces?.into ?? t('review.parts.aRecording');
  return (
    <Card style={{ borderColor: withAlpha(C.primary, 0.4), borderWidth: 1.5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ico name="swap" size={18} color={C.primary} />
        <Text style={[txt.label, { color: C.primary }]}>{t('review.parts.toCompare', { kind: k.name })}</Text>
      </View>
      <Text style={[txt.sm, { fontWeight: '700' }]}>{t('review.parts.compareFrom', { who: feedbackSource(r, props.ctx.name), n: r.versionN, when: when(r.hlc) })}</Text>
      {r.versionN !== props.version.n ? (
        <Banner icon="history" tone="amber" title={t('review.parts.madeFromOlder', { from: r.versionN, now: props.version.n })} />
      ) : null}
      <Authored ctx={props.ctx} by={r.by}>
        {recordings.length ? (
          <ClipNamed name={props.madeFrom ? into : null}>
            <AudioClip language={props.ctx.language} hashes={recordings}
              label={k.produces?.what ? t('review.parts.playThe', { what: nameInSentence(k.produces.what) }) : t('review.parts.playTheRecording')} />
          </ClipNamed>
        ) : <Text style={txt.xs}>{t('review.parts.noRecording')}</Text>}
        {props.madeFrom?.review.artifacts?.length ? (
          <ClipNamed name={props.madeFrom.language}>
            <AudioClip language={props.ctx.language} hashes={props.madeFrom.review.artifacts.map((c) => c.hash)}
              label={t('review.parts.playMadeFrom', { language: props.madeFrom.language })} />
          </ClipNamed>
        ) : null}
        {r.comment || r.commentBlobHash ? (
          <View style={styles.inset}>
            <Text style={txt.xsStrong}>{bt ? t('review.parts.btNote') : t('review.parts.theirNote')}</Text>
            {r.comment ? <Text style={txt.sm}>{r.comment}</Text> : null}
            {r.commentBlobHash ? <AudioClip language={props.ctx.language} hashes={[r.commentBlobHash]} label={t('review.parts.playTheirNote')} /> : null}
          </View>
        ) : null}
      </Authored>
    </Card>
  );
}

/** A clip with its language beside it, when the card plays two (what it was made from too); else the clip alone. */
function ClipNamed(props: { name: string | null; children: ReactNode }) {
  if (!props.name) return <>{props.children}</>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      {props.children}
      <Text style={[txt.sm, { fontWeight: '700', flexShrink: 1 }]}>{props.name}</Text>
    </View>
  );
}

// ---- a session that already happened (REV-6) ----------------------------------------------------------

/**
 * How many listened: − and + around the count (a group kind). Kit has no
 * minus icon and SmallBtn takes no spoken label, so these are 56pt
 * Pressables that say "One fewer person" / "One more person".
 */
export function PeopleCounter(props: { value: number; onChange: (n: number) => void }) {
  const n = props.value;
  const fewer = useHelpSpot(t('review.parts.oneFewer'), t('review.parts.counterHelp'), () => props.onChange(Math.max(0, n - 1)));
  const more = useHelpSpot(t('review.parts.oneMore'), t('review.parts.counterHelp'), () => props.onChange(n + 1));
  return (
    <View style={styles.counter}>
      <Pressable onPress={fewer.onPress} disabled={n === 0 && !fewer.id} accessibilityRole="button" accessibilityLabel={t('review.parts.oneFewer')}
        style={({ pressed }) => [styles.counterBtn, n === 0 && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}>
        <Text style={styles.counterSign}>−</Text>
        <HelpBadge spot={fewer} />
      </Pressable>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm }}>
        <Ico name="people" size={22} color={C.muted} />
        <Text style={[txt.body, { fontWeight: '600', color: n ? C.dark : C.muted, flexShrink: 1, textAlign: 'center' }]}>{n ? t('review.parts.people', { count: n }) : t('review.parts.howManyListened')}</Text>
      </View>
      <Pressable onPress={more.onPress} accessibilityRole="button" accessibilityLabel={t('review.parts.oneMore')}
        style={({ pressed }) => [styles.counterBtn, pressed && { opacity: 0.6 }]}>
        <Text style={styles.counterSign}>+</Text>
        <HelpBadge spot={more} />
      </Pressable>
    </View>
  );
}

/** A labelled block in the body: a small heading and what goes under it. */
export function Block(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={props.label} />
      {props.hint ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{props.hint}</Text> : null}
      {props.children}
    </View>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', gap: space.sm },
  choice: { flex: 1, minHeight: target.primary, borderRadius: radius.md, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  choiceLabel: { fontSize: T.base, fontWeight: '600' },
  choiceBig: { fontSize: T.lg, fontWeight: '700' },
  inset: { backgroundColor: C.bg, borderRadius: radius.md, padding: space.md, gap: space.xs },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card },
  counterBtn: { width: target.primary, height: target.primary, borderRadius: radius.md, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  counterSign: { fontSize: T.xxl, fontWeight: '600', color: C.dark }
});
