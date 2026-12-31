-- The picture on an issue's card of the ops dashboard: what a person sees today, beside what they see with the fix
-- (docs/card-words.md "The picture on a card", docs/decisions/2026-12-31-each-issue-card-has-a-picture.md).
-- Caleb Koster (2026-12-31): "this artifact and its illustrations are amazing and should be employed in the issue
-- cards on the dashboard".
--
-- - ops.issue_pictures: one row for each issue, as data (scripts/card-picture.mjs says its shape), with the hash of
--   the words it was drawn from. A row with no picture says that Claude could not draw a good one for those words.
--   Only the service role writes it, through the app Worker's door for .github/workflows/card-pictures.yml
--   (apps/web/worker/cardPictures.ts).
-- - ops.issue_card_words(): the words of each issue's card, and their hash. The one place that says which words a
--   picture belongs to, so a picture and its card cannot disagree.
-- - public.ops_issue_pictures_todo(): the open cards with no picture for their present words, for the job.
-- - public.ops_issue_picture_put(): keeps one picture, and removes the old ones of closed issues.
-- - diag.ops_issue_pictures(): the pictures the dashboard shows: only those of a card's present words.

create table if not exists ops.issue_pictures (
  issue text primary key check (issue ~ '^LAN-[1-9][0-9]{0,8}$'),
  -- The hash of the card's words (ops.issue_card_words) that Claude read when it drew.
  drawn_from text not null check (drawn_from ~ '^[0-9a-f]{64}$'),
  -- What to draw, as data: null when Claude found no good picture for these words.
  drawing jsonb check (jsonb_typeof(drawing) = 'object' and octet_length(drawing::text) <= 8000),
  at timestamptz not null default now()
);
alter table ops.issue_pictures enable row level security;
revoke all on ops.issue_pictures from public, anon, authenticated;

-- An issue can have a card in more than one list: the user issue's comes first, then the research item's, then the
-- tutorial video's. The words are the ones on the card's face and under its Details, without the technical part.
create or replace function ops.issue_card_words()
returns table (issue text, kind text, words jsonb, words_hash text, waits boolean, priority smallint, made_at timestamptz, is_open boolean)
language sql stable security definer set search_path = '' as $$
  with cards as (
    -- A user issue: the card its manager wrote over the lines of the watch (apps/admin/src/sources/ops.ts withCards).
    select u.issue, 1 as rank, 'issue' as kind,
      jsonb_strip_nulls(jsonb_build_object('title', u.title, 'context', coalesce(f.card->>'context', u.context), 'problem', coalesce(f.card->>'problem', u.problem),
        'known', coalesce(f.card->>'known', u.known), 'solution', coalesce(f.card->>'solution', u.solution))) as words,
      coalesce(f.decision = 'waits' or f.reason in ('decision', 'not_a_bug'), false) as waits
    from (
      select x.issue, max(x.title) as title,
        (array_agg(x.context order by x.looked_at desc) filter (where x.context is not null))[1] as context,
        (array_agg(x.problem order by x.looked_at desc) filter (where x.problem is not null))[1] as problem,
        (array_agg(x.known order by x.looked_at desc) filter (where x.known is not null))[1] as known,
        (array_agg(x.solution order by x.looked_at desc) filter (where x.solution is not null))[1] as solution
      from ops.user_issues x
      where x.issue is not null and x.verdict <> 'noise' and x.looked_at > now() - interval '90 days'
      group by x.issue
    ) u left join ops.user_issue_fixes f on f.issue = u.issue
    union all
    -- A research item: its case, then the fix, the upgrade, or the way the team recommends.
    select r.issue, 2, 'research',
      jsonb_strip_nulls(jsonb_build_object('title', r.title, 'problem', r.why, 'solution', coalesce(f.card->>'solution',
        case when r.package is not null and r.to_version is not null then 'Upgrade ' || r.package || ' to ' || r.to_version || '.' end,
        case when jsonb_typeof(r.ask->'choices') = 'array' then concat_ws('. ', r.ask->'choices'->0->>'label', r.ask->'choices'->0->>'then') end))),
      coalesce(f.decision = 'waits' or f.reason = 'decision' or (r.ask is not null and f.pr is null), false)
    from (select distinct on (x.issue) x.* from ops.research_items x where x.issue is not null and x.at > now() - interval '90 days' order by x.issue, x.at desc) r
    left join ops.user_issue_fixes f on f.issue = r.issue
    union all
    -- A problem of a tutorial video: its words without the part for the developer (apps/admin/src/pageOpsVideos.ts detailParts).
    select s.issue, 3, 'video',
      jsonb_strip_nulls(jsonb_build_object('title', s.title, 'problem', btrim(split_part(E'\n' || s.detail, E'\nFor the fix:', 1), E' \n'), 'solution', f.card->>'solution')),
      s.decision is null or coalesce(f.decision = 'waits' or f.reason = 'decision', false)
    from (select distinct on (x.issue) x.* from ops.tutorial_suggestions x where x.issue is not null order by x.issue, (x.problem is null) desc, x.made_at desc) s
    left join ops.user_issue_fixes f on f.issue = s.issue
  ), one as (select distinct on (c.issue) c.* from cards c order by c.issue, c.rank)
  select o.issue, o.kind, o.words, encode(sha256(convert_to(o.words::text, 'UTF8')), 'hex'), o.waits, i.priority, i.created_at,
    i.state_type not in ('completed', 'canceled', 'duplicate') and not i.trashed
  from one o join ops.issues i on i.issue = o.issue
$$;
revoke all on function ops.issue_card_words from public, anon, authenticated;

-- What waits for a person first, then the most urgent (1 is Urgent, 0 is no priority), then the newest. A card for
-- which no good picture was found comes again after a week. The words go out as Claude reads an issue: no address,
-- phone number or name of a person (masked.issue_words, 20261231051700_claude_gets_no_personal_data.sql).
create or replace function public.ops_issue_pictures_todo(p_limit int default 12) returns jsonb
language sql stable security definer set search_path = '' as $$
  with todo as (
    select w.* from ops.issue_card_words() w left join ops.issue_pictures p on p.issue = w.issue
    where w.is_open and (p.issue is null or p.drawn_from <> w.words_hash or (p.drawing is null and p.at < now() - interval '7 days'))
  )
  select jsonb_build_object('waiting', (select count(*) from todo), 'cards', coalesce((
    select jsonb_agg(jsonb_build_object('issue', x.issue, 'kind', x.kind, 'hash', x.words_hash, 'words',
        (select jsonb_object_agg(e.key, left(masked.issue_words(e.value, people.w), 1500)) from jsonb_each_text(x.words) e)) order by x.n)
    from (select masked.people_words() as w) people,
      (select t.*, row_number() over (order by t.waits desc, coalesce(nullif(t.priority, 0), 5), t.made_at desc, t.issue) as n from todo t) x
    where x.n <= least(greatest(p_limit, 1), 50)), '[]'::jsonb))
$$;
revoke all on function public.ops_issue_pictures_todo from public, anon, authenticated;
grant execute on function public.ops_issue_pictures_todo to service_role;

-- p: { issue, hash, picture }, with a null picture when Claude could not draw a good one. False for an issue the team
-- does not have. A picture of an issue that closed 90 days ago goes: its card shows nowhere any more.
create or replace function public.ops_issue_picture_put(p jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from ops.issue_pictures x using ops.issues i
    where i.issue = x.issue and i.state_type in ('completed', 'canceled', 'duplicate') and coalesce(i.completed_at, i.canceled_at, i.updated_at) < now() - interval '90 days';
  if not exists (select 1 from ops.issues i where i.issue = p->>'issue') then return false; end if;
  insert into ops.issue_pictures as x (issue, drawn_from, drawing) values (p->>'issue', p->>'hash', nullif(p->'picture', 'null'::jsonb))
    on conflict (issue) do update set drawn_from = excluded.drawn_from, drawing = excluded.drawing, at = now();
  return true;
end $$;
revoke all on function public.ops_issue_picture_put from public, anon, authenticated;
grant execute on function public.ops_issue_picture_put to service_role;

-- { "LAN-1": { "picture": ..., "open": true } }, for the dashboard's cards: a picture whose card has other words now is
-- not in it. `open`: the issue is open, so what the picture's first scene shows is still so today.
create or replace function diag.ops_issue_pictures() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.issue, jsonb_build_object('picture', p.drawing, 'open', w.is_open)), '{}'::jsonb)
  from ops.issue_pictures p join ops.issue_card_words() w on w.issue = p.issue and w.words_hash = p.drawn_from
  where p.drawing is not null
$$;
revoke all on function diag.ops_issue_pictures from public;
grant execute on function diag.ops_issue_pictures to diag_reader;
