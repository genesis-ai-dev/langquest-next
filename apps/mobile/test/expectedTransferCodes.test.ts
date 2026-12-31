import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * A failed transfer counted as expected keeps the platform's own name for a
 * failure no class places (LAN-220, LAN-440): `noteExpected` takes
 * `transferFailureCode(e)`, never `classifyTransferFailure(e)`, whose `other`
 * loses that name and leaves the records unable to say why a clip's stream,
 * another language's word audio or a teammate's study file failed.
 */
const SRC = join(__dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The code without its comments, which may name these calls. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('expected transfer failures keep their cause', () => {
  it('no noteExpected counts a failure under classifyTransferFailure alone', () => {
    const found = files(SRC).filter((path) => /noteExpected\([^;]*?classifyTransferFailure\(/.test(code(readFileSync(path, 'utf8'))));
    expect(found.map((path) => relative(SRC, path))).toEqual([]);
  });
});
