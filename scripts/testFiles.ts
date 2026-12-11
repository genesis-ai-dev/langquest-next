import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

// A file a test reads by its path from the test. `URL` here is Node's, which node:fs and fileURLToPath take; in
// the Workers' tests (apps/web/test, apps/admin/test) the global one is the Worker's, Cloudflare's types, which
// they do not. At run time both are Node's.

/** The path of `path`, relative to the file at `from` (a test's import.meta.url). */
export const pathBeside = (path: string, from: string) => fileURLToPath(new URL(path, from));

/** The text of `path`, relative to the file at `from` (a test's import.meta.url). */
export const readBeside = (path: string, from: string) => readFileSync(new URL(path, from), 'utf8');
