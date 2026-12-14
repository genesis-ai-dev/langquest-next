/** A script's English, found on the screen in the film's language (ui.ts). */

describe("a script's English in another language", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('finds a library item by the name the screen shows it with', async () => {
    vi.stubEnv('TUTORIAL_LANGUAGE', 'pt');
    vi.resetModules();
    const { inUi } = await import('./ui');
    const finds = (english: string | RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    expect(finds('Standard Bible Flow', 'Fluxo bíblico padrão')).toBe(true);
    // A numbering by the name before " · ", as its list shows it.
    expect(finds('Like most English Bibles', 'Como a maioria das Bíblias em inglês')).toBe(true);
    expect(finds(/^Like most English Bibles/, 'Como a maioria das Bíblias em inglês · 66 livros')).toBe(true);
    // A name the app's own words have too, either way.
    expect(finds('FIA passages', 'Passagens da FIA')).toBe(true);
    expect(finds('FIA passages', 'Passagens do FIA')).toBe(true);
  });

  // The app writes a language's name small inside a sentence in Spanish and French
  // (apps/mobile/src/i18n/ownWords.ts), and with its capital where it stands alone.
  it.each<[string, string | RegExp, string]>([
    ['es', /^Bibles and guides in English/, 'Biblias y guías en inglés'],
    ['es', 'Use English', 'Usar inglés'],
    ['es', /^Part 1, 0:\d\d in English/, 'Parte 1, 0:14 en inglés'],
    ['fr', /^Bibles and guides in English/, 'Bibles et guides en anglais'],
    ['fr', /^Part 1, 0:\d\d in English/, 'Partie 1, 0:14 en anglais'],
    ['es', 'Use English', 'Usar Inglés'],
    ['fr', 'Use English', 'Utiliser : Anglais']
  ])('in %s finds a language named in a sentence, small or with its capital (%s)', async (language, english, shown) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi } = await import('./ui');
    const r = inUi(english);
    expect(typeof r === 'string' ? r === shown : r.test(shown)).toBe(true);
  });
});
