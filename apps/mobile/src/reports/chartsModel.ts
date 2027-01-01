// Where the words of the report charts go, from the widths they were measured at, so each word shows whole (charts.tsx draws them).

/** The least space between two labels on one line. */
const GAP = 8;

/**
 * How many bars apart the dates under a bar chart stand: 64pt, or more when
 * the widest date (`widest`) needs it. Each date stands in the middle of its
 * bars, but the newest ends at the chart's edge, half a date nearer to the one before.
 */
export function dateStep(group: number, widest: number): number {
  return Math.max(1, Math.ceil(Math.max(64, widest + GAP, 1.5 * widest + GAP + 2 - group / 2) / group));
}

/**
 * Names under a strip, each beginning at its dot, or ending there near the
 * right edge. They take three lines in turn; one that would touch another
 * goes to the next line with room, on a line of its own when none has.
 */
export function nameLines(names: { x: number; width: number }[], width: number): { left: number; line: number }[] {
  const lines: { left: number; right: number }[][] = [[], [], []];
  return names.map(({ x, width: w }, i) => {
    const left = x > width - 120 || x + w > width ? Math.max(0, x - w) : x;
    const free = (line: number) => lines[line]!.every((o) => left >= o.right + GAP || o.left >= left + w + GAP);
    let line = i % 3;
    if (!free(line)) line = lines.findIndex((_, l) => free(l));
    if (line < 0) line = lines.push([]) - 1;
    lines[line]!.push({ left, right: left + w });
    return { left, line };
  });
}
