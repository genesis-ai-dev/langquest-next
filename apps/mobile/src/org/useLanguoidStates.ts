// Where the languoids of the organization's languages stand
// (languoidRequestModel.ts): read online for languages linked to one LangQuest
// added, kept for ten minutes so screens share one read. A phone of someone
// who may link a language links it again, or unlinks it, once LangQuest
// merges or declines its languoid (useRelinkLanguoids).
import { useEffect, useMemo, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { t } from '../i18n';
import { languoidStates } from '../server/languages';
import type { OrgHandle } from '../sync/useOrg';
import { linkLanguageCode, unlinkLanguageCode } from './orgCommands';
import { languoidsToCheck, parseLanguoidStates, relinksToWrite, type LanguoidState } from './languoidRequestModel';

const FRESH_MS = 10 * 60_000;
const cache = new Map<string, { at: number; state: LanguoidState }>();
const asked = new Map<string, number>();
const listeners = new Set<() => void>();

async function load(ids: readonly string[]): Promise<void> {
  const now = Date.now();
  const need = ids.filter((id) => now - (asked.get(id) ?? 0) >= FRESH_MS);
  if (!need.length) return;
  for (const id of need) asked.set(id, now);
  const { data, error } = await languoidStates(need).then((r) => r, (e: unknown) => ({ data: null, error: e }));
  // Offline, or a server without requests yet: what was read before stays, and the next screen asks again.
  if (error) { for (const id of need) asked.delete(id); noteExpected('languoid states', error); return; }
  for (const s of parseLanguoidStates(data)) cache.set(s.id, { at: now, state: s });
  listeners.forEach((f) => f());
}

/** The states read so far of these languoids, by id; a languoid not read yet is missing. */
export function useLanguoidStates(ids: readonly string[]): Map<string, LanguoidState> {
  const [, redraw] = useState(0);
  const key = ids.join(',');
  useEffect(() => {
    const f = () => redraw((n) => n + 1);
    listeners.add(f);
    if (key) void load(key.split(','));
    return () => { listeners.delete(f); };
  }, [key]);
  const out = new Map<string, LanguoidState>();
  for (const id of ids) { const s = cache.get(id)?.state; if (s) out.set(id, s); }
  return out;
}

/** Links written on this phone, so a screen drawn again does not write one twice. */
const written = new Set<string>();

/**
 * Links each language linked to a languoid LangQuest merged into another to
 * that one, and unlinks each linked to one LangQuest declined, when this
 * person may link it; `onDone` says what changed.
 */
export function useRelinkLanguoids(org: OrgHandle, actorId: string, onDone: (message: string) => void) {
  const ids = useMemo(() => languoidsToCheck(org.state), [org.state]);
  const states = useLanguoidStates(ids);
  const todo = relinksToWrite(org.state, [...states.values()], actorId)
    .filter((r) => !written.has(`${r.languageId}:${r.languoidId ?? r.code}`));
  const key = todo.map((r) => `${r.languageId}:${r.languoidId ?? r.code}`).join(',');
  useEffect(() => {
    for (const r of todo) {
      const id = `${r.languageId}:${r.languoidId ?? r.code}`;
      written.add(id);
      const from = r.from;
      const write = r.languoidId ? linkLanguageCode(org, r.languageId, { id: r.languoidId, code: r.code }) : unlinkLanguageCode(org, r.languageId, r.code);
      write.then(() => onDone(r.languoidId ? t('languoid.request.relinked', { name: from, linked: r.to }) : t('languoid.request.unlinked', { name: r.name, linked: from })),
        (e: unknown) => { written.delete(id); noteExpected('relink languoid', e); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `todo` is new on every draw; what it holds is `key`.
  }, [key]);
}
