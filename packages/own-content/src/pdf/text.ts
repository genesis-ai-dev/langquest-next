/**
 * The words of a PDF's pages. A PDF holds pieces of text at places on a page,
 * with no spaces, words or lines of its own: here the pieces are joined into
 * words, right-to-left text is put in reading order, and bold is found.
 *
 * Part of the PDF reader Frontier R&D wrote for Aquilla
 * (src/lib/parsers/pdf-blocks.ts), under the MIT license: the notice is in
 * ../usfm/LICENSE-aquilla.txt. The AQU numbers are its own tickets.
 */

/** One positioned text piece, as pdf.js gives it (transform[4], [5], …). */
export interface PdfTextPiece {
  s: string
  x: number
  y: number
  /** transform[1]: non-zero for rotated text. */
  b: number
  w: number
  h: number
  eol: boolean
  dir: string
  /** AQU-2680: pdf.js's name for the piece's font (its `fontName`). */
  font?: string
  /** AQU-2680: set in a bold or an italic face (from its font's name). */
  bold?: boolean | undefined
  italic?: boolean | undefined
  /** AQU-2799: set in a small-caps face (from its font's name). */
  smallCaps?: boolean | undefined
  /** AQU-2799: rebuilt in reading order from a line drawn in visual order
   *  (see `readingOrder`): its text needs no right-to-left repair. */
  ordered?: boolean
  /** AQU-2799: a later piece of such a line. It continues the piece before
   *  it, which it need not sit beside: no jump starts a line before it and no
   *  gap adds a space (the rebuilt line has its spaces). */
  cont?: boolean
}

/** AQU-2799: what a font's name says about its look. */
export interface PdfFontLook {
  bold: boolean
  italic: boolean
  smallCaps: boolean
}

/** AQU-2799: a stretch of a paragraph's text in one look. */
export interface PdfTextRun {
  text: string
  marks: ReadonlySet<"b" | "i">
}

/** A marked-content bracket from `getTextContent({ includeMarkedContent })`. */
export type PdfMarkedContent =
  | { mc: "begin"; id: string | null; tag: string | null }
  | { mc: "end" }

export type PdfPageItem = PdfTextPiece | PdfMarkedContent

/** pdf.js `getStructTree()` node: an element (role, children) or a leaf
 *  (`type: "content"` with the marked-content id it owns). */
export interface PdfStructNode {
  role?: string
  type?: string
  id?: string
  alt?: string
  children?: PdfStructNode[]
}

export interface PdfPageContent {
  /** 1-based page number. */
  n: number
  /** The page's box in the PDF's own coordinates, which text positions use
   *  (pdf.js `page.view`): it need not start at zero, and a rotated page's
   *  box is not swapped. */
  box: { x0: number; y0: number; x1: number; y1: number }
  items: PdfPageItem[]
  tree: PdfStructNode | null
}

/** AQU-2680: a tagged list item: bulleted or numbered (from its dropped
 *  label), and how deep it is nested (0 = a top-level item). */
export interface PdfListItem {
  /** AQU-2680 review finding 7: "none" for an item with no label (its text
   *  may carry its own "1)"); the export adds no bullet or number to it. */
  kind: "bullet" | "number" | "none"
  level: number
  /** AQU-2680 review findings 2, 3 and 7: the dropped label as printed ("1.",
   *  "a)", "1.1.3.", "iv."); none on an item that has no label. */
  label?: string
  /** AQU-2680 review finding 1: how far the label sits from the page's
   *  starting edge (the right edge for right-to-left text), in points. Used
   *  for the depth, then dropped. */
  indent?: number
}

/** LangQuest: the row and cell of a table a block stands in, each counted over the document's page. */
export interface InTable { table: string; row: string; cell: number }

/** LangQuest: where words or a picture stand on their page. */
export interface Box { left: number; right: number; top: number }
export const boxOf = (pieces: readonly PdfTextPiece[]): Box => ({
  left: Math.min(...pieces.map((p) => p.x)), right: Math.max(...pieces.map((p) => p.x + p.w)), top: Math.max(...pieces.map((p) => p.y + p.h)),
})

export interface PdfParagraph {
  text: string
  /** "Title", "Heading 1"…"Heading 6", "Heading" for a heading; null otherwise. */
  heading: string | null
  /** A tagged PDF's list items; AQU-2799: and an untagged page's, in a PDF
   *  typeset with formatting fonts. */
  list?: PdfListItem
  /** AQU-2680: every piece of the paragraph's text is bold (or italic).
   *  Set only when the whole paragraph is: a word in a sentence has no place
   *  in the translated sentence. */
  bold?: true | undefined
  italic?: true | undefined
  /** The page the paragraph starts on (1-based). */
  page: number
  /** AQU-2799: the paragraph's text in runs of one look (their texts join
   *  to `text`), when some of it is bold or italic. */
  runs?: PdfTextRun[]
  /** LangQuest: where it starts on its page, so a picture can stand between two. */
  box: Box
  /** LangQuest: its footnotes, in the order of their marks, which are not in its text. */
  notes: string[]
  /** LangQuest: a line of the table of contents. */
  contents?: true
  /** LangQuest: the place in a table it has; words drawn in a figure. */
  at?: InTable
  drawing?: true
}

export interface PdfReadResult {
  paragraphs: PdfParagraph[]
  /** LangQuest: the running headers and footers that were left out, each once, with the first page it is on. */
  edges: { text: string; page: number }[]
}

/** A footnote marker in the Word import's inline form (createUsfmFootnoteMarker). */
export type FootnoteMarker = (text: string) => string

export const isPiece = (it: PdfPageItem | NotePart): it is PdfTextPiece => "s" in it
/** A footnote put in at its mark; `eol` is the mark's own line end. */
type NotePart = { note: string; eol?: boolean }
export type Part = PdfTextPiece | NotePart

export const BLOCK_ROLES = new Set(["P", "H", "H1", "H2", "H3", "H4", "H5", "H6", "Title", "Caption", "TOCI", "LI", "TH", "TD", "BlockQuote", "BibEntry", "Code", "Index"])
export const HEADING_ROLE = /^(H[1-6]?|Title)$/
/** A paragraph that ends with one of these ended its sentence. */
const END_PUNCT = /[.!?:;"”’)\]…»]$/
/** Share of a page's text the tags must cover for the tagged reader to be used. */
export const MIN_TAG_COVERAGE = 0.8

/** AQU-2799: a font's look from its name ("ABCDEF+Minion-BoldIt",
 *  "TimesNewRomanPS-ItalicMT", "EBGaramond-SemiBold", "CMBX10", "CMCSC10",
 *  "Minion-RegularSC"). The subset prefix is dropped. */
export function fontLook(name: string): PdfFontLook {
  const n = name.replace(/^[A-Z]{6}\+/, "")
  const cm = /^(?:CM|LM)([A-Z]+)\d/.exec(n)?.[1] ?? ""
  // review: "SC" after a Chinese family's name is Simplified Chinese
  // ("NotoSansSC", "SourceHanSerifSC"), not small caps
  const chinese = /(?:Sans|Serif|Han|Hei|Song|Kai|Ming|Mono)[-_ ]?(?:SC|TC|HK|CN)(?:$|[-_\d])/i.test(n)
  return {
    // review: "demi" as a weight starts its word ("Futura-Demi", "DemiBold"),
    // never inside one ("Academica")
    bold: /bold|black|heavy|(?:^|[-_,\s])(?:demi(?!-?light)|Bd|Blk|Hv)(?:It)?(?:$|[-_\d]|[A-Z])/i.test(n) || /Demi(?!-?[Ll]ight)/.test(n) || /^(?:BX|B)(?:TI|SL)?$/.test(cm),
    // TeX's math italic (CMMI) sets formulas, not emphasis
    italic: /italic|oblique|kursiv|slanted|(?:^|[-_,\s]|Bold|Bd|Semibold|Regular|Light|Medium)(?:It|Ita|Ital)(?:$|[-_\d])/i.test(n) || /^(?:TI|SL|BXTI|BXSL)$/.test(cm),
    smallCaps: /small\s?caps|smcp/i.test(n) || (!chinese && /(?:^|[a-z\d_-])SC(?:$|[-_\d])/.test(n)) || cm === "CSC",
  }
}

/** AQU-2799: a piece's look as a short key: "b", "i", "c" (small caps), combined. */
export const pieceKey = (p: PdfTextPiece) => `${p.bold ? "b" : ""}${p.italic ? "i" : ""}${p.smallCaps ? "c" : ""}`

/** AQU-2799: a whole stretch's look: its key when every piece with ink has
 *  that look, "mixed" otherwise ("" is plain). */
export function wholeLook(pieces: readonly PdfTextPiece[]): string {
  let key: string | null = null
  for (const p of pieces) {
    if (!p.s.trim()) continue
    const k = pieceKey(p)
    if (key === null) key = k
    else if (key !== k) return "mixed"
  }
  return key ?? ""
}

/** AQU-2799: a list item's leading label, as the layout reader sees it. */
/** LangQuest: Word's own bullets come from a symbol font, whose signs have no letters' codes (U+E000 to U+F8FF). */
export const BULLET_START = /^[•●▪◦○■➢✓\uE000-\uF8FF]/
export const NUMBER_START = /^\(?(?:\d{1,3}|[a-z])[.)]\s/i

/** AQU-2799: the paragraph's text in runs of one look. Each character takes
 *  the look of the piece it came from: the pieces' characters are matched to
 *  the text's in order, skipping what the reader dropped (a list label, a
 *  line end's hyphen, a heading's number); a character the reader added takes
 *  the look before it, and a space the look of both its neighbours when they
 *  share one. Undefined when nothing is bold or italic, or the paragraph
 *  holds a footnote (the Word import keeps no looks there either). */
export function textRuns(text: string, pieces: readonly PdfTextPiece[]): PdfTextRun[] | undefined {
  const src: { c: string; k: string }[] = []
  for (const p of pieces) {
    const k = `${p.bold ? "b" : ""}${p.italic ? "i" : ""}`
    for (const c of p.s) if (!/\s/.test(c)) src.push({ c, k })
  }
  if (!src.some((s) => s.k)) return undefined
  const chars = [...text]
  const ink = chars.filter((c) => !/\s/.test(c))
  /** True when the text's ink from `q` on matches the pieces' from `t` on,
   *  for a few characters: a safe place to pick up again after a long
   *  stretch the reader dropped (a dot leader). */
  const resumes = (q: number, t: number) => {
    for (let d = 0; d < 4 && q + d < ink.length; d++) if (src[t + d]?.c !== ink[q + d]) return false
    return true
  }
  const keys: (string | null)[] = []
  let j = 0
  let q = 0
  let last = ""
  for (const c of chars) {
    if (/\s/.test(c)) { for (let u = 0; u < c.length; u++) keys.push(null); continue }
    let found = -1
    for (let t = j; t < Math.min(src.length, j + 12) && found < 0; t++) if (src[t]!.c === c) found = t
    for (let t = j + 12; t < Math.min(src.length, j + 400) && found < 0; t++) if (resumes(q, t)) found = t
    if (found >= 0) { last = src[found]!.k; j = found + 1 }
    q++
    for (let u = 0; u < c.length; u++) keys.push(last)
  }
  // a whitespace character: its neighbours' look when they share one
  const resolved = keys.map((key, k) => {
    if (key !== null) return key
    let a = k - 1
    while (a >= 0 && keys[a] === null) a--
    let b = k + 1
    while (b < keys.length && keys[b] === null) b++
    return a >= 0 && b < keys.length && keys[a] === keys[b] ? keys[a]! : ""
  })
  const runs: PdfTextRun[] = []
  let start = 0
  for (let k = 1; k <= text.length; k++) {
    if (k < text.length && resolved[k] === resolved[start]) continue
    runs.push({ text: text.slice(start, k), marks: new Set([...resolved[start]!] as ("b" | "i")[]) })
    start = k
  }
  return runs.some((r) => r.marks.size > 0) ? runs : undefined
}

/** pdf.js puts a right-to-left run's combining marks before their letter.
 *  AQU-2551 review finding 10: decided for the whole piece, not by its first
 *  character. No word starts with a mark, so a right-to-left piece in which
 *  any word does ("ספר ְּבֵראִׁשית", " ְּבֵראִׁשית") is in pdf.js's reversed
 *  order and is repaired; one in which none does ("לֹא" in a Word PDF) is
 *  already in reading order. */
const MARK_AT_WORD_START = /(?:^|\s)\p{Mn}/u
/**
 * AQU-2551 review finding 7. `perGlyph`: the page draws its right-to-left
 * text one glyph at a time (see `drawnPerGlyph`), so a piece is one glyph and
 * its marks. A glyph that stands for several letters (Geeza Pro's lam-meem in
 * "المدرسة", the "الله" ligature) had its text reversed by pdf.js with the
 * run: it is reversed back. Then presentation forms become their letters.
 */
export function repairRtl(piece: PdfTextPiece, perGlyph: boolean, script: ArabicScript): PdfTextPiece {
  let s = piece.s
  if (piece.dir === "rtl" && !piece.ordered) {
    if (perGlyph && SEVERAL_LETTER_GLYPH.test(s)) s = unreverseGlyph(s)
    else if (MARK_AT_WORD_START.test(s)) s = s.replace(/(\p{Mn}+)(\p{L})/gu, "$2$1")
  }
  s = normalizePresentationForms(s, script)
  return s === piece.s ? piece : { ...piece, s }
}

/** One glyph's text as pdf.js gives it reversed: its marks, then two or more letters. */
const SEVERAL_LETTER_GLYPH = /^\p{Mn}*\p{L}{2,}$/u
const SHADDA = "\u0651"

/** A several-letter glyph's text back in reading order. Its letters are
 *  reversed; its marks (in drawing order once reversed) go to its letters
 *  from the last back, a shadda sharing its letter with one vowel, as Arabic
 *  writes it: "َْني" → "يْنَ", "َِّهلل" → "للَّهِ". */
function unreverseGlyph(s: string): string {
  const chars = [...s].reverse()
  const letters = chars.filter((c) => /\p{L}/u.test(c))
  const marks = chars.filter((c) => /\p{Mn}/u.test(c))
  const groups: string[][] = []
  for (const m of marks) {
    const last = groups[groups.length - 1]
    if (last && last.length === 1 && (last[0] === SHADDA) !== (m === SHADDA)) last.push(m)
    else groups.push([m])
  }
  const onLetter = letters.map(() => "")
  for (let g = groups.length - 1, k = letters.length - 1; g >= 0; g--, k = Math.max(0, k - 1)) {
    onLetter[k] = groups[g]!.join("") + onLetter[k]
  }
  return letters.map((l, i) => l + onLetter[i]).join("")
}

/** Arabic presentation forms (U+FB50–FDFF, U+FE70–FEFF), which Arial and
 *  Times map their glyphs to, as the letters they show (NFKC). A mark's own
 *  form decomposes with a space or a tatweel before the mark; both go.
 *  AQU-2551 re-review finding 2 (question 79): Arial and Times draw the
 *  Arabic yeh as the Persian yeh (U+06CC, or its forms) and the Arabic heh as
 *  the Urdu heh (U+06BE, or its forms; at a word's start Arial gives the
 *  letter itself). So, once the forms are letters: outside an Urdu document
 *  the Urdu heh is the Arabic heh, and outside a Persian or Urdu one the
 *  Persian yeh is the Arabic yeh. */
function normalizePresentationForms(s: string, script: ArabicScript): string {
  let out = /[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s)
    ? s.replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g, (c) => c.normalize("NFKC").replace(/^[ \u0640]+(?=\p{Mn})/u, ""))
    : s
  if (script !== "urdu") out = out.replace(/\u06BE/g, "\u0647")
  if (script === "arabic") out = out.replace(/\u06CC/g, "\u064A")
  return out
}

/** AQU-2551 re-review finding 5: a lam-alef glyph (Arial's U+FEFB) carries
 *  its lam's vowel, and pdf.js gives it after the pair, on the alef. A bare
 *  alef takes no vowel or shadda (only a fathatan), so marks after a lam-alef
 *  go back on the lam: "لاَ" → "لَا", "إِلاَّ" → "إِلَّا". Run on the whole
 *  text, as a zero-width piece can carry the marks. */
export const lamAlefMarks = (s: string) => s.replace(/\u0644\u0627([\u064C-\u0652]+)/g, "\u0644$1\u0627")

/** Which language an Arabic-script document is in, as far as its yeh and heh
 *  go (re-review finding 2). */
export type ArabicScript = "arabic" | "persian" | "urdu"
/** Letters only Urdu uses, of the three: ٹ ڈ ڑ ں ے and the like. */
const URDU_LETTERS = /[\u0679\u0688\u0691\u06BA\u06BB\u06C1-\u06C3\u06D2\u06D3]/
/** Letters Persian (and Urdu) use and Arabic lacks: پ چ ژ گ, and the keheh ک. */
const PERSIAN_LETTERS = /[\u067E\u0686\u0698\u06AF\u06A9]/

/** Decided once for the whole document, from every page's text. */
export function documentScript(pages: readonly PdfPageContent[]): ArabicScript {
  let persian = false
  for (const page of pages) for (const it of page.items) {
    if (!isPiece(it)) continue
    const s = it.s.normalize("NFKC")
    if (URDU_LETTERS.test(s)) return "urdu"
    if (PERSIAN_LETTERS.test(s)) persian = true
  }
  return persian ? "persian" : "arabic"
}

/** True when the page's right-to-left text is drawn one glyph a piece: most
 *  of its right-to-left pieces hold one letter. Then a piece with several
 *  letters is one glyph that stands for them. */
export function drawnPerGlyph(page: PdfPageContent): boolean {
  let pieces = 0, single = 0
  for (const it of page.items) {
    if (!isPiece(it) || it.dir !== "rtl") continue
    const letters = it.s.match(/\p{L}/gu)?.length ?? 0
    if (letters === 0) continue
    pieces++
    if (letters === 1) single++
  }
  return pieces >= 8 && single >= 0.7 * pieces
}

// ─── lines drawn in visual order (AQU-2799) ─────────────────────────────────

/** Letters of the right-to-left scripts. */
const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u
/** A piece of vowel marks only (pdf.js may put a space before them; a
 *  shadda with its vowel can come as one presentation form, U+FC5E–FC63). */
const MARKS_ONLY = /^\s*\p{M}+\s*$/u
const marksOnly = (s: string) => MARKS_ONLY.test(s.normalize("NFKC").replace(/\u0640/g, ""))

/** A piece's direction for reordering: R (right-to-left letters), L (other
 *  letters, or digits, which keep their order on a right-to-left line), or N. */
function strongOf(s: string): "R" | "L" | "N" {
  let r = 0, l = 0
  for (const c of s) {
    if (/\p{L}/u.test(c)) { if (RTL_LETTER.test(c)) r++; else l++ }
    else if (/\p{Nd}/u.test(c)) l++
  }
  return r > 0 && r >= l ? "R" : l > 0 ? "L" : "N"
}

/**
 * AQU-2799 (Sam, Nov 27): Chrome (Skia) draws a right-to-left line in visual
 * order: left to right, one glyph a piece, Arabic letters as presentation
 * forms, each vowel mark its own glyph drawn before its letter. pdf.js gives
 * the pieces in that order, so the line read backwards ("تقرير الترجمة" as
 * "ةمجرتلر ايرقت"). A Mac or Word PDF draws in reading order, right to left.
 *
 * So the order is decided from where the glyphs sit: a stretch of one line
 * whose right-to-left pieces run left to right is rebuilt in reading order.
 * Its marks go on their letter (the next glyph drawn; within a glyph of
 * several letters, the lam-alef or "الله", the letter under the mark), its
 * spaces come from the gaps between glyphs (pdf.js adds false ones beside
 * marks), and its runs are put in reading order as the bidi algorithm does:
 * on a right-to-left line the runs read right to left and an English run or
 * number left to right, and on a left-to-right line only its right-to-left
 * runs turn. Every other line is left as drawn.
 */
export function readingOrder(page: PdfPageContent, script: ArabicScript): PdfPageContent {
  if (!page.items.some((it) => isPiece(it) && it.dir === "rtl")) return page
  // each piece's owner: its marked-content id and whether it is an Artifact,
  // so a stretch never mixes two tagged blocks
  const owner: string[] = []
  const stack: { id: string | null; tag: string | null }[] = []
  page.items.forEach((it, i) => {
    if (!isPiece(it)) { if (it.mc === "begin") stack.push({ id: it.id, tag: it.tag }); else stack.pop(); return }
    let id = ""
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k]!.id) { id = stack[k]!.id!; break }
    owner[i] = `${id}|${stack.some((e) => e.tag === "Artifact") ? "a" : ""}`
  })
  // one slot per item; a rebuilt stretch fills its first piece's slot
  const out: PdfPageItem[][] = page.items.map((it) => [it])
  let run: number[] = []
  let ink: PdfTextPiece | null = null
  let changed = false
  const close = () => {
    if (run.length > 1) {
      const pieces = run.map((i) => page.items[i] as PdfTextPiece)
      const rebuilt = drawnLeftToRight(pieces) ? rebuildLine(pieces, script) : null
      if (rebuilt) {
        run.forEach((i) => { out[i] = [] })
        out[run[0]!] = rebuilt
        changed = true
      }
    }
    run = []
    ink = null
  }
  page.items.forEach((it, i) => {
    if (!isPiece(it)) return
    if (!it.s || Math.abs(it.b) > 0.01) { close(); return }
    const blank = !it.s.trim() || marksOnly(it.s)
    const h = Math.max(it.h, ink?.h ?? 0, 1)
    // a mark or a space need only be on the line; a glyph also near the last
    const joins = run.length > 0 && owner[i] === owner[run[0]!]
      && (!ink || (Math.abs(it.y - ink.y) <= 0.45 * h && (blank || gapBetween(ink, it) <= 3 * h)))
    if (!joins) close()
    run.push(i)
    if (!blank) ink = it
  })
  close()
  return changed ? { ...page, items: out.flat() } : page
}

/** True when the stretch's right-to-left pieces are drawn left to right. */
function drawnLeftToRight(pieces: readonly PdfTextPiece[]): boolean {
  let inc = 0, dec = 0
  let prev: PdfTextPiece | null = null
  for (const p of pieces) {
    if (!p.s.trim() || marksOnly(p.s) || p.w <= 0) continue
    const k = strongOf(p.s)
    if (k === "L") { prev = null; continue }
    if (k !== "R") continue
    if (prev) { if (p.x + p.w / 2 > prev.x + prev.w / 2) inc++; else dec++ }
    prev = p
  }
  return inc > 0 && inc >= 3 * dec
}

/** The stretch in reading order (see `readingOrder`), or null when it has no ink. */
function rebuildLine(pieces: readonly PdfTextPiece[], script: ArabicScript): PdfTextPiece[] | null {
  type Glyph = PdfTextPiece & { k: "R" | "L" | "N" }
  const glyphs: Glyph[] = []
  const pending: PdfTextPiece[] = []
  const eol = pieces.some((p) => p.eol)
  const putMark = (g: Glyph, m: PdfTextPiece) => {
    const marks = normalizePresentationForms(m.s, script).replace(/[^\p{M}]/gu, "")
    const chars = [...g.s]
    const letters = chars.flatMap((c, j) => (/\p{L}/u.test(c) ? [j] : []))
    if (!letters.length) { g.s += marks; return }
    // the letter under the mark: right-to-left letters run from the right
    const at = g.w > 0 ? (g.k === "R" ? g.x + g.w - m.x : m.x - g.x) / g.w : 0
    let j = letters[Math.min(letters.length - 1, Math.max(0, Math.floor(at * letters.length)))]
    while (j! + 1 < chars.length && /\p{M}/u.test(chars[j! + 1]!)) j!++
    chars.splice(j! + 1, 0, marks)
    g.s = chars.join("")
  }
  for (const p of pieces) {
    if (!p.s.trim()) continue // pdf.js's spaces; the gaps give the real ones
    if (marksOnly(p.s)) { pending.push(p); continue }
    let s = normalizePresentationForms(p.s, script)
    // pdf.js reversed the piece's glyphs, so its marks came before their letter
    if (MARK_AT_WORD_START.test(s)) s = s.replace(/(\p{Mn}+)(\p{L})/gu, "$2$1")
    const g: Glyph = { ...p, s, eol: false, ordered: true, k: strongOf(s) }
    for (const m of pending.splice(0)) putMark(g, m)
    glyphs.push(g)
  }
  if (!glyphs.length) return null
  for (const m of pending) putMark(glyphs[glyphs.length - 1]!, m)
  glyphs.sort((a, b) => a.x - b.x)
  // the spaces: a visible gap between two glyphs
  const seen: Glyph[] = []
  glyphs.forEach((g, n) => {
    const a = glyphs[n - 1]
    if (a && g.x - (a.x + a.w) > 0.15 * Math.max(a.h, g.h, 1) && !/\s$/.test(a.s) && !/^\s/.test(g.s)) {
      seen.push({ ...a, s: " ", x: a.x + a.w, w: g.x - (a.x + a.w), dir: "ltr", k: "N", bold: undefined, italic: undefined, smallCaps: undefined })
    }
    seen.push(g)
  })
  // bidi levels: the line's direction from its letters, a neutral between
  // two runs of one direction takes it, else the line's
  const letters = (k: "R" | "L") => seen.reduce((n, g) => n + (g.k === k ? (g.s.match(/[\p{L}\p{Nd}]/gu)?.length ?? 0) : 0), 0)
  const rtl = letters("R") > letters("L")
  const base = rtl ? 1 : 0
  const strong = seen.map((g) => g.k)
  const level = strong.map((_, n) => {
    let k = strong[n]
    if (k === "N") {
      let a = n - 1, b = n + 1
      while (a >= 0 && strong[a] === "N") a--
      while (b < seen.length && strong[b] === "N") b++
      k = a >= 0 && b < seen.length && strong[a] === strong[b] ? strong[a] : "N"
    }
    return k === "R" ? 1 : k === "L" ? (rtl ? 2 : 0) : base
  })
  const order = seen.map((_, n) => n)
  for (let lv = Math.max(...level); lv >= 1; lv--) {
    for (let n = 0; n < order.length; ) {
      if (level[order[n]!]! < lv) { n++; continue }
      let e = n
      while (e < order.length && level[order[e]!]! >= lv) e++
      const span = order.slice(n, e).reverse()
      order.splice(n, e - n, ...span)
      n = e
    }
  }
  return order.map((n, i) => {
    const { k: _k, ...g } = seen[n]!
    return { ...g, ordered: true, ...(i > 0 ? { cont: true } : {}), eol: eol && i === order.length - 1 }
  })
}

/** Dot leaders (TOC lines) become one space; every whitespace run one space. */
export const clean = (s: string) => s.replace(/\s*\.{5,}\s*/g, " ").replace(/\s+/g, " ").trim()

/** Inline notes (and a layout line's raised footnote mark) at a text's end,
 *  which say nothing about whether its sentence ended. */
// eslint-disable-next-line no-control-regex -- U+0001 / U+0002 are MARK_OPEN / MARK_CLOSE, the footnote-mark sentinels
const TRAILING_NOTES = /(?:\s*\u0003\d+\u0004|\s*\u0001\d+\u0002)+\s*$/
/** True when the text ends its sentence, ignoring notes after the full stop. */
export const endsSentence = (text: string) => END_PUNCT.test(text.replace(TRAILING_NOTES, "").trim())

/** The gap between two pieces, in either reading direction. */
const gapBetween = (a: PdfTextPiece, b: PdfTextPiece) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
/** AQU-2551: a zero-width piece (marks drawn on their own) sits on the letter
 *  it is nearer. True when that is the next piece: Hebrew points drawn just
 *  before their letter, so the next piece is the same word. A shadda drawn
 *  after its letter (vowelled Arabic) is nearer that letter, and the next gap
 *  is measured from the letter. */
export const marksOnNext = (mark: PdfTextPiece, letter: PdfTextPiece, next: PdfTextPiece) => gapBetween(mark, next) < gapBetween(letter, mark)

export class TextJoiner {
  private readonly words = new Set<string>()

  constructor(pages: readonly PdfPageContent[]) {
    for (const page of pages) for (const it of page.items) {
      if (!isPiece(it)) continue
      for (const w of it.s.toLowerCase().match(/\p{L}+/gu) ?? []) this.words.add(w)
    }
  }

  /** `left` ends in "letter-": drop the hyphen when the joined word appears
   *  unbroken elsewhere in the document. A soft hyphen always joins. */
  joinHyphen(left: string, right: string): string {
    if (left.endsWith("­")) return left.slice(0, -1) + right
    const a = /(\p{L}+)-$/u.exec(left)
    const b = /^(\p{L}+)/u.exec(right)
    if (a && b && this.words.has((a[1]! + b[1]!).toLowerCase())) return left.slice(0, -1) + right
    return left + right
  }

  /** Join a run of pieces (and inline notes) into one string. */
  join(parts: readonly Part[]): string {
    let s = ""
    let prev: PdfTextPiece | null = null
    let mark: PdfTextPiece | null = null
    let pendingBreak = false
    for (const it of parts) {
      if (!isPiece(it)) {
        // the note sits right after its word, as the Word import puts it
        s = s.replace(/\s+$/, "") + it.note
        if (it.eol && !/\s$/.test(s)) s += " "
        prev = null
        mark = null
        pendingBreak = false
        continue
      }
      if (it.s) {
        if (pendingBreak) {
          pendingBreak = false
          s = this.joinHyphen(s, it.s).slice(0, -it.s.length || undefined)
        } else if (prev && prev.w > 0 && it.w > 0 && !it.cont && !/\s$/.test(s) && !/^\s/.test(it.s) && !(mark && marksOnNext(mark, prev, it))) {
          // Two pieces on one baseline with a visible gap, in either reading
          // direction, and no space between them: one space.
          const h = Math.max(it.h, prev.h, 1)
          const gap = gapBetween(prev, it)
          if (Math.abs(it.y - prev.y) < 0.3 * h && gap > 0.15 * h) s += " "
        }
        s += it.s
        // AQU-2551 re-review finding 5: a zero-width piece (a shadda drawn on
        // its own) is no position to measure the next gap from
        if (it.w > 0 || !prev) { prev = it; mark = null } else mark = it
      }
      if (it.eol) {
        if (/\p{L}[-­]$/u.test(s)) { pendingBreak = true; continue }
        // A dash attached to its word ("57–") runs on without a space.
        if (/\S[–—]$/u.test(s)) continue
        if (!/\s$/.test(s)) s += " "
      }
    }
    return s
  }
}

