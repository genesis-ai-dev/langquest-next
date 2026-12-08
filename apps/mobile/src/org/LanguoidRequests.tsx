// The parts of a language's page and of the organization's home that send a
// missing language to LangQuest and link it once LangQuest adds it
// (languoidRequestModel.ts). They load when those screens open, not with
// every first visit on the web (lazyLanguoidRequests.tsx, decision 123).
import { useEffect } from 'react';
import { t } from '../i18n';
import type { OrgHandle } from '../sync/useOrg';
import { requestOf } from './languoidRequestModel';
import { LanguoidRequestSheet } from './LanguoidRequestSheet';
import { useLanguoidRequests, useLinkAnsweredRequests } from './useLanguoidRequests';

/** Links each language LangQuest added, for whoever may link it; draws nothing. */
export function LinkAnsweredRequests(props: { orgId: string | null; org: OrgHandle; actorId: string; toast: (message: string) => void }) {
  useLinkAnsweredRequests(props.orgId, props.org, props.actorId, (name) => props.toast(t('languoid.request.linked', { name })));
  return null;
}

/**
 * A language's request: its sheet, and whether one waits (`onAsked`, for the
 * page's lines), and the link once LangQuest answers.
 */
export function LanguoidRequestPart(props: {
  orgId: string | null; org: OrgHandle; actorId: string; languageId: string; name: string; country: string | null; linked: boolean;
  visible: boolean; onClose: () => void; onBack: () => void; toast: (message: string) => void; onAsked: (asked: boolean) => void;
}) {
  const { onAsked } = props;
  const requests = useLanguoidRequests(props.orgId);
  const request = requestOf(requests.requests, props.languageId);
  const asked = !props.linked && request?.status === 'waiting';
  useEffect(() => { onAsked(asked); }, [asked, onAsked]);
  return (
    <>
      <LinkAnsweredRequests orgId={props.orgId} org={props.org} actorId={props.actorId} toast={props.toast} />
      <LanguoidRequestSheet visible={props.visible} onClose={props.onClose} onBack={props.onBack} name={props.name} request={request}
        send={(r) => requests.send(props.languageId, { ...r, country: props.country })} withdraw={() => requests.withdraw(props.languageId)} toast={props.toast} />
    </>
  );
}
