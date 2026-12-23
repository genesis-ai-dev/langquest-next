import { readdirSync, readFileSync } from 'node:fs';
import { READ_AFTER, risks, signature, unsigned } from './migration-risk';

// Supabase records a migration by the version at the start of its file name
// (supabase_migrations.schema_migrations, primary key version). Two files
// with the same version apply locally one after the other and then fail the
// second insert, which is how a merge of two branches that each added a
// migration at the same minute broke every CI job that starts the stack
// (2026-10-14). The versions must be unique, and in file order.

const dir = new URL('../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const read = (f: string) => readFileSync(new URL(f, dir), 'utf8');

// The team's developers: the people a decision names as its maker.
const decisions = new URL('../docs/decisions/', import.meta.url);
const developers = new Set(
  readdirSync(decisions)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => /^Date: [^·]+· By: ([^·]+?) ·/m.exec(readFileSync(new URL(f, decisions), 'utf8'))?.[1])
    .filter((n): n is string => !!n && /^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(n) && n !== 'Full Name')
);

describe('supabase migrations', () => {
  it('each file starts with a 14-digit version and a name', () => {
    for (const f of files) expect(f, f).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
  });

  it('no two files share a version', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const f of files) {
      const version = f.slice(0, 14);
      const other = seen.get(version);
      if (other) clashes.push(`${other} and ${f}`);
      seen.set(version, f);
    }
    expect(clashes, 'rename the newer one to a later version').toEqual([]);
  });

  // A merge to main applies a new migration to the hosted database at once,
  // and `npm run db:test` starts from an empty one, so a migration that
  // deletes or cuts data passes every other check. It waits until a
  // developer has read it and written, in the file:
  //   -- Signed for data loss by Full Name on YYYY-MM-DD: why the loss is meant.
  // An agent never writes that line: it asks the developer
  // (CONTRIBUTING.md, Database changes;
  // docs/decisions/0042-merging-to-main-deploys-the-hosted.md).
  it('a migration that deletes or cuts data carries a developer’s signed line', () => {
    expect(unsigned(files.map((name) => ({ name, sql: read(name) })), developers)).toEqual([]);
  });
});

describe('what deletes or cuts data in a migration', () => {
  const kinds = (sql: string) => risks(sql).map((r) => r.kind);

  it('finds each statement that takes away rows, columns or tables', () => {
    expect(kinds('delete from public.invites;')).toEqual(['deletes rows']);
    expect(kinds("delete from public.invites where created_at < now() - interval '1 year';")).toEqual(['deletes rows']);
    expect(kinds('truncate public.library_documents;')).toEqual(['empties a table']);
    expect(kinds('drop table if exists public.org_lists;')).toEqual(['drops a table']);
    expect(kinds('drop schema v2_import;')).toEqual(['drops a schema']);
    expect(kinds('alter table public.invites drop column note;')).toEqual(['drops a column']);
    expect(kinds('alter table only public.invites drop if exists note;')).toEqual(['drops a column']);
    expect(kinds('alter table public.invites add column kept text, drop note;')).toEqual(['drops a column']);
    expect(kinds('alter table public.invites alter column note type varchar(20);')).toEqual(['changes a column type']);
    expect(kinds('alter table public.invites alter note set data type smallint using note::smallint;')).toEqual(['changes a column type']);
    expect(kinds('drop type public.invite_kind cascade;')).toEqual(['drops with cascade']);
  });

  it('reads a DO block, which runs when the migration is applied', () => {
    const sql = [
      'do $$',
      'declare',
      '  n int := 0;',
      'begin',
      '  if n = 0 then',
      '    alter table public.invites drop column note;',
      '  end if;',
      '  delete from public.org_lists;',
      'end $$;'
    ].join('\n');
    expect(risks(sql).map((r) => [r.line, r.kind])).toEqual([
      [6, 'drops a column'],
      [8, 'deletes rows']
    ]);
    expect(kinds('do language plpgsql $body$ begin truncate public.invites; end $body$;')).toEqual(['empties a table']);
  });

  it('leaves out what runs later, comments, strings and changes that keep the data', () => {
    const sql = [
      '-- delete from public.invites;',
      '/* drop table public.invites; */',
      'create function public.tidy() returns void language sql as $$ delete from public.invites; truncate public.org_lists $$;',
      "select cron.schedule('tidy', '0 3 * * *', $$delete from diag.records where at < now() - interval '30 days'$$);",
      "comment on table public.invites is 'rows we delete after a year; drop table never';",
      'create table public.kept (id uuid primary key, invite_id text references public.invites (id) on delete cascade);',
      'alter table public.invites drop constraint if exists invites_note_check, add constraint x foreign key (o) references o (id) on delete cascade;',
      'alter table public.invites alter column note drop default, alter column note drop not null;',
      'alter default privileges in schema public revoke truncate on tables from anon;',
      'drop function if exists public.old_tidy();',
      'drop view public.old_view;',
      'alter type public.invite_kind add value if not exists \'team\';',
      'insert into public.kept (id) select gen_random_uuid();'
    ].join('\n');
    expect(risks(sql)).toEqual([]);
  });

  it('finds the deletes that earlier migrations ran in DO blocks', () => {
    // Applied before the rule began, so they are not read again; they show
    // that the reading finds what ran in production.
    expect(kinds(read('20261020170000_push_delivery_secret.sql'))).toEqual(['deletes rows']);
    expect(kinds(read('20261024013000_v2_import_recheck_converted.sql'))).toEqual(['deletes rows']);
  });
});

describe('the developer’s signed line', () => {
  const risky = 'alter table public.invites drop column note;\n';
  const sign = (by: string) => `-- Signed for data loss by ${by} on 2026-12-22: the note column was never written.\n`;
  const team = new Set(['Caleb Koster', 'Carl Sauder']);
  const after = (n: number) => `${String(Number(READ_AFTER) + n)}_change.sql`;

  it('refuses a new migration that deletes or cuts data with no signed line', () => {
    expect(unsigned([{ name: after(1), sql: risky }], team)).toEqual([`${after(1)}: line 1 drops a column, and no developer signed it`]);
  });

  it('refuses a line signed by a name that is not a developer of the team', () => {
    expect(unsigned([{ name: after(1), sql: sign('Claude') + risky }], team)).toEqual([
      `${after(1)}: line 2 drops a column, signed by "Claude", who is not a developer of the team`
    ]);
  });

  it('takes a line a developer signed with a reason, and a migration that keeps the data', () => {
    expect(unsigned([{ name: after(1), sql: sign('Caleb Koster') + risky }], team)).toEqual([]);
    expect(unsigned([{ name: after(2), sql: 'alter table public.invites add column note text;' }], team)).toEqual([]);
    expect(signature(sign('Carl Sauder'))).toEqual({ name: 'Carl Sauder', date: '2026-12-22', why: 'the note column was never written.' });
    expect(signature('-- Signed for data loss by Carl Sauder on 2026-12-22: ok\n')).toBeNull();
  });

  it('does not read again a migration applied before the rule began', () => {
    expect(unsigned([{ name: `${READ_AFTER}_old.sql`, sql: risky }], team)).toEqual([]);
  });

  it('knows the team’s developers from the decision log', () => {
    expect(developers.has('Caleb Koster')).toBe(true);
    expect(developers.has('Full Name')).toBe(false);
  });
});
