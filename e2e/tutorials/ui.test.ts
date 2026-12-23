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
    expect(finds('FIA passages', 'Passagens do FIA')).toBe(true);
  });

  // The app and the library say "FIA passages" alike today. The hosted library changes only when it is published, so a
  // film takes either.
  it('finds a name the app and the library word differently, either way', async () => {
    vi.stubEnv('TUTORIAL_LANGUAGE', 'pt');
    vi.resetModules();
    vi.doMock('node:fs', async (original) => {
      const fs = await original<typeof import('node:fs')>();
      const readFileSync = (file: string, encoding: 'utf8') => {
        const text = fs.readFileSync(file, encoding);
        return file.endsWith('por.json') ? text.replaceAll('Passagens do FIA', 'Trechos da FIA') : text;
      };
      return { ...fs, readFileSync };
    });
    try {
      const { inUi } = await import('./ui');
      const r = inUi('FIA passages');
      expect(r).toBeInstanceOf(RegExp);
      expect(['Passagens do FIA', 'Trechos da FIA', 'Passagens'].map((shown) => (r as RegExp).test(shown))).toEqual([true, true, false]);
    } finally {
      vi.doUnmock('node:fs');
    }
  });

  // The app writes a language's name small inside a sentence (apps/mobile/src/i18n/ownWords.ts): from
  // 2026-12-11 the French and Spanish films of Choose reference material and Back-translate a passage
  // did not find "en anglais" and "en inglés" (LAN-295).
  it.each([
    ['fr', 'Partie 1, 0:14 en anglais'],
    ['es', 'Parte 1, 0:14 en inglés']
  ])('finds a language named in a sentence in %s', async (language, part) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi } = await import('./ui');
    const finds = (english: RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    expect(finds(/^Part 1, 0:\d\d in English/, part)).toBe(true);
    // A name a team gave keeps its capital, and is still found.
    expect(finds(/^Part 1, 0:\d\d in Kabwa/, part.replace(/ \S+$/, ' Kabwa'))).toBe(true);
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
