import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { LINES_VERSION } from '../src/passageLines';

/**
 * Why: a phone keeps the line of each passage through app updates, and
 * works it out again only when the passage changes or `LINES_VERSION` does
 * (decisions.md 143); and a phone part-way through filling in a big
 * language shows the server's line for a passage whose rows have not
 * arrived, taken only of its own `LINES_VERSION` (decisions.md 147). So
 * when the code a line is read with changes, this fails until someone says
 * whether what a line says changed. If it may have, bump `LINES_VERSION`:
 * every phone and the next pass work every line out again. Only if it
 * cannot have, record the new hash: a line left wrong stays wrong on
 * phones until someone works on that passage.
 *
 * The hash is of the code alone, so a comment or a type changes nothing.
 * The reducer is not among the files: `REDUCER_VERSION` drops a phone's
 * lines with its record.
 */
const SOURCES = ['passage', 'passageIndexes', 'passageFlow', 'passageLines', 'passageNotes', 'passageParts', 'checks', 'record', 'changes'];

function sourceHash(): string {
  const hash = createHash('sha256');
  for (const name of SOURCES) {
    const text = readFileSync(fileURLToPath(new URL(`../src/${name}.ts`, import.meta.url)), 'utf8');
    hash.update(ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, removeComments: true, newLine: ts.NewLineKind.LineFeed } }).outputText);
  }
  return hash.digest('hex').slice(0, 16);
}

describe('LINES_VERSION', () => {
  it('is bumped, or its hash recorded again, whenever the code a line is read with changes', () => {
    expect({ version: LINES_VERSION, hash: sourceHash() }).toEqual({ version: 2, hash: 'ac78ddf65ef5769e' });
  });
});
