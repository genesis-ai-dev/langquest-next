/**
 * Checks the library seed (scripts/library-seed.ts) makes before it reads or publishes anything.
 *
 * On 2026-12-03 English's FIA guides were published to the hosted project from a checkout on another
 * branch, whose seed was from 2026-11-25. It ignored the options it did not know (`--fia-files`,
 * `--allow-missing-files`, `--check-files`) and published guides that name FIA's addresses alone,
 * without the three Numbers guides main's seed keeps
 * (docs/decisions/2026-12-03-the-seed-keeps-a-published-fia-guide-fias-api-cannot-give.md).
 */

/** Options followed by a value. */
const WITH_VALUE = ['fia-dir', 'fia-terms', 'fia-files', 'only', 'keep-from', 'timings', 'bsb-text', 'bsb-audio'];
/** Options alone. */
const SWITCHES = ['dry-run', 'hosted', 'with-examples', 'sources', 'compare', 'check-files', 'allow-missing-files'];

/** What in the arguments the seed would not read, said to the person running it; null when it reads all of them. */
export function argsProblem(argv: readonly string[]): string | null {
  const problems: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const name = a.startsWith('--') ? a.slice(2) : null;
    if (name !== null && WITH_VALUE.includes(name)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) problems.push(`${a} needs a value`);
      else i++;
    } else if (name === null || !SWITCHES.includes(name)) {
      problems.push(`it does not know ${a}`);
    }
  }
  return problems.length ? `${problems.join('; ')}. Nothing was read or published (the options are in library/README.md).` : null;
}

/**
 * What the seed builds and publishes with: the seed and the scripts it imports, core's documents and
 * checks, the upload through the Worker, and the library's sources. Tests and notes are not.
 */
export const SEED_PATHS = [
  'scripts/open-media', 'server/aquiferUbs.ts', 'server/languoidLink.ts',
  'scripts/library-seed.ts', 'scripts/local-supabase.ts', 'scripts/fia-*.ts', 'scripts/seed-*.ts', 'scripts/sources-seed.ts',
  'packages/core/src', 'packages/sync/src/workerBlobs.ts', 'library', ':(exclude)*.test.ts', ':(exclude)*.md'
];

/**
 * The commits on main that change what the seed builds or publishes and this checkout lacks, newest
 * first ("<short hash> <subject>"), after fetching main. `git` runs git in the checkout and answers
 * its output.
 */
export function seedBehindMain(git: (args: readonly string[]) => string): string[] {
  git(['fetch', '--quiet', 'origin', 'main']);
  return git(['log', '--format=%h %s', 'HEAD..origin/main', '--', ...SEED_PATHS]).split('\n').filter(Boolean);
}
