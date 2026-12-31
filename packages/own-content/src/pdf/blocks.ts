/**
 * The paragraphs of a PDF's pages: headings, lists, tables, footnotes at
 * their marks, and what stands at the edges of the pages apart. A page whose
 * program wrote down what its parts are (Word, InDesign, a browser) is read by
 * those tags; any other by its layout: gaps, indents, sizes and looks.
 *
 * Part of the PDF reader Frontier R&D wrote for Aquilla
 * (src/lib/parsers/pdf-blocks.ts), under the MIT license: the notice is in
 * ../usfm/LICENSE-aquilla.txt. The AQU numbers are its own tickets.
 * LangQuest changed it: words the tags leave out are kept, a table keeps its
 * rows, a paragraph says how high it stands, and a numbered heading keeps its number.
 */
import { type InTable, type Box, boxOf as boxOfPieces, type PdfTextPiece, type PdfStructNode, type PdfPageContent, type PdfListItem, type PdfParagraph, type PdfReadResult, type FootnoteMarker, isPiece, type Part, BLOCK_ROLES, HEADING_ROLE, MIN_TAG_COVERAGE, pieceKey, wholeLook, BULLET_START, NUMBER_START, textRuns, repairRtl, lamAlefMarks, type ArabicScript, documentScript, drawnPerGlyph, readingOrder, clean, endsSentence, marksOnNext, TextJoiner } from './text';

// ─── tagged ─────────────────────────────────────────────────────────────────

/** AQU-2680: a paragraph's whole-paragraph bold and italic, from its text pieces. */
interface WholeStyle { bold?: true | undefined; italic?: true | undefined }

function wholeStyle(pieces: readonly PdfTextPiece[]): WholeStyle {
  const visible = pieces.filter((p) => p.s.trim() !== "")
  if (visible.length === 0) return {}
  return {
    ...(visible.every((p) => p.bold) ? { bold: true as const } : {}),
    ...(visible.every((p) => p.italic) ? { italic: true as const } : {}),
  }
}

interface TaggedBlock extends WholeStyle {
  role: string
  text: string
  list?: PdfListItem
  page: number
  /** Index of the block's first drawn piece on its page. */
  order: number
  box: Box
  at?: InTable
  /** LangQuest: words the page draws in a figure. */
  drawing?: true
  /** AQU-2799: the block's pieces, in its text's order. */
  pieces: PdfTextPiece[]
}

interface Coverage { tagged: number; untagged: number }

/** LangQuest: what stands at the edges of the pages, by its identity (runKey), once each. */
type Edges = Map<string, { text: string; page: number }>
const addEdge = (edges: Edges, text: string, page: number) => { const k = runKey(text); if (k && !edges.has(k)) edges.set(k, { text, page }) }


function readTaggedPage(page: PdfPageContent, joiner: TextJoiner, footnote: FootnoteMarker, coverage: Coverage, script: ArabicScript, edges: Edges): TaggedBlock[] {
  // marked-content id → its pieces, in drawing order
  const loose: (PdfTextPiece & { order: number })[] = []
  let edge: PdfTextPiece[] = []
  const endEdge = () => { if (edge.length) addEdge(edges, clean(joiner.join(edge)), page.n); edge = [] }
  const byId = new Map<string, (PdfTextPiece & { order: number })[]>()
  const stack: { id: string | null; tag: string | null }[] = []
  const perGlyph = drawnPerGlyph(page)
  page.items.forEach((it, order) => {
    if (!isPiece(it)) {
      if (it.mc === "begin") stack.push({ id: it.id, tag: it.tag })
      else { if (stack.pop()?.tag === "Artifact") endEdge() }
      return
    }
    let owner: string | null = null
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k]!.id) { owner = stack[k]!.id; break }
    if (owner) {
      const list = byId.get(owner) ?? []
      list.push({ ...repairRtl(it, perGlyph, script), order })
      byId.set(owner, list)
    } else if (stack.some((e) => e.tag === "Artifact")) {
      edge.push(repairRtl(it, perGlyph, script))
    } else {
      coverage.untagged += it.s.trim().length
      // LangQuest: words no tag holds are still read, where they are drawn
      loose.push({ ...repairRtl(it, perGlyph, script), order })
    }
  })
  endEdge()
  const used = new Set<string>()
  let tables = 0, rows = 0, cells = 0
  let at: InTable | undefined
  const blocks: TaggedBlock[] = []
  let cur: { role: string; parts: Part[]; list?: PdfListItem } | null = null
  /** AQU-2680: how many lists (L) the walk is inside. */
  let listDepth = 0

  const contentOf = (node: PdfStructNode): Part[] => {
    const out: Part[] = []
    for (const c of node.children ?? []) {
      if (c.type === "content" && c.id) { out.push(...(byId.get(c.id) ?? [])); used.add(c.id) }
      else if (!c.type) out.push(...contentOf(c))
    }
    return out
  }
  const flush = () => {
    if (!cur) return
    const text = clean(joiner.join(cur.parts))
    const pieces = cur.parts.filter((p): p is PdfTextPiece & { order: number } => isPiece(p) && p.s.trim() !== "")
    if (text && pieces.length) {
      blocks.push({ role: cur.role, text, page: page.n, order: Math.min(...pieces.map((p) => p.order)), box: boxOfPieces(pieces), ...(at ? { at } : {}), ...(cur.list ? { list: cur.list } : {}), ...wholeStyle(pieces), pieces: cur.parts.filter(isPiece) })
    }
    cur = null
  }
  // A Note is a footnote only when it looks like one: its text starts with a
  // number and it holds no list, heading or table (Word also wraps linked
  // heading lists in Note; those are read as ordinary content).
  const hasStructure = (n: PdfStructNode): boolean =>
    (n.children ?? []).some((k) => !k.type && (/^(L|LI|H[1-6]?|Table)$/.test(k.role ?? "") || hasStructure(k)))

  const visit = (node: PdfStructNode, inBlock: boolean): void => {
    for (const c of node.children ?? []) {
      if (c.type === "content") {
        if (!c.id) continue
        used.add(c.id)
        const pieces = byId.get(c.id) ?? []
        if (cur) cur.parts.push(...pieces)
        else if (joiner.join(pieces).trim()) cur = { role: "P", parts: [...pieces] }
        continue
      }
      if (c.type) continue // an annotation or object reference
      const role = c.role ?? ""
      if (role === "Artifact") { contentOf(c); continue }
      if (role === "Figure") {
        const drawn = contentOf(c).filter((p): p is PdfTextPiece & { order: number } => isPiece(p) && p.s.trim() !== "")
        const text = clean(joiner.join(drawn))
        if (text) blocks.push({ role: "Figure", drawing: true, text, page: page.n, order: Math.min(...drawn.map((p) => p.order)), box: boxOfPieces(drawn), pieces: drawn })
        continue
      }
      if (role === "Table" || role === "TR") {
        const outer = at
        const table = role === "Table" || !at ? `${page.n}.${++tables}` : at.table
        at = { table, row: role === "TR" ? `${page.n}.${++rows}` : "", cell: 0 }
        visit(c, inBlock)
        at = outer
        continue
      }
      if (role === "Lbl") {
        // AQU-2680: the label is dropped from the text, but says whether the
        // item is numbered ("1.", "iv)", "(a)") or bulleted ("•", "o", "–").
        const labelParts = contentOf(c).filter((p): p is PdfTextPiece & { order: number } => isPiece(p) && p.s.trim() !== "")
        const label = clean(joiner.join(labelParts))
        if (cur?.list && label) {
          // review finding 1: the label's place on the page gives the depth
          const rtl = labelParts.some((p) => p.dir === "rtl")
          const indent = rtl ? page.box.x1 - Math.max(...labelParts.map((p) => p.x + p.w)) : Math.min(...labelParts.map((p) => p.x)) - page.box.x0
          cur.list = { ...cur.list, kind: listKind(label), label, indent: Math.round(indent * 10) / 10 }
        }
        continue
      }
      if (role === "L") {
        listDepth++
        visit(c, inBlock)
        listDepth--
        continue
      }
      if (role === "Note") {
        const noteParts = contentOf(c)
        const raw = joiner.join(noteParts)
        if (hasStructure(c) || !/^\s*\d/.test(raw)) {
          // not a footnote: read what it holds as ordinary content
          visit(c, inBlock)
          continue
        }
        const note = clean(raw).replace(/^\d+\s*/, "")
        if (cur) {
          // drop the reference mark: a digits-only piece, or digits at the end
          // of the piece just before the note; the note takes the mark's line end
          let eol = false
          for (let k = cur.parts.length - 1; k >= 0; k--) {
            const it = cur.parts[k]
            if (!isPiece(it!) || !it.s.trim()) continue
            eol = it.eol
            cur.parts[k] = { ...it, eol: false, s: /^\s*\d{1,3}\s*$/.test(it.s) ? "" : it.s.replace(/(\D)\d{1,3}$/, "$1") }
            break
          }
          cur.parts.push({ note: footnote(note), eol })
        } else if (note) {
          const noted = noteParts.filter((p): p is PdfTextPiece & { order: number } => isPiece(p))
          blocks.push({ role: "P", text: note, page: page.n, order: Math.min(...noted.map((p) => p.order)), box: boxOfPieces(noted), pieces: [] })
        }
        continue
      }
      if (BLOCK_ROLES.has(role)) {
        const outer = cur?.role
        const outerList = cur?.list
        // review finding 4: LI > Lbl + LBody > P: the item's first paragraph,
        // opened before the item has any text, is the list item
        const takesList = role !== "LI" && outer === "LI" && outerList !== undefined
          && !cur!.parts.some((p) => isPiece(p) && p.s.trim() !== "")
        flush()
        const outerCell = at
        if (at && (role === "TD" || role === "TH")) at = { ...at, cell: ++cells }
        const list = role === "LI" ? { kind: "none" as const, level: Math.min(8, Math.max(0, listDepth - 1)) } : takesList ? outerList : undefined
        cur = { role, parts: [], ...(list ? { list } : {}) }
        visit(c, true)
        flush()
        at = outerCell
        if (outer && inBlock) cur = { role: outer, parts: [], ...(outerList && !takesList ? { list: outerList } : {}) }
        continue
      }
      visit(c, inBlock)
    }
  }
  if (page.tree) visit(page.tree, false)
  flush()
  // How much of the page's text the tags reach (dropped labels, figures and
  // artifacts count as reached: the tags placed them).
  for (const [id, pieces] of byId) {
    const chars = pieces.reduce((n, p) => n + p.s.trim().length, 0)
    if (used.has(id)) coverage.tagged += chars
    else { coverage.untagged += chars; loose.push(...pieces) }
  }
  // LangQuest: words no tag of the tree reaches, a paragraph for each stretch
  // of them drawn together, so none is lost on a page read by its tags
  loose.sort((a, b) => a.order - b.order)
  for (let from = 0; from < loose.length;) {
    let to = from + 1
    while (to < loose.length && loose[to]!.order <= loose[to - 1]!.order + 3) to++
    const pieces = loose.slice(from, to)
    const text = clean(joiner.join(pieces))
    if (text) blocks.push({ role: "Loose", text, page: page.n, order: pieces[0]!.order, box: boxOfPieces(pieces), pieces })
    from = to
  }
  // The tags say what a paragraph is; the page's drawing order says where it goes.
  return blocks.sort((a, b) => a.order - b.order)
}

/** AQU-2680: a list label that counts (digits, or a letter or roman numeral
 *  with its "." or ")") marks a numbered item; anything else is a bullet. */
function listKind(label: string): PdfListItem["kind"] {
  return /^\(?(\d+(\.\d+)*[.)]?|[a-z][.)]|[ivxlcdm]+[.)])$/i.test(label.trim()) ? "number" : "bullet"
}

function headingContext(role: string): string | null {
  if (!HEADING_ROLE.test(role)) return null
  if (role === "Title") return "Title"
  return role === "H" ? "Heading" : `Heading ${role.slice(1)}`
}

/** One page's block, from either reader. */
interface PageBlock extends WholeStyle {
  text: string
  page: number
  heading: string | null
  list?: PdfListItem
  /** Ordinary body text, which page continuation may join. */
  body: boolean
  box: Box
  at?: InTable | undefined
  drawing?: true | undefined
  contents?: true | undefined
  /** The layout reader's text size; null from the tags. */
  size: number | null
  /** AQU-2799: the block's pieces, in its text's order. */
  pieces?: PdfTextPiece[] | undefined
}

/** Page continuation: the first body paragraph of a page continues the last
 *  one of the previous page when that one stopped mid-sentence. A paragraph
 *  may run over any number of pages; a word hyphenated across the page break
 *  is joined by the spacing rule. The layout reader only joins text of one
 *  size, so a heading set larger at a page's top never runs into the
 *  paragraph before it. */
function continueAcrossPages(pages: readonly PageBlock[][], joiner: TextJoiner): (PdfParagraph & { pieces?: PdfTextPiece[] })[] {
  const out: (PageBlock & { endPage: number })[] = []
  for (const blocks of pages) {
    blocks.forEach((b, i) => {
      const prev = out[out.length - 1]
      // AQU-2680 review finding 3: a list item with no label at the top of a
      // page is the rest of the previous page's last item
      const restOfItem = i === 0 && prev?.list !== undefined && b.list !== undefined && !b.list.label && b.page === prev.endPage + 1
      if (
        // AQU-2799: a list item at a page's top starts its own item
        restOfItem || (i === 0 && prev && prev.body && b.body && !b.list && b.page === prev.endPage + 1
        && (prev.size === null || b.size === null || prev.size === b.size)
        && !endsSentence(prev.text))
      ) {
        const joined = /\p{L}[-\u00ad]$/u.test(prev.text) ? joiner.joinHyphen(prev.text, b.text)
          : /\S[–—]$/u.test(prev.text) ? prev.text + b.text
          : `${prev.text} ${b.text}`
        // AQU-2680: the joined paragraph is bold (italic) only if both halves are
        out[out.length - 1] = { ...prev, text: clean(joined), endPage: b.page, bold: prev.bold && b.bold, italic: prev.italic && b.italic,
          pieces: prev.pieces && b.pieces ? [...prev.pieces, ...b.pieces] : prev.pieces }
        return
      }
      out.push({ ...b, endPage: b.page })
    })
  }
  return out.map((b) => ({
    text: b.text, heading: b.heading, page: b.page, box: b.box, notes: [], ...(b.contents ? { contents: true as const } : {}), ...(b.at?.row ? { at: b.at } : {}), ...(b.drawing ? { drawing: true as const } : {}),
    ...(b.list ? { list: b.list } : {}), ...(b.bold ? { bold: true as const } : {}), ...(b.italic ? { italic: true as const } : {}),
    ...(b.pieces ? { pieces: b.pieces } : {}),
  })).filter((p) => p.text)
}

/** The tagged reader's blocks for one page, and whether its tags reach the
 *  page's text (MIN_TAG_COVERAGE). */
function taggedPageBlocks(page: PdfPageContent, joiner: TextJoiner, footnote: FootnoteMarker, script: ArabicScript, edges: Edges): { blocks: PageBlock[]; byTags: boolean } {
  if (!page.tree || (page.tree.children?.length ?? 0) === 0) return { blocks: [], byTags: false }
  const coverage: Coverage = { tagged: 0, untagged: 0 }
  const blocks = readTaggedPage(page, joiner, footnote, coverage, script, edges).map((b): PageBlock => {
    const heading = headingContext(b.role)
    return { text: b.text, page: b.page, heading, body: b.role === "P" && !b.at, size: null, box: b.box, at: b.at, drawing: b.drawing, contents: b.role === "TOCI" || undefined, ...(b.list ? { list: b.list } : {}), bold: b.bold, italic: b.italic, pieces: b.pieces }
  })
  const total = coverage.tagged + coverage.untagged
  return { blocks, byTags: blocks.length > 0 && total > 0 && coverage.tagged / total >= MIN_TAG_COVERAGE }
}

// ─── layout ─────────────────────────────────────────────────────────────────

interface Line {
  y: number
  x: number
  right: number
  h: number
  size: number
  sizeChars: Map<number, number>
  text: string
  prev: (PdfTextPiece & { sup: boolean }) | null
  /** A zero-width piece after `prev`, if any (see marksOnNext). */
  mark: PdfTextPiece | null
  /** The last piece that is not one of pdf.js's zero-height spaces. */
  lastReal: PdfTextPiece | null
  /** Letters in right-to-left pieces minus the others: the line reads
   *  right to left when positive. */
  rtlBalance: number
  rtl: boolean
  /** AQU-2680: every visible piece of the line is bold (italic). */
  bold: boolean
  italic: boolean
  /** AQU-2799: the line's pieces, in order. */
  pieces: PdfTextPiece[]
  /** AQU-2799: the last piece with ink (not a space). */
  lastInk: PdfTextPiece | null
  /** AQU-2799: some ink sits off the line's baseline (a
   *  raised verse or footnote number), so its spacing is not the lines'. */
  raised: boolean
  /** AQU-2799: the whole line's look (see wholeLook), with
   *  "c" for a line of capitals drawn at two sizes (small caps). */
  look: string
}

// Private-use sentinels around a raised footnote number in a line.
const MARK_OPEN = "\u0001"
const MARK_CLOSE = "\u0002"

function layoutLines(page: PdfPageContent, script: ArabicScript): Line[] {
  const lines: Line[] = []
  let cur: Line | null = null
  const perGlyph = drawnPerGlyph(page)
  for (const raw of page.items) {
    if (!isPiece(raw) || !raw.s) continue
    if (Math.abs(raw.b) > 0.01) continue // rotated text is not reading text
    const it = repairRtl(raw, perGlyph, script)
    const h = Math.max(it.h, 1)
    // gap to the previous piece, reading left-to-right or right-to-left
    const gap: number = cur?.prev ? Math.max(it.x - (cur.prev.x + cur.prev.w), cur.prev.x - (it.x + it.w)) : 0
    // A new line: the baseline moved, or a wide jump sideways (a table cell,
    // a second column). pdf.js's own end-of-line flags are not trusted, so a
    // raised superscript stays on its line. AQU-2551 re-review finding 4: the
    // jump is measured for right-to-left pieces too, so a Hebrew or Arabic
    // table splits into its cells (it skipped them, and a right-to-left table
    // came in as one paragraph).
    // AQU-2551 review finding 6: the zero-height space pdf.js adds between
    // two pieces is not a position (after a right-to-left run it sits where
    // the run began), so it never starts a line, and a jump is measured from
    // the last real piece before it.
    const zeroSpace = it.h === 0 && !it.s.trim()
    const from = cur?.lastReal ?? null
    const jump = from ? Math.max(it.x - (from.x + from.w), from.x - (it.x + it.w)) : 0
    // AQU-2799: a wide space piece (a typesetter's fill or
    // tab before a flush-right date) is no position either: a jump is also
    // measured from the last ink before it.
    const ink = cur?.lastInk ?? null
    const inkJump = ink && it.s.trim() ? Math.max(it.x - (ink.x + ink.w), ink.x - (it.x + it.w)) : 0
    const newLine = !cur
      || Math.abs(it.y - cur.y) > 0.45 * Math.max(h, cur.h)
      || (!zeroSpace && !it.cont && jump > 3 * h)
      || (!it.cont && inkJump > 3 * h)
    const sup = !!cur && !newLine && h < 0.85 * cur.h && it.y - cur.y > 0.12 * cur.h
    if (newLine || !cur) {
      cur = { y: it.y, x: it.x, right: it.x + it.w, h, size: 0, sizeChars: new Map(), text: "", prev: null, mark: null, lastReal: null, rtlBalance: 0, rtl: false, bold: true, italic: true, pieces: [], lastInk: null, raised: false, look: "" }
      lines.push(cur)
    } else if (!sup && !it.cont && cur.prev && !cur.prev.sup && cur.prev.w > 0 && it.w > 0 && gap > 0.15 * h && !/\s$/.test(cur.text) && !/^\s/.test(it.s) && !(cur.mark && marksOnNext(cur.mark, cur.prev, it))) {
      cur.text += " "
    }
    // re-review finding 5: as in TextJoiner.join, a zero-width piece is not
    // where the next gap is measured from, so it never joins two words
    if (it.w > 0 || !cur.prev) { cur.prev = { ...it, sup }; cur.mark = null } else cur.mark = it
    if (!zeroSpace) {
      cur.lastReal = it
      cur.x = Math.min(cur.x, it.x)
      cur.h = Math.max(cur.h, h)
      // AQU-2799: a line ends at its last ink, not at a wide
      // space after it
      if (it.s.trim()) cur.right = Math.max(cur.right, it.x + it.w)
    }
    cur.pieces.push(it)
    if (it.s.trim()) cur.lastInk = it
    if (sup && /^\s*\d{1,3}\s*$/.test(it.s)) { cur.text += `${MARK_OPEN}${it.s.trim()}${MARK_CLOSE}`; continue }
    cur.text += it.s
    if (it.s.trim()) { cur.bold &&= it.bold === true; cur.italic &&= it.italic === true }
    cur.rtlBalance += (it.dir === "rtl" ? 1 : -1) * (it.s.match(/\p{L}/gu)?.length ?? 0)
    const k = Math.round(h * 2) / 2
    cur.sizeChars.set(k, (cur.sizeChars.get(k) ?? 0) + it.s.replace(/\s/g, "").length)
  }
  for (const l of lines) {
    let best = 0, bestCount = -1
    for (const [size, count] of l.sizeChars) if (count > bestCount) { best = size; bestCount = count }
    l.size = best
    l.rtl = l.rtlBalance > 0
    l.text = l.text.replace(/\s+/g, " ").trim()
    const inked = l.pieces.filter((p) => p.s.trim())
    l.raised = inked.some((p) => Math.abs(p.y - l.y) > 0.12 * l.h)
    l.look = drawnSmallCaps(l.text, inked) ? "c" : wholeLook(inked)
  }
  return lines.filter((l) => l.text)
}

/** AQU-2799: small caps drawn as capitals at two sizes (a full-size capital,
 *  smaller ones for the lower case): the line has no lower-case letter, three
 *  or more capitals, and its capitals come at two heights a set ratio apart. */
function drawnSmallCaps(text: string, inked: readonly PdfTextPiece[]): boolean {
  if (/\p{Ll}/u.test(text) || (text.match(/\p{Lu}/gu)?.length ?? 0) < 3) return false
  const heights = inked.filter((p) => /\p{Lu}/u.test(p.s)).map((p) => p.h).filter((h) => h > 0)
  if (heights.length < 2) return false
  const ratio = Math.min(...heights) / Math.max(...heights)
  return ratio >= 0.6 && ratio <= 0.9
}

/** A running line's identity: digits as #, accents folded, spaces collapsed. */
const runKey = (t: string) =>
  // eslint-disable-next-line no-control-regex -- U+0001 / U+0002 are MARK_OPEN / MARK_CLOSE, the footnote-mark sentinels
  t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[\u0001\u0002]/g, "").replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase()

/** The most common value; on a tie the smallest (the outermost edge). */
const mostCommon = (values: number[]): number | null => {
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: number | null = null, bestCount = 0
  for (const [v, c] of counts) if (c > bestCount || (c === bestCount && best !== null && v < best)) { best = v; bestCount = c }
  return best
}

/** AQU-2551 review finding 5: a line's start and end edges in its reading
 *  direction. A right-to-left line starts at its right edge, so its edges are
 *  measured mirrored (negated): a right indent is then an indent, and a line
 *  that stops short on the left is short, by the same tests as left to right. */
const lineStart = (l: Line) => (l.rtl ? -l.right : l.x)
const lineEnd = (l: Line) => (l.rtl ? -l.x : l.right)

/** A page number: digits, or a Roman numeral ("civil" is not one). */
const PAGE_NUMBER = /^(?:page\s*)?(?:\d+|(?=[ivxlcdm]+$)m{0,4}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3}))$/i

/** A label beside its text: a list number or letter ("1.", "(a)", "iv."),
 *  a bullet, or a short term (up to four words) ending in a colon or dash. */
const LABEL = /^(?:[•●▪◦○■➢✓\uE000-\uF8FF\-–]|\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,6})[.)]|[^\s:–—-]+(?: [^\s:–—-]+){0,3} ?[:–—-])$/iu

/** The layout reader's blocks, page by page, before page continuation. */
function layoutPageBlocks(pages: readonly PdfPageContent[], joiner: TextJoiner, footnote: FootnoteMarker, script: ArabicScript, running: (text: string, page: number) => void): PageBlock[][] {
  const pagesLines = pages.map((p) => layoutLines(p, script))
  // LangQuest: words set at an angle (a watermark, a title up the side) are no paragraph, and are kept apart
  pages.forEach((p, i) => {
    const turned = p.items.filter((it): it is PdfTextPiece => isPiece(it) && Math.abs(it.b) > 0.01 && it.s.trim() !== "")
    if (turned.length) running(clean(joiner.join(turned)), i)
  })
  // repeated top/bottom lines: running headers, footers, page numbers
  const inBand = (l: Line, p: PdfPageContent) => {
    const tenth = (p.box.y1 - p.box.y0) * 0.1
    return l.y > p.box.y1 - tenth || l.y < p.box.y0 + tenth
  }
  const seen = new Map<string, number>()
  pagesLines.forEach((lines, i) => {
    for (const l of lines) if (inBand(l, pages[i]!)) seen.set(runKey(l.text), (seen.get(runKey(l.text)) ?? 0) + 1)
  })
  const minRepeat = Math.min(3, pages.length)
  const isRunning = (l: Line, p: PdfPageContent) =>
    inBand(l, p) && ((pages.length > 1 && (seen.get(runKey(l.text)) ?? 0) >= minRepeat) || PAGE_NUMBER.test(l.text))
  // body size: the size carrying the most characters
  const sizeChars = new Map<number, number>()
  for (const lines of pagesLines) for (const l of lines) sizeChars.set(l.size, (sizeChars.get(l.size) ?? 0) + l.text.length)
  let body = 0, bodyChars = -1
  for (const [size, chars] of sizeChars) if (chars > bodyChars) { body = size; bodyChars = chars }

  const perPage = pagesLines.map((lines, i): (PageBlock & { headingBy?: "size" | "caps" })[] => {
    const p = pages[i]
    const kept = lines.filter((l) => { const edge = isRunning(l, p!); if (edge) running(l.text, i); return !edge })
    // the column box, per reading direction: the edge most body lines start
    // at, and the edge most reach
    const bodyLines = kept.filter((l) => l.size === body)
    const columnBox = (rtl: boolean) => {
      const lines = bodyLines.filter((l) => l.rtl === rtl)
      const start = mostCommon(lines.map((l) => Math.round(lineStart(l)))) ?? (rtl ? -p!.box.x1 : 0)
      const ends = lines.map(lineEnd).sort((a, b) => a - b)
      const end = ends.length ? ends[Math.floor(ends.length * 0.9)] : rtl ? -p!.box.x0 : p!.box.x1
      return { start, end }
    }
    const boxes = { ltr: columnBox(false), rtl: columnBox(true) }
    const boxOf = (l: Line) => (l.rtl ? boxes.rtl : boxes.ltr)
    const pitch = new Map<number, number[]>()
    for (let k = 1; k < kept.length; k++) {
      const a = kept[k - 1], b = kept[k]
      if (a!.size !== b!.size) continue
      const g = Math.round((a!.y - b!.y) * 2) / 2
      if (g > 0) pitch.set(a!.size, [...(pitch.get(a!.size) ?? []), g])
    }
    const lead = (size: number) => {
      const g = [...(pitch.get(size) ?? [])].sort((x, y) => x - y)
      return g.length ? g[Math.floor(g.length * 0.3)] : size * 1.2
    }
    // AQU-2551 review finding 8: lines drawn one after another on the same
    // baseline are a table row's cells (a wide jump sideways split them).
    // Each cell is its own paragraph, row by row, as the Word import gives a
    // table; before this a table came in as one paragraph.
    const sameBaseline = (a: Line, b: Line) => Math.abs(a.y - b.y) < 0.45 * Math.max(a.h, b.h)
    // AQU-2551 re-review finding 3: a label beside its text (a list's number
    // in its own margin column, a glossary's term) is two lines on one
    // baseline too. Lines are cells only when two or more rows in a row share
    // their column starts: two of their starts line up, in reading direction.
    const rows: Line[][] = []
    const rowOf = kept.map((l, k) => {
      if (k > 0 && sameBaseline(kept[k - 1]!, l)) rows[rows.length - 1]!.push(l)
      else rows.push([l])
      return rows.length - 1
    })
    // AQU-2551 check of fix 2: a row of two lines whose first (in reading
    // direction) is a label (a list number, or a short term ending in a colon
    // or dash) is a label and its text, never table cells, even when the
    // next item's row lines up with it (one-line list items, a glossary).
    const labelRow = (r: Line[]) => r.length === 2 && LABEL.test([...r].sort((x, y) => lineStart(x) - lineStart(y))[0]!.text)
    const shareStarts = (a: Line[], b: Line[]) => {
      if (a.length < 2 || b.length < 2 || labelRow(a) || labelRow(b)) return false
      const tol = 0.3 * Math.max(...a.map((l) => l.size), ...b.map((l) => l.size))
      return a.filter((x) => b.some((y) => Math.abs(lineStart(x) - lineStart(y)) <= tol)).length >= 2
    }
    // LangQuest: a cell of more than one line. Its later lines stand alone
    // under a column that is not the first, so they are that cell's, and the
    // rows above and below them are still neighbours.
    const runsOnFrom = new Map<number, Line>()
    let above = -1
    rows.forEach((r, i) => {
      const l = r[0]!
      const last = i ? rows[i - 1]!.at(-1)! : undefined
      const columns = above < 0 || r.length > 1 || labelRow(rows[above]!) ? [] : [...rows[above]!].sort((x, y) => lineStart(x) - lineStart(y)).slice(1)
      const column = last && last.y - l.y > 0 && last.y - l.y < 1.8 * l.size ? columns.find((c) => Math.abs(lineStart(c) - lineStart(l)) <= 0.3 * l.size) : undefined
      if (column) runsOnFrom.set(i, column)
      else above = r.length > 1 ? i : -1
    })
    const beside = (i: number, step: number) => { let k = i + step; while (runsOnFrom.has(k)) k += step; return rows[k] }
    const inTable = rows.map((r, i) => !runsOnFrom.has(i) && [beside(i, -1), beside(i, 1)].some((o) => o && shareStarts(o, r)))
    const headRow = (i: number) => { let k = i; while (runsOnFrom.has(k)) k--; return k }
    const tableRow = rows.map((_, i) => inTable[headRow(i)]!)
    const isCell = kept.map((_, k) => tableRow[rowOf[k]!])
    // AQU-2799: a part of a line set flush with the column's
    // end after a wide gap (a date beside a title) is its own paragraph, and
    // the line after it starts another.
    const flushEnd = kept.map((l, k) => {
      if (k === 0 || isCell[k] || !sameBaseline(kept[k - 1]!, l) || LABEL.test(kept[k - 1]!.text)) return false
      const box = boxOf(l)
      return lineEnd(l) >= box.end! - l.size && lineStart(l) - lineEnd(kept[k - 1]!) > 3 * l.size
    })
    const blocks: { lines: Line[]; size: number; topY: number }[] = []
    let blk: { lines: Line[]; size: number; topY: number } | null = null
    let prev: Line | null = null
    for (const [k, l] of kept.entries()) {
      let brk = !blk || !prev || isCell[k] || isCell[k - 1]
      if (!brk && prev) {
        const gap = prev.y - l.y
        const sizeChange = Math.abs(l.size - prev.size) > 0.12 * Math.max(l.size, prev.size)
        const newColumn = gap < -1
        // a paragraph cut by a column foot mid-sentence runs on at the next column's top
        const runsOn = newColumn && l.size === prev.size && !endsSentence(prev.text)
        const bigGap = gap > lead(l.size)! * 1.3 || (newColumn && !runsOn)
        const startsItem = (BULLET_START.test(l.text) || /^([\-–]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s/.test(l.text))
        // a first-line indent after a line that stopped short (a hanging
        // indent's run-on lines follow a FULL line, so they stay together)
        const box = boxOf(l), prevBox = boxOf(prev)
        const prevWidth = prevBox.end! - prevBox.start
        const prevShort = lineEnd(prev) < prevBox.end! - 0.05 * prevWidth
        const indentIn = lineStart(l) - box.start > 0.8 * l.size && lineStart(prev) - prevBox.start < 0.3 * l.size && prevShort
        const shortPrev = lineEnd(prev) < prevBox.end! - 0.12 * prevWidth && endsSentence(prev.text)
        const tocPrev = /\.{4,}\s*\d+$/.test(prev.text)
        // re-review finding 3: a label on its text's baseline ("1.", a
        // glossary's term) runs on into its text, whatever it ends with
        const label = sameBaseline(prev, l)
        // a label row (see labelRow) starts its own item
        brk = !label && (sizeChange || bigGap || startsItem || labelRow(rows[rowOf[k]!]!) || indentIn || shortPrev || tocPrev)
        if (!brk) {
          // AQU-2799: a line wholly in one look beside a line in another, a
          // gap a little wider than the lines' own spacing (between lines
          // with nothing raised), and a flush-end part of a line
          // review: only after a line that stops short (a title, a name), or
          // before a short line in one look that does not carry on the look
          // the line before ends in (a bold title after a full line), so a
          // full line wholly in italic inside a paragraph stays in it; and a
          // gap only after a line that ends a sentence or stops short, so a
          // page whose other lines sit tighter splits no paragraph
          const short = lineEnd(l) < box.end! - 0.05 * (box.end! - box.start)
          const carriesOn = prev.lastInk !== null && pieceKey(prev.lastInk) === l.look
          const lookChange = !label && (prevShort || (short && !carriesOn)) && prev.look !== l.look && [prev.look, l.look].some((x) => x !== "" && x !== "mixed")
          const wideGap = !label && (prevShort || endsSentence(prev.text)) && !prev.raised && !l.raised && l.size === prev.size && gap > lead(l.size)! * 1.15
          brk = lookChange || wideGap || flushEnd[k] || flushEnd[k - 1]
        }
      }
      if (brk || !blk) {
        blk = { lines: [], size: l.size, topY: l.y }
        blocks.push(blk)
      }
      blk.lines.push(l)
      prev = l
    }
    /* eslint-disable no-control-regex -- U+0001 / U+0002 are MARK_OPEN / MARK_CLOSE, the footnote-mark sentinels */
    // footnotes: small-type blocks below the last body-size line, starting with a number
    const lastBodyY = Math.min(...bodyLines.map((l) => l.y), Infinity)
    const built = blocks.map((b, n) => {
      let text = clean(b.lines.reduce((s, l) => (/\p{L}[-­]$/u.test(s) ? joiner.joinHyphen(s, l.text) : /\S[–—]$/u.test(s) ? s + l.text : `${s} ${l.text}`), ""))
      const raw = text
      text = text.replace(BULLET_START, "").trimStart()
      const isNote = b.size < body * 0.92 && b.topY < lastBodyY && /^\u0001?\d/.test(text)
      const style: WholeStyle = {
        ...(b.lines.every((l) => l.bold) ? { bold: true as const } : {}),
        ...(b.lines.every((l) => l.italic) ? { italic: true as const } : {}),
      }
      // AQU-2799: a list item, its label dropped from the
      // text and kept, as a tagged list's is
      const list = !isNote ? layoutListItem(b, raw, blocks[n - 1], blocks[n + 1], p!) : undefined
      if (list?.kind === "number") text = text.replace(NUMBER_START, "")
      const headingBy = !isNote && !list ? layoutHeading(b, raw, body) : undefined
      const k = kept.indexOf(b.lines[0]!)
      const row = rowOf[k]!, column = runsOnFrom.get(row)
      const at = isCell[k] ? { table: `${p!.n}`, row: `${p!.n}.${headRow(row)}`, cell: column ? kept.indexOf(column) : k } : undefined
      return { text, size: b.size, box: boxOfPieces(b.lines.flatMap((l) => l.pieces)), contents: b.lines.every((l) => /\.{4,}\s*\d+$/.test(l.text)) || undefined, at, footnote: isNote, used: false, style, list, headingBy, pieces: b.lines.flatMap((l) => l.pieces) }
    })
    // put each footnote at its mark, as the Word import does
    const notes = new Map<string, (typeof built)[number] & { body: string }>()
    for (const b of built) if (b.footnote) {
      const m = /^\u0001?(\d+)\u0002?\s*([\s\S]*)$/.exec(b.text)
      if (m) notes.set(m[1]!, Object.assign(b, { body: m[2]!.replace(/[\u0001\u0002]/g, "") }))
    }
    for (const b of built) if (!b.footnote) {
      // the note sits right after its word, as the Word import puts it
      b.text = b.text.replace(/(\s*)\u0001(\d+)\u0002/g, (_m, space: string, n: string) => {
        const note = notes.get(n)
        if (!note) return `${space}${n}`
        note.used = true
        return footnote(note.body)
      })
    }
    return built
      .filter((b) => !(b.footnote && b.used))
      .map((b) => ({
        text: b.text.replace(/\u0001(\d+)\u0002/g, "$1"), page: p!.n, heading: null, body: !b.footnote && !b.headingBy && !b.at, size: b.size, box: b.box, at: b.at, contents: b.contents, ...b.style,
        ...(b.list ? { list: b.list } : {}), ...(b.headingBy ? { headingBy: b.headingBy } : {}), ...(b.pieces ? { pieces: b.pieces } : {}),
      }))
      .filter((b) => b.text)
    /* eslint-enable no-control-regex */
  })
  // AQU-2799: heading levels, for the whole document: the larger the text,
  // the higher the level; small-caps headings come after the sized ones.
  const sizes = [...new Set(perPage.flat().filter((b) => b.headingBy === "size").map((b) => b.size!))].sort((a, b) => b - a)
  return perPage.map((blocks) => blocks.map(({ headingBy, ...b }) => {
    if (!headingBy) return b
    const level = headingBy === "size" ? sizes.indexOf(b.size!) + 1 : sizes.length + 1
    return { ...b, heading: `Heading ${Math.min(6, level)}` }
  }))
}

/** AQU-2799: a layout block's list item. A bullet glyph starts a bullet item.
 *  A number or letter ("1.", "a)") starts a numbered item when the item is
 *  set in from the column, hangs its later lines under its text, stands in
 *  its own label column, or sits among other numbered items at its start.
 *  The label's place on the page gives its depth (listLevelsByIndent). */
function layoutListItem(b: { lines: Line[] }, raw: string, before: { lines: Line[] } | undefined, after: { lines: Line[] } | undefined, page: PdfPageContent): PdfListItem | undefined {
  const [first, second] = b.lines
  const indent = Math.round((first!.rtl ? page.box.x1 - first!.right : first!.x - page.box.x0) * 10) / 10
  if (BULLET_START.test(raw)) return { kind: "bullet", level: 0, label: raw[0]!, indent }
  const label = NUMBER_START.exec(raw)?.[0].trim()
  if (!label) return undefined
  const size = first!.size
  const start = lineStart(first!)
  const numbered = (o: { lines: Line[] } | undefined) =>
    !!o && NUMBER_START.test(o.lines[0]!.text) && Math.abs(lineStart(o.lines[0]!) - start) <= 0.3 * size
  // review: a letter ("a)", "B.") is a list's only beside the letter before
  // or after it, so an entry that starts with an initial ("A. W. Tozer…")
  // is no list item
  const letter = (t: string) => /^\(?([a-z])[.)]\s/i.exec(t)?.[1]!.toLowerCase().charCodeAt(0)
  const own = letter(raw)
  if (own !== undefined) {
    const runsOn = (o: { lines: Line[] } | undefined, step: number) => numbered(o) && letter(o!.lines[0]!.text) === own + step
    return runsOn(before, -1) || runsOn(after, 1) ? { kind: "number", level: 0, label, indent } : undefined
  }
  const hangs = !!second && (Math.abs(first!.y - second.y) < 0.45 * size || lineStart(second) - start >= 0.8 * size)
  return hangs || numbered(before) || numbered(after) ? { kind: "number", level: 0, label, indent } : undefined
}

/** AQU-2799: a layout block that is a heading: at most three short lines of
 *  text clearly larger than the body text, or at most two lines wholly in
 *  small caps. */
function layoutHeading(b: { lines: Line[]; size: number }, raw: string, body: number): "size" | "caps" | undefined {
  // a drop cap (one large letter) is no heading
  if (raw.length > 200 || b.lines.length > 3 || (raw.match(/\p{L}/gu)?.length ?? 0) < 2) return undefined
  if (b.size >= body * 1.25) return "size"
  if (b.lines.length <= 2 && raw.length <= 120 && b.lines.every((l) => l.look.includes("c"))) return "caps"
  return undefined
}

/** LangQuest: the size most of a tagged block's letters have. */
function sizeOf(b: PageBlock): number {
  const sizes = new Map<number, number>()
  for (const p of b.pieces ?? []) sizes.set(Math.round(p.h * 2) / 2, (sizes.get(Math.round(p.h * 2) / 2) ?? 0) + p.s.trim().length)
  return [...sizes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0
}

/** Read the pages' paragraphs. Each page is read by its tags when it has them
 *  and they reach its text, otherwise by its layout, so a page added to a
 *  tagged PDF without tags keeps its text. */
export function pdfPagesToParagraphs(drawn: readonly PdfPageContent[]): PdfReadResult {
  // LangQuest: a note stands in the text as a number between two marks until its paragraph is whole
  const notes: string[] = []
  const footnote: FootnoteMarker = (text) => `\u0003${notes.push(text) - 1}\u0004`
  const script = documentScript(drawn)
  // AQU-2799: lines drawn in visual order (Chrome) put in reading order
  const pages = drawn.map((p) => readingOrder(p, script))
  const joiner = new TextJoiner(pages)
  const edges: Edges = new Map()
  const tagged = pages.map((p) => {
    const own: Edges = new Map()
    const read = taggedPageBlocks(p, joiner, footnote, script, own)
    if (read.byTags) for (const e of own.values()) addEdge(edges, e.text, e.page)
    return read
  })
  // LangQuest: Word tags a title, and a heading that is only bigger words, as
  // a plain paragraph. Bigger than every tagged heading, it is the title; with
  // no tagged heading, each size is a level, as on a page with no tags.
  const byTags = tagged.flatMap((t) => (t.byTags ? t.blocks : []))
  const chars = new Map<number, number>()
  for (const b of byTags) if (!b.heading) chars.set(sizeOf(b), (chars.get(sizeOf(b)) ?? 0) + b.text.length)
  const body = [...chars].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0
  const headed = Math.max(0, ...byTags.filter((b) => b.heading).map(sizeOf))
  const big = (b: PageBlock) => b.body && !b.list && b.text.length <= 200 && sizeOf(b) >= body * 1.25 && sizeOf(b) > headed
  const steps = [...new Set(byTags.filter(big).map(sizeOf))].sort((x, y) => y - x)
  const titled = (blocks: PageBlock[]) => blocks.map((b): PageBlock => (big(b) ? { ...b, body: false, heading: headed ? "Title" : `Heading ${Math.min(6, steps.indexOf(sizeOf(b)) + 1)}` } : b))
  const anyTags = tagged.some((t) => t.byTags)
  const layout = anyTags && tagged.every((t) => t.byTags) ? null : layoutPageBlocks(pages, joiner, footnote, script, (text, i) => { if (!tagged[i]!.byTags) addEdge(edges, text, pages[i]!.n) })
  const perPage = pages.map((_, i) => (tagged[i]!.byTags ? titled(tagged[i]!.blocks) : layout![i]!))
  const paragraphs = listLevelsByIndent(continueAcrossPages(perPage!, joiner).map(({ pieces, ...p }): PdfParagraph => {
    const own: string[] = []
    const bare = clean(p.text.replace(/\s*\u0003(\d+)\u0004/g, (_m, c: string) => { own.push(lamAlefMarks(notes[Number(c)] ?? "")); return "" }))
    const text = lamAlefMarks(bare)
    // AQU-2799: bold and italic words. Review: matched to the pieces before
    // the lam-alef repair moves a vowel, which the pieces do not have there;
    // looks that no longer join to the text are dropped.
    let runs = pieces ? textRuns(bare, pieces) : undefined
    if (runs && text !== bare) {
      runs = runs.map((r) => ({ ...r, text: lamAlefMarks(r.text) }))
      if (runs.map((r) => r.text).join("") !== text) runs = undefined
    }
    return { ...p, text, notes: own, ...(runs ? { runs } : {}) }
  }))
  return { paragraphs, edges: [...edges.values()] }
}

/** AQU-2680 review finding 1: a list item's depth is where its label sits,
 *  not how its tags nest (Word nests each later list in the previous list's
 *  last item, so the tags' depth creeps). Within a run of list items with no
 *  other paragraph between them, the label indents are ranked, indents within
 *  LIST_INDENT_SAME points of each other counting as one; the nearest the
 *  page's edge is depth 0. Each run ranks its own: Word sets each list at its
 *  own indent, so a later list further in is not deeper. An item with no
 *  label takes the depth of the item before it. */
const LIST_INDENT_SAME = 4
function listLevelsByIndent(paragraphs: PdfParagraph[]): PdfParagraph[] {
  const out = [...paragraphs]
  for (let start = 0; start < out.length; start++) {
    if (!out[start]!.list) continue
    let end = start
    while (end < out.length && out[end]!.list) end++
    const indents = [...new Set(out.slice(start, end).flatMap((p) => (p.list!.indent !== undefined ? [p.list!.indent] : [])))].sort((a, b) => a - b)
    const steps: number[] = []
    for (const x of indents) if (steps.length === 0 || x - steps[steps.length - 1]! > LIST_INDENT_SAME) steps.push(x)
    let level = 0
    for (let k = start; k < end; k++) {
      const { indent, ...list } = out[k]!.list!
      if (indent !== undefined) level = Math.min(8, Math.max(0, steps.filter((step) => step <= indent).length - 1))
      out[k] = { ...out[k]!, list: { ...list, level } }
    }
    start = end - 1
  }
  return out
}
