// Finds the statements in a migration that delete or cut data that is
// already there (docs/decisions/0042-merging-to-main-deploys-the-hosted.md,
// amended 2026-12-22). A merge to main applies each new migration to the
// hosted database at once, and `npm run db:test` starts from an empty one,
// so a delete, a dropped column or a cutting type change passes every test
// and still takes rows from live data. scripts/migrations.test.ts refuses
// such a migration until a developer has read it and signed it with a line
// that SIGNATURE reads.
//
// Only what runs when the migration is applied is read: the top level and
// the bodies of DO blocks. A function's body, a scheduled job's command and
// every quoted string are left out: they run later, as code, and are read
// as code. A statement built at run time (EXECUTE of a string) is not seen.

export type Risk = { kind: string; line: number; text: string };

const KINDS: { kind: string; test: (statement: string) => boolean }[] = [
  { kind: 'deletes rows', test: (s) => /\bdelete\s+from\b/.test(s) },
  { kind: 'empties a table', test: (s) => /^truncate\b/.test(s) },
  { kind: 'drops a table', test: (s) => /\bdrop\s+table\b/.test(s) },
  { kind: 'drops a schema', test: (s) => /\bdrop\s+schema\b/.test(s) },
  {
    kind: 'drops a column',
    test: (s) =>
      /^alter\s+table\b/.test(s) &&
      /\bdrop\s+(?!constraint\b|default\b|not\s+null\b|expression\b|identity\b)(column\b|(if\s+exists\s+)?[\w"]+)/.test(
        s.replace(/^alter\s+table\s+(if\s+exists\s+)?(only\s+)?[\w."]+/, '')
      )
  },
  {
    kind: 'changes a column type',
    test: (s) =>
      /^alter\s+table\b/.test(s) &&
      /\balter\s+(column\s+)?[\w"]+\s+(set\s+data\s+)?type\b/.test(s.replace(/^alter\s+table\s+(if\s+exists\s+)?(only\s+)?[\w."]+/, ''))
  },
  { kind: 'drops with cascade', test: (s) => /\bdrop\b[^,]*\bcascade\b/.test(s.replace(/\bon (delete|update) cascade\b/g, '')) }
];

// Migrations up to this version were applied to the hosted database before
// the rule began (2026-12-22); they are not read again.
export const READ_AFTER = '20261222020000';

// What scripts/migrations.test.ts refuses: each migration after READ_AFTER
// that deletes or cuts data and has no developer's signed line, or one
// signed by a name that is not a developer of the team.
export function unsigned(files: { name: string; sql: string }[], developers: Set<string>): string[] {
  const problems: string[] = [];
  for (const { name, sql } of files) {
    if (name.slice(0, 14) <= READ_AFTER) continue;
    const found = risks(sql);
    if (!found.length) continue;
    const signed = signature(sql);
    const list = found.map((r) => `line ${r.line} ${r.kind}`).join('; ');
    if (!signed) problems.push(`${name}: ${list}, and no developer signed it`);
    else if (!developers.has(signed.name)) problems.push(`${name}: ${list}, signed by "${signed.name}", who is not a developer of the team`);
  }
  return problems;
}

// `-- Signed for data loss by Full Name on 2026-12-22: why the loss is meant.`
export const SIGNATURE = /^--\s*Signed for data loss by ([^\n]+?) on (\d{4}-\d{2}-\d{2}):[ \t]*(\S[^\n]{9,})$/m;

export function signature(sql: string): { name: string; date: string; why: string } | null {
  const m = SIGNATURE.exec(sql);
  return m ? { name: m[1].trim(), date: m[2], why: m[3].trim() } : null;
}

// The SQL with comments, quoted strings and the bodies that do not run now
// blanked to spaces, so each character keeps its place (and its line).
export function runsNow(sql: string): string {
  const out = sql.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      const to = end < 0 ? sql.length : end;
      blank(i, to);
      i = to;
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      const to = end < 0 ? sql.length : end + 2;
      blank(i, to);
      i = to;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c && sql[j + 1] === c) j += 2;
        else if (sql[j] === c) break;
        else j++;
      }
      // An identifier in double quotes keeps its letters: "users" is a name.
      if (c === "'") blank(i, j + 1);
      i = j + 1;
    } else if (c === '$' && /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.test(sql.slice(i))) {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i))![0];
      const end = sql.indexOf(tag, i + tag.length);
      const to = end < 0 ? sql.length : end + tag.length;
      // A DO block runs now; read its body. Anything else (a function's
      // body, a scheduled job's command) runs later.
      const before = sql.slice(0, i).replace(/\s+$/, '').toLowerCase();
      if (/\bdo$/.test(before) || /\bdo\s+language\s+\w+$/.test(before)) {
        blank(i, i + tag.length);
        blank(to - tag.length, to);
        // The body is read for its own statements, comments and strings.
        const inner = runsNow(sql.slice(i + tag.length, to - tag.length));
        for (let k = 0; k < inner.length; k++) out[i + tag.length + k] = inner[k];
      } else blank(i, to);
      i = to;
    } else i++;
  }
  return out.join('');
}

export function risks(sql: string): Risk[] {
  const code = runsNow(sql);
  const found: Risk[] = [];
  let start = 0;
  for (let i = 0; i <= code.length; i++) {
    if (i < code.length && code[i] !== ';') continue;
    const raw = code.slice(start, i);
    const lead = raw.length - raw.trimStart().length;
    const lower = raw.toLowerCase();
    if (lower.trim()) {
      // A DO block's body is many statements, and the words that open a
      // block or a branch (begin, then, else, loop) come before the one
      // after them: each is read from its own start, the last start first.
      const starts = [lead, ...[...lower.matchAll(/\b(?:begin|then|else|loop|do)\s+/g)].map((m) => m.index + m[0].length)].reverse();
      for (const k of KINDS) {
        const at = starts.find((s) => k.test(lower.slice(s).trim().replace(/\s+/g, ' ')));
        if (at === undefined) continue;
        const text = lower.slice(at).trim().replace(/\s+/g, ' ').slice(0, 120);
        found.push({ kind: k.kind, line: sql.slice(0, start + at).split('\n').length, text });
      }
    }
    start = i + 1;
  }
  return found;
}
