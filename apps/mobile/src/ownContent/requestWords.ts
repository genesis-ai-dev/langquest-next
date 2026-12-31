// The words of a request to the LangQuest team (docs/own-content.md): where
// it is, its steps, and what a step says among the messages.
import { t } from '../i18n';
import { formatDayYear } from '../i18n/format';
import type { ContentRequest, RequestMessage, RequestStep as Step } from './contentRequestModel';

/** The day alone, read as the day it names wherever the reader is. */
const dayOf = (day: string) => formatDayYear(`${day}T12:00:00Z`, { utc: true });

export function requestLine(r: ContentRequest): string {
  switch (r.status) {
    case 'sent': return t('ownContent.request.answerBy', { day: dayOf(r.dueOn) });
    case 'making': return t('ownContent.request.readyOn', { day: dayOf(r.dueOn) });
    case 'ready': return t('ownContent.request.ready');
    case 'done': return t('ownContent.request.done');
    case 'closed': return t('ownContent.request.closed');
  }
}
export function stepName(s: Step): string {
  switch (s) {
    case 'sent': return t('ownContent.request.sent');
    case 'looked': return t('ownContent.request.looked');
    case 'making': return t('ownContent.request.making');
    case 'check': return t('ownContent.request.check');
    case 'publish': return t('ownContent.request.publish');
  }
}
/** What a step LangQuest took says in the messages, above any words of theirs. */
export function stepSaid(m: RequestMessage): string | null {
  if (m.step === 'ready') return t('ownContent.request.ready');
  if (m.step === 'closed') return t('ownContent.request.closed');
  return m.step && m.dueOn ? t('ownContent.request.readyOn', { day: dayOf(m.dueOn) }) : null;
}
