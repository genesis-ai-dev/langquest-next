import { guidesToKeep, refsOverlap } from './seed-carry';

describe('published FIA guides the seed keeps', () => {
  it('says whether two passages share a verse', () => {
    expect(refsOverlap('NUM 5:5-10', 'NUM 5:11-31')).toBe(false);
    expect(refsOverlap('NUM 5:5-10', 'NUM 5:10-31')).toBe(true);
    expect(refsOverlap('NUM 5:5-31', 'NUM 5:11-31')).toBe(true);
    expect(refsOverlap('NUM 5:5-10', 'LEV 5:5-10')).toBe(false);
    // Across chapters, and a verse split into portions counts as the whole verse.
    expect(refsOverlap('1SA 3:15-4:1a', '1SA 4:1b-11')).toBe(true);
    expect(refsOverlap('1SA 3:15-4:1a', '1SA 4:2-11')).toBe(false);
    expect(refsOverlap('GEN 2:4', 'GEN 2:4-25')).toBe(true);
  });

  it("keeps a published passage no passage of FIA's material covers, and none FIA divided anew", () => {
    // FIA's API errors on Numbers 5:5-10 (December 2026), so its material lacks it; FIA's new
    // GEN 1:1-2:3 covers the GEN 1:1-31 published before, which FIA's own passage replaces.
    const published = {
      entries: [
        { ref: 'GEN 1:1-31', title: 'Genesis 1', doc: 'a'.repeat(64) },
        { ref: 'NUM 5:5-10', title: 'Numbers 5:5–10', doc: 'b'.repeat(64) },
        { ref: 'NUM 5:11-31', title: 'Numbers 5:11–31', doc: 'c'.repeat(64) }
      ]
    };
    expect(guidesToKeep(published, ['GEN 1:1-2:3', 'NUM 5:11-31', 'NUM 6:1-21'])).toEqual([published.entries[1]]);
    expect(guidesToKeep(published, published.entries.map((e) => e.ref))).toEqual([]);
  });
});
