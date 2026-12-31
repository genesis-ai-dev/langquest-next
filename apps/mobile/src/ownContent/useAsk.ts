// What the admin asks the LangQuest team (docs/own-content.md): the words,
// whether to email the answers, and the sending.
import { useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { askProblem } from './contentRequestModel';
import type { ContentRequests } from './useContentRequests';
import type { OwnContent } from './useOwnContent';

/** What the page asks, kept by it so its footer can send. */
export function useAsk(own: OwnContent, requests: ContentRequests, onSent: (id: string) => void) {
  const [what, setWhat] = useState('');
  const [byEmail, setByEmail] = useState(true);
  const [failed, setFailed] = useState(false);
  const send = () => {
    setFailed(false);
    requests.send(own.given, what.trim(), byEmail).then((r) => { setWhat(''); onSent(r.id); }, (e: unknown) => { noteExpected('content request', e); setFailed(true); });
  };
  return { what, setWhat, byEmail, setByEmail, failed, send, problem: askProblem(own.given), can: !!own.given.length && !!what.trim() };
}
export type Ask = ReturnType<typeof useAsk>;
