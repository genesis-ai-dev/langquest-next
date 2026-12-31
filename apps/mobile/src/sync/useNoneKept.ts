import { useEffect } from 'react';
import type { Ctx } from '../shell/ctx';
import { noteExpected } from '../diagnostics/report';
import { forgetChoiceFor } from './contentChoice';
import { OFFERS_OFFLINE } from './offersOffline';

/**
 * A browser lets go the passages someone chose to keep in it while the web app still offered that
 * (docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md): it shows no button to stop, and would go
 * on fetching their files. As a tap on Stop keeping does, it frees nothing now, and a person's own passages stay.
 */
export function useNoneKept(language: Ctx['language']): void {
  const { orgId, languageId } = language;
  const { keptUnits, keepOffline } = language.blobs;
  useEffect(() => {
    if (OFFERS_OFFLINE || !languageId || keptUnits.size === 0) return;
    const unitIds = [...keptUnits];
    forgetChoiceFor(orgId, languageId, unitIds);
    keepOffline(unitIds, false).catch((e: unknown) => noteExpected('offline: let go in a browser', e));
  }, [orgId, languageId, keptUnits, keepOffline]);
}
