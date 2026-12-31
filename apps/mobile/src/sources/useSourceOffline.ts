// Whether a source is kept on this phone, for a screen to follow (sources/offline.ts).
import { useEffect, useInsertionEffect, useMemo, useRef } from 'react';
import { noteExpected } from '../diagnostics/report';
import { onTeammateDocs } from '../library/docStore';
import type { Session } from '../shell/session';
import type { OrgHandle } from '../sync/useOrg';
import type { LanguageHandle } from '../sync/useLanguage';
import { referenceUnits } from '../sync/offlineModel';
import { onContentChoice } from '../sync/contentChoice';
import { pass, restoreReference, sourceAudioWanted } from './offline';
import { passRunner, type PassRunner } from './passRunner';

/** How long after a change a pass runs: a sync changes the record many times a second, and one pass covers them all. */
const PASS_AFTER_MS = 4000;

/**
 * Keep the offline scope's chapters of downloadable sources on the phone,
 * and say which each passage wants and has (sync/referenceCounts.ts).
 * Mounted once beside the library follower (App.tsx). When a language opens
 * it says at once what was last worked out for it, offline too. A pass runs
 * a few seconds after the record changes and stops changing (a sync changes
 * it many times a second, and seldom changes what is wanted), and a few
 * seconds after the passages kept, the library or the connection change,
 * however much else changes meanwhile, since a passage just kept waits on
 * the pass to be counted. It fetches one file at a time, runs again while
 * files are left for it, and again a little later when a dropped
 * connection cut it short (sources/passRunner.ts).
 */
export function useSourceOffline(language: LanguageHandle, org: OrgHandle, session: Session): void {
  const settled = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ language, org, session });
  useInsertionEffect(() => { latest.current = { language, org, session }; });
  const revision = language.revision;
  const libraryKey = org.state ? Object.keys(org.state.recommendations ?? {}).length + ':' + Object.keys(org.state.library ?? {}).length : '';
  // The passages whose reference audio is kept (`referenceUnits`): a pass runs when they change. Worked out when
  // the sets change, not on every render of the app root. The default scope comes worked out from the phone's
  // table (decisions.md 143).
  const { scope: scopeUnits, keptUnits } = language.blobs;
  const scope = useMemo(() => [...referenceUnits({ scope: scopeUnits, keptUnits })].sort().join(','), [scopeUnits, keptUnits]);
  const { orgId, languageId } = language;

  useEffect(() => {
    if (!orgId || !languageId) return;
    void restoreReference(orgId, languageId, latest.current.language.blobs.store).catch((e: unknown) => noteExpected('sources offline: restore', e));
  }, [orgId, languageId]);

  const runner = useRef<PassRunner | null>(null);
  runner.current ??= passRunner(() => pass(latest.current.language, latest.current.org, latest.current.session)
    .catch((e: unknown) => { noteExpected('sources offline', e); return 'done' as const; }));
  const run = useRef(() => runner.current!.run());

  // The record: once it stops changing.
  useEffect(() => {
    if (settled.current) clearTimeout(settled.current);
    settled.current = setTimeout(() => { settled.current = null; run.current(); }, PASS_AFTER_MS);
  }, [revision]);

  // What is kept, recommendations and items, and the connection: soon, whatever else changes.
  useEffect(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; run.current(); }, PASS_AFTER_MS);
  }, [libraryKey, scope, language.online]);

  // What this person includes in their downloads changed (sync/contentChoice.ts): soon, so a Bible added comes and one removed goes.
  useEffect(() => onContentChoice(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; run.current(); }, PASS_AFTER_MS);
  }), []);

  // A Bible's books came from a teammate's phone: soon, so the chapters they name are wanted.
  useEffect(() => onTeammateDocs(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; run.current(); }, PASS_AFTER_MS);
  }), []);

  // A chapter this phone wants arriving in the store from a teammate's phone: soon, so it is indexed and counted.
  const store = language.blobs.store;
  useEffect(() => {
    if (!store) return;
    return store.onChange(() => {
      if (soon.current || ![...sourceAudioWanted()].some((h) => store.has(h))) return;
      soon.current = setTimeout(() => { soon.current = null; run.current(); }, PASS_AFTER_MS);
    });
  }, [store]);

  useEffect(() => () => {
    if (settled.current) clearTimeout(settled.current);
    if (soon.current) clearTimeout(soon.current);
    runner.current?.stop();
  }, []);
}
