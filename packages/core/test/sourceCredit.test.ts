import { describe, expect, it } from 'vitest';
import { creditLine, findLicence, libraryCredit, shortOwner, sourceCredit, sourceLineCredit, withoutAddresses, withoutLicences } from '../src/sourceCredit';
import type { SourceDoc } from '../src/libraryDocs';

// One licence and one short credit for each piece of reference material (LAN-2). The notices
// here are made up, in the shapes each publisher writes them.

const library = { kind: 'library' } as const;
const bibleBrain = { kind: 'biblebrain', bibleId: 'XYZ' } as const;
const bible = (copyright: SourceDoc['copyright'], provider: SourceDoc['provider'] = library, license?: string) =>
  sourceCredit({ copyright, provider, ...(license ? { license } : {}) });

describe('findLicence', () => {
  it('gives every way of writing one licence the same name', () => {
    for (const s of ['CC BY-SA 4.0', 'CC BY-SA 4', 'CC-BY-SA-4.0', 'cc by-sa 4.0', 'Creative Commons Attribution-ShareAlike 4.0 International License',
      'Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)', 'see creativecommons.org/licenses/by-sa/4.0/']) {
      expect(findLicence(s)?.code, s).toBe('CC BY-SA 4.0');
    }
    for (const s of ['CC0', 'CC0 1.0 (Public Domain)', 'CC0-1.0', 'Public Domain, CC0 1.0 (Public Domain)']) expect(findLicence(s)?.code, s).toBe('CC0 1.0');
    expect(findLicence('CC BY-NC-ND 3.0')).toEqual({ kind: 'by-nc-nd', version: '3.0', code: 'CC BY-NC-ND 3.0', url: 'https://creativecommons.org/licenses/by-nc-nd/3.0/' });
  });

  it('reads the open licence, not the rights the owner keeps beside it', () => {
    expect(findLicence('© 1996 Example Translators, Inc. All rights reserved. CC BY-NC-ND 3.0.')?.kind).toBe('by-nc-nd');
    expect(findLicence('© 2001 Example Press. All rights reserved.')?.kind).toBe('all-rights-reserved');
    expect(findLicence('all-rights-reserved')?.kind).toBe('all-rights-reserved');
  });

  it('takes the most closed of several, which covers them all', () => {
    expect(findLicence('Example Pictures, Public Domain CC0 or CC BY-SA 4.0, adapted by Example Mission, CC BY-SA 4.0')?.code).toBe('CC BY-SA 4.0');
  });

  it('names no licence where none is named, and keeps the version a notice leaves out unknown', () => {
    expect(findLicence('© 2020 Example Society')).toBeNull();
    expect(findLicence('given by Attribution of the elders')).toBeNull();
    expect(findLicence('(CC BY-SA)')).toMatchObject({ kind: 'by-sa', code: 'CC BY-SA' });
  });
});

describe('shortOwner', () => {
  it('keeps the sign, the years and the owner, and nothing after', () => {
    expect(shortOwner('copyright © 1996 Example Translators, Inc.; Language: Exa; Translation by: Example Translators, Inc.; All rights reserved. CC BY-NC-ND 3.0. Source: https://example.org/exa/'))
      .toBe('© 1996 Example Translators, Inc.');
    expect(shortOwner('The Example Bible® Copyright © 2001 by Example House, a ministry of Example Publishers. Text Edition: 2007. All rights reserved.'))
      .toBe('© 2001 Example House, a ministry of Example Publishers');
    expect(shortOwner('Owurayɛ Tumi © 1996, 2020. Example, Inc. CC BY-SA 4.')).toBe('© 1996, 2020. Example, Inc.');
  });

  it('prefers the English line of a notice in two languages, and a recording\'s own sign', () => {
    expect(shortOwner('सर्वाधिकार © 2019 Example, Inc.\n\nCopyright © 2019 by Example, Inc.\n')).toBe('© 2019 Example, Inc.');
    expect(shortOwner('This recording is of a text copyright © 1996 by Example House. ℗ 2005 Example Ministries. All rights reserved.', true)).toBe('℗ 2005 Example Ministries');
    // Hindi "and reserved" ends the owner, as "All rights reserved" does.
    expect(shortOwner('सर्वाधिकार ℗ 2022 Example, Inc., Example Partners और संरक्षित', true)).toBe('℗ 2022 Example, Inc., Example Partners');
  });

  it('writes the sign and year once', () => {
    expect(shortOwner('copyright © 2025 ©️2025 Example Initiative and Example Company; Language: Exa.')).toBe('© 2025 Example Initiative and Example Company');
  });

  it('finds the owner on the next line when the sign\'s line has only years', () => {
    expect(shortOwner('Example Standard Bible Copyright © 1960, 1995\nby the Example Foundation. All rights reserved.')).toBe('© 1960, 1995 the Example Foundation');
  });

  it('names no owner where there is none', () => {
    expect(shortOwner('Public domain. Source: https://example.org/x/')).toBeNull();
    expect(shortOwner('© Public Domain')).toBeNull();
    expect(shortOwner('Unknown, CC BY-SA 4.0')).toBeNull();
    expect(shortOwner('The Example Bible is not copyrighted, however its name is a trademark of the Example Foundation.')).toBeNull();
    expect(shortOwner('Example Solutions, CC BY-SA 4.0')).toBe('Example Solutions');
    // A note on where the notice goes ("copyright page") names no owner.
    expect(shortOwner('Ìkìlọ̀ gbọ́dọ̀ wà ní ojú ìwé aṣẹ̀dà (copyright page) iṣẹ́ náà báyìí:. CC BY-SA 4.')).toBeNull();
  });

  it('cuts a long owner at a word', () => {
    const long = shortOwner(`© 2019 ${'Example '.repeat(20)}Society`)!;
    expect(long.length).toBeLessThanOrEqual(91);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('sourceCredit', () => {
  it('reads an eBible notice: owner, licence, where it came from', () => {
    const c = bible({ text: 'copyright © 1996 Example Translators, Inc.; Language: Exa; Copyright Information © 1996, Example Translators, Inc. All rights reserved. CC BY-NC-ND 3.0. Source: https://ebible.org/exa/' }, library, 'CC BY-NC-ND 3.0');
    expect(c).toMatchObject({ text: '© 1996 Example Translators, Inc.', audio: null, both: null, from: { label: 'ebible.org/exa', url: 'https://ebible.org/exa/' } });
    expect(c.licence?.code).toBe('CC BY-NC-ND 3.0');
  });

  it('says a notice once that says the same sentence twice', () => {
    const c = bible({ text: 'Public domain. Public domain. Source: https://ebible.org/exb/' }, library, 'Public domain');
    expect(c.notice.text).toBe('Public domain. Source: https://ebible.org/exb/');
    expect(c.licence?.kind).toBe('public-domain');
    expect(c.text).toBeNull();
  });

  it('splits Bible Brain\'s "Text: … Audio: …" and says an owner of both once', () => {
    const same = 'Copyright © 1988, 2012 by Example, Inc.\nThis work is made available under the Creative Commons Attribution-ShareAlike 4‪.0 International License (CC BY-SA).';
    const c = bible({ text: same, audio: `Text: ${same}\nAudio: ${same}` }, bibleBrain);
    expect(c).toMatchObject({ both: '© 1988, 2012 Example, Inc.', text: null, audio: null, notice: { audio: null } });
    expect(c.licence?.code).toBe('CC BY-SA 4.0');
  });

  it('leaves out an empty text owner, and is under Bible Brain\'s terms with no open licence for all of it', () => {
    const c = bible({ audio: 'Text:  \nAudio: ℗Example Sound' }, bibleBrain);
    expect(c).toMatchObject({ text: null, audio: '℗ Example Sound', both: null });
    expect(c.licence?.kind).toBe('bible-brain');
    const pd = bible({ text: 'Public Domain', audio: 'Text: Public Domain\nAudio: ℗ 2013 Example Sound' }, bibleBrain);
    expect(pd).toMatchObject({ text: null, audio: '℗ 2013 Example Sound' });
    expect(pd.licence?.kind).toBe('bible-brain');
  });

  it('takes the licence the document names before the notices', () => {
    expect(bible({ text: 'Example, All rights reserved' }, library, 'CC0-1.0').licence?.code).toBe('CC0 1.0');
  });
});

describe('a one-line credit', () => {
  it('takes the licences out of the owners and names the licence once', () => {
    const c = creditLine('Example Notes © 2026 Example Mission, CC BY-SA 4.0, adapted from Older Notes © 2023 Example House');
    expect(c.owners).toBe('Example Notes © 2026 Example Mission · adapted from Older Notes © 2023 Example House');
    expect(c.licence?.code).toBe('CC BY-SA 4.0');
    expect(withoutLicences('© 2025 Example Collective, CC BY-SA 4.0; adapted by Example Team')).toBe('© 2025 Example Collective · adapted by Example Team');
    expect(withoutLicences('A. Writer, An Old Lexicon (1922), public domain (CC0)')).toBe('A. Writer · An Old Lexicon (1922)');
    expect(withoutLicences('© A. Person, CC BY-SA 3.0 or GFDL, via Example Commons')).toBe('© A. Person · via Example Commons');
  });

  it('reads a set\'s source line past its title and language', () => {
    expect(sourceLineCredit('Example Pictures · English · Example Pictures © Example Society, Public Domain CC0 or CC BY-SA 4.0')).toMatchObject({
      text: 'Example Pictures © Example Society', licence: { code: 'CC BY-SA 4.0' }
    });
    expect(sourceLineCredit('Example · English')).toBeNull();
  });

  it('reads any kind of reference material', () => {
    expect(libraryCredit({ format: 'collection@1', title: 'G', description: 'Example guides in English. © 2025 Example Collective, CC BY-SA 4.0.', versification: 'v', entries: [], deps: [] })?.licence?.code).toBe('CC BY-SA 4.0');
    expect(libraryCredit({ format: 'study@2', license: 'CC-BY-SA-4.0', credit: '© 2025 Example Collective, CC BY-SA 4.0; adapted by Example Team' } as never))
      .toMatchObject({ text: '© 2025 Example Collective · adapted by Example Team', licence: { code: 'CC BY-SA 4.0' } });
    expect(libraryCredit(null)).toBeNull();
  });

  it('shows the name before "@" of an organization named by its e-mail address', () => {
    expect(withoutAddresses('© 2025 Example; adapted by team.lead@example.org')).toBe('© 2025 Example; adapted by team.lead');
  });
});
