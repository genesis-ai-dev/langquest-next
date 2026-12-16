// What the batch run of verse timings asks for (.github/workflows/timings.yml,
// docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md):
// every Bible Brain recording the app would play (bible.ts chooseFilesets) that
// FCBH has no timestamps for and that /download lets our key keep, as timing
// jobs of about 250 chapters, the New Testaments first. Pure; the fetching is
// scripts/timings-plan.ts.
import { chooseFilesets, type DbpFileset } from '../apps/web/worker/bible';

export const NT_BOOKS = 'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' ');
/** The Old Testament in four groups of about 250 chapters: one runner's job each, well under six hours. */
export const OT_GROUPS = [
  'GEN EXO LEV NUM DEU',
  'JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST',
  'JOB PSA PRO ECC SNG',
  'ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL'
].map((g) => g.split(' '));

/** One timing job as /api/timing-jobs?plan=1 takes it (timing_jobs_add_batch). */
export interface PlannedJob {
  bibleId: string;
  audioFileset: string;
  textFileset: string;
  books: string[];
  versification?: string;
  /** One of LangQuest's own editions, which the publisher adds the timings to (decision 62). */
  publishItem?: string;
  /** Bible Brain's ISO 639-3 code and name, for the review page. */
  language?: string;
  bibleName?: string;
}

/** A Bible as `/bibles` lists it. */
export interface ListedBible {
  abbr?: unknown;
  iso?: unknown;
  name?: unknown;
  filesets?: unknown;
}

export interface Edition {
  bibleId: string;
  slug: string;
  versification?: string;
}

function filesetsOf(raw: unknown): DbpFileset[] {
  if (!raw || typeof raw !== 'object') return [];
  return Object.values(raw as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v : []))
    .filter((f): f is DbpFileset => !!f && typeof (f as DbpFileset).id === 'string' && typeof (f as DbpFileset).type === 'string');
}

export interface Plan {
  jobs: PlannedJob[];
  /** Recordings left out because /download refuses them. */
  refused: string[];
  /** Untimed recordings the plan covers, by testament. */
  testaments: { OT: number; NT: number };
}

/**
 * The jobs for every untimed recording: `stamped` are the filesets FCBH has timestamps for,
 * `downloadable` those /download lists for our key (null: not known, so none is left out).
 */
export function planJobs(bibles: ListedBible[], stamped: Set<string>, downloadable: Set<string> | null, editions: Edition[] = []): Plan {
  const nt: PlannedJob[] = [];
  const ot: PlannedJob[] = [];
  const refused = new Set<string>();
  const seen = new Set<string>();
  const testaments = { OT: 0, NT: 0 };
  const byId = new Map(editions.map((e) => [e.bibleId, e]));
  for (const b of bibles) {
    const bibleId = typeof b.abbr === 'string' ? b.abbr : '';
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(bibleId)) continue;
    const { text, audio } = chooseFilesets(filesetsOf(b.filesets));
    for (const t of ['NT', 'OT'] as const) {
      const a = audio[t];
      const x = text[t];
      if (!a || !x || stamped.has(a) || stamped.has(a.split('-')[0]!)) continue;
      if (downloadable && !downloadable.has(a)) { refused.add(a); continue; }
      if (seen.has(`${a} ${t}`)) continue;
      seen.add(`${a} ${t}`);
      testaments[t]++;
      const edition = byId.get(bibleId);
      const extra = {
        ...(typeof b.iso === 'string' && /^[a-z]{3}$/.test(b.iso) ? { language: b.iso } : {}),
        ...(typeof b.name === 'string' && b.name ? { bibleName: b.name.slice(0, 200) } : {}),
        ...(edition ? { publishItem: `langquest.source.${edition.slug}`, ...(edition.versification ? { versification: edition.versification } : {}) } : {})
      };
      if (t === 'NT') nt.push({ bibleId, audioFileset: a, textFileset: x, books: NT_BOOKS, ...extra });
      else for (const books of OT_GROUPS) ot.push({ bibleId, audioFileset: a, textFileset: x, books, ...extra });
    }
  }
  return { jobs: [...nt, ...ot], refused: [...refused].sort(), testaments };
}
