import {
  archiveLibraryItem, newCommandId, CommandError, pinLibraryVersion, setLibrarySharing, isTemplateDoc, libraryItems, libraryItemView, selectFlowSpecs, selectTemplateSpecs,
  type FlowDoc, type LibraryDoc, type LibraryItemView, type LibraryKind, type LanguageState, type TemplateDoc, type VersificationDoc
} from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import * as server from '../server/library';
import { cachedDoc, docsTold, flushOutbox, heldDoc, keepNewDoc, loadDocs, onDocs, prepareDoc } from './docStore';
import { adoptError, uploadRefusal } from './failureModel';
import { LibraryWaitContext } from './libraryWaitContext';
import { copyOps, followOps, mayWriteLibrary, newItemId, publishOps, readRetryMs, subscribeOps, type LibraryOp, type SharedItem } from './model';
import { keptSharedList, serverSharedList } from './sharedLists';

/**
 * The organization's library for screens (docs/library.md): its items, the
 * documents they name, what other organizations share, and every action.
 * Org writes go through the organization stream like any other; a language's
 * structure and flow go through `ctx.act`, so they offer Undo.
 */
export function useLibrary(ctx: Ctx) {
  const orgId = ctx.language.orgId;
  const orgState = ctx.org.state;
  const library = orgState?.library;
  // The org fold changes its maps in place and makes a new state object on every change, so the
  // state keys these: an item published here (New language's "I'll choose the steps") shows at once.
  const items = useCallback((kind?: LibraryKind) => libraryItems(library ?? {}, kind), [library, orgState]); // eslint-disable-line react-hooks/exhaustive-deps -- the org fold changes library in place; orgState is new on every change
  const item = useCallback((itemId: string) => libraryItemView(library ?? {}, itemId), [library, orgState]); // eslint-disable-line react-hooks/exhaustive-deps -- the org fold changes library in place; orgState is new on every change

  const run = useCallback(async (ops: LibraryOp[]) => {
    for (const op of ops) await ctx.org.append(op.type, op.payload as never);
  }, [ctx.org]);

  /** Publish a document as a new version of an item this organization controls (a new item when `itemId` is absent). */
  const publish = useCallback(async (c: { kind: LibraryKind; itemId?: string; name: string; description: string; doc: LibraryDoc; note?: string }) => {
    const { text, hash } = await prepareDoc(c.doc);
    await keepNewDoc(orgId, text, hash);
    const itemId = c.itemId ?? newItemId(c.name, Crypto.randomUUID());
    await run(publishOps(library ?? {}, { itemId, kind: c.kind, name: c.name, description: c.description, docHash: hash, ...(c.note ? { note: c.note } : {}) }));
    // Offline, the document waits in the outbox; the server finishes when it arrives.
    void flushOutbox(orgId).catch((e: unknown) => {
      const refused = uploadRefusal(e);
      if (refused) noteExpected('library upload', e, refused);
      else reportError('library upload', e);
    });
    return { itemId, docHash: hash };
  }, [orgId, library, run]);

  /**
   * Publish versions whose documents the server already keeps for this
   * organization (an import an admin took up, decisions.md 174), shared for
   * other organizations to follow when `share`.
   */
  const publishHeld = useCallback(async (items: readonly { itemId: string; kind: LibraryKind; name: string; description: string; docHash: string; note?: string }[], share: boolean) => {
    for (const c of items) {
      await run(publishOps(library ?? {}, c));
      if (share) await run(setLibrarySharing({ library: library ?? {} }, { itemId: c.itemId, kind: c.kind, shared: true, subscribable: true }));
    }
  }, [library, run]);

  const setSharing = useCallback((it: LibraryItemView, shared: boolean, subscribable: boolean) =>
    run(setLibrarySharing({ library: library ?? {} }, { itemId: it.itemId, kind: it.kind, shared, subscribable })), [library, run]);

  const archive = useCallback((it: LibraryItemView, archived: boolean) =>
    run(archiveLibraryItem({ library: library ?? {} }, { itemId: it.itemId, kind: it.kind, archived })), [library, run]);

  /** Get access to a shared version (and what it depends on) before naming it here. A collection's guides stay on the server (`loadDocs`). */
  const access = useCallback(async (s: SharedItem, hash = s.latest_hash) => {
    const { error } = await server.adopt(orgId, s.org_id, s.item_id, hash);
    if (error) throw adoptError(error);
    await loadDocs(orgId, [hash]);
  }, [orgId]);

  const copy = useCallback(async (s: SharedItem) => {
    await access(s);
    const itemId = newItemId(s.name, Crypto.randomUUID());
    await run(copyOps(s, itemId));
    return itemId;
  }, [access, run]);

  /** Make a followed item this organization's own, from the version it is at (readable here even if the owner stopped sharing). */
  const copyFollowed = useCallback(async (it: LibraryItemView) => {
    const sub = it.subscription;
    if (!sub || !it.current) throw new CommandError(t('library.errors.noVersionToCopy'));
    const itemId = newItemId(it.name, Crypto.randomUUID());
    await run(copyOps({
      org_id: sub.sourceOrgId, org_name: sub.sourceOrgName, item_id: sub.sourceItemId, kind: it.kind, name: it.name, description: it.description,
      subscribable: false, version_count: it.versions.length, latest_hash: it.current, updated_hlc: ''
    }, itemId));
    return itemId;
  }, [run]);

  const subscribe = useCallback(async (s: SharedItem, autoUpdate: boolean) => {
    await access(s);
    const { itemId, ops } = subscribeOps(s, autoUpdate, library ?? {});
    await run(ops);
    return itemId;
  }, [access, run, library]);

  /**
   * Take another organization's item into this one: followed, with automatic
   * updates, or copied when its owner does not allow following. Its item id here.
   */
  const adopt = useCallback((s: SharedItem) => (s.subscribable ? subscribe(s, true) : copy(s)), [subscribe, copy]);

  const follow = useCallback((itemId: string, change: { autoUpdate?: boolean; active?: boolean }) =>
    run(followOps(library ?? {}, itemId, change)), [library, run]);

  /** Take a subscription's newest available version (manual updates). */
  const takeUpdate = useCallback(async (it: LibraryItemView, hash: string) => {
    const sub = it.subscription;
    if (!sub) return;
    const { error } = await server.adopt(orgId, sub.sourceOrgId, sub.sourceItemId, hash);
    if (error) throw adoptError(error);
    await loadDocs(orgId, [hash]);
    await run(pinLibraryVersion({ library: library ?? {} }, { itemId: it.itemId, kind: it.kind, docHash: hash }));
  }, [orgId, library, run]);

  /**
   * The events that make a language use an item's current version (template or flow).
   * `into`: the language's state when it is not the open one (a new language's, decisions.md 37).
   * `unitPrefix`: keep the language's part ids (the same way in another numbering, decision 80).
   */
  const applySpecs = useCallback(async (itemId: string, opts: { books?: string[]; docHash?: string; into?: LanguageState; unitPrefix?: string } = {}) => {
    const state = opts.into ?? ctx.language.state;
    // With `docHash`, the item may be one this phone has only just followed (not folded yet).
    const hash = opts.docHash ?? libraryItemView(library ?? {}, itemId)?.current;
    if (!state || !hash) throw new CommandError(t('library.errors.noVersionToUse'));
    const docs = await loadDocs(orgId, [hash]);
    const doc = docs.get(hash);
    if (!doc) throw new CommandError(t('library.errors.documentNotHere'));
    const commandId = newCommandId(ctx.session.actorId, Crypto.randomUUID());
    if (isTemplateDoc(doc)) {
      const v11n = doc.bible ? (docs.get(doc.bible.versification) as VersificationDoc | undefined) ?? null : null;
      if (doc.bible && !v11n) throw new CommandError(t('library.errors.versificationNotHere'));
      return selectTemplateSpecs(state, {
        commandId, itemId, docHash: hash, doc: doc as TemplateDoc, versification: v11n, ...(opts.books ? { books: opts.books } : {}), ...(opts.unitPrefix ? { unitPrefix: opts.unitPrefix } : {})
      });
    }
    if (doc.format === 'flow@1') return selectFlowSpecs(state, { commandId, itemId, docHash: hash, doc: doc as FlowDoc });
    throw new CommandError(t('library.errors.onlyTemplatesAndFlows'));
  }, [ctx.language.state, ctx.session.actorId, library, orgId]);

  /** May this person write the organization's library for this kind (organization scope, `mayWriteLibrary`)? */
  const canWrite = useCallback((kind: LibraryKind) => mayWriteLibrary(orgState ?? null, ctx.session.actorId, kind), [orgState, ctx.session.actorId]);

  return { orgId, items, item, publish, publishHeld, setSharing, archive, copy, copyFollowed, subscribe, adopt, follow, takeUpdate, applySpecs, canWrite };
}

/**
 * Documents for these hashes (and their deps, unless `deps: false`), re-rendering as they arrive.
 * `read(hash)`: a read of it here has finished, so if it is not in hand the server has none; a read
 * that failed (offline, with the document not on this device) is not an answer. `again`: when it
 * changes the read is asked again, as when the device comes back online after a read that failed.
 * `first`: what the person is looking at, which waits behind no longer read (`loadDocs`).
 * Under `LibraryWaitContext` nothing is read (what is in memory is still given) and it is pending.
 */
export function useLibraryDocs(orgId: string, hashes: (string | null | undefined)[], opts: { deps?: boolean; first?: boolean; again?: string | number | boolean } = {}) {
  const waiting = useContext(LibraryWaitContext);
  const key = [...new Set(hashes.filter(Boolean))].sort().join(',');
  // Documents that arrived since this was first drawn, and those read from this phone here (0 until then).
  const told = useSyncExternalStore(onDocs, docsTold, docsTold);
  const [before] = useState(told);
  const [own, bump] = useState(0);
  const revision = told - before + own;
  const [error, setError] = useState('');
  // The key still being fetched (asked again after a failure), '' once settled.
  const [pendingKey, setPendingKey] = useState('');
  // The hashes a read here has finished for, with their deps. They stay answered when the list grows.
  const answered = useRef(new Set<string>());
  const [answers, setAnswers] = useState(0);
  // A teammate's phone may hand over a guide this screen waits for, kept on disk only (docStore's
  // `READ_WHEN_NEEDED`): when documents arrive, read from this phone what the screen still lacks.
  useEffect(() => {
    if (!key || revision === 0 || waiting) return;
    const lacking = key.split(',').filter((h) => !cachedDoc(h));
    if (lacking.length === 0) return;
    let active = true;
    void Promise.all(lacking.map((h) => heldDoc(h).catch(() => null))).then((got) => {
      if (!active || !got.some(Boolean)) return;
      lacking.forEach((h, i) => { if (got[i]) answered.current.add(h); });
      setAnswers((n) => n + 1);
      // A new `get`, so memos that read through it see what came; what is still lacking is not read again until more arrive.
      bump((n) => n + 1);
    });
    return () => { active = false; };
  }, [key, revision, waiting]);
  useEffect(() => {
    if (!key || waiting) return;
    let active = true;
    setPendingKey(key);
    void (async () => {
      // A read that fails (offline, a busy server, a sign-in being renewed) is asked again a few
      // times: one failure left New language's review step at "No ways to check" (LAN-254).
      for (let i = 0; active; i++) {
        try {
          await loadDocs(orgId, key.split(','), { ...(opts.deps === false ? { deps: false } : {}), ...(opts.first ? { first: true } : {}) });
          if (active) {
            setError('');
            for (const hash of key.split(',')) answered.current.add(hash);
            setAnswers((n) => n + 1);
          }
          break;
        } catch (e) {
          // Offline: what is on the phone is shown; the rest says it is waiting.
          noteExpected('library documents', e);
          // A flag for the screens, which say what is missing in their own words.
          if (active) setError(t('library.errors.notConnected'));
          const wait = readRetryMs(i + 1);
          if (wait === null) break;
          await new Promise((done) => setTimeout(done, wait));
        }
      }
      if (active) setPendingKey((k) => (k === key ? '' : k));
    })();
    return () => { active = false; };
  }, [orgId, key, opts.deps, opts.first, opts.again, waiting]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- A new `get` whenever documents arrive, so memos that read through it recompute
  const get = useCallback(<T extends LibraryDoc = LibraryDoc>(hash: string | null | undefined) => cachedDoc(hash) as T | null, [revision]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- A new `read` whenever a read finishes, so memos that ask it recompute
  const read = useCallback((hash: string | null | undefined) => !!hash && answered.current.has(hash), [answers]);
  return { get, read, error, revision, pending: !!key && (waiting || pendingKey === key) };
}

/**
 * What other organizations share, of one kind: from the server when
 * connected, else the last list this phone saw. Hooks asking for the same
 * kind at once share one read (sharedLists.ts). Under `LibraryWaitContext`
 * nothing is read and it is not loaded.
 */
export function useSharedItems(kind: LibraryKind, orgId: string, enabled = true) {
  const waiting = useContext(LibraryWaitContext);
  const [rows, setRows] = useState<SharedItem[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    let cached = false;
    try {
      const kept = await keptSharedList(kind);
      if (kept) { setRows(kept); cached = true; }
    } catch (e) {
      noteExpected('shared library', e);
    }
    // A read that fails is asked again a few times before the list is called empty: one failure
    // under load left New language's review step at "No ways to check" for good (LAN-254).
    for (let i = 0; ; i++) {
      try {
        setRows(await serverSharedList(kind, orgId));
        setError('');
        setLoaded(true);
        return;
      } catch (e) {
        noteExpected('shared library', e);
        setError(t('library.errors.notConnected'));
        // The last list seen is shown meanwhile; without one, it is still loading.
        if (cached) setLoaded(true);
        const wait = readRetryMs(i + 1);
        if (wait === null) break;
        await new Promise((done) => setTimeout(done, wait));
      }
    }
    setLoaded(true);
  }, [kind, orgId]);
  useEffect(() => { if (enabled && !waiting) void refresh(); }, [enabled, waiting, refresh]);
  return useMemo(() => ({ rows, error, loaded, refresh }), [rows, error, loaded, refresh]);
}

/** Newer versions available to this organization's subscriptions: itemId -> hash. */
export function useLibraryUpdates(orgId: string) {
  const [updates, setUpdates] = useState<Record<string, string>>({});
  const refresh = useCallback(async () => {
    try {
      const { data, error } = await server.updates(orgId);
      if (error) throw new Error(error.message);
      const out: Record<string, string> = {};
      for (const r of (data ?? []) as { item_id: string; pinned_hash: string | null; latest_hash: string | null }[]) {
        if (r.latest_hash && r.latest_hash !== r.pinned_hash) out[r.item_id] = r.latest_hash;
      }
      setUpdates(out);
    } catch (e) {
      noteExpected('library updates', e);
    }
  }, [orgId]);
  useEffect(() => void refresh(), [refresh]);
  return { updates, refresh };
}
