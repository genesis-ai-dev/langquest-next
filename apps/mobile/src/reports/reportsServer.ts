// The reports API on the web Worker (decision 44), when this build has one.
import type { ReportsServer } from '@langquest-next/sync';
import { Platform } from 'react-native';
import { accessToken } from '../server/auth';
import { limitedFetch } from '../server/sessionSafeFetch';

/**
 * Where the app's Worker is (decision 44). The web build is served by
 * it, so there it is the page's own origin unless a setting says otherwise;
 * a phone build without the setting shows only what it folds itself. Each
 * call is held to the time limit (`limitedFetch`, decision of 2026-11-26):
 * Reports, the export and the DBL import waited for ever on a dead connection.
 */
const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || (Platform.OS === 'web' ? '' : null);

export const reportsServer: ReportsServer | null = apiUrl === null ? null : {
  baseUrl: apiUrl,
  token: accessToken,
  fetch: limitedFetch
};
