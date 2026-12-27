// The passage record, opened to go straight on to something: asking someone,
// a check to do now, or what a report is about. Each opens from the record, so
// Back leads to its passage.
import { useEffect, useInsertionEffect, useRef } from 'react';
import type { Ctx } from '../shell/ctx';
import { parseReportLink } from './reportLinkModel';
import type { PassageView } from './passageView';

/** Opens what the params ask for, once per arrival. `v` is null until the passage has loaded. */
export function useRecordArrival(ctx: Ctx, v: PassageView | null) {
  // Done's "Someone else" (decision 127): the version is on the record; choosing who to ask opens from here.
  const askSomeoneParam = ctx.params['askSomeone'];
  const goRef = useRef(ctx.go);
  useInsertionEffect(() => { goRef.current = ctx.go; });
  useEffect(() => {
    if (askSomeoneParam && v) goRef.current('ask_someone', { unitId: v.unitId, languageId: v.languageId, what: 'review', kindId: askSomeoneParam });
  }, [askSomeoneParam]); // eslint-disable-line react-hooks/exhaustive-deps -- once per arrival with the param; v is new on every draw
  // Done's "Do the … check" when nobody else could do it (decisions.md 178): the version is on the record; its check opens from here.
  const checkNowParam = ctx.params['checkNow'];
  useEffect(() => {
    if (checkNowParam && v) goRef.current(v.kind(checkNowParam).produces ? 'back_translation' : 'review_capture', { unitId: v.unitId, languageId: v.languageId, kindId: checkNowParam });
  }, [checkNowParam]); // eslint-disable-line react-hooks/exhaustive-deps -- once per arrival with the param; v is new on every draw
  // A report's Open (UI audit, finding 113): the reported version or review opens from here, so Back leads to its passage.
  // The passage may still be loading when the param arrives: wait for it, then open once.
  const reportedParam = ctx.params['reported'];
  const reportedOpened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!reportedParam || !v || reportedOpened.current === reportedParam) return;
    reportedOpened.current = reportedParam;
    const link = parseReportLink(reportedParam);
    const at = { unitId: v.unitId, languageId: v.languageId };
    if (link?.kind === 'version') goRef.current('version_detail', { ...at, takeId: link.id });
    else if (link?.kind === 'review') goRef.current('review_detail', { ...at, reviewId: link.id });
  }, [reportedParam, !!v]); // eslint-disable-line react-hooks/exhaustive-deps -- once per arrival with the param; v is new on every draw
}
