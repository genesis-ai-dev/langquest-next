import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { latinDigits, parseRef, parseVerseSpan, type VerseSpan } from '../src/versification';

// The one reader of verses within a book (decision 2026-12-10): unit ids,
// references and the labels people type all go through it.

/** The zero of each script's digits the app reads, Latin first. */
const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xe50, 0x1040, 0xff10];
const inScript = (n: number, zero: number) => String(n).replace(/\d/g, (d) => String.fromCodePoint(zero + Number(d)));

type Shape = 'chapter' | 'chapters' | 'verse' | 'verses' | 'across' | 'fromChapter';

/** A span that reads, with the shape it is written in: chapters from 1, verses from 0 (a Psalm's title), never backwards. */
const spanArb = fc
  .record({
    shape: fc.constantFrom<Shape>('chapter', 'chapters', 'verse', 'verses', 'across', 'fromChapter'),
    c1: fc.integer({ min: 1, max: 150 }),
    v1: fc.integer({ min: 0, max: 176 }),
    dc: fc.integer({ min: 0, max: 3 }),
    dv: fc.integer({ min: 0, max: 40 })
  })
  .map(({ shape, c1, v1, dc, dv }): { shape: Shape; span: VerseSpan } => {
    const c2 = c1 + dc;
    switch (shape) {
      case 'chapter': return { shape, span: { start: { chapter: c1, verse: 1 }, end: { chapter: c1, verse: null } } };
      case 'chapters': return { shape, span: { start: { chapter: c1, verse: 1 }, end: { chapter: c2, verse: null } } };
      case 'verse': return { shape, span: { start: { chapter: c1, verse: v1 }, end: { chapter: c1, verse: v1 } } };
      case 'verses': return { shape, span: { start: { chapter: c1, verse: v1 }, end: { chapter: c1, verse: v1 + dv } } };
      case 'across': return { shape, span: { start: { chapter: c1, verse: v1 }, end: { chapter: c2, verse: dc === 0 ? v1 + dv : dv } } };
      case 'fromChapter': return { shape, span: { start: { chapter: c1, verse: 1 }, end: { chapter: c2, verse: dc === 0 ? dv + 1 : dv } } };
    }
  });

/** How a person, a template or a guide may write it. */
const styleArb = fc.record({
  sep: fc.constantFrom(':', '.'),
  dash: fc.constantFrom('-', '–', ' - ', ' – ', '- '),
  part: fc.constantFrom('', 'a', 'b'),
  zero: fc.constantFrom(...ZEROS),
  pad: fc.constantFrom('', ' ', '  ')
});

interface Style { sep: string; dash: string; part: string; zero: number; pad: string }

function written({ shape, span }: { shape: Shape; span: VerseSpan }, s: Style): string {
  const n = (x: number) => inScript(x, s.zero);
  const { start, end } = span;
  const v = (x: number) => `${n(x)}${s.part}`;
  const body = {
    chapter: () => n(start.chapter),
    chapters: () => `${n(start.chapter)}${s.dash}${n(end.chapter)}`,
    verse: () => `${n(start.chapter)}${s.sep}${v(start.verse)}`,
    verses: () => `${n(start.chapter)}${s.sep}${v(start.verse)}${s.dash}${v(end.verse!)}`,
    across: () => `${n(start.chapter)}${s.sep}${v(start.verse)}${s.dash}${n(end.chapter)}${s.sep}${v(end.verse!)}`,
    fromChapter: () => `${n(start.chapter)}${s.dash}${n(end.chapter)}${s.sep}${v(end.verse!)}`
  }[shape]();
  return `${s.pad}${body}${s.pad}`;
}

describe('parseVerseSpan', () => {
  it('reads every way the app writes verses back to the same span', () => {
    fc.assert(fc.property(spanArb, styleArb, (span, style) => {
      expect(parseVerseSpan(written(span, style))).toEqual(span.span);
    }));
  });

  it('never throws, and whatever it reads starts at chapter 1 or later and never runs backwards', () => {
    const near = fc.string({ unit: fc.constantFrom('1', '2', '0', '9', ':', '.', '-', '–', ' ', 'b', 'x', '١') });
    fc.assert(fc.property(fc.oneof(near, fc.string()), (text) => {
      const s = parseVerseSpan(text);
      if (!s) return;
      expect(s.start.chapter).toBeGreaterThanOrEqual(1);
      expect(s.end.chapter).toBeGreaterThanOrEqual(s.start.chapter);
      if (s.end.chapter === s.start.chapter && s.end.verse !== null) expect(s.end.verse).toBeGreaterThanOrEqual(s.start.verse);
    }));
  });

  it('refuses a span written backwards or from chapter 0', () => {
    fc.assert(fc.property(fc.integer({ min: 2, max: 150 }), fc.integer({ min: 1, max: 149 }), (a, d) => {
      const b = Math.max(1, a - d);
      if (b === a) return;
      expect(parseVerseSpan(`${a}-${b}`)).toBeNull();
      expect(parseVerseSpan(`${a}:1-${b}:5`)).toBeNull();
      expect(parseVerseSpan(`1:${a}-${b}`)).toBeNull();
    }));
    expect(parseVerseSpan('0')).toBeNull();
    expect(parseVerseSpan('0:1-3')).toBeNull();
  });

  it('reads the span at the start of a longer label only when asked', () => {
    fc.assert(fc.property(spanArb, fc.constantFrom(' The lost son', ' (Jesus heals)', ' and more'), (span, rest) => {
      const text = written(span, { sep: ':', dash: '-', part: '', zero: 0x30, pad: '' });
      expect(parseVerseSpan(text + rest)).toBeNull();
      expect(parseVerseSpan(text + rest, { leading: true })).toEqual(span.span);
    }));
  });

  it('agrees with parseRef, in a reference and in a unit id, the chapter end coming from the numbering', () => {
    const versesIn = (_b: string, c: number) => 20 + c;
    fc.assert(fc.property(spanArb, ({ shape, span }) => {
      const want = { book: 'GEN', start: span.start, end: { chapter: span.end.chapter, verse: span.end.verse ?? 20 + span.end.chapter } };
      expect(parseRef(`GEN ${written({ shape, span }, { sep: ':', dash: '-', part: '', zero: 0x30, pad: '' })}`, versesIn)).toEqual(want);
      expect(parseRef(`GEN.${written({ shape, span }, { sep: '.', dash: '-', part: '', zero: 0x30, pad: '' })}`, versesIn)).toEqual(want);
    }));
  });

  it('pins what the four readers it replaced answered differently', () => {
    // A part letter is the whole verse (study guides' and passage text's reader refused it).
    expect(parseVerseSpan('12:9b-20')).toEqual({ start: { chapter: 12, verse: 9 }, end: { chapter: 12, verse: 20 } });
    // From the start of chapter 1 into chapter 2 (parseRef read the whole of chapter 1; the content templates' reader all of chapter 2).
    expect(parseVerseSpan('1-2:3')).toEqual({ start: { chapter: 1, verse: 1 }, end: { chapter: 2, verse: 3 } });
    expect(parseRef('GEN 1-2:3')).toEqual({ book: 'GEN', start: { chapter: 1, verse: 1 }, end: { chapter: 2, verse: 3 } });
    // A published reference keeps what it says, even backwards: FIA's ISA 48:16-12 is a unit id.
    expect(parseRef('ISA 48:16-12')).toEqual({ book: 'ISA', start: { chapter: 48, verse: 16 }, end: { chapter: 48, verse: 12 } });
    expect(parseVerseSpan('48:16-12')).toBeNull();
    expect(parseVerseSpan('48:16-12', { asWritten: true })).toEqual({ start: { chapter: 48, verse: 16 }, end: { chapter: 48, verse: 12 } });
    // A Psalm's title is verse 0.
    expect(parseRef('PSA 51:0-2')).toEqual({ book: 'PSA', start: { chapter: 51, verse: 0 }, end: { chapter: 51, verse: 2 } });
    // Other scripts' digits, spaces round the dash, a dot between chapter and verse.
    expect(parseVerseSpan('١٥:١١ – ٣٢')).toEqual({ start: { chapter: 15, verse: 11 }, end: { chapter: 15, verse: 32 } });
    expect(parseVerseSpan('15.11')).toEqual({ start: { chapter: 15, verse: 11 }, end: { chapter: 15, verse: 11 } });
    expect(parseVerseSpan('intro')).toBeNull();
    expect(parseVerseSpan('')).toBeNull();
  });
});

describe('latinDigits', () => {
  it('reads each script the app types as 0-9 and leaves the rest', () => {
    fc.assert(fc.property(fc.nat(), fc.constantFrom(...ZEROS), (n, zero) => {
      expect(latinDigits(`v${inScript(n, zero)}:`)).toBe(`v${n}:`);
    }));
  });
});
