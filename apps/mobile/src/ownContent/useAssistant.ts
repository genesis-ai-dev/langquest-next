// The assistant of Bring in our own content (docs/own-content.md): it helps
// with the first try and then changes the rules as the admin asks. It reads
// an outline of the files and answers with rules; our code runs them, counts,
// and shows the share before and after. With no key set there is none, and
// nothing of it is on the page.
import { outline, withChange, type Built, type BookNames, type ContentRules, type Count, type SourceFile } from '@langquest-next/own-content';
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { currentLanguage } from '../i18n';
import { askAssistant, assistantUse, type Answered } from './assistantCall';
import { noWorse, shareShown, talkOf, type AssistantMessage, type AssistantUse } from './assistantModel';

interface Made { built: Built; count: Count }
/** The files as they are now, and how to make content of them by other rules. */
export interface Work { files: SourceFile[]; names: BookNames; rules: ContentRules; make: (files: SourceFile[], rules: ContentRules) => Made }

export function useAssistant(orgId: string) {
  const [use, setUse] = useState<AssistantUse | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState('');
  const [failed, setFailed] = useState(false);
  const [helps, setHelps] = useState(true);
  const [panel, setPanel] = useState<'chat' | 'hand'>('chat');
  // The rules before the last change and after it: Undo is there while nothing else changed them.
  const [last, setLast] = useState<{ id: number; before: ContentRules; after: ContentRules } | null>(null);
  const asking = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const refresh = useCallback(() => { assistantUse(orgId).then(setUse, (e: unknown) => noteExpected('content assistant use', e)); }, [orgId]);
  useEffect(refresh, [refresh]);
  useEffect(() => () => asking.current?.abort(), []);

  const ask = useCallback(async (work: Work, said: readonly AssistantMessage[], open?: { file: string; step?: number }): Promise<Answered | null> => {
    const stop = new AbortController();
    asking.current?.abort();
    asking.current = stop;
    setBusy(true); setFailed(false);
    try {
      const r = await askAssistant(orgId, { outline: outline(work.files, work.rules, work.make(work.files, work.rules), open), said: talkOf(said), language: currentLanguage() }, stop.signal);
      if (r.use) setUse(r.use);
      return stop.signal.aborted ? null : r.answer;
    } catch (e) {
      if (!stop.signal.aborted) noteExpected('content assistant', e);
      return null;
    } finally { if (asking.current === stop) { asking.current = null; setBusy(false); } }
  }, [orgId]);

  /** What it answered, with our count before and after its change; the rules it made, or null when it changed nothing. */
  const taken = useCallback((a: Answered, work: Work, before: Made): { message: AssistantMessage; rules: ContentRules | null; made: Made } => {
    const message: AssistantMessage = { id: nextId.current++, by: 'assistant', text: a.say, answers: a.answers, askTeam: a.askTeam };
    if (!a.change) return { message, rules: null, made: before };
    const rules = withChange(work.rules, a.change, work.files, work.names), made = work.make(work.files, rules);
    return { message: { ...message, shares: { before: shareShown(before.count.by), after: shareShown(made.count.by) } }, rules, made };
  }, []);

  const on = !!use && use.used < 1;
  /** Better rules than the ones our code read off the files, or null: it is off, stopped, failed, or made less of the content show. */
  const firstTry = useCallback(async (work: Work): Promise<ContentRules | null> => {
    setMessages([]); setLast(null); setWords(''); setFailed(false);
    if (!on || !helps) return null;
    const answer = await ask(work, []);
    setFailed(false);
    if (!answer) return null;
    const before = work.make(work.files, work.rules);
    const t = taken(answer, work, before);
    if (t.rules && !noWorse(before.count.by, t.made.count.by)) return null;
    setMessages([t.message]);
    if (t.rules) setLast({ id: t.message.id, before: work.rules, after: t.rules });
    return t.rules;
  }, [on, helps, ask, taken]);

  /** The admin's words: its change goes into the rules as they are when it answers. */
  const say = useCallback(async (text: string, work: () => Work, setRules: (r: ContentRules) => void, open?: { file: string; step?: number }) => {
    const mine: AssistantMessage = { id: nextId.current++, by: 'admin', text, answers: [], askTeam: false };
    const said = [...messages, mine];
    setMessages(said); setWords('');
    const answer = await ask(work(), said, open);
    if (!answer) { setMessages(messages); setWords(text); setFailed(true); return; }
    const now = work();
    const t = taken(answer, now, now.make(now.files, now.rules));
    setMessages([...said, t.message]);
    setLast(t.rules ? { id: t.message.id, before: now.rules, after: t.rules } : null);
    if (t.rules) setRules(t.rules);
  }, [messages, ask, taken]);

  const undo = useCallback((setRules: (r: ContentRules) => void) => {
    if (!last) return;
    setRules(last.before);
    setMessages((was) => was.map((m) => (m.id === last.id ? { ...m, undone: true } : m)));
    setLast(null);
  }, [last]);

  const skip = useCallback(() => asking.current?.abort(), []);
  return { use, refresh, messages, busy, words, setWords, failed, helps, setHelps, panel, setPanel, last, firstTry, say, undo, skip };
}
export type Assistant = ReturnType<typeof useAssistant>;
