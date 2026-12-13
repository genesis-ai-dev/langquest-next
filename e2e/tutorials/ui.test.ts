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

  // The app writes a language's name small inside a sentence in French and Spanish (ownWords.ts):
  // the films "Choose reference material" and "Back-translate a passage" failed there each night.
  it.each([
    ['es', 'Biblias y guías en inglés', 'Parte 1, 0:14 en inglés', 'Biblias y guías en Inglés'],
    ['fr', 'Bibles et guides en anglais', 'Partie 1, 0:14 en anglais', 'Bibles et guides en Anglais']
  ])('finds a language name written small in %s', async (language, chip, said, capital) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi } = await import('./ui');
    const finds = (english: RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    expect(finds(/^Bibles and guides in English/, chip)).toBe(true);
    expect(finds(/^Part 1, 0:\d\d in English/, said)).toBe(true);
    // As the catalog writes it too, where the app keeps the capital.
    expect(finds(/^Bibles and guides in English/, capital)).toBe(true);
  });
});
