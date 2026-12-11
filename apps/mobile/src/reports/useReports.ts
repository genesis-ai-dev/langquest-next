import { fetchOrgReports, NotSavedError, ReportsError } from '@langquest-next/sync';
import type { LanguageRow } from '@langquest-next/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import { reportsServer } from './reportsServer';
import { saveLanguageSetting, type LanguageSetting } from './languageSettings';
import type { Tone } from './format';

/**
 * An organization's reports for the Reports section (decision 44): every
 * language this person may see, from the app's Worker, loaded once and
 * shared by the section and a language's page. Held in memory only: these
 * are read online, and a reopened section asks again with its ETag.
 */
type Loaded =
  | { status: 'loading' }
  | {
    status: 'ready'; rows: LanguageRow[]; asOf: string; refreshing: boolean;
    /** Languages whose report the server is still preparing (decisions.md 147): named, not shown. */
    preparing: { languageId: string; name: string }[];
  }
  | { status: 'error'; message: string; offline: boolean };

interface Entry {
  state: Loaded;
  etag: string | null;
  listeners: Set<() => void>;
  inflight: Promise<void> | null;
}

const entries = new Map<string, Entry>();

function entry(orgId: string): Entry {
  let e = entries.get(orgId);
  if (!e) {
    e = { state: { status: 'loading' }, etag: null, listeners: new Set(), inflight: null };
    entries.set(orgId, e);
  }
  return e;
}

function set(e: Entry, state: Loaded) {
  e.state = state;
  for (const l of e.listeners) l();
}

/** Ask the server; `fresh` makes it catch up first (after a setting was saved). */
function loadReports(orgId: string, fresh = false): Promise<void> {
  const e = entry(orgId);
  if (e.inflight && !fresh) return e.inflight;
  if (!reportsServer) {
    set(e, { status: 'error', message: t('reports.errors.noServer'), offline: false });
    return Promise.resolve();
  }
  if (e.state.status === 'ready') set(e, { ...e.state, refreshing: true });
  // Try again after a failed first load: say it is loading again, rather than leave the old error up until the answer.
  else if (e.state.status === 'error') set(e, { status: 'loading' });
  const run = (async () => {
    try {
      const answer = await fetchOrgReports(reportsServer!, orgId, { fresh, etag: e.state.status === 'ready' ? e.etag : null });
      if (answer.status === 'changed') {
        e.etag = answer.etag;
        const { rows, asOf } = answer.body;
        set(e, {
          status: 'ready', asOf, refreshing: false, preparing: answer.body.preparing ?? [],
          rows: rows.map((r) => ({ orgId, languageId: r.languageId, updatedAt: asOf, report: r.report }))
        });
      } else if (e.state.status === 'ready') {
        const asOf = answer.asOf;
        set(e, { ...e.state, asOf, refreshing: false, rows: e.state.rows.map((r) => ({ ...r, updatedAt: asOf })) });
      }
    } catch (err) {
      const offline = err instanceof ReportsError && err.offline;
      // The server's answer (offline, signed out, busy) is expected and said; anything else is a fault.
      if (err instanceof ReportsError) noteExpected('reports: load', err, offline ? 'offline' : `http${err.status}`);
      else reportError('reports: load', err);
      const message = offline ? t('reports.errors.offline') : failureText(err);
      // Keep what is showing; only a first load turns into an error.
      if (e.state.status === 'ready') set(e, { ...e.state, refreshing: false });
      else set(e, { status: 'error', message, offline });
    } finally {
      e.inflight = null;
    }
  })();
  e.inflight = run;
  return run;
}

/** Why the server's answer could not be read, by its status (its own message is English). */
function failureText(err: unknown): string {
  if (!(err instanceof ReportsError) || err.status === null) return t('reports.errors.couldNotRead');
  switch (err.status) {
    case 401: return t('reports.errors.signIn');
    case 403: return t('reports.errors.notMember');
    case 502: return t('reports.errors.busy');
    default: return t('reports.errors.serverAnswered', { status: err.status });
  }
}

/** The organization's reports, loading them on first use. */
export function useReports(orgId: string): Loaded & { reload: () => void; refresh: () => void } {
  const e = entry(orgId);
  const state = useSyncExternalStore(
    (l) => { e.listeners.add(l); return () => e.listeners.delete(l); },
    () => e.state
  );
  useEffect(() => { void loadReports(orgId); }, [orgId]);
  return { ...state, reload: () => void loadReports(orgId), refresh: () => void loadReports(orgId, true) };
}

/** Why a setting was not saved, by the client's reason (its own message is English). */
function notSavedText(e: unknown): string {
  if (!(e instanceof NotSavedError)) return t('reports.settings.notSaved');
  switch (e.reason) {
    case 'offline': return t('reports.settings.offline');
    case 'refused': return t('reports.settings.refused');
    case 'unconfirmed': return t('reports.settings.unconfirmed');
    case 'failed': return t('reports.settings.failed');
  }
}

/**
 * Saving a language's country or target from Reports (decision 41): which
 * of the two is saving, and what was said after it (saved, or why not).
 * Saved, the reports are asked for again (`refresh`).
 */
export function useLanguageSetting(orgId: string, actorId: string, languageId: string, refresh: () => void) {
  const [busy, setBusy] = useState<'' | 'country' | 'target'>('');
  const [status, setStatus] = useState<{ tone: Tone; text: string } | null>(null);
  async function save(what: 'country' | 'target', setting: LanguageSetting) {
    setBusy(what);
    setStatus(null);
    try {
      await saveLanguageSetting(orgId, actorId, languageId, setting);
      setStatus({ tone: 'green', text: t('reports.settings.saved') });
      refresh();
    } catch (e) {
      // The client's reason is expected and said; anything else is a fault.
      if (e instanceof NotSavedError) noteExpected('reports: language setting', e, e.reason);
      else reportError('reports: language setting', e);
      setStatus({ tone: e instanceof NotSavedError && e.reason === 'offline' ? 'amber' : 'red', text: notSavedText(e) });
    } finally {
      setBusy('');
    }
  }
  return { busy, status, save };
}
