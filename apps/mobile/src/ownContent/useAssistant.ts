// The assistant of Bring in our own content (docs/own-content.md): it helps
// with the first try and then changes the rules as the admin asks. It reads
// an outline of the files and answers with rules; our code runs them, counts,
// and shows the share before and after. With no key set there is none, and
// nothing of it is on the page.
import type { ContentRules, Count, RulesChange } from '@langquest-next/own-content';
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { currentLanguage } from '../i18n';
import type { AssistantJob, Open, Work } from './assistantJobs';
import { askAssistant, assistantUse, type Answered } from './assistantCall';
import { noWorse, shareShown, talkOf, type AssistantMessage, type AssistantUse } from './assistantModel';

export function useAssistant<W extends { rules: R }, R, C>(orgId: string, job: AssistantJob<W, R, C>) {
  const [use, setUse] = useState<AssistantUse | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState('');
  const [failed, setFailed] = useState(false);
  const [helps, setHelps] = useState(true);
  const [panel, setPanel] = useState<'chat' | 'hand'>('chat');
  // The rules before the last change and after it: Undo is there while nothing else changed them.
  const [last, setLast] = useState<{ id: number; before: R; after: R } | null>(null);
  // The files it says belong in the other upload, as paths or patterns: the page has the button that moves them.
  const [move, setMove] = useState<readonly string[]>([]);
  const asking = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const refresh = useCallback(() => { assistantUse(orgId).then(setUse, (e: unknown) => noteExpected('content assistant use', e)); }, [orgId]);
  useEffect(refresh, [refresh]);
  useEffect(() => () => asking.current?.abort(), []);

  const ask = useCallback(async (work: W, said: readonly AssistantMessage[], open?: Open): Promise<Answered<C> | null> => {
    const stop = new AbortController();
    asking.current?.abort();
    asking.current = stop;
    setBusy(true); setFailed(false);
    try {
      const r = await askAssistant<C>(orgId, { outline: job.outline(work, open), said: talkOf(said), language: currentLanguage(), ...(job.about ? { about: job.about } : {}) }, stop.signal);
      if (r.use) setUse(r.use);
      return stop.signal.aborted ? null : r.answer;
    } catch (e) {
      if (!stop.signal.aborted) noteExpected('content assistant', e);
      return null;
    } finally { if (asking.current === stop) { asking.current = null; setBusy(false); } }
  }, [orgId, job]);

  /** What it answered, with our count before and after its change; the rules it made, or null when it changed nothing. */
  const taken = useCallback((a: Answered<C>, work: W, before: Count['by']): { message: AssistantMessage; rules: R | null; by: Count['by'] } => {
    const message: AssistantMessage = { id: nextId.current++, by: 'assistant', text: a.say, answers: a.answers, askTeam: a.askTeam };
    if (!a.change) return { message, rules: null, by: before };
    const rules = job.change(work, a.change), by = job.count(work, rules);
    return { message: { ...message, shares: { before: shareShown(before), after: shareShown(by) } }, rules, by };
  }, [job]);

  const on = !!use && use.used < 1;
  /** Better rules than the ones our code read off the files, by what the admin said of the files when they did, or null: it is off, stopped, failed, or made less of the content show. */
  const firstTry = useCallback(async (work: W, words?: string): Promise<R | null> => {
    setMessages([]); setLast(null); setWords(''); setFailed(false); setMove([]);
    if (!on || !helps) return null;
    const said: AssistantMessage[] = words ? [{ id: nextId.current++, by: 'admin', text: words, answers: [], askTeam: false }] : [];
    const answer = await ask(work, said);
    setFailed(false);
    if (!answer) return null;
    const before = job.count(work, work.rules);
    const t = taken(answer, work, before);
    // What the admin asked for may bring in less; without their words, less is worse.
    if (t.rules && !words && !noWorse(before, t.by)) return null;
    setMessages([...said, t.message]);
    setMove(answer.move);
    if (t.rules) setLast({ id: t.message.id, before: work.rules, after: t.rules });
    return t.rules;
  }, [on, helps, ask, taken, job]);

  /** The admin's words: its change goes into the rules as they are when it answers. */
  const say = useCallback(async (text: string, work: () => W, setRules: (r: R) => void, open?: Open) => {
    const mine: AssistantMessage = { id: nextId.current++, by: 'admin', text, answers: [], askTeam: false };
    const said = [...messages, mine];
    setMessages(said); setWords('');
    const answer = await ask(work(), said, open);
    if (!answer) { setMessages(messages); setWords(text); setFailed(true); return; }
    const now = work();
    const t = taken(answer, now, job.count(now, now.rules));
    setMessages([...said, t.message]);
    if (answer.move.length) setMove((was) => [...new Set([...was, ...answer.move])]);
    setLast(t.rules ? { id: t.message.id, before: now.rules, after: t.rules } : null);
    if (t.rules) setRules(t.rules);
  }, [messages, ask, taken, job]);

  const undo = useCallback((setRules: (r: R) => void) => {
    if (!last) return;
    setRules(last.before);
    setMessages((was) => was.map((m) => (m.id === last.id ? { ...m, undone: true } : m)));
    setLast(null);
  }, [last]);

  const skip = useCallback(() => asking.current?.abort(), []);
  return { use, refresh, messages, busy, words, setWords, failed, helps, setHelps, panel, setPanel, last, move, firstTry, say, undo, skip };
}
export type AssistantFor<W extends { rules: R }, R, C> = ReturnType<typeof useAssistant<W, R, C>>;
export type Assistant = AssistantFor<Work, ContentRules, RulesChange>;
