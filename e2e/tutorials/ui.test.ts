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

  it("finds the app's name of a language that a sentence writes with a small letter", async () => {
    // Spanish and French write "en inglés", "Usar inglés" and "en anglais" (apps/mobile/src/i18n/ownWords.ts); French keeps
    // the capital after "Utiliser :". The tutorials Choose reference material and Back-translate a passage look for them.
    for (const [language, small, capital, useSmall] of [['es', 'inglés', 'Inglés', true], ['fr', 'anglais', 'Anglais', false]] as const) {
      vi.stubEnv('TUTORIAL_LANGUAGE', language);
      vi.resetModules();
      const { inUi, uiText } = await import('./ui');
      const finds = (english: string | RegExp, words: string) => {
        const r = inUi(english);
        return typeof r === 'string' ? r === words : r.test(words);
      };
      expect(finds(/^Bibles and guides in English/, uiText('referenceLanguage.chip', { language: small }))).toBe(true);
      expect(finds('Use English', uiText('reference.setLanguage.use', { language: useSmall ? small : capital }))).toBe(true);
      // The name with its capital is still found where a sentence keeps it.
      expect(finds(/^Bibles and guides in English/, uiText('referenceLanguage.chip', { language: capital }))).toBe(true);
      // Another name is not.
      expect(finds(/^Bibles and guides in English/, uiText('referenceLanguage.chip', { language: 'Kabwa' }))).toBe(false);
    }
  });
});
