// Whether this app offers to keep passages for work without a connection, and what its Sync screen is called for it
// (docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md).
import { Platform } from 'react-native';
import { isTestBuild } from '../build/testBuild';
import { t } from '../i18n';

/**
 * A phone offers it: the download buttons, what is on this device, and Ready for offline. A browser does not, since the
 * web app cannot open without a connection (decisions.md 58); it still keeps the recordings of a person's own passages,
 * unasked, so work goes on in an open tab when the connection drops.
 *
 * A local test build may stand in for a phone: the tutorial films and the UI tests of the screens both share run in a
 * browser, and set `__langquestAsPhone` before the page loads (e2e/asPhone.ts). What people open never reads it.
 */
export const OFFERS_OFFLINE = Platform.OS !== 'web'
  || (isTestBuild() && (globalThis as { __langquestAsPhone?: boolean }).__langquestAsPhone === true);

/** The Sync screen's name, on it, on Me's row, on the sync icon and on the browser's tab. */
export function syncTitle(): string {
  return OFFERS_OFFLINE ? t('account.sync.title') : t('account.sync.titleWeb');
}
