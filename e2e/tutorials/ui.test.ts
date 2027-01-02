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

  // Without this the Portuguese trailer stops where it asks the Peer check team (LAN-532).
  it('finds a Portuguese button that joins "a" with the article of the name after it', async () => {
    vi.stubEnv('TUTORIAL_LANGUAGE', 'pt');
    vi.resetModules();
    const { uiPattern } = await import('./ui');
    const ask = uiPattern('passage.published.askTarget');
    expect(['Pedir à equipe Peer check', 'Pedir a Ruth', 'Pedir ajuda'].map((shown) => ask.test(shown))).toEqual([true, true, false]);
    expect(uiPattern('passage.published.askTarget', { target: 'Ruth' }).source).toBe('^Pedir a Ruth$');
  });

  it('finds a line that counts in each of the language\'s forms, with a number or without one', async () => {
    vi.stubEnv('TUTORIAL_LANGUAGE', 'ar');
    vi.resetModules();
    const { uiCounted } = await import('./ui');
    const waits = uiCounted('uploads.barPassages');
    // Why: on 2026-12-23 a script that looked for a number stopped in Arabic, which says one passage in words.
    expect(waits.test('غير متصل, مقطع واحد بانتظار الرفع')).toBe(true);
    expect(waits.test('غير متصل')).toBe(false);
    expect(uiCounted('backup.upload.delivered').test('1 ميغابايت، رُفعت: الآن سُلِّمت 7 تغييرات · حُفظت 3 تسجيلات')).toBe(true);
    expect(() => uiCounted('backup.upload.noSuchLine')).toThrow(/No catalog line/);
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

  // The path writes its numbers in the digits of the app's language (LAN-677), and a film's script says "\\d+".
  it.each(['bn', 'ne', 'my'])('finds a numbered row of the path by the digits of %s', async (language) => {
    vi.stubEnv('TUTORIAL_LANGUAGE', language);
    vi.resetModules();
    const { inUi, uiText } = await import('./ui');
    const finds = (english: string | RegExp, shown: string) => {
      const r = inUi(english);
      return typeof r === 'string' ? r === shown : r.test(shown);
    };
    const n = (value: number) => new Intl.NumberFormat(language).format(value);
    const peer = uiText('admin.kinds.peer.step');
    const last = uiText('admin.kinds.final.step');
    expect(n(2), 'digits of its own').not.toBe('2');
    expect(finds(/^\d+\. Peer check/, `${n(2)}. ${peer}`)).toBe(true);
    expect(finds(/^\d+\. Peer check(, |$)/, `${n(2)}. ${peer}, ${uiText('passage.path.status.looksGood')}`)).toBe(true);
    expect(finds(/^\d+\. Peer check, asked/, `${n(2)}. ${peer}, ${uiText('passage.path.status.askedWho', { who: 'Ana' })}`)).toBe(true);
    expect(finds(/^\d+\. Final approval(, |$)/, `${n(12)}. ${last}`)).toBe(true);
    expect(finds('1. Peer check', `${n(1)}. ${peer}`)).toBe(true);
    expect(finds(/^\d+\. Peer check/, `${n(5)}. ${last}`)).toBe(false);
  });
});
