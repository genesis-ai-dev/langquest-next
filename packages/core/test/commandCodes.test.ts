import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMMAND_REFUSALS, CommandError, commands, refusal, type CommandErrorCode } from '../src/commands';
import { renameOrgKeyTermField } from '../src/orgCommands';
import { emptyLanguageState } from '../src/state';

describe('command refusals', () => {
  it('carry a code that names their English, one each', () => {
    const codes = Object.keys(COMMAND_REFUSALS) as CommandErrorCode[];
    expect(new Set(Object.values(COMMAND_REFUSALS)).size).toBe(codes.length);
    for (const code of codes) {
      const e = refusal(code);
      expect(e).toBeInstanceOf(CommandError);
      expect([e.code, e.message, e.name]).toEqual([code, COMMAND_REFUSALS[code], 'CommandError']);
    }
    expect(new CommandError('made by the app').code).toBeUndefined();
  });

  it('are what the commands throw', () => {
    // Why: the app says a refusal by its code; one thrown without a code would show in English.
    for (const file of ['../src/commands.ts', '../src/orgCommands.ts']) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
      expect(source.match(/new CommandError\(/g) ?? [], file).toHaveLength(file.endsWith('/commands.ts') ? 1 : 0);
    }
    const thrown = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return (e as CommandError).code;
      }
      return null;
    };
    const c = commands(emptyLanguageState());
    expect(thrown(() => c.recordReview({ commandId: 'x', takeIds: [], kindId: 'peer', outcome: 'looks_good', via: 'app' }))).toBe('pickVersionHeard');
    expect(thrown(() => c.depart({ commandId: 'x', unitId: 'u', type: 'skip', reason: ' ' }))).toBe('sayWhy');
    expect(thrown(() => renameOrgKeyTermField(null, 'f', 'x'))).toBe('fieldNotHere');
  });
});
