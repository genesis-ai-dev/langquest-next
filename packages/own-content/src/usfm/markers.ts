/**
 * Every marker USFM 3.1 and Paratext's own style sheet (usfm.sty) know, and
 * what each is for. From Aquilla (github.com/genesis-ai-dev/aquilla,
 * src/lib/parsers/usfm-markers.ts; MIT, LICENSE-aquilla.txt), written as
 * lists, with study notes (`ef`, `ex`) and sidebars (`esb`) added.
 */

export type MarkerCategory =
  | 'identification' | 'introduction' | 'title' | 'heading' | 'chapter' | 'verse' | 'paragraph' | 'poetry' | 'list' | 'table'
  | 'note' | 'crossref' | 'char' | 'milestone' | 'figure' | 'sidebar' | 'peripheral';

export interface MarkerSpec {
  category: MarkerCategory;
  /** It starts a new line of the page: a paragraph, a heading, a verse. */
  block: boolean;
  /** It has an end marker (`\nd … \nd*`). */
  paired: boolean;
}

const MARKERS = new Map<string, MarkerSpec>();
const put = (category: MarkerCategory, block: boolean, paired: boolean, names: string) => {
  for (const n of names.split(' ')) MARKERS.set(n, { category, block, paired });
};
put('identification', true, false, 'id ide sts rem h toc toca usfm');
put('introduction', true, false, 'imt imte is ip ipi im imi ipq imq ipr iq ib ili iot io iex ie');
put('introduction', false, true, 'ior iqt');
put('title', true, false, 'mt mte');
put('heading', true, false, 'ms mr s sr r sp sd d');
put('chapter', true, false, 'c cl cp cd');
put('chapter', false, true, 'ca');
put('verse', true, false, 'v');
put('verse', false, true, 'va vp');
put('paragraph', true, false, 'p m po pr cls pmo pm pmc pmr pi pc mi nb b ph phi ps psi lit pb');
put('poetry', true, false, 'q qr qc qa qm qd');
put('poetry', false, true, 'qs qac');
put('list', true, false, 'lh li lf lim');
put('list', false, true, 'litl lik liv');
put('table', true, false, 'tr');
put('table', false, false, 'th thr thc tc tcr tcc');
put('note', false, true, 'f fe ef fv fdc fm fs');
put('note', false, false, 'fr fq fqa fk fl fw fp ft');
put('crossref', false, true, 'x ex xt xta xop xot xnt xdc xtSee xtSeeAlso');
put('crossref', false, false, 'xo xk xq');
put('char', false, true, 'add bk dc k nd ord pn png addpn qt sig sls tl wj em bd bdit it no sc sup rq rb pro w wg wh wa jmp ndx wr');
put('milestone', false, true, 'cat ts');
put('figure', false, true, 'fig');
put('sidebar', true, false, 'esb esbe');
put('peripheral', true, false, 'periph conc cov glo idx intro maps pref pub spine pubinfo restore');

/** `\+nd*` is `nd`, `\s1` is `s`: a number goes only when the name without it is a marker. */
export function markerName(raw: string): string {
  const n = raw.replace(/^\\/, '').replace(/^\+/, '').replace(/\*$/, '');
  if (MARKERS.has(n)) return n;
  const base = n.replace(/\d+$/, '');
  return base !== n && MARKERS.has(base) ? base : n;
}

export const markerSpec = (raw: string): MarkerSpec | undefined => MARKERS.get(markerName(raw));
