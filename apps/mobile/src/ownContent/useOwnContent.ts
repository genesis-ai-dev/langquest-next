// Bring in our own content (docs/own-content.md): the files given, the rules
// that make content of them, what they make and how much of it the app
// shows. Everything runs in the browser; nothing leaves it until the admin
// publishes. Changing a rule makes and counts it all again.
import { recommendReference } from '@langquest-next/core';
import {
  bookNames, buildContent, contentDocs, countContent, eachInOrder, emptyRules, fits, gather, guessRules, isSoundFile, looseSounds, readGiven, rulesFrom, settleParatext, tableRuleFor, unpack,
  type ContentRules, type GivenFile, type SourceFile
} from '@langquest-next/own-content';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { useLibrary, useSharedItems } from '../library/useLibrary';
import { appendOrgSpecs } from '../org/orgCommands';
import { readerLanguage, sameLanguage } from '../reference/languages';
import { versificationHash } from '../reference/versificationHash';
import { removeRules, savedRules, saveRules, sourcePublished, type SavedRules } from '../server/ownContent';
import type { Ctx } from '../shell/ctx';
import { useBookNameSets } from '../templates/useBookNames';
import { addGiven, hereUrl, pathOfUrl, projectOf, setBible, takenGuides } from './ownContentModel';
import { openPdf } from './pdfReader';
import { drawable } from './pickFiles';
import { publishContent, type Holds } from './publishContent';
import { sourceGet } from './sourceFiles';
import type { Assistant } from './useAssistant';
import { useBibleNumbering } from './useBibleNumbering';
import type { ContentSource } from './sourceModel';

export type Stage = 'choose' | 'online' | 'ask' | 'request' | 'files' | 'reading' | 'preview' | 'cover' | 'publish' | 'done';
/** Stands in for the numbering's hash until the content is published. */
const NO_HASH = '0'.repeat(64);
/** Files read at a time: a website's pictures each take a moment to arrive. */
const AT_ONCE = 4;

export function useOwnContent(ctx: Ctx, orgName: string, first: Stage, firstTry: Assistant['firstTry']) {
  const lib = useLibrary(ctx);
  const orgId = lib.orgId;
  const [stage, setStage] = useState<Stage>(first);
  const org = ctx.org.state;
  const [given, setGiven] = useState<GivenFile[]>([]);
  const [language, setLanguage] = useState(readerLanguage());
  // An admin's own choice wins over what a Bible's settings say.
  const picked = useRef(false);
  const pickLanguage = useCallback((l: string) => { picked.current = true; setLanguage(l); }, []);
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [media, setMedia] = useState<ReadonlyMap<string, GivenFile>>(new Map());
  const [rules, setRules] = useState<ContentRules | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [saved, setSaved] = useState<SavedRules[]>([]);
  const [from, setFrom] = useState<SavedRules | null>(null);
  const [offline, setOffline] = useState(false);
  // The request whose files are being shown: publishing them ends it.
  const [request, setRequest] = useState<string | null>(null);
  // The website or API the files come from.
  const [source, setSource] = useState<string | null>(null);
  const [getting, setGetting] = useState(false);
  // The files are read, and the assistant looks at samples of them.
  const [assisted, setAssisted] = useState(false);
  const reading = useRef(0);

  const load = useCallback(async () => {
    const { data, error } = await savedRules(orgId);
    if (error) { noteExpected('own content rules', error); setOffline(true); return; }
    setSaved((data ?? []) as SavedRules[]);
    setOffline(false);
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);

  // The books' names in the content's own language, beside the English ones and the codes.
  const { sets } = useBookNameSets(ctx);
  const names = useMemo(() => {
    const doc = sets.find((s) => sameLanguage(s.doc.language, language))?.doc;
    return bookNames(doc?.books ?? []);
  }, [sets, language]);

  const options = useMemo(() => ({ language, source: orgName, pattern: '', versification: NO_HASH }), [language, orgName]);
  /** What the rules make of the files, and our count of it. */
  const make = useCallback((of: SourceFile[], by: ContentRules) => {
    const built = buildContent(of, by, names);
    const { docs: shown, refused } = takenGuides(contentDocs(built, { ...options, pattern: 'preview', media: (path) => ({ url: hereUrl(path) }) }));
    for (const no of refused) noteExpected('own content guide', new Error(no));
    return { built, docs: shown, count: countContent(of, by, built, shown, (r) => pathOfUrl(r?.url)) };
  }, [names, options]);
  const made = useMemo(() => (rules && files.length ? make(files, rules) : null), [files, rules, make]);

  // As the rules are when the assistant answers, not when it was asked: the admin can change one meanwhile.
  const latest = useRef({ files, names, rules: rules ?? emptyRules(language), make, org });
  useEffect(() => { latest.current = { files, names, rules: rules ?? emptyRules(language), make, org }; });
  const work = useCallback(() => latest.current, []);

  /** More files or a folder; an archive is opened. */
  const add = useCallback(async (more: GivenFile[]) => {
    const opened = await unpack(more);
    setGiven((was) => addGiven(was, opened));
  }, []);
  const drop = useCallback((paths: ReadonlySet<string>) => {
    setGiven((was) => was.filter((g) => !paths.has(g.path)));
    setFiles((was) => (was.some((f) => paths.has(f.path)) ? was.filter((f) => !paths.has(f.path)) : was));
  }, []);

  /** Read every file, then make the first try: by the saved rules chosen, else by rules read off the files. */
  const read = useCallback(async () => {
    const mine = ++reading.current;
    setStage('reading');
    setProgress({ done: 0, total: given.length });
    const read: SourceFile[] = [];
    const bytes = new Map<string, GivenFile>();
    let done = 0;
    let sent: ContentRules | null = null;
    const parts = await eachInOrder(given, async (g) => {
      if (reading.current !== mine) return null;
      const saved = await rulesFrom(g);
      const r = saved ? { files: [], media: new Map<string, GivenFile>() } : await readGiven(g, { opens: drawable, openPdf });
      if (saved) sent = saved;
      done++;
      // The page draws between files: a folder of a thousand never looks stuck.
      if (reading.current === mine && (done % 5 === 0 || done === given.length)) { setProgress({ done, total: given.length }); await new Promise((ok) => setTimeout(ok, 0)); }
      return r;
    }, AT_ONCE);
    if (reading.current !== mine) return;
    for (const r of parts) { if (!r) continue; read.push(...r.files); for (const [k, v] of r.media) bytes.set(k, v); }
    const all = settleParatext(read);
    const theirs = projectOf(all)?.language;
    const inLanguage = theirs && !picked.current && !from ? theirs : language;
    if (inLanguage !== language) setLanguage(inLanguage);
    let guess = guessRules(all, names, inLanguage);
    // Rules given as a file win over the ones chosen from the list.
    const kept = (sent as ContentRules | null) ?? from?.rules;
    // A Bible's files say themselves what they are: there is nothing to suggest.
    if (!kept && all.some((f) => f.parts.length)) {
      setAssisted(true);
      guess = await firstTry({ files: all, names, rules: guess, make, org }) ?? guess;
      setAssisted(false);
      if (reading.current !== mine) return;
    }
    setFiles(all);
    setMedia(bytes);
    // Saved rules win; a table they do not know gets rules read off it.
    setRules(kept ? { ...kept, language: inLanguage, tables: [...kept.tables, ...guess.tables.filter((t) => { const f = all.find((x) => x.path === t.files); return f && !tableRuleFor(kept, f); })] } : guess);
    setStage('preview');
  }, [given, names, language, from, firstTry, make, org]);

  const stop = useCallback(() => { reading.current++; setGetting(false); setAssisted(false); setStage(request ? 'request' : source ? 'online' : 'files'); }, [request, source]);

  /** The files for the upload of a team's recordings: sound that nothing here has, and what the assistant says (`said`, as paths or patterns). */
  const move = useCallback((said: readonly string[]) => {
    const loose = new Set(made ? looseSounds(files, made.built) : []);
    return given.filter((g) => loose.has(g.path) || (isSoundFile(g.path) && said.some((p) => fits(p, g.path))));
  }, [made, files, given]);

  const bible = !!made?.built.bible.length;
  const versifications = useSharedItems('versification', orgId, stage === 'publish' || bible);
  const project = useMemo(() => projectOf(files), [files]);
  const numbering = useBibleNumbering(orgId, versifications.rows, made?.built ?? null, project?.numbering, rules?.bible?.numbering);
  const publish = useCallback(async (c: { titles: Partial<Record<Holds, string>>; keep: boolean; share: boolean; offer: boolean; bible: { short: string; copyright: string }; onProgress: (done: number, total: number) => void }) => {
    if (!rules || !made) return;
    const id = from?.id ?? randomUUID();
    const items = await publishContent(lib, {
      files, media, rules, names, titles: c.titles, items: from?.items ?? {}, keep: c.keep, share: c.share, onProgress: c.onProgress,
      options: { ...options, pattern: `own-${id.slice(0, 8)}`, versification: await versificationHash(lib, 'eng', versifications.rows) },
      ...(c.titles.bible ? { bible: { ...c.bible, versification: await versificationHash(lib, numbering.code, versifications.rows) } } : {})
    });
    if (c.offer) for (const itemId of Object.values(items)) await appendOrgSpecs(ctx.org, recommendReference(ctx.org.state, itemId, true));
    const { by } = made.count;
    const { error } = await saveRules(orgId, {
      id, name: Object.values(c.titles)[0] ?? orgName, rules: { ...(c.titles.bible ? setBible(rules, c.bible) : rules), language }, items, lastCount: { files: made.count.files, in: by.in, changed: by.changed, out: by.out, leftOut: by.left_out }
    }, true);
    // The content is published; only the rules for next time were not kept, and publishing again keeps them.
    if (error) throw new Error(error.message);
    if (source) { const { error: e } = await sourcePublished(orgId, source, id); if (e) noteExpected('content source published', e); }
    setStage('done');
    void load();
  }, [rules, made, from, lib, files, media, names, language, options, versifications.rows, numbering.code, ctx.org, orgId, orgName, source, load]);

  /** What LangQuest made of a request: its files again, by its rules; one published before keeps its library items. */
  const open = useCallback((id: string, work: { rules: ContentRules; given: GivenFile[] }) => {
    const before = saved.find((s) => s.id === id);
    setFrom({ id, name: '', items: {}, lastCount: {}, updatedAt: '', publishedAt: null, ...before, rules: work.rules });
    setLanguage(work.rules.language);
    setGiven(work.given); setFiles([]); setRules(null);
    setRequest(id); setSource(null);
    setToRead(true);
  }, [saved]);
  // Read once the files and the language above are in place.
  const [toRead, setToRead] = useState(false);
  useEffect(() => { if (toRead) { setToRead(false); void read(); } }, [toRead, read]);

  /** What was chosen at a website or API, read whole and then made into content as files are, by last time's rules when it was published before. */
  const bring = useCallback(async (s: ContentSource) => {
    const mine = ++reading.current;
    setRequest(null); setSource(s.id);
    setFrom(saved.find((x) => x.id === s.rulesId) ?? null);
    setGiven([]); setFiles([]); setRules(null);
    setProgress({ done: 0, total: 0 }); setGetting(true);
    setStage('reading');
    try {
      const all = await gather(sourceGet(orgId, s.id), s.lists, (done, total) => { if (reading.current === mine) setProgress({ done, total }); });
      if (reading.current !== mine) return;
      setGiven(all);
      setToRead(true);
    } catch (e) {
      if (reading.current !== mine) return;
      setStage('online');
      throw e;
    } finally { if (reading.current === mine) setGetting(false); }
  }, [orgId, saved]);

  const start = useCallback((s: SavedRules | null) => {
    setRequest(null); setSource(null);
    setFrom(s);
    if (s) setLanguage(s.rules.language);
    setGiven([]); setFiles([]); setRules(null);
    setStage('files');
  }, []);
  const forget = useCallback(async (s: SavedRules) => { const { error } = await removeRules(orgId, s.id); if (error) throw new Error(error.message); await load(); }, [orgId, load]);

  return {
    lib, orgId, stage, setStage, given, add, drop, move, language, setLanguage: pickLanguage, files, media, rules: rules ?? emptyRules(language), setRules, made, work, names, progress, assisted, read, stop, saved, from, start, open, bring, getting, source, request, forget, publish, offline, project, numbering,
    ready: stage !== 'publish' || versifications.loaded
  };
}
export type OwnContent = ReturnType<typeof useOwnContent>;
