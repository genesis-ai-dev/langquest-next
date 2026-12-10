import { readdirSync, readFileSync } from 'node:fs';

// The server's functions that hold a rule or a list per event type
// (validate_payload, event_privilege, _org_event_types, _entity_key,
// _event_files) hand each event to one function per family of events, and a
// migration that changes an event's rule restates only that family's
// functions (docs/decisions/2026-12-10-sql-validation-is-one-function-per-event-family.md).
// Before, each migration restated the whole of one, and two branches that did
// so from the same base each dropped the other's rule when they merged. These
// hold the shape that stops that: none of the five names an event type, each
// asks every family of its own there is, no event type is in two families of
// one, and an event is in the same family in each as in validate_payload.

const dir = new URL('../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

/** Each function, the prefix of its families, and the migration that split it: from it on, it may hold no event type. */
const PARTS = [
  { dispatcher: 'validate_payload', prefix: '_validate_payload_', split: '20261210091800_validation_by_event_family.sql' },
  { dispatcher: 'event_privilege', prefix: '_event_privilege_', split: '20261210091800_validation_by_event_family.sql' },
  { dispatcher: '_org_event_types', prefix: '_org_event_types_', split: '20261210143100_event_lists_by_family.sql' },
  { dispatcher: '_entity_key', prefix: '_entity_key_', split: '20261210143100_event_lists_by_family.sql' },
  { dispatcher: '_event_files', prefix: '_event_files_', split: '20261210143100_event_lists_by_family.sql' }
] as const;
const VALIDATE = PARTS[0].prefix;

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
/** The event types a body names. */
const typesOf = (body: string) => [...new Set([...body.matchAll(EVENT_TYPE)].map((t) => t[1]!))];
/** Each live family function of a prefix, by family name. */
const familiesOf = (prefix: string) => [...live].filter(([name]) => name.startsWith(prefix)).map(([name, d]) => ({ family: name.slice(prefix.length), name, d }));

describe('SQL rules and lists by family of events', () => {
  for (const { dispatcher, prefix, split } of PARTS) {
    it(`${dispatcher} was split in ${split}`, () => {
      expect(files).toContain(split);
    });

    it(`${dispatcher} names no event type: an event's goes in its family's ${prefix}<family>`, () => {
      const restated = definitions.filter((d) => d.name === dispatcher && d.file >= split && typesOf(d.body).length > 0);
      expect(restated.map((d) => `${d.file} restates ${dispatcher} with ${typesOf(d.body).slice(0, 3).join(', ')}…`)).toEqual([]);
    });

    it(`${dispatcher} asks every ${prefix}<family> there is, and only those`, () => {
      const asked = [...live.get(dispatcher)!.body.matchAll(/public\.([a-z0-9_]+)\s*\(/g)].map((m) => m[1]!).filter((n) => n.startsWith(prefix)).sort();
      const families = familiesOf(prefix).map((f) => f.name).sort();
      expect(families.length).toBeGreaterThan(1);
      expect([...new Set(asked)]).toEqual(families);
    });

    it(`no event type is in two ${prefix}<family> functions`, () => {
      const familyOf = new Map<string, string>();
      const twice: string[] = [];
      for (const { name, d } of familiesOf(prefix)) {
        for (const t of typesOf(d.body)) {
          const other = familyOf.get(t);
          if (other) twice.push(`${t}: ${other} and ${name}`);
          familyOf.set(t, name);
        }
      }
      expect(twice).toEqual([]);
    });
  }

  it('an event is in the same family in each as in validate_payload', () => {
    const validatedBy = new Map<string, string>();
    for (const { family, d } of familiesOf(VALIDATE)) for (const t of typesOf(d.body)) validatedBy.set(t, family);
    const astray: string[] = [];
    for (const { prefix } of PARTS.slice(1)) {
      for (const { family, name, d } of familiesOf(prefix)) {
        for (const t of typesOf(d.body)) if (validatedBy.get(t) !== family) astray.push(`${t}: in ${name}, validated in ${validatedBy.get(t) ?? 'none'}`);
      }
    }
    expect(astray).toEqual([]);
  });
});
