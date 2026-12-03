import type { Ctx } from '../shell/ctx';
import { DownloadButton } from '../sync/offline';

/**
 * Saving from a teammate's phone on the Map, which only a phone does (NearbySave.native.tsx,
 * docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md). Plain stubs, so the web
 * build carries none of it: no offer over a book, and a chapter's own download button.
 */
export function NearbySaveBar(_props: { ctx: Ctx; languageId: string; unitIds: readonly string[]; what: string }) {
  return null;
}

export function PassageSaveButton(props: { ctx: Ctx; languageId: string; unitId: string; what: string; testID?: string; size?: number; fill?: boolean }) {
  return <DownloadButton ctx={props.ctx} unitId={props.unitId} {...(props.testID ? { testID: props.testID } : {})} {...(props.size ? { size: props.size } : {})} {...(props.fill ? { fill: true } : {})} />;
}

