import type { DownloadParts, DownloadState } from './bookDownloadModel';

/**
 * A book's download sheet and its line, which only a phone draws (DownloadSheet.native.tsx, docs/book-download-plan.md):
 * the web keeps nothing offline that a sheet would follow, so it carries none of it.
 */
export interface DownloadWords {
  title: string;
  sub: string | null;
}

export function DownloadSheet(_props: {
  visible: boolean; what: string; words: DownloadWords; state: DownloadState; parts: DownloadParts | 'checking';
  onHide: () => void; onStop: () => void; onContinue?: () => void; onDone: () => void; testID?: string;
}) {
  return null;
}

export function DownloadRow(_props: {
  words: DownloadWords; state: DownloadState; parts: DownloadParts | 'checking'; onOpen: () => void; onClose?: () => void; testID?: string;
}) {
  return null;
}
