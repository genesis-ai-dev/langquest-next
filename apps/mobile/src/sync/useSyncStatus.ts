import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { NO_LANGUAGE_STATUS, StatusStore, type LanguageStatusStore, type LanguageSyncStatus, type OrgStatusStore, type SyncStatus } from './syncStatusStore';

/** The stores the open language and organization publish their changing status to; the shell provides them. */
interface SyncStatusSources {
  language: LanguageStatusStore;
  org: OrgStatusStore;
}

const NOTHING: SyncStatusSources = {
  language: new StatusStore(NO_LANGUAGE_STATUS),
  org: new StatusStore({ pending: 0, work: 0 })
};

export const SyncStatusContext = createContext<SyncStatusSources>(NOTHING);

/**
 * What changes while syncing: pending counts, the last result, transfer
 * progress and the files here. Read it in the component that shows it; it
 * redraws that component alone. Things that change rarely (online, refused,
 * the fold) stay on `ctx.language`.
 */
export function useSyncStatus(): SyncStatus {
  const { language, org } = useContext(SyncStatusContext);
  const lang = useSyncExternalStore(language.subscribe, language.get, language.get);
  const orgNow = useSyncExternalStore(org.subscribe, org.get, org.get);
  return useMemo(() => ({ ...lang, orgPending: orgNow.pending, orgWork: orgNow.work }), [lang, orgNow]);
}

/**
 * One answer from the open language's status, for what there are many of on
 * a screen: its reader redraws when the answer changes, not on every tick of
 * the rest. `read` gives a plain value (a yes or no, a number), since two
 * equal objects are not the same answer.
 */
export function useSyncAnswer<T extends string | number | boolean | null>(read: (status: LanguageSyncStatus) => T): T {
  const { language } = useContext(SyncStatusContext);
  const get = () => read(language.get());
  return useSyncExternalStore(language.subscribe, get, get);
}
