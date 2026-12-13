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

  // The app writes its own name of a language small inside a sentence in French and Spanish
  // (apps/mobile/src/i18n/ownWords.ts): Choose reference material and Back-translate a passage
  // stopped filming in both on 2026-12-11, when it began to.
  it.each([
    ['es', 'Biblias y guías en inglés', 'Usar inglés', 'Parte 2, 0:09 en inglés'],
    ['fr', 'Bibles et guides en anglais', 'Utiliser : Anglais', 'Partie 2, 0:09 en anglais']
  ])('finds a language named small inside a sentence in %s', async (language, chip, use, said) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi } = await import('./ui');
    const finds = (english: string | RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    expect(finds(/^Bibles and guides in English/, chip)).toBe(true);
    expect(finds('Use English', use)).toBe(true);
    expect(finds(/^Part 2, 0:\d\d in English/, said)).toBe(true);
  });
});
