import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseHelpRun } from '../apps/web/worker/helpRecordings';
import { lineHash } from './help-audio';
import { canSay, helpKeys } from './help-keys';
import { linesOf, recordMissing, soundFault, soundOf, type Deps, type Line, type RunRecord } from './help-recordings';

// The weekly recordings of help mode's new words (docs/localization.md "Help audio"): which words help can say, which
// of them have no recording, that a wrong sound never reaches a phone, and that the list names only files that are there.

const dir = mkdtempSync(join(tmpdir(), 'help-recordings-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A 16-bit mono WAV of a tone, with a piece after the sound as Gemini's files have. */
function wav(seconds: number, peak = 9000, rate = 8000): Buffer {
  const pcm = Buffer.alloc(Math.round(seconds * rate) * 2);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(i % 4 ? peak : -peak, i);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.write('WAVE', 8); head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  const after = Buffer.alloc(8 + 5000, 1);
  after.write('LIST', 0); after.writeUInt32LE(5000, 4);
  return Buffer.concat([head, pcm, after]);
}

describe('the words that help can say', () => {
  it('follows a key from the catalog to a help tooltip, through props, a table and a function, and takes no other', () => {
    const app = join(dir, 'app');
    mkdirSync(join(app, 'helpMode'), { recursive: true });
    writeFileSync(join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: { jsx: 'preserve', strict: true, noLib: true, types: [] }, include: ['**/*'] }));
    writeFileSync(join(app, 'types.d.ts'), 'declare namespace JSX { interface Element {} interface ElementAttributesProperty { props: {} } interface IntrinsicElements {} }\ninterface Array<T> { [n: number]: T } interface Boolean {} interface CallableFunction {} interface Function {} interface IArguments {} interface NewableFunction {} interface Number {} interface Object {} interface RegExp {} interface String {}');
    writeFileSync(join(app, 'helpMode', 'spot.ts'), 'export declare function useHelpSpot(label: string, detail?: string): void;');
    writeFileSync(join(app, 'screen.tsx'), `
      import { useHelpSpot } from './helpMode/spot';
      type Key = 'a.title' | 'a.toast' | 'a.row' | 'a.rowHelp' | 'a.on' | 'a.off' | 'a.kinds.one' | 'a.kinds.two' | 'a.left';
      declare function t(key: Key): string;
      const KINDS = { one: t('a.kinds.one'), two: t('a.kinds.two') };
      const state = (on: boolean) => on ? t('a.on') : t('a.off');
      function Row(props: { label: string; help: string; kind: 'one' | 'two' }): JSX.Element { useHelpSpot(props.label, props.help); useHelpSpot(KINDS[props.kind]); return null as never; }
      export function Screen(props: { on: boolean; toast(words: string): void }) {
        useHelpSpot(t('a.title'), state(props.on));
        useHelpSpot(t('a.left'));
        props.toast(t('a.toast'));
        return <Row label={t('a.row')} help={t('a.rowHelp')} kind="one" />;
      }`);
    const words = { title: 'Title', toast: 'Saved', row: 'Row', rowHelp: 'Opens it.', on: 'On', off: 'Off', kinds: { one: 'One', two: 'Two' }, left_one: '1 left', left_other: 'More left' };
    const keys = helpKeys(app, { a: words });
    expect([...keys].sort()).toEqual(['a.kinds.one', 'a.kinds.two', 'a.left', 'a.off', 'a.on', 'a.row', 'a.rowHelp', 'a.title']);
    const said = canSay(keys);
    // Each plural form of a language, also one that English does not have, and a key whose own name says help.
    expect(['a.left_few', 'a.left_other', 'b.newHelp'].every(said)).toBe(true);
    expect(['a.toast', 'help.helps.audio.body'].some(said)).toBe(false);
  });

  it('gives each line the name that phones look for, once, without lines that hold a name or a number', () => {
    const catalog = { a: { title: ' Tap here. ', same: 'Tap here.', name: 'Hello {{name}}', toast: 'Saved' } };
    const { lines, current } = linesOf('fr', (k) => k !== 'a.toast', catalog);
    expect(lines).toEqual([{ hash: lineHash('fr', 'Tap here.'), text: 'Tap here.' }]);
    expect(current).toEqual(new Set([lineHash('fr', 'Tap here.'), lineHash('fr', 'Saved')]));
  });
});

describe('the check of each sound', () => {
  it('reads the length from the sound, not from the file, and hears silence, a cut and a voice that does not stop', () => {
    expect(soundOf(wav(2))).toEqual({ seconds: 2, peak: 9000 });
    expect(soundOf(Buffer.from('not a sound'))).toBeNull();
    const words = 'Tap the red button and speak.';
    expect(soundFault(soundOf(wav(2)), words)).toBeNull();
    expect(soundFault(soundOf(wav(2, 200)), words)).toBe('silent');
    expect(soundFault(soundOf(wav(0.1)), words)).toBe('short');
    expect(soundFault(soundOf(wav(40)), words)).toBe('long');
    expect(soundFault(null, words)).toBe('unreadable');
    // A Chinese letter takes twice as long as a Latin one.
    expect(soundFault({ seconds: 9, peak: 9000 }, '点击红色按钮说话吧')).toBeNull();
    expect(soundFault({ seconds: 9, peak: 9000 }, 'Tap here.')).toBe('long');
  });
});

describe('a run', () => {
  const line = (language: string, text: string): Line => ({ hash: lineHash(language, text), text });
  const language = (code: string, texts: string[]) => { const lines = texts.map((t) => line(code, t)); return { language: code, lines, current: new Set(lines.map((l) => l.hash)) }; };

  /** A store and a voice: `voice` answers a line's sound, or null when Gemini would not say it. */
  function world(voice: (text: string, attempt: number) => Buffer | null, listed: Record<string, string[]> = {}) {
    const files = new Set<string>(), lists: Record<string, string[]> = { ...listed }, reports: RunRecord[] = [], asked: string[][] = [], tries: Record<string, number> = {};
    const folder = mkdtempSync(join(dir, 'run-'));
    for (const [l, hashes] of Object.entries(listed)) for (const h of hashes) files.add(`${l}/${h}`);
    const deps: Deps = {
      folder, log: () => {}, now: () => new Date('2027-01-03T08:20:00Z'), usd: () => 0.5,
      listed: async (l) => lists[l] ?? [],
      say: async (lines) => { asked.push(lines.map((l) => l.text)); for (const l of lines) { const s = voice(l.text, tries[l.hash] = (tries[l.hash] ?? 0) + 1); if (s) writeFileSync(join(folder, `${l.hash}.wav`), s); } },
      encode: async (path) => { expect(existsSync(path)).toBe(true); return Buffer.from('m4a-file'); },
      putFile: async (l, hash) => { files.add(`${l}/${hash}`); },
      // As the door does: a list that names a file the store lacks is refused.
      putList: async (l, hashes) => { for (const h of hashes) expect(files.has(`${l}/${h}`)).toBe(true); lists[l] = hashes; },
      report: async (r) => { reports.push(structuredClone(r)); }
    };
    return { deps, lists, reports, asked, files };
  }

  it('records only the lines without a recording, keeps those still in the app, and lets go of the others', async () => {
    const en = language('en', ['Old words.', 'New words.']), fr = language('fr', ['Mots.']);
    const other = lineHash('en', 'Elsewhere in the app.'), gone = lineHash('en', 'Words that went.');
    en.current.add(other);
    const w = world(() => wav(1), { en: [lineHash('en', 'Old words.'), other, gone], fr: [lineHash('fr', 'Mots.')] });
    const run = await recordMissing([en, fr], w.deps);
    expect(w.asked).toEqual([['New words.']]);
    expect(w.lists['en']).toEqual([lineHash('en', 'Old words.'), lineHash('en', 'New words.'), other].sort());
    expect(run.languages.map((l) => [l.language, l.lines, l.missing, l.made, l.failed])).toEqual([['en', 2, 1, 1, 0], ['fr', 1, 0, 0, 0]]);
    expect(run.languages[0]!.examples).toEqual([[lineHash('en', 'New words.'), 'New words.']]);
    expect(run).toMatchObject({ finishedAt: '2027-01-03T08:20:00.000Z', problem: null, usd: 0.5 });
    // The dashboard sees the run from its start, and the door takes each report as it is.
    expect(w.reports[0]).toMatchObject({ finishedAt: null });
    for (const r of w.reports) expect(parseHelpRun(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('says a line again when its sound is wrong, and leaves it out when no try is good', async () => {
    const w = world((text, n) => (text === 'Runs on.' ? wav(n < 2 ? 60 : 1) : text === 'Silent.' ? wav(1, 10) : text === 'Refused.' ? null : wav(1)));
    const run = await recordMissing([language('sw', ['Good.', 'Runs on.', 'Silent.', 'Refused.'])], w.deps);
    expect(w.asked.map((a) => a.length)).toEqual([4, 3, 2]);
    expect(w.lists['sw']).toEqual([lineHash('sw', 'Good.'), lineHash('sw', 'Runs on.')].sort());
    expect(run).toMatchObject({ problem: null, languages: [{ made: 2, failed: 2 }] });
  });

  it('fails when Gemini says nothing, without asking three times, and keeps the lists as they were', async () => {
    const texts = Array.from({ length: 30 }, (_, i) => `Line ${i}.`);
    const w = world(() => null, { ha: [lineHash('ha', 'Line 0.')] });
    const run = await recordMissing([language('ha', texts)], w.deps);
    expect(w.asked).toHaveLength(1);
    expect(run.problem).toBe('Gemini said none of 29 lines.');
    expect(w.lists['ha']).toEqual([lineHash('ha', 'Line 0.')]);
    expect(w.reports.at(-1)).toMatchObject({ problem: run.problem, finishedAt: expect.any(String) });
  });

  it('keeps what it put in the app when the door stops answering, and records at most its limit', async () => {
    const texts = Array.from({ length: 900 }, (_, i) => `Line ${i}.`);
    const w = world(() => wav(0.5));
    const putFile = w.deps.putFile;
    let sent = 0;
    w.deps.putFile = async (l, h, b) => { if (++sent > 820) throw new Error('the app\'s door answered 502'); return putFile(l, h, b); };
    const run = await recordMissing([language('am', texts)], w.deps);
    expect(run.problem).toBe('the app\'s door answered 502');
    expect(w.lists['am']).toHaveLength(800);
    const few = world(() => wav(0.5));
    expect((await recordMissing([language('am', texts)], few.deps, 30)).languages[0]).toMatchObject({ missing: 900, made: 30, failed: 0 });
    expect(few.lists['am']).toHaveLength(30);
  });
});

it('the workflow has the Gemini key alone, opens the door by its OIDC token, and runs on main only', () => {
  const text = readFileSync(new URL('../.github/workflows/help-recordings.yml', import.meta.url), 'utf8');
  expect([...text.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1])).toEqual(['GEMINI_API_KEY']);
  expect(text).toContain('id-token: write');
  expect(text).toContain("github.ref == 'refs/heads/main'");
});
