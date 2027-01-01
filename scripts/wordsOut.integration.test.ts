import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain JavaScript, no types
import { plain as plainWord } from './known-words.mjs';

/**
 * What a person writes, as Claude may read it (`masked.words_out`, migration *_words_people_write.sql;
 * docs/decisions/2026-12-31-claude-gets-no-personal-data.md): no invented name, email or phone number put
 * anywhere in a text comes out, in any script, and ordinary sentences stay readable.
 *
 * Runs on the local stack, in one transaction that rolls back; without a stack it is skipped, and
 * `npm run test:integration` (REQUIRE_STACK=1) fails. On a stack that has not run the migrations yet it runs the
 * two it needs inside the transaction.
 *
 * Every name, address and number here is made up.
 */
const URL = process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@127.0.0.1:54422/postgres';
const REQUIRED = process.env['REQUIRE_STACK'] === '1';
const MIGRATIONS = join(fileURLToPath(new globalThis.URL('.', import.meta.url)), '..', 'supabase', 'migrations');
const plain = plainWord as (w: string) => string;
/** The words the database lets through, and the parts of the names of the Bible's books: read from the database, since the app's texts change after the migration. */
const known = { words: new Set<string>(), books: new Set<string>() };

const sql = postgres(URL, { max: 1, connect_timeout: 3, idle_timeout: 0, onnotice: () => undefined, prepare: false });
const answers = await sql`select 1 as one`.then(() => true, () => false);

const migration = (name: string) => {
  const file = readdirSync(MIGRATIONS).find((f) => f.endsWith(name));
  if (!file) throw new Error(`no migration ${name}`);
  return readFileSync(join(MIGRATIONS, file), 'utf8');
};
/** What each text becomes, with the names the caller knows of its writer. */
const out = async (texts: string[], names: string[] = []): Promise<string[]> =>
  (await sql`select masked.words_out(x.t, ${names}) as o from unnest(${texts}::text[]) with ordinality x(t, n) order by x.n`).map((r) => r['o'] as string);

const RUNS = { numRuns: Number(process.env['RUNS'] ?? 40) };
/** The letters of a text and nothing else, in the form the database compares. */
const tokens = (t: string) => plain(t).split(/[^\p{L}\p{M}]+/u).filter(Boolean);

// ---- ordinary sentences, which stay as they are --------------------------------------------------

const READABLE: Record<string, string[]> = {
  en: [
    'When I tap Record, the app crashes and I lose my recording.',
    'The audio for Ruth 1 won\'t play after the last update.',
    'I can\'t find the passage my team recorded yesterday.',
    'Please make the text bigger, it is hard to read outside.',
    'The download stops at 45% and starts again from zero.',
    'Your app is great but the battery is empty after two hours.',
    'It says "no connection" even when the internet works.',
    'How do I delete a recording that I made by mistake?'
  ],
  fr: [
    'Je ne peux pas enregistrer le chapitre 3, le bouton ne marche pas.',
    'L\'application se ferme quand j\'appuie sur Enregistrer.',
    'Le son est trop bas et on entend beaucoup de bruit.',
    'Comment envoyer le passage à mon équipe sans internet ?',
    'La traduction a disparu après la mise à jour.'
  ],
  es: [
    'No puedo grabar el capítulo 2, la aplicación se cierra.',
    'El audio no se escucha cuando toco el botón.',
    'La descarga es muy lenta y siempre se detiene.',
    'Quiero cambiar el idioma de la aplicación pero no encuentro dónde.',
    'Los pasajes de mi equipo no aparecen en la pantalla.'
  ],
  pt: [
    'Não consigo gravar o capítulo 4, o aplicativo fecha sozinho.',
    'O áudio não toca quando aperto o botão.',
    'A tradução desapareceu depois da atualização.',
    'Como posso enviar as gravações para minha equipe?',
    'O texto é muito pequeno e difícil de ler.'
  ],
  sw: [
    'Siwezi kurekodi sura ya 3, programu inafunga.',
    'Sauti haisikiki ninapobonyeza kitufe.',
    'Kupakua ni polepole sana na kunasimama kila mara.',
    'Naomba msaada, rekodi zangu zimepotea.',
    'Nataka kubadilisha lugha ya programu lakini sioni wapi.'
  ]
};

// ---- invented people -----------------------------------------------------------------------------

const pick = <T>(list: readonly T[]) => fc.constantFrom(...(list as [T, ...T[]]));
const made = (chars: string, min: number, max: number, marks = '') =>
  fc.array(fc.tuple(pick([...chars]), marks ? fc.option(pick([...marks]), { nil: '' }) : fc.constant('')), { minLength: min, maxLength: max }).map((l) => l.map(([a, b]) => a + b).join(''));
const latin = fc.array(fc.tuple(pick([...'bcdfghjklmnprstvwyz', 'ch', 'sh', 'ny', 'mb', 'nd', 'ng']), pick([...'aeiou', 'ee', 'ia', 'ou', 'é', 'ã'])), { minLength: 2, maxLength: 4 })
  .map((l) => l.map(([a, b]) => a + b).join(''));
const REAL: Record<string, string[]> = {
  latin: ['Grace', 'Joy', 'Faith', 'Neema', 'Amani', 'Baraka', 'Asha', 'Juma', 'Esperanza', 'Luz', 'Santos', 'Pierre', 'Amina', 'Kwame', 'Chidi', 'Wanjiru', 'Otieno', 'João', 'José', 'María', 'Nguyễn', 'O\'Brien', 'Jean-Baptiste', 'Smith',
    'Okonkwo', 'Mwangi', 'Fernández', 'Ouédraogo', 'Sánchez', 'Garcia', 'Thompson', 'Abdullahi', 'Oluwaseun', 'Rutendo', 'Siti', 'Dewi', 'Ligaya'],
  arabic: ['محمد', 'أحمد', 'فاطمة', 'يوسف', 'مريم', 'عائشة', 'خالد', 'نور', 'إيمان', 'أمل', 'حسن', 'عبدالله', 'زينب', 'إبراهيم'],
  devanagari: ['आशा', 'राम', 'सीता', 'कृष्ण', 'प्रकाश', 'सुनील', 'अनीता', 'राजेश', 'प्रिया', 'संजय', 'गीता', 'ज्योति', 'बिनोद', 'हरि'],
  bengali: ['আশা', 'রহিম', 'করিম', 'ফাতেমা', 'সুমন', 'জয়', 'আনন্দ', 'মিতা', 'সুজন', 'রিনা', 'আবদুল', 'নাসরিন'],
  burmese: ['အောင်', 'မောင်မောင်', 'သီတာ', 'လှလှ', 'ကျော်ဇော', 'နီလာ', 'ဇော်မင်း', 'ခင်ခင်'],
  ethiopic: ['ሰላም', 'ተስፋዬ', 'አበበ', 'ብርሃን', 'ማርያም', 'ዳዊት', 'ሳራ']
};
const madeName = fc.oneof(
  latin.map((w) => w[0]!.toUpperCase() + w.slice(1)), latin, latin.map((w) => w.toUpperCase()),
  made('ابتثجحخدذرزسشصضطظعغفقكلمنهوي', 3, 7), made('कखगघचछजझटठडढतथदधनपफबभमयरलवशसह', 2, 5, 'ािीुूेैोौंँ'),
  made('কখগঘচছজঝটঠডঢতথদধনপফবভমযরলশসহ', 2, 5, 'ািীুূেৈোৌং'), made('ကခဂဃငစဆဇညတထဒဓနပဖဗဘမယရလဝသဟအ', 2, 5, 'ါာိီုူေံ့း်'), made('ሀለሐመሠረሰሸቀበተቸነኘአከኸወዘዠየደጀገጠጨጰጸፀፈፐ', 3, 5)
);
/** A name that is also an ordinary word of the app's texts cannot be told apart unless we know whose it is: the test says so by leaving it out. */
const isWord = (w: string) => tokens(w).some((p) => known.words.has(p) || known.books.has(p));
const personName = fc.oneof(madeName.filter((w) => !isWord(w)), pick(Object.values(REAL).flat()));

const CARRIERS = [
  'The app stopped when {} tried to record the passage.', '{} cannot open the app on this phone.', 'Please ask {} about the recording.', 'My name is {} and the app is slow.',
  'I work with {}. We cannot hear the audio.', 'hello, i am {} from the team', 'The sync is slow.\nThank you,\n{}', 'the recording of {} is lost', 'Dear team, {} said the text is wrong.',
  'Je m\'appelle {} et le son ne marche pas.', 'Mon ami {} ne peut pas enregistrer.', 'Me llamo {} y no puedo grabar.', 'El audio de {} no se escucha.', 'O texto de {} desapareceu.', 'Meu nome é {} e o aplicativo fecha.',
  'Jina langu ni {} na programu inafunga.', 'Rekodi ya {} imepotea.', 'मेरा नाम {} है और ऐप नहीं खुलता।', '{} रिकॉर्ड नहीं कर सकता', 'اسمي {} والتطبيق لا يعمل', 'لا أستطيع سماع {} في التطبيق', 'আমার নাম {} অ্যাপ খোলে না', '{} এর রেকর্ড নেই',
  'ကျွန်မနာမည် {} ပါ', '{} မဖွင့်နိုင်ပါ', '{}', '({}) no sound', 'no sound - {}', '"{}" is written wrong', '{}: the button is broken', 'the {}\'s phone is broken'
];
const carrier = pick(CARRIERS);

const separators = ['', ' ', '-', '.', ' - ', '/', ') ', ' (', '  ', '\u00a0', '–', ' . '];
const scripts = ['0123456789', '٠١٢٣٤٥٦٧٨٩', '۰۱۲۳۴۵۶۷۸۹', '०१२३४५६७८९', '০১২৩৪৫৬৭৮৯', '၀၁၂၃၄၅၆၇၈၉', '０１２３４５６７８９', '๐๑๒๓๔๕๖๗๘๙'];
const phone = fc.record({
  digits: fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 7, maxLength: 15 }), script: pick(scripts), plus: pick(['', '+', '00', '(+']), cuts: fc.array(pick(separators), { minLength: 15, maxLength: 15 })
}).map(({ digits, script, plus, cuts }) => plus + digits.map((d, i) => [...script][d]! + (i < digits.length - 1 && i % 2 === 0 ? cuts[i] : '')).join(''))
  // Eight digits written exactly as a day of these years are a day.
  .filter((p) => !/20[23]\d/.test(p.normalize('NFKC')));

const localPart = fc.array(pick([...'abcdefghijklmnopqrstuvwxyz0123456789._-+']), { minLength: 1, maxLength: 14 }).map((l) => l.join(''));
const email = fc.tuple(localPart, fc.array(pick([...'abcdefghijklmnopqrstuvwxyz0123456789-']), { minLength: 1, maxLength: 10 }).map((l) => l.join('')), pick(['com', 'org', 'co.ke', 'net', 'إختبار', 'भारत', 'COM', 'info']), pick(['', ' ', '\u200b']))
  .map(([l, d, tld, odd]) => `${l}@${odd.trim()}${d}.${tld}`);

describe.skipIf(!answers && !REQUIRED)('what a person writes, as Claude may read it', () => {
  beforeAll(async () => {
    if (!answers) throw new Error(`REQUIRE_STACK=1, and the local database at ${URL} did not answer: start it with npm run db:start`);
    await sql.unsafe('begin');
    const [have] = await sql`select to_regprocedure('masked.words_out(text, text[])') is not null as filter`;
    if (!have!['filter']) {
      await sql.unsafe(migration('_known_words.sql'));
      await sql.unsafe(migration('_words_people_write.sql'));
    }
    for (const { word } of await sql`select word from masked.known_words`) known.words.add(word as string);
    // The words of apps and phones that it keeps in any case ("beta", "wifi"): a made-up name can be one.
    for (const { word } of await sql`select word from masked.word_lists where kind = 'term'`) known.words.add(word as string);
    for (const { word } of await sql`select word from masked.word_lists where kind = 'book'`) for (const part of (word as string).split(' ')) known.books.add(part);
  });
  afterAll(async () => {
    if (answers) await sql.unsafe('rollback').catch(() => undefined);
    await sql.end();
  });

  it.each(Object.entries(READABLE))('keeps ordinary sentences as they are: %s', async (_, sentences) => {
    expect(await out(sentences)).toEqual(sentences);
  });

  it('lets no invented name out, in any script, wherever it stands', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(carrier, personName), { minLength: 25, maxLength: 25 }), async (cases) => {
      const done = await out(cases.map(([c, name]) => c.replaceAll('{}', name)));
      for (const [i, [c, name]] of cases.entries()) {
        const left = tokens(done[i]!);
        const around = new Set(tokens(c));
        for (const part of tokens(name)) if (!around.has(part)) expect(left, `${c} with ${name}: ${done[i]}`).not.toContain(part);
      }
    }), RUNS);
  });

  it('lets no email address out', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(carrier, email), { minLength: 25, maxLength: 25 }), async (cases) => {
      const done = await out(cases.map(([c, address]) => c.replaceAll('{}', address)));
      for (const [i, [c, address]] of cases.entries()) {
        const text = `${c} with ${address}: ${done[i]}`;
        expect(done[i], text).not.toContain('@');
        expect(done[i], text).not.toMatch(/\d/);
        const around = new Set(tokens(c));
        for (const part of tokens(address)) if (part.length > 1 && !around.has(part)) expect(tokens(done[i]!), text).not.toContain(part);
      }
    }), RUNS);
  });

  it('lets no phone number out, in any way of writing it', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(carrier, phone), { minLength: 25, maxLength: 25 }), async (cases) => {
      const done = await out(cases.map(([c, number]) => c.replaceAll('{}', number)));
      for (const [i, [c, number]] of cases.entries()) expect(done[i]!.normalize('NFKC'), `${c} with ${number}: ${done[i]}`).not.toMatch(/\p{Nd}/u);
    }), RUNS);
  });

  it('takes out the names the caller knows, even when they are ordinary words', async () => {
    const words = [...known.words].filter((w) => /^[a-z]{3,}$/.test(w)).filter((w) => !['the', 'and', 'von', 'van', 'del', 'bin', 'app', 'test', 'user', 'admin', 'web', 'sim', 'usb', 'pin', 'bible', 'store'].includes(w));
    await fc.assert(fc.asyncProperty(pick(words), fc.boolean(), async (word, big) => {
      const name = big ? word[0]!.toUpperCase() + word.slice(1) : word;
      const texts = CARRIERS.map((c) => c.replaceAll('{}', name));
      const terms = (await sql`select 1 from masked.word_lists where kind = 'term' and word = ${word}`).length > 0;
      for (const text of await out(texts, [`${name} Surname`])) if (!terms) expect(tokens(text), text).not.toContain(word);
    }), RUNS);
  });

  it('answers for every text, and hides nothing in one that holds only [hidden]', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.string({ unit: 'binary', maxLength: 120 }), { minLength: 25, maxLength: 25 }), async (texts) => {
      // Postgres holds no text with a zero or half a surrogate pair.
      const done = await out(texts.map((t) => t.toWellFormed().replaceAll('\0', '')));
      for (const t of done) expect(typeof t).toBe('string');
    }), RUNS);
    expect(await out(['', ' ', '[hidden]', '[hidden] [hidden]'])).toEqual(['', ' ', '[hidden]', '[hidden]']);
  });

  it.each([
    ['John told me that John 3:16 is missing', '[hidden] told me that John 3:16 is missing'],
    ['John 2 days ago lost it', '[hidden] 2 days ago lost it'],
    ['Will told me the page will load', '[hidden] told me the page will load'],
    ['Pastor Page cannot sign in', '[hidden] cannot sign in'],
    ['call 0712 345 678 or 555-1234', 'call [hidden] or [hidden]'],
    ['on 2026-12-31 05:15, version 1.4.2, build 12345, 3 phones, 45%, 10:30', 'on 2026-12-31 05:15, version 1.4.2, build 12345, 3 phones, 45%, 10:30'],
    ['from 10.1.2.3 with E-7K2Q01, see LAN-659', 'from [hidden] with E-7K2Q01, see LAN-659'],
    ['see https://example.org/grace or www.example.org or example.org/x', 'see [hidden] or [hidden] or [hidden]'],
    ['zero seven one two three four five six', '[hidden]'],
    ['Psalm 119:105-112, 120:1-3 is long', 'Psalm 119:105-112, 120:1-3 is long'],
    ['the date is 12/05/1984', 'the date is [hidden]'],
    ['Dear team, our phone number is 0712-345-678.\nMany thanks\ngrace', 'Dear team, our phone number is [hidden].\nMany thanks\n[hidden]'],
    ['the brother of mama Neema and Dr. Rich called', 'the brother of [hidden] and [hidden] called']
  ])('%s', async (text, wanted) => {
    expect(await out([text])).toEqual([wanted]);
  });
});
