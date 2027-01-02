import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { SourcedQuestion, TemplateDoc, VersificationDoc } from '@langquest-next/core';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lessonSlides, piecesOf } from '../src/breakup/model';
import { addCatalog, showLanguage } from '../src/i18n';
import { answeredQuestions } from '../src/passage/recordTextModel';
import { ratingLabel, RATINGS } from '../src/reviewing/capture';
import { chapterTileLabel } from '../src/templates/bookStructureModel';
import { bibleBook, chipLabel } from '../src/templates/contentTemplatesModel';
import { appFiles } from './uiText';

// The app's own numbers in the digits of the language showing (LAN-701): a consultant who answered a question in
// Bangla tapped 1 to 5 over the words "১ · একেবারেই না". A Bible reference ("15:11–32") keeps 0 to 9.

const root = join(import.meta.dirname, '..');
const LATIN = /[0-9]/;

describe('numbers in the digits of the language showing (LAN-701)', () => {
  beforeEach(() => {
    addCatalog('bn', JSON.parse(readFileSync(join(root, 'src/i18n/bn.json'), 'utf8')) as Parameters<typeof addCatalog>[1]);
    showLanguage('bn');
  });
  afterEach(() => showLanguage('en'));

  it('shows a rating as Bangla writes it, and keeps its stored value', () => {
    expect(RATINGS).toEqual(['1', '2', '3', '4', '5']);
    expect(RATINGS.map(ratingLabel)).toEqual(['১', '২', '৩', '৪', '৫']);
    // A value that is no rating is shown as it is.
    expect(ratingLabel('good')).toBe('good');
  });

  it('shows the translator the rating they got, out of ৫', () => {
    const q: SourcedQuestion = { q: { id: 'q', text: 'How natural?', type: 'rating' }, source: 'request', required: false };
    expect(answeredQuestions([q], { q: '4' }).map((a) => a.answer)).toEqual(['৪ / ৫']);
  });

  it('numbers the chapters of a template', () => {
    const ruth = {
      format: 'template@2', name: 'By chapter', description: '', structure: 'bible', levels: [{ name: 'Book' }, { name: 'Chapter' }], deps: [],
      bible: { versification: 'eng', books: [{ book: 'RUT', name: 'Ruth', divide: 'chapters', part: 'Chapter' }] }
    } as unknown as TemplateDoc;
    const eng = { maxVerses: { RUT: [22, 23, 18, 22] } } as unknown as VersificationDoc;
    expect(piecesOf(ruth, 'RUT', eng).map((p) => p.label.replace(/^.* /, ''))).toEqual(['১', '২', '৩', '৪']);
    const tree = lessonSlides()[1]!.tree![0]!.items;
    expect(tree).toHaveLength(4);
    for (const line of tree) expect(line).not.toMatch(LATIN);
    expect(tree[0]).toMatch(/১.*২২/);
    const luke = bibleBook('luk')!;
    expect(chipLabel(luke, { from: { c: 15, v: 1 }, to: { c: 15, v: 32 } })).toBe('অধ্যায় ১৫');
    expect(chipLabel(luke, { from: { c: 15, v: 11 }, to: { c: 15, v: 32 } })).toBe('15:11–32');
    expect(chapterTileLabel(15, 1, 'Story', 'stories')).not.toMatch(LATIN);
    expect(chapterTileLabel(15, 2, 'Story', 'stories')).not.toMatch(LATIN);
  });
});

/** Numbers written in the code as a label: a list of them drawn as they are, or one in a <Text>. */
function written(): string[] {
  const found: string[] = [];
  for (const path of appFiles(root).filter((p) => p.endsWith('.tsx'))) {
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const note = (n: ts.Node) => found.push(`${relative(root, path)}:${file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1} ${n.getText(file)}`);
    const visit = (node: ts.Node): void => {
      if (ts.isArrayLiteralExpression(node) && node.elements.length > 1 && node.elements.every((e) => ts.isStringLiteral(e) && /^\d+$/.test(e.text))) note(node);
      if (ts.isJsxAttribute(node) && node.name.getText(file) === 'label' && node.initializer && /^\{String\(.*(length|count)\)\}$/.test(node.initializer.getText(file))) note(node);
      if (ts.isStringLiteral(node) && /^\d+\+$/.test(node.text)) note(node);
      if (ts.isJsxText(node) && /^\s*\d+\s*$/.test(node.text)) note(node);
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return found;
}

it('writes no number on a screen by hand', () => {
  expect(written()).toEqual([]);
});
