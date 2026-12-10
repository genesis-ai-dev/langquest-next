import { readdirSync, readFileSync } from 'node:fs';

// validate_payload and event_privilege hand each event to one function per
// family of events, and a migration that changes an event's rule restates
// only that family's two (docs/decisions/2026-12-10-sql-validation-is-one-function-per-event-family.md).
// Before, each migration restated the whole of both, and two branches that
// did so from the same base each dropped the other's rule when they merged.
// These hold the shape that stops that: the two name no event type, they ask
// every family there is, no event type is in two families, and an event's
// privilege is in the family that validates it.

const dir = new URL('../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
/** The migration that split them; from it on, neither may hold an event type. */
const SPLIT = '20261210091800_validation_by_event_family.sql';

interface Definition { file: string; name: string; body: string }

/** Every `create function public.<name>(…)` in the migrations, in order, with its body; and the names dropped after. */
function readMigrations(): { definitions: Definition[]; live: Map<string, Definition> } {
  const definitions: Definition[] = [];
  const live = new Map<string, Definition>();
  for (const file of files) {
    const text = readFileSync(new URL(file, dir), 'utf8');
    const statement = /create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\(|drop\s+function\s+(?:if\s+exists\s+)?public\.([a-z0-9_]+)/gi;
    for (const m of text.matchAll(statement)) {
      if (m[2]) { live.delete(m[2].toLowerCase()); continue; }
      const tag = /\bas\s+(\$[a-z_]*\$)/i.exec(text.slice(m.index));
      if (!tag) throw new Error(`${file}: no body for ${m[1]}`);
      const start = m.index + tag.index + tag[0].length;
      const end = text.indexOf(tag[1]!, start);
      const d = { file, name: m[1]!.toLowerCase(), body: text.slice(start, end).replace(/--[^\n]*/g, '') };
      definitions.push(d);
      live.set(d.name, d);
    }
  }
  return { definitions, live };
}

const { definitions, live } = readMigrations();
const EVENT_TYPE = /'(v\d+\.[A-Z][A-Za-z]*)'/g;
/** The event types a CASE's `when` lists name. */
const typesOf = (body: string) => [...body.matchAll(/\bwhen\b([^\n]*?)\bthen\b/g)].flatMap((w) => [...w[1]!.matchAll(EVENT_TYPE)].map((t) => t[1]!));

const PARTS = [
  { dispatcher: 'validate_payload', prefix: '_validate_payload_' },
  { dispatcher: 'event_privilege', prefix: '_event_privilege_' }
] as const;

describe('SQL validation by family of events', () => {
  it('starts at the migration that split it', () => {
    expect(files).toContain(SPLIT);
  });

  for (const { dispatcher, prefix } of PARTS) {
    it(`${dispatcher} names no event type: a rule goes in its family's ${prefix}<family>`, () => {
      const restated = definitions.filter((d) => d.name === dispatcher && d.file >= SPLIT && d.body.match(EVENT_TYPE));
      expect(restated.map((d) => `${d.file} restates ${dispatcher} with ${d.body.match(EVENT_TYPE)!.slice(0, 3).join(', ')}…`)).toEqual([]);
    });

    it(`${dispatcher} asks every ${prefix}<family> there is, and only those`, () => {
      const asked = [...live.get(dispatcher)!.body.matchAll(/public\.([a-z0-9_]+)\s*\(/g)].map((m) => m[1]!).filter((n) => n.startsWith(prefix)).sort();
      const families = [...live.keys()].filter((n) => n.startsWith(prefix)).sort();
      expect(families.length).toBeGreaterThan(1);
      expect(asked).toEqual(families);
    });

    it(`no event type is in two ${prefix}<family> functions`, () => {
      const familyOf = new Map<string, string>();
      const twice: string[] = [];
      for (const [name, d] of live) {
        if (!name.startsWith(prefix)) continue;
        for (const t of new Set(typesOf(d.body))) {
          const other = familyOf.get(t);
          if (other) twice.push(`${t}: ${other} and ${name}`);
          familyOf.set(t, name);
        }
      }
      expect(twice).toEqual([]);
    });
  }

  it("an event's privilege is in the family that validates it", () => {
    const validatedBy = new Map<string, string>();
    for (const [name, d] of live) if (name.startsWith('_validate_payload_')) for (const t of typesOf(d.body)) validatedBy.set(t, name.slice('_validate_payload_'.length));
    const astray: string[] = [];
    for (const [name, d] of live) {
      if (!name.startsWith('_event_privilege_')) continue;
      const family = name.slice('_event_privilege_'.length);
      for (const t of typesOf(d.body)) if (validatedBy.get(t) !== family) astray.push(`${t}: privilege in ${family}, validated in ${validatedBy.get(t) ?? 'none'}`);
    }
    expect(astray).toEqual([]);
  });
});
