// A team's own recordings (docs/own-content.md, Recordings): the files given,
// the rules that say where each goes, what comes of them, and publishing.
// Everything runs in the browser; no recording leaves it until the admin
// publishes. The assistant reads names and folders, never the sound.
import {
  emptyRecordingRules, kindOfFile, planRecordings, readGiven, unpack,
  type GivenFile, type RecordingLanguage, type RecordingPlan, type RecordingRules, type RecordingsChange, type SourceFile
} from '@langquest-next/own-content';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { saveRules, type SavedRules } from '../server/ownContent';
import type { Ctx } from '../shell/ctx';
import type { RecordingWork } from './assistantJobs';
import { addGiven } from './ownContentModel';
import { openPdf } from './pdfReader';
import { publishRecordings, type PublishedRecordings } from './publishRecordings';
import { clientFor, languagesOf, readPassages, type LanguagePassages } from './recordingLanguages';
import { countOf, kept, setAllLanguage, toRead } from './recordingsModel';
import { soundLength } from './soundFiles';
import type { AssistantFor } from './useAssistant';

export type RecordingStage = 'files' | 'reading' | 'preview' | 'publish' | 'done';
export type RecordingsAssistant = AssistantFor<RecordingWork, RecordingRules, RecordingsChange>;

/** Files opened at a time, to see how long each plays. */
const AT_ONCE = 4;
/** Text files whose words the assistant reads. */
const TEXTS = 10;

interface Heard { path: string; sound: boolean; broken?: boolean; ms?: number }

export function useOwnRecordings(ctx: Ctx, from: SavedRules | null, assistant: RecordingsAssistant) {
  const { orgId } = ctx.language;
  const actorId = ctx.session.actorId;
  const [stage, setStage] = useState<RecordingStage>('files');
  const [given, setGiven] = useState<GivenFile[]>([]);
  const [rules, setRules] = useState<RecordingRules>(() => from?.rules.recordings ?? emptyRecordingRules());
  const [heard, setHeard] = useState<Heard[]>([]);
  const [texts, setTexts] = useState<SourceFile[]>([]);
  const [read, setRead] = useState<ReadonlyMap<string, LanguagePassages>>(new Map());
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [assisted, setAssisted] = useState(false);
  const [offline, setOffline] = useState(false);
  const [result, setResult] = useState<PublishedRecordings | null>(null);
  const run = useRef(0);

  const org = ctx.org.state;
  const languages = useMemo(() => languagesOf(org, actorId).map((l) => ({ ...l, units: read.get(l.languageId)?.units ?? null })), [org, actorId, read]);
  const plan = useMemo(() => planBy(heard, languages, read, rules), [heard, languages, read, rules]);
  const paths = useMemo(() => new Set(given.map((g) => g.path)), [given]);
  const files = useMemo(() => new Map(given.map((g) => [g.path, g])), [given]);
  const lengths = useMemo(() => new Map(heard.map((h) => [h.path, h.ms ?? 0])), [heard]);

  const add = useCallback(async (more: GivenFile[]) => { const opened = await unpack(more); setGiven((was) => addGiven(was, opened)); }, []);
  const drop = useCallback((gone: ReadonlySet<string>) => setGiven((was) => was.filter((g) => !gone.has(g.path))), []);

  /** The passages of these languages, each read once. */
  const passagesOf = useCallback(async (ids: readonly string[], had: ReadonlyMap<string, LanguagePassages>) => {
    const all = new Map(had);
    for (const id of ids) all.set(id, await readPassages(await clientFor(orgId, id, actorId)));
    return all;
  }, [orgId, actorId]);

  // A language that a change of the rules names for the first time.
  const wanted = stage === 'preview' ? toRead(plan, new Set(read.keys())).join('\n') : '';
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    passagesOf(wanted.split('\n'), read).then((r) => { if (live) { setRead(r); setOffline(false); } }, (e: unknown) => { noteExpected('own recordings passages', e); if (live) setOffline(true); });
    return () => { live = false; };
  }, [wanted, read, passagesOf]);

  const latest = useRef<RecordingWork>(null as unknown as RecordingWork);
  useEffect(() => { latest.current = { rules, plan: (r) => planBy(heard, languages, read, r), languages, texts, paths }; });
  const work = useCallback(() => latest.current, []);

  /** Open every file, read the passages of the languages they name, and make the first match. */
  const begin = useCallback(async (words: string) => {
    const mine = ++run.current;
    const here = () => run.current === mine;
    setStage('reading'); setOffline(false); setProgress({ done: 0, total: given.length });
    try {
      const all: Heard[] = [];
      const told: SourceFile[] = [];
      let next = 0, done = 0;
      await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        while (here() && next < given.length) {
          const i = next++, g = given[i]!, kind = kindOfFile(g.path);
          if (kind === 'recording') { const ms = await soundLength(g); all[i] = { path: g.path, sound: true, ...(ms === null ? { broken: true } : { ms }) }; } else {
            all[i] = { path: g.path, sound: false };
            if ((kind === 'document' || kind === 'table') && told.length < TEXTS) told.push(...(await readGiven(g, { openPdf })).files.filter((f) => !f.problem && f.parts.length));
          }
          if (here()) setProgress({ done: ++done, total: given.length });
        }
      }));
      if (!here()) return;
      const known = languagesOf(org, actorId);
      let by = rules, passages: ReadonlyMap<string, LanguagePassages> = read;
      const with_ = () => known.map((l) => ({ ...l, units: passages.get(l.languageId)?.units ?? null }));
      const settle = async () => { passages = await passagesOf(toRead(planBy(all, with_(), passages, by), new Set(passages.keys())), passages); };
      await settle();
      if (!here()) return;
      if (!from) {
        setAssisted(true);
        const better = await assistant.firstTry({ rules: by, plan: (r) => planBy(all, with_(), passages, r), languages: with_(), texts: told, paths }, words.trim() || undefined);
        if (here()) setAssisted(false);
        if (better) { by = better; await settle(); }
      }
      if (!here()) return;
      setHeard(all); setTexts(told); setRead(passages); setRules(by);
      setStage('preview');
    } catch (e) {
      if (!here()) return;
      setAssisted(false); setStage('files');
      throw e;
    }
  }, [given, rules, read, org, actorId, from, assistant, passagesOf, paths]);

  const stop = useCallback(() => { run.current++; setAssisted(false); assistant.skip(); setStage('files'); }, [assistant]);

  const stopping = useRef(false);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  /** Publish these languages' passages, and keep the rules for next time. */
  const publish = useCallback(async (chosen: ReadonlySet<string>) => {
    const mine = plan.passages.filter((p) => chosen.has(p.languageId));
    const total = mine.reduce((n, p) => n + new Set(p.versions.flatMap((v) => v.parts.map((x) => x.path))).size, 0);
    stopping.current = false;
    setSending({ done: 0, total });
    try {
      const r = await publishRecordings({ orgId, actorId, passages: mine, given: files, clientFor: (id) => clientFor(orgId, id, actorId), onProgress: (done) => setSending({ done, total }), stopped: () => stopping.current });
      const by = countOf(plan);
      // The recordings are on the record; only the rules for next time were not kept.
      const { error } = await saveRules(orgId, { id: from?.id ?? randomUUID(), name: from?.name || ctx.languages.filter((l) => chosen.has(l.languageId)).map((l) => l.name).join(', ').slice(0, 120), rules: kept(rules), items: {}, lastCount: { files: plan.files.length, in: by.in, changed: 0, out: by.out, leftOut: by.left_out } }, true);
      if (error) noteExpected('own recordings rules', new Error(error.message));
      setResult(r);
      setStage('done');
    } finally {
      setSending(null);
      // What is there now has recordings: passages are read again before another try.
      setRead((was) => new Map([...was].filter(([id]) => !chosen.has(id))));
    }
  }, [plan, orgId, actorId, files, from, rules, ctx.languages]);
  const stopSending = useCallback(() => { stopping.current = true; }, []);

  const setLanguage = useCallback((id: string | null) => setRules((r) => setAllLanguage(r, id)), []);
  return {
    stage, setStage, given, files, lengths, add, drop, rules, setRules, setLanguage, languages, plan, work, progress, assisted, offline, begin, stop, publish, sending, stopSending, result, from
  };
}
export type OwnRecordings = ReturnType<typeof useOwnRecordings>;

const planBy = (heard: readonly Heard[], languages: readonly RecordingLanguage[], read: ReadonlyMap<string, LanguagePassages>, rules: RecordingRules): RecordingPlan =>
  planRecordings({ files: heard, languages, books: [...read.values()].flatMap((r) => r.books) }, rules);
