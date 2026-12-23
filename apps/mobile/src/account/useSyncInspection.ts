import { ORG_STREAM, orgLanguages } from '@langquest-next/core';
import type { LocalEvent, SyncInspection } from '@langquest-next/sync';
import { useEffect, useInsertionEffect, useRef, useState } from 'react';
import { getStore } from '../storage/store';
import type { LanguageHandle } from '../sync/useLanguage';
import type { OrgHandle } from '../sync/useOrg';
import { INSPECT_EVERY_MS, keepIfSame } from './syncInspectionModel';

/** The device's log for this organization: refused events in every stream it holds. */
async function readLog(orgId: string, org: Parameters<typeof orgLanguages>[0]): Promise<{ rejected: LocalEvent[] }> {
  if (!orgId) return { rejected: [] };
  const store = await getStore();
  const streams = [ORG_STREAM, ...orgLanguages(org).map((l) => l.languageId)];
  return { rejected: (await Promise.all(streams.map((s) => store.rejected(orgId, s)))).flat() };
}

/**
 * What the sync screen shows, polled every few seconds (a change replaces what shows, a poll that finds the same sets nothing): each open client's own
 * view, straight from the device's log whichever language's client is open
 * (`refused`: refused work in any of the organization's streams, PLAN.md
 * invariant 1), and transfer speeds.
 * A failing read is reported once per visit, not per tick.
 */
export function useSyncInspection(language: LanguageHandle, org: OrgHandle, onFail: (e: unknown) => void) {
  const [ins, setIns] = useState<SyncInspection | null>(null);
  const [orgIns, setOrgIns] = useState<SyncInspection | null>(null);
  const [refused, setRefused] = useState<{ rejected: LocalEvent[] } | null>(null);
  const [rates, setRates] = useState({ up: 0, down: 0 });
  const reported = useRef(false);
  const fail = useRef(onFail);
  useInsertionEffect(() => { fail.current = onFail; });
  // The poll reads the handles as they are now, and restarts only when it must look somewhere else.
  const latest = useRef({ language, org });
  useInsertionEffect(() => { latest.current = { language, org }; });
  const { inspect: inspectLanguage, orgId, languageId } = language;
  const inspectOrg = org.inspect;
  useEffect(() => {
    let alive = true;
    const failed = (e: unknown) => {
      if (reported.current) return;
      reported.current = true;
      fail.current(e);
    };
    const tick = () => {
      const now = latest.current;
      void inspectLanguage().then((i) => { if (alive) setIns((was) => keepIfSame(was, i)); }).catch(failed);
      void inspectOrg().then((i) => { if (alive) setOrgIns((was) => keepIfSame(was, i)); }).catch(failed);
      void readLog(orgId, now.org.state).then((l) => { if (alive) setRefused((was) => keepIfSame(was, l)); }).catch(failed);
      const r = now.language.blobs.rates();
      setRates((was) => (was.up === r.up && was.down === r.down ? was : r));
    };
    tick();
    const timer = setInterval(tick, INSPECT_EVERY_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [inspectLanguage, inspectOrg, orgId, languageId]);
  return { ins, orgIns, refused, rates };
}
