-- Claude's look for stuck work on the map of the videos and the issues (docs/stage-map.md, "Claude's warnings",
-- docs/decisions/2026-12-24-claude-looks-for-stuck-work-each-night.md). Caleb Koster (2026-12-24): "A claude agent
-- should also be able to look at the process and the history of each issue and make warnings/recommendations."
--
-- - ops.stuck_looks: the warnings of each look. Only the service role writes them, through the app Worker's door for
--   .github/workflows/stuck-look.yml (apps/web/worker/stuckLook.ts, server/stuckLook.ts).
-- - public.ops_stuck_look_put(): keeps one look, and the last 60.
-- - diag.ops_stuck_look(): the last look, without the warnings about an issue that is closed since.

create table if not exists ops.stuck_looks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  run_url text not null check (length(run_url) <= 200),
  -- [{ "on": "stage:yes" | "issue:LAN-1" | "video:<tutorial>/<language>", "see", "do", "now" }], the worst first.
  warnings jsonb not null check (jsonb_typeof(warnings) = 'array' and octet_length(warnings::text) <= 40000)
);
alter table ops.stuck_looks enable row level security;
revoke all on ops.stuck_looks from public, anon, authenticated;

create or replace function public.ops_stuck_look_put(p jsonb) returns int
language sql security definer set search_path = '' as $$
  delete from ops.stuck_looks l where l.id <= (select o.id from ops.stuck_looks o order by o.id desc offset 59 limit 1);
  insert into ops.stuck_looks (run_url, warnings) values (p->>'runUrl', p->'warnings') returning jsonb_array_length(warnings);
$$;
revoke all on function public.ops_stuck_look_put from public, anon, authenticated;
grant execute on function public.ops_stuck_look_put to service_role;

create or replace function diag.ops_stuck_look() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('at', extract(epoch from l.at)::bigint, 'warnings', coalesce((
    select jsonb_agg(w.v order by w.n) from jsonb_array_elements(l.warnings) with ordinality w(v, n)
    where not exists (select 1 from ops.issues i where 'issue:' || i.issue = w.v->>'on' and i.state_type in ('completed', 'canceled', 'duplicate'))
  ), '[]'::jsonb))
  from ops.stuck_looks l order by l.id desc limit 1
$$;
revoke all on function diag.ops_stuck_look from public;
grant execute on function diag.ops_stuck_look to diag_reader;
