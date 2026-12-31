/**
 * A paragraph's words as a study step keeps them (apps/mobile
 * src/study/text.ts reads it): `**bold**` and `[label](address)`, nothing
 * else. `Runs` joins the pieces a file has them in.
 */

/** The words a paragraph reads as, with its marks taken off. */
export const plainWords = (md: string): string =>
  md.replace(/\[([^\]]+)\]\(([^)]*)\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1');

/** How words are compared: case, spaces, marks of punctuation and look-alike characters aside. */
export const sameWords = (s: string): string =>
  s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** Collects a paragraph's runs, joining bold ones that touch. */
export class Runs {
  private readonly out: { text: string; bold: boolean; href?: string }[] = [];

  add(text: string, bold = false, href?: string): void {
    const clean = text.replace(/[\s\u00a0]+/g, ' ');
    if (!clean) return;
    const last = this.out[this.out.length - 1];
    if (last && last.bold === bold && last.href === href) last.text += clean;
    else this.out.push({ text: clean, bold, ...(href ? { href } : {}) });
  }

  get empty(): boolean { return !this.out.some((r) => r.text.trim()); }

  /** Every word of it is bold. */
  get allBold(): boolean { return !this.empty && this.out.every((r) => r.bold || !r.text.trim()); }

  /** The markdown. `plain`: without its bold, for a heading or a paragraph that is bold all through. */
  text(plain = false): string {
    return this.out.map((r) => {
      const [, lead = '', body = '', tail = ''] = /^(\s*)(.*?)(\s*)$/.exec(r.text) ?? [];
      if (!body) return r.text;
      if (r.href) return `${lead}[${body.replace(/[[\]]/g, '')}](${r.href.replace(/[()\s]/g, encodeURIComponent)})${tail}`;
      return r.bold && !plain ? `${lead}**${body.replace(/\*+/g, '')}**${tail}` : r.text;
    }).join('').replace(/ {2,}/g, ' ').trim();
  }
}
