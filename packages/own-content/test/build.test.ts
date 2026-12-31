import { validateDoc } from '@langquest-next/core';
import {
  bookNames, buildContent, collectionDoc, contentDocs, countContent, countGroups, emptyRules, guessRules, helpsDoc, joinedBook, readGiven, rulesError, wordsDoc,
  type ContentRules, type DocOptions, type GivenFile, type SourceFile
} from '../src/index';
import { excel, given, p, picture, table, word } from './files';

const names = bookNames();
const options: DocOptions = { language: 'eng', source: 'Hope Bible Network', pattern: 'hope', versification: 'a'.repeat(64), media: (path) => ({ url: `https://files/${encodeURIComponent(path)}`, format: 'x' }) };
const fileOf = (r: { url?: string; hash?: string } | undefined) => (r?.url ? decodeURIComponent(r.url.slice('https://files/'.length)) : undefined);
const readAll = async (list: GivenFile[]): Promise<SourceFile[]> => (await Promise.all(list.map((g) => readGiven(g)))).flatMap((r) => r.files);
function run(files: SourceFile[], rules: ContentRules = guessRules(files, names, 'eng')) {
  const built = buildContent(files, rules, names);
  const docs = contentDocs(built, options);
  return { rules, built, docs, count: countContent(files, rules, built, docs, fileOf) };
}

const guide = (path: string, title: string, more: string[] = []) => word(path, [
  p(title, 'Title'), p('For translation teams.'), p('1. Listen', 'H1'), p('Ask the priest* about **the** road.'), picture('r1', 'The road'), p('Question: Who was the neighbor?', 'Q'),
  p('2. Background', 'H1'), p('The road goes down.'), table([['Priest', 'Walked past']]), ...more
], { pictures: { 'image1.png': new Uint8Array([1, 2, 3]) }, header: 'Hope 2026' });
const upload = () => readAll([
  guide('Luke/Luke 10b.docx', 'The good neighbor (Luke 10:25-37)'), guide('Luke/Luke 15.docx', 'Lost and found', [p('Look at oil.jpg now.')]), word('Luke/Intro.docx', [p('How to use this', 'Title'), p('Read it.')]),
  excel('Notes.xlsx', { Luke: [['Reference', 'Phrase', 'Note', 'Editor'], ['Luke 10:25', 'a lawyer', 'He knew the law.', 'Ana'], ['nowhere', '', 'Lost note.', '']], Questions: [['Verse', 'Question', 'Answer'], ['Luke 10:36', 'Who?', 'The Samaritan']] }),
  given('words.csv', 'Term,Meaning,Definition,Image,Other forms\npriest,A man who serves,"He gave offerings.",priest.jpg,priests\n'),
  given('priest.jpg', 'p'), given('Luke/oil.jpg', 'o'), given('Luke10b_step2.mp3', 'a'), given('film.mp4', 'v'), given('old.doc', 'x'), given('road.png', new Uint8Array([1, 2, 3]))
]);

describe('an upload with no rules yet', () => {
  it('becomes guides, notes, questions and key words the app takes', async () => {
    const { docs } = run(await upload());
    const g = docs.guides[0]!;
    expect(g).toMatchObject({ ref: 'LUK 10:25-37', title: 'The good neighbor (Luke 10:25-37)' });
    expect(g.doc.steps.map((s) => [s.id, s.title])).toEqual([['listen', 'Listen'], ['background', 'Background']]);
    expect(g.doc.steps[0]!.text).toBe('For translation teams.\n\nAsk the [priest](#priest) about **the** road.\n\n[The road](#m1)\n\n> [!question] Who was the neighbor?');
    // The recording's name says step 2, and what stands before step 1 does not move the numbers.
    expect(fileOf(g.doc.steps[1]!.audio)).toBe('Luke10b_step2.mp3');
    expect(docs.guides[1]!.ref).toBe('LUK 15:1-32');
    expect(docs.guides[1]!.doc.steps[1]!.text).toContain('[oil.jpg](#m2)');
    expect(docs.notes[0]!.rows).toEqual([{ id: '10.25.1', ref: '10:25', quote: 'a lawyer', text: 'He knew the law.' }]);
    expect(docs.questions[0]!.rows[0]).toMatchObject({ text: 'Who?', answer: 'The Samaritan' });
    expect(docs.words[0]).toMatchObject({ id: 'priest', gloss: 'A man who serves', body: 'He gave offerings.', match: ['priests'], media: [{ kind: 'picture', title: 'priest' }] });
    const hash = 'b'.repeat(64);
    for (const d of [
      ...docs.guides.map((x) => x.doc), ...docs.notes, collectionDoc({ ...options, title: 'Guides' }, docs.guides.map((x) => ({ ref: x.ref, title: x.title, doc: hash }))),
      helpsDoc({ ...options, title: 'Notes', kind: 'notes' }, [{ book: 'LUK', doc: hash, rows: 1 }]), wordsDoc({ ...options, title: 'Key words' }, docs.words)
    ]) expect(validateDoc(d)).toBeNull();
  });

  it('is counted part by part: in the app, changed to fit, not included, and why', async () => {
    const { count } = run(await upload());
    const say = (status: 'in' | 'changed' | 'out' | 'left_out') => countGroups(count, status).map((g) => `${g.kind} ${g.reason}${g.detail ? ` ${g.detail}` : ''}: ${g.parts.map((x) => x.label).join(', ')}`).sort();
    expect(say('out')).toEqual(['file old_office: old.doc', 'note no_passage: Lost note.', 'text no_passage: How to use this, Read it.', 'video no_place: film.mp4']);
    expect(say('changed')).toEqual(['note columns Editor: He knew the law.', 'text table_to_list: Priest: Walked past, Priest: Walked past']);
    expect(say('left_out')).toEqual(['text page_edge: Hope 2026, Hope 2026']);
    expect(count.by.in + count.by.changed + count.by.out + count.by.left_out).toBe(count.total);
    // The same picture in a document and beside it is in the app.
    expect(count.parts.find((x) => x.id === 'road.png')?.status).toBe('in');
  });

  it('is made the same again by the same rules, and next month\'s files too', async () => {
    const files = await upload();
    const { rules, docs } = run(files);
    expect(rulesError(JSON.parse(JSON.stringify(rules)))).toBeNull();
    expect(run(files, JSON.parse(JSON.stringify(rules)) as ContentRules).docs).toEqual(docs);
    const next = run(await readAll([
      guide('January/Luke 18.docx', 'The judge (Luke 18:1-8)'), excel('January notes.xlsx', { Luke: [['Reference', 'Phrase', 'Note', 'Editor'], ['Luke 18:2', 'judge', 'He decided cases.', '']] })
    ]), rules);
    expect(next.docs.guides[0]!.doc.steps.map((s) => s.title)).toEqual(['Listen', 'Background']);
    expect(next.docs.notes[0]!.rows).toHaveLength(1);
  });
});

describe('the count', () => {
  it('believes only what the app shows, not what the rules say they did', async () => {
    const files = await upload();
    const { rules, built, docs } = run(files);
    docs.guides[0]!.doc.steps[1]!.text = 'Something else.';
    delete docs.guides[0]!.doc.steps[1]!.audio;
    const out = countContent(files, rules, built, docs, fileOf).parts.filter((x) => x.reason === 'not_shown').map((x) => x.label);
    expect(out).toEqual(['The road goes down.', 'Priest: Walked past', 'Luke10b_step2.mp3']);
  });
});

describe('what an admin says', () => {
  it('puts a document at its passage, a film in a step, and leaves out the rest', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    rules.places['Luke/Intro.docx'] = { ref: 'LUK 1:1-4' };
    rules.places['film.mp4'] = { guide: 'LUK 10:25-37', step: 2 };
    const lost = files.find((f) => f.path === 'Notes.xlsx › Luke')!.parts[1]!.id;
    rules.places[lost] = { ref: 'LUK 10:30' };
    rules.leaveOut = ['old.doc', 'priest.jpg'];
    const { docs, count } = run(files, rules);
    expect(docs.guides[0]!.ref).toBe('LUK 1:1-4');
    expect(docs.guides[1]!.doc.steps[1]!.text).toContain('[film](#m2)');
    expect(docs.notes[0]!.rows.map((r) => r.ref)).toEqual(['10:25', '10:30']);
    expect(count.by.out).toBe(0);
    expect(countGroups(count, 'left_out').flatMap((g) => g.parts.map((x) => x.label)).sort()).toEqual(['Hope 2026', 'Hope 2026', 'old.doc', 'priest.jpg']);
  });

  it('shows a paragraph another way, by its look or alone', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const part = files[0]!.parts.find((x) => x.kind === 'text' && x.text === 'The road goes down.')!;
    rules.places[part.id] = { as: 'culture' };
    rules.documents[0]!.paragraphs = [{ style: 'Question Box', as: 'leave_out' }];
    const { docs, count } = run(files, rules);
    expect(docs.guides[0]!.doc.steps[1]!.text).toContain('> [!culture] The road goes down.');
    expect(count.parts.filter((x) => x.status === 'left_out' && x.label.startsWith('Question')).length).toBe(2);
  });
});

describe('articles of a website', () => {
  it('are a guide each, by the headings in their HTML', async () => {
    const files = await readAll([given('articles.json', JSON.stringify([
      { id: 1, title: { rendered: 'Luke 10:25-37 The neighbor' }, content: { rendered: '<h2>Listen</h2><p>Go to <a href="https://x.org">the site</a>.</p><h2>Act</h2><ul><li>One</li></ul><img src="https://x.org/a.jpg" alt="Road">' } },
      { id: 2, title: { rendered: 'About us' }, content: { rendered: '<h2>We</h2><p>Hello</p>' } }
    ]))]);
    const { rules, docs, count } = run(files);
    expect(rules.tables[0]).toMatchObject({ makes: 'guides', columns: { title: 'title.rendered', text: 'content.rendered' } });
    expect(docs.guides).toHaveLength(1);
    expect(docs.guides[0]!.doc.steps.map((s) => s.text)).toEqual(['Go to the site.', '- One\n\n[Road](#m1)']);
    expect(countGroups(count, 'changed').map((g) => g.reason)).toEqual(['link_address']);
    expect(countGroups(count, 'out').map((g) => g.reason)).toEqual(['no_passage']);
    expect(count.kinds.picture.in).toBe(1);
  });
});

describe('a new upload over a published one', () => {
  it('takes the place of the same passage, note and word, and keeps the rest', () => {
    const e = (ref: string, doc: string) => ({ ref, title: ref, doc: doc.repeat(64) });
    const was = collectionDoc({ ...options, title: 'G' }, [e('LUK 1:1', 'a'), e('LUK 2:1', 'b')]);
    expect(collectionDoc({ ...options, title: 'G' }, [e('LUK 2:1', 'c')], was).entries.map((x) => x.doc[0])).toEqual(['a', 'c']);
    // Passages in another numbering are other passages: they are not mixed.
    expect(collectionDoc({ ...options, versification: 'f'.repeat(64), title: 'G' }, [e('LUK 2:1', 'c')], was).entries).toHaveLength(1);
    const book = (rows: { id: string; ref: string; text: string }[]) => ({ format: 'helpBook@1' as const, book: 'LUK', rows, deps: [] });
    expect(joinedBook(book([{ id: 'x', ref: '1:1', text: 'new' }]), book([{ id: 'x', ref: '1:1', text: 'old' }, { id: 'y', ref: '1:2', text: 'kept' }])).rows.map((r) => r.text)).toEqual(['kept', 'new']);
    const w = (id: string, gloss: string) => ({ id, term: id, gloss });
    expect(wordsDoc({ ...options, title: 'W' }, [w('a', '2')], wordsDoc({ ...options, title: 'W' }, [w('a', '1'), w('b', '1')])).terms!.map((x) => x.id + x.gloss)).toEqual(['b1', 'a2']);
  });
});

describe('saved rules', () => {
  const ok = emptyRules('eng');
  it.each([
    [null, /format/], [{ ...ok, more: 1 }, /more/], [{ ...ok, language: 'English' }, /language/], [{ ...ok, documents: [{ files: '*', makes: 'x', steps: { at: 'none' }, paragraphs: [] }] }, /guides or none/],
    [{ ...ok, documents: [{ files: '*', makes: 'guides', steps: { at: 'heading', level: 9 }, paragraphs: [] }] }, /level/], [{ ...ok, documents: [{ files: '*', makes: 'guides', steps: { at: 'none' }, paragraphs: [{ as: 'note' }] }] }, /style or the words/],
    [{ ...ok, tables: [{ files: '*', makes: 'notes', columns: { gloss: 'x' } }] }, /gloss/], [{ ...ok, wordMark: '****' }, /wordMark/], [{ ...ok, places: { a: { as: 'purple' } } }, /places/], [{ ...ok, leaveOut: [1] }, /leaveOut/]
  ])('%#: say what is wrong', (v, why) => { expect(rulesError(v)).toMatch(why as RegExp); });
  it('are right when empty', () => { expect(rulesError(ok)).toBeNull(); });
});

it('a picture that the browser cannot draw is not included, and the rest is', async () => {
  const r = await readGiven(guide('Luke/Luke 10b.docx', 'The good neighbor (Luke 10:25-37)'), { opens: async () => false });
  expect(r.media.size).toBe(0);
  const { count, docs } = run(r.files);
  expect(count.parts.filter((x) => x.status === 'out')).toMatchObject([{ kind: 'file', reason: 'broken' }]);
  expect(docs.guides).toHaveLength(1);
  expect(JSON.stringify(docs.guides[0]!.doc)).not.toContain('image1.png');
});
