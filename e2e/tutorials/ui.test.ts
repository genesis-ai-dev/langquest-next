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

  // The app writes a language's name small inside a sentence (apps/mobile/src/i18n/ownWords.ts): from
  // 2026-12-11 the French and Spanish films of Choose reference material and Back-translate a passage
  // did not find "en anglais" and "en inglés" (LAN-295).
  it.each([
    ['fr', 'Bibles et guides en anglais', 'Partie 1, 0:14 en anglais'],
    ['es', 'Biblias y guías en inglés', 'Parte 1, 0:14 en inglés']
  ])('finds a language named in a sentence in %s', async (language, chip, part) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi } = await import('./ui');
    const finds = (english: RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    expect(finds(/^Bibles and guides in English/, chip)).toBe(true);
    expect(finds(/^Part 1, 0:\d\d in English/, part)).toBe(true);
    // A name a team gave keeps its capital, and is still found.
    expect(finds(/^Bibles and guides in Kabwa/, chip.replace(/ \S+$/, ' Kabwa'))).toBe(true);
  });

  // The path numbers its rows (docs/decisions/2026-12-18-the-path-shows-its-order-by-number.md). From
  // 2026-12-18 How LangQuest works and The path of a passage found no "\\d+. Peer check" row in any language
  // but English, and the nightly films stopped there (LAN-295).
  it.each(['es', 'fr', 'ar', 'zh-Hans'])('finds a numbered row of the path by any number in %s', async (language) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi, uiText } = await import('./ui');
    const finds = (english: RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    // The check kinds' own names in the film's language, as the row shows them.
    const peer = uiText('admin.kinds.peer.step');
    const last = uiText('admin.kinds.final.step');
    const looksGood = uiText('passage.path.status.looksGood');
    // As path.tsx labels a check's row: its number, its name, then what is happening with it.
    expect(finds(/^\d+\. Peer check/, `2. ${peer}, ${looksGood}`)).toBe(true);
    expect(finds(/^\d+\. Peer check/, `3. ${peer}`)).toBe(true);
    expect(finds(/^\d+\. Peer check/, `5. ${last}`)).toBe(false);
    expect(finds(/^\d+\. Final approval/, `5. ${last}`)).toBe(true);
  });
});
