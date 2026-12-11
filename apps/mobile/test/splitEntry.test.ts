import { createRequire } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { named, splitEntry } from '../scripts/splitEntry.mjs';

const { isLastingId, moduleIds } = createRequire(import.meta.url)('../scripts/lastingModules.cjs') as {
  isLastingId: (id: number) => boolean;
  moduleIds: (root: string) => (file: string) => number;
};

const REACT = '/repo/node_modules/react/index.js';
const DOM = '/repo/node_modules/react-dom/index.js';
const APP = '/repo/apps/mobile/App.tsx';

describe("a web export's module numbers", () => {
  it('come from each file’s path, whatever order Metro meets them in', () => {
    // Why: numbered by turn, one new file in the app renamed every file of the export.
    const files = [APP, REACT, DOM, '/repo/packages/core/src/catalogData.ts', '/repo/apps/mobile/src/new.ts'];
    const one = moduleIds('/repo'), two = moduleIds('/repo'), elsewhere = moduleIds('/builds/other');
    const ids = files.map(one);
    expect([...files].reverse().map(two).reverse()).toEqual(ids);
    expect(files.map((f) => elsewhere(f.replace('/repo', '/builds/other')))).toEqual(ids);
    expect(files.map(one)).toEqual(ids);
    expect(ids.map(isLastingId)).toEqual([false, true, true, true, false]);
  });

  it('are each one file’s own', () => {
    const id = moduleIds('/repo');
    const files = Array.from({ length: 3000 }, (_, i) => `/repo/node_modules/lib/${i}.js`);
    expect(new Set(files.map(id)).size).toBe(files.length);
    expect(files.map(id).every(isLastingId)).toBe(true);
  });
});

type Module = { file: string; body: string; uses: string[]; fetches?: string };

describe('the web app’s main file in two', () => {
  const id = moduleIds('/repo');
  const react: Module = { file: REACT, body: 'm.exports="react"', uses: [] };
  // A line of a library's text that looks like the start of a module.
  const dom: Module = { file: DOM, body: 'm.exports=`\n__d(function(){},1,[]);\n`.length+r(d[0])+" dom"', uses: [REACT] };
  const app: Module = { file: APP, body: 'done.push("app uses "+r(d[0])+" and "+r(d[1]))', uses: [REACT, DOM] };

  /** The modules as Metro writes them, with one section of the source map for each. */
  function bundle(modules: Module[], first = APP) {
    let code = '';
    const sections: { offset: { line: number; column: number }; map: { version: 3; sources: string[] } }[] = [];
    for (const m of modules) {
      sections.push({ offset: { line: code.split('\n').length - 1, column: 0 }, map: { version: 3, sources: [m.file] } });
      const uses = m.uses.map(id);
      const deps = m.fetches ? `{${uses.map((u, i) => `"${i}":${u}`).join(',')},"paths":{"1":"${m.fetches}"}}` : `[${uses.join(',')}]`;
      code += `__d(function(g,r,i,a,m,e,d){${m.body}},${id(m.file)},${deps});\n`;
    }
    return { code: `${code}__r(${id(first)});\n//# debugId=1234`, map: { version: 3, sections } };
  }

  /** What the page's scripts do, loaded in this order, over as much of Metro's runtime as they need. */
  function run(...files: string[]): string[] {
    const done: string[] = [];
    const defined = new Map<number, { fn: (...args: unknown[]) => void; deps: number[]; m?: { exports: unknown } }>();
    const r = (n: number): unknown => {
      const it = defined.get(n)!;
      if (!it.m) { it.m = { exports: {} }; it.fn(null, r, null, null, it.m, it.m.exports, it.deps); }
      return it.m.exports;
    };
    const context = createContext({ done, __r: r, __d: (fn: never, n: number, deps: number[]) => { if (!defined.has(n)) defined.set(n, { fn, deps }); } });
    for (const file of files) runInContext(file, context);
    return done;
  }

  it('does what it did, its libraries in the file that loads first', () => {
    const { code, map } = bundle([app, react, dom]);
    const { lasting, main } = splitEntry(code, map);
    expect(run(code)).toHaveLength(1);
    expect(run(lasting.code, main.code)).toEqual(run(code));
    expect(lasting.code).toContain('"react"');
    expect(main.code).not.toContain('"react"');
    expect(main.code).toContain('//# debugId=1234');
  });

  it('keeps the file that lasts as it was when the app changes', () => {
    const before = splitEntry(bundle([app, react, dom]).code, bundle([app, react, dom]).map);
    const next = [{ file: '/repo/apps/mobile/src/new.ts', body: 'm.exports=1', uses: [DOM] }, dom, { ...app, body: 'done.push(r(d[1]))' }, react];
    const after = splitEntry(bundle(next).code, bundle(next).map);
    expect(after.lasting.code).toBe(before.lasting.code);
    expect(after.main.code).not.toBe(before.main.code);
    expect(named('lasting', after.lasting.code)).toBe(named('lasting', before.lasting.code));
    expect(named('lasting', after.lasting.code)).toMatch(/^lasting-[0-9a-f]{32}\.js$/);
  });

  it('leaves in the main file a library that uses the app, or that fetches a file by its name', () => {
    const uses: Module = { file: '/repo/node_modules/uses-app/index.js', body: '"uses the app"', uses: ['/repo/apps/mobile/src/new.ts'] };
    const fetches: Module = { file: '/repo/node_modules/sqlite/index.js', body: '"fetches"', uses: [REACT, DOM], fetches: '/_expo/worker-1.js' };
    const { code, map } = bundle([react, uses, fetches, dom, app]);
    const { lasting, main } = splitEntry(code, map);
    expect(main.code).toContain('uses the app');
    expect(main.code).toContain('"fetches"');
    expect(lasting.code).not.toMatch(/uses the app|fetches/);
  });

  it('gives each file a source map of its own, so a stack still names its line', () => {
    const { code, map } = bundle([app, react, dom, { file: '/repo/apps/mobile/src/b.ts', body: '"b"', uses: [] }]);
    const { lasting, main } = splitEntry(code, map);
    for (const file of [lasting, main]) {
      const lines = file.code.split('\n');
      for (const s of file.map.sections) expect(lines[s.offset.line]).toMatch(new RegExp(`^__d\\(.*${s.map.sources[0] === DOM ? 'm.exports=`' : `,${id(s.map.sources[0]!)},`}`));
    }
    expect([...lasting.map.sections, ...main.map.sections].map((s) => s.map.sources[0]).sort()).toEqual(map.sections.map((s) => s.map.sources[0]).sort());
  });

  it('stops the export when the bundle is not as it expects, rather than cut it in the wrong place', () => {
    const { code, map } = bundle([app, react, dom]);
    expect(() => splitEntry(code, { version: 3, sections: [] })).toThrow('a section for each module');
    expect(() => splitEntry(`var x = 1;\n${code}`, map)).toThrow('splitEntry');
    expect(() => splitEntry(code.replace(/__r\(\d+\);\n/, ''), map)).toThrow('splitEntry');
  });
});
