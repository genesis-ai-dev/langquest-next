import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { HOLD_SCRIPT } from '../src/pageHold';
import { MORE_CSS, MORE_LOGIC } from '../src/pageMore';
import { OVERVIEW_SCRIPT } from '../src/pageOverview';
import { WAITS_SCRIPT } from '../src/pageWaits';

/** A long list that a person opens scrolls in its own box (docs/decisions/2027-01-01-an-opened-list-scrolls-in-its-own-box.md). */
const fold = OVERVIEW_SCRIPT.slice(OVERVIEW_SCRIPT.indexOf('const OV_ROWS'), OVERVIEW_SCRIPT.indexOf('/** Each user issue with its way'));
const logic = new Function('esc', 'num', `${MORE_LOGIC} ${fold}; return { MORE_OPEN, foldRows, openList };`)(String, String) as {
  MORE_OPEN: Set<string>; foldRows: (key: string, rows: string[]) => string; openList: (html: string, cls?: string) => string;
};
const rows = Array.from({ length: 46 }, (_, i) => `<p>${i}</p>`);

describe('a long list that a person opens', () => {
  it('shows its first rows and the count of the rest, and a short list whole', () => {
    const html = logic.foldRows('k', rows);
    expect(html).toContain('<div class="ovrows"><p>0</p>');
    expect(html).toContain('<div data-rest hidden><p>6</p>');
    expect(html).toContain('aria-expanded="false">40 more</button>');
    expect(logic.foldRows('k', rows.slice(0, 7))).toBe(rows.slice(0, 7).join(''));
  });

  it('is one box that scrolls once it is open, also when the page draws it again', () => {
    logic.MORE_OPEN.add('k');
    const html = logic.foldRows('k', rows);
    expect(html).toContain('<div class="ovrows lbox">');
    expect(html).not.toContain('hidden');
    expect(html).toContain('aria-expanded="true">Show fewer</button>');
    // Another list stays as it was.
    expect(logic.foldRows('other', rows)).toContain('<div class="ovrows">');
    expect(MORE_CSS).toMatch(/\.lbox \{ max-height: [^;]+; overflow: auto; \}/);
    expect(logic.openList('<p>a</p>', 'quiet')).toBe('<div class="lbox quiet"><p>a</p></div>');
  });

  it('holds on every page: each list under one tap is in a box, and the page has no list that opens without one', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain(MORE_CSS);
    expect(html).not.toContain('<details class="ovmore">');
    expect(WAITS_SCRIPT).toContain("rows.length > WAIT_ROWS ? ' lbox' : ''");
    // A details whose summary counts a list ("12 done", "Show 9 earlier", "Hidden (3)") has openList or a table right after the summary.
    const counted = [...html.matchAll(/<details[^\n]{0,200}?<summary>[^\n]{0,200}?( done| earlier|\(' \+ num\([^\n]*?\) \+ '\))[^\n]*?<\/summary>'?([^\n]{0,24})/g)].map((m) => m[2]!);
    expect(counted.length).toBeGreaterThanOrEqual(4);
    for (const next of counted) expect(next).toMatch(/^ \+ (openList|table)\(/);
  });

  it('keeps the row the person reads still in a box too: the box scrolls by what moved in it, the page by what the box moved', () => {
    expect(HOLD_SCRIPT).toContain("el.parentElement.closest('.lbox')");
    expect(HOLD_SCRIPT).toContain('box.scrollTop += inside');
    expect(HOLD_SCRIPT).toContain("{ passive: true, capture: true }");
  });
});
