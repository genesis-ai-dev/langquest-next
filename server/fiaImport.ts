/**
 * The `fia` importer's steps (docs/publisher-imports.md): a language a step,
 * from Bible Aquifer's FIA repositories under the importer's source
 * (server/fiaAquifer.ts builds the documents), and what is new in FIA since
 * a published import.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fiaCollection, fiaGuide, guideArticles, guideIds, languageNameOf, picturesFrom, sourceChanges, termsFrom, type AquiferMetadata, type FiaResources } from './fiaAquifer';
import { allArticles, folder, getJson, raw } from './aquiferSource';
import { englishVersification, ImportProblem, rpc, RunDocs } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { Found, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/** One language of FIA: its guides, then the collection that lists them. Null when Aquifer has no FIA in that language. */
export async function importFiaLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<ImportedItem | null> {
  const guidesFolder = await folder(deps, run.source, 'FIATranslationGuide', lang);
  if (!guidesFolder) return null;
  const languageName = languageNameOf(guidesFolder.meta, lang);
  const docs = new RunDocs(sb, run.id);
  const versification = await englishVersification(sb, docs);
  // Terms and pictures in the language, else English's; maps are English only.
  const terms = termsFrom(await allArticles(await folder(deps, run.source, 'FIAKeyTerms', lang) ?? await folder(deps, run.source, 'FIAKeyTerms', 'eng')));
  const pictures = picturesFrom(await allArticles(await folder(deps, run.source, 'FIAImages', lang) ?? await folder(deps, run.source, 'FIAImages', 'eng')));
  const maps = picturesFrom(await allArticles(await folder(deps, run.source, 'FIAMaps', lang) ?? await folder(deps, run.source, 'FIAMaps', 'eng')));
  const res: FiaResources = { terms, pictures, maps };
  const entries: { ref: string; title: string; doc: string }[] = [];
  for await (const list of guidesFolder.articles()) {
    for (const { text, audio } of guideArticles(list)) {
      const guide = fiaGuide(text, audio, res, lang, languageName, versification);
      if (guide) entries.push({ ref: guide.ref, title: guide.title, doc: await docs.put(guide) });
    }
  }
  if (!entries.length) throw new ImportProblem(`Bible Aquifer's FIA in ${languageName} has no guides LangQuest can read.`);
  const c = fiaCollection(lang, languageName, versification, entries);
  const docHash = await docs.put(withLanguoid(c.doc, await languoidOf(sb, lang)));
  await docs.flush();
  // What the language took, so a later look at the source can tell what is new.
  await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: guideIds(guidesFolder.meta) });
  return { itemId: c.itemId, kind: 'material', name: c.name, description: c.description, docHash, count: entries.length, language: lang };
}

/** What is new in FIA since each published language: guides for passages it did not have, and guides at a new version. */
export async function fiaNews(deps: ImportDeps, source: string, parts: Record<string, string[]>): Promise<Found> {
  const found: Found = {};
  for (const [lang, before] of Object.entries(parts)) {
    const meta = await getJson<AquiferMetadata>(deps, raw(source, 'FIATranslationGuide', `${lang}/metadata.json`));
    if (!meta) continue;
    const c = sourceChanges(before, guideIds(meta));
    if (c.added || c.updated) found[lang] = c;
  }
  return found;
}
