// Bring in our own content on a phone (docs/own-content.md): the page itself
// is the web's (OwnContentPage.web.tsx), and the app carries none of it.
import type { Ctx } from '../shell/ctx';
import { UseAComputer } from './UseAComputer';

export function OwnContentPage(props: { ctx: Ctx; orgName: string }) {
  return <UseAComputer ctx={props.ctx} />;
}
