// Review it and Already happened once the passage, the check and the version
// are here (useCapture.ts): what is still open, who hears it, the stage and
// the way between stages, and sending it (REV-3, REV-6). The parts of the
// screen draw from it (ListenStage, QuestionStage,
// DecideStage, WhatShouldChange, ReviewFooter and SaidSheets).
import { newCommandId, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { failureMessage } from '../diagnostics/report';
import { checkName } from '../flows/kindsModel';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { indexesFor } from '../sync/indexes';
import { firstName } from '../ui/people';
import {
  cleanAnswers, cleanSkips, firstOpenAt, isGroupKind, readiness, requestFor, reviewCapture, reviewStages, stageAt, stageBack, summaryLine, type StageId
} from './capture';
import { reviewDraftOf } from './reviewDraft';
import { reviewSentText, reviewSpecs } from './reviewSendModel';
import type { OpenCapture } from './useCapture';

/** Close a sheet, then leave: a screen opened under a closing sheet is hidden on some phones. */
const SHEET_GAP_MS = 400;

export type Outcome = 'looks_good' | 'needs_changes' | 'recorded';

export type Reviewing = ReturnType<typeof useReviewing>;

export function useReviewing(ctx: Ctx, logged: boolean, c: OpenCapture) {
  const { v, kind, kindId, version, makes, request, said, change, questions, context, actorId, stageNow, setWhy, setSheet } = c;
  const { answers, skipped, comment, feedback, moments, notes, people, givenBy, place, evidence, whoSaid, made, qi } = said;
  /** The question set aside: its sheet asks why. */
  const [skipFor, setSkipFor] = useState<string | null>(null);
  /** Looks good was tapped with words about what should change: send them too, or leave them out. */
  const [askChange, setAskChange] = useState(false);
  const [busy, setBusy] = useState(false);
  // Needs changes sent to whoever made the back translation this check hears, not to the translator.
  const [toBt, setToBt] = useState(false);

  // One name for the check on every screen (decision 91).
  const check = checkName(kindId, v.kinds);
  // Logged at a checkpoint: it goes on the record, but only a check done in the app opens the steps after it (decision 72).
  const checkpoint = logged && !makes && v.p.steps.some((st) => st.step.checkpoint && st.step.kindIds.includes(kindId));
  const voice = makes ? {} : said.voice;
  const captured = reviewCapture({ questions, answers, voice, moments: makes ? [] : moments, evidence: makes ? null : evidence,
    place, whoSaid: makes ? null : whoSaid ?? null });
  const ready = readiness(questions, captured.answers, skipped, comment, feedback?.hash ?? null, notes.length + moments.length);
  const group = isGroupKind(kind.id);
  const stages = reviewStages({ questions: questions.length, logged, makes: !!makes });
  const at = stageAt(stages, stageNow);
  const stage = stages[at]!.id;
  const next = stages[at + 1];
  const mine = version.by === actorId;
  // The translator's first name, for sentences about them; when it is you, the sentences say so themselves.
  const translator = firstName(ctx.name(version.by));
  // Needs changes goes to the translator: a back translation is taken as faithful, so what it gets wrong is
  // the translation's. The less obvious way sends it to whoever made the back translation this check hears,
  // to fix that (docs/decisions/2026-12-04-back-translation-in-stages.md).
  const btHeard = !makes && context?.compare?.outcome === 'recorded' && context.compare.takeId === version.takeId ? context.compare : undefined;
  const fixing = toBt ? btHeard : undefined;
  const toMine = fixing ? fixing.by === actorId : mine;
  const toName = fixing ? firstName(ctx.name(fixing.by)) : translator;
  const openAt = firstOpenAt(questions, captured.answers, skipped, voice);
  const whoLine = summaryLine([
    (group || !logged) && people > 0 && t('review.parts.people', { count: people }),
    logged && !group && givenBy.trim(),
    !logged && place.trim(),
    !makes && whoSaid && t('review.screen.whoRecorded')
  ]);
  const whoTitle = logged && !group ? t('review.screen.whoReviewed') : logged ? t('review.parts.howManyListened') : t('review.screen.whoIsListening');

  async function save(outcome: Outcome, opts: { withoutSaid?: boolean } = {}) {
    const state = ctx.language.state;
    if (!state || busy) return;
    // What was said about what should change goes with Looks good only when the reviewer says so.
    const text = opts.withoutSaid ? '' : comment.trim();
    const commentHash = opts.withoutSaid ? null : feedback?.hash ?? null;
    let specs: EventSpec[];
    try {
      specs = reviewSpecs(state, indexesFor(state), {
        commandId: newCommandId(actorId, Crypto.randomUUID()), unitId: v.unitId, kindId: kind.id, takeId: version.takeId, logged, outcome, text, commentHash,
        answers: cleanAnswers(questions, captured.answers), skipped: cleanSkips(questions, captured.answers, skipped),
        artifacts: captured.artifacts, place: captured.place, people, givenBy, group,
        // Already happened answers a request made of this person only.
        request: logged ? requestFor(v.p, kind.id, actorId, { mineOnly: true }) : request,
        fixing, makes: !!makes, made, source: c.source, notes, used: context ? c.usage.items() : []
      });
    } catch (e) {
      ctx.toast(t('review.screen.notSaved', { reason: logged ? failureMessage('add record: save', e) : failureMessage('review: send', e) }), 'problem');
      return;
    }
    // The toast names the person in full, as before: the back translator when the fix goes to them, else the translator.
    const message = reviewSentText({
      logged, outcome, mine, toMine, offline: ctx.language.online === false, name: ctx.name(fixing && outcome === 'needs_changes' ? fixing.by : version.by), checkpoint, check
    });
    setBusy(true);
    try {
      await ctx.act(specs, message);
    } catch {
      setBusy(false);
      return;
    }
    // Sent: it is on the record now, so the draft goes.
    void c.draft.clear();
    ctx.go('passage_record', { unitId: v.unitId, languageId: v.languageId });
  }

  return {
    ...c, logged, check, checkpoint, voice, captured, ready, group, stages, at, stage, next, mine, translator, btHeard, toBt, setToBt, toMine, toName,
    openAt, whoLine, whoTitle, skipFor, setSkipFor, askChange, setAskChange, busy, save,
    asker: request?.by ? ctx.name(request.by) : undefined,
    /** The question showing, under Questions. */
    question: questions[Math.min(qi, Math.max(0, questions.length - 1))],
    /** Something was said about the version as a whole. */
    spoken: !!comment.trim() || !!feedback,
    /** Next from Listen or a question: the next question, else the next stage. */
    goNext: () => {
      if (stage === 'questions' && qi < questions.length - 1) change({ qi: qi + 1 });
      else if (next) change({ stage: next.id, qi: 0 });
    },
    goStage: (id: StageId) => {
      setWhy(false);
      // A required question still open, else the last one: the way back from Decide.
      change({ stage: id, ...(id === 'questions' ? { qi: openAt >= 0 ? openAt : Math.max(0, questions.length - 1) } : {}) });
    },
    /** The question before, on screen as well as on Android's Back. */
    previous: () => {
      const back = stageBack(stages, stage, qi, questions.length);
      if (back) change(back);
    },
    /** Looks good, asking first when what was said is about what should change. */
    looksGood: () => {
      if (said.saidForChange && (comment.trim() || feedback)) setAskChange(true);
      else void save('looks_good');
    },
    /** ✕ leaves the review as a draft on this phone: said once, so nobody takes it for sent. */
    leave: () => {
      if (reviewDraftOf(said, version.takeId, c.opened)) ctx.toast(t('review.screen.keptNotSent'));
      ctx.back();
    },
    afterSheet: (go: () => void) => { setSheet(null); setTimeout(go, SHEET_GAP_MS); }
  };
}
