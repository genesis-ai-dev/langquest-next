-- Where each tutorial video was, and when: the slider over the last 72 hours on the ops dashboard's map
-- (docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md). Caleb (2026-12-22, thread "Hand tutorial
-- video issues to agents"): "I should be able to drag a slider through a timeline of the last 72 hours and see in real
-- time animated how the dots have moved through the different stages."
--
-- - A row each time a video's place changes: what it waits for, and what YouTube has of it. The app Worker's
--   ten-minute tick asks the dashboard where every video is (OpsLines.places) and hands it to
--   ops_tutorial_places_note, which keeps only what changed. Rows older than 30 days go, but each video's newest.
-- - `places` is a letter for each line the video is in, then one for YouTube (apps/admin/src/sources/videoStages.ts
--   placeCode): f filming, l Claude's look, p a person, c Claude's change, t its test film, y the upload; then n the
--   newest film is up, o an older one, x none.
-- - The last 72 hours before this came are worked out once, below, from what was kept: when each film was made and put
--   up, when each change was suggested, decided and made, and what each filming stopped at or held (its public logs).
--   Those rows say `seen` false, and the page says so.

create table if not exists ops.tutorial_places (
  tutorial text not null check (tutorial ~ '^[a-z0-9-]{1,80}$'),
  language text not null check (language ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  at timestamptz not null default now(),
  places text not null check (places ~ '^f?[lpct]?y?[nox]$'),
  -- Seen by the ten-minute tick; false: worked out from the records when this table came.
  seen boolean not null default true,
  primary key (language, tutorial, at)
);
create index if not exists tutorial_places_at on ops.tutorial_places (at);
alter table ops.tutorial_places enable row level security;

-- Where every video is now, [[tutorial, language, places], ...]: keeps those that moved. Returns how many did.
create or replace function public.ops_tutorial_places_note(p_places jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v_moved int;
begin
  if p_places is null or jsonb_typeof(p_places) <> 'array' or jsonb_array_length(p_places) > 5000 then
    raise exception 'not a list of places' using errcode = '22023';
  end if;
  insert into ops.tutorial_places (tutorial, language, places)
  select n.tutorial, n.language, n.places
  from (select distinct on (x ->> 1, x ->> 0) x ->> 0 as tutorial, x ->> 1 as language, x ->> 2 as places from jsonb_array_elements(p_places) x) n
  left join lateral (
    select p.places from ops.tutorial_places p where p.language = n.language and p.tutorial = n.tutorial order by p.at desc limit 1
  ) was on true
  where was.places is distinct from n.places
  on conflict do nothing;
  get diagnostics v_moved = row_count;
  delete from ops.tutorial_places p where p.at < now() - interval '30 days'
    and exists (select 1 from ops.tutorial_places q where q.language = p.language and q.tutorial = p.tutorial and q.at > p.at and q.at < now() - interval '4 days');
  return v_moved;
end $$;
revoke all on function public.ops_tutorial_places_note from public, anon, authenticated;
grant execute on function public.ops_tutorial_places_note to service_role;

-- For the dashboard: where each video was 72 hours ago, each move since (seconds since 1970), the oldest first, and
-- since when the moves were seen as they came and not worked out from the records.
create or replace function diag.ops_tutorial_places() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'from', extract(epoch from now() - interval '72 hours')::bigint,
    'seen', (select extract(epoch from min(at))::bigint from ops.tutorial_places where seen),
    'start', coalesce((select jsonb_agg(jsonb_build_array(b.tutorial, b.language, extract(epoch from b.at)::bigint, b.places)) from (
      select distinct on (language, tutorial) tutorial, language, at, places from ops.tutorial_places
      where at <= now() - interval '72 hours' order by language, tutorial, at desc) b), '[]'::jsonb),
    'moves', coalesce((select jsonb_agg(jsonb_build_array(m.tutorial, m.language, extract(epoch from m.at)::bigint, m.places) order by m.at, m.language, m.tutorial)
      from ops.tutorial_places m where m.at > now() - interval '72 hours'), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_tutorial_places from public;
grant execute on function diag.ops_tutorial_places to diag_reader;

-- The 72 hours before: each video's place at each moment something about it was kept.
do $$
declare v_from timestamptz := now() - interval '73 hours';
begin
  if exists (select 1 from ops.tutorial_places) then return; end if;
  create temporary table nights (language text, at timestamptz, stopped text[]) on commit drop;
  -- What each filming could not finish: it stopped, or the frame check held it (the runs' public logs).
  insert into nights select v.language, v.at::timestamptz, string_to_array(v.stopped, ' ') from (values
    ('en', '2026-12-19T04:32:12Z', 'record-a-passage consultant-check follow-progress-as-a-viewer'),
    ('es', '2026-12-19T04:47:58Z', 'how-langquest-works the-path-of-a-passage record-a-passage move-a-passage-along follow-progress-as-a-viewer'),
    ('ar', '2026-12-19T05:10:55Z', 'how-langquest-works the-path-of-a-passage record-a-passage report-or-block-someone add-a-language move-a-passage-along hear-move-delete-parts key-words versions-and-history consultant-check follow-progress-as-a-viewer'),
    ('am', '2026-12-19T05:14:15Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team get-a-language-ready give-each-part-its-verse take-back-a-review back-translate-a-passage follow-progress-as-a-viewer'),
    ('bn', '2026-12-19T05:15:48Z', 'how-langquest-works the-path-of-a-passage record-a-passage invite-your-team follow-a-language hear-move-delete-parts versions-and-history answer-feedback read-bibles-beside-a-passage back-translate-a-passage consultant-check follow-progress-as-a-viewer reports-on-the-web'),
    ('fr', '2026-12-19T05:42:01Z', 'how-langquest-works the-path-of-a-passage record-a-passage get-a-language-ready choose-a-content-template consultant-check give-each-part-its-verse follow-progress-as-a-viewer'),
    ('ha', '2026-12-19T06:43:18Z', 'how-langquest-works the-path-of-a-passage record-a-passage start-an-organization make-a-role share-templates-and-flows divide-books-into-passages move-a-passage-along study-a-passage finish-and-ask-for-a-check key-words something-else do-a-check'),
    ('id', '2026-12-19T06:54:35Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage work-without-internet divide-books-into-passages add-a-language bring-in-your-own-material follow-progress-as-a-viewer'),
    ('hi', '2026-12-19T06:56:49Z', 'how-langquest-works the-path-of-a-passage record-a-passage create-an-account choose-the-app-language invite-your-team move-a-passage-along divide-books-into-passages follow-a-language back-translate-a-passage follow-progress-as-a-viewer'),
    ('my', '2026-12-19T07:21:12Z', 'how-langquest-works the-path-of-a-passage work-without-internet record-a-passage add-a-language set-up-the-review-checks move-a-passage-along choose-reference-material study-a-passage something-else answer-feedback back-translate-a-passage consultant-check'),
    ('ne', '2026-12-19T07:40:49Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team choose-the-app-language invite-your-team ask-someone move-a-passage-along follow-a-language study-a-passage answer-feedback back-translate-a-passage do-a-check consultant-check follow-progress-as-a-viewer reports-on-the-web'),
    ('pt', '2026-12-19T08:29:50Z', 'how-langquest-works the-path-of-a-passage record-a-passage create-an-account add-a-language move-a-passage-along study-a-passage give-each-part-its-verse finish-and-ask-for-a-check answer-feedback follow-progress-as-a-viewer'),
    ('th', '2026-12-19T08:32:48Z', 'how-langquest-works the-path-of-a-passage work-without-internet choose-the-app-language record-a-passage edit-a-finished-version create-an-account add-a-language remove-from-the-record answer-feedback consultant-check follow-progress-as-a-viewer'),
    ('sw', '2026-12-19T08:41:12Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage change-a-role move-a-passage-along answer-feedback give-each-part-its-verse something-else follow-progress-as-a-viewer reports-on-the-web'),
    ('zh-Hans', '2026-12-19T09:35:52Z', 'how-langquest-works the-path-of-a-passage record-a-passage edit-a-finished-version create-an-account work-without-internet add-a-language invite-your-team follow-a-language study-a-passage answer-feedback finish-and-ask-for-a-check consultant-check'),
    ('tl', '2026-12-19T10:48:19Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team create-an-account create-your-account-and-look-around report-or-block-someone add-a-language change-a-role remove-from-the-record set-up-the-review-checks divide-books-into-passages move-a-passage-along follow-a-language study-a-passage answer-feedback something-else consultant-check'),
    ('en', '2026-12-19T21:20:14Z', 'record-a-passage consultant-check follow-progress-as-a-viewer'),
    ('es', '2026-12-19T21:22:54Z', 'how-langquest-works the-path-of-a-passage record-a-passage move-a-passage-along follow-progress-as-a-viewer'),
    ('am', '2026-12-19T21:58:08Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team get-a-language-ready give-each-part-its-verse answer-feedback back-translate-a-passage follow-progress-as-a-viewer'),
    ('ar', '2026-12-19T21:59:42Z', 'how-langquest-works the-path-of-a-passage record-a-passage report-or-block-someone work-without-internet get-a-language-ready add-a-language invite-your-team hear-move-delete-parts read-bibles-beside-a-passage key-words versions-and-history consultant-check follow-progress-as-a-viewer'),
    ('bn', '2026-12-19T22:16:28Z', 'how-langquest-works the-path-of-a-passage record-a-passage work-without-internet get-a-language-ready follow-a-language answer-feedback versions-and-history consultant-check back-translate-a-passage follow-progress-as-a-viewer'),
    ('fr', '2026-12-19T22:34:09Z', 'how-langquest-works the-path-of-a-passage record-a-passage divide-books-into-passages consultant-check'),
    ('ha', '2026-12-19T23:18:18Z', 'how-langquest-works the-path-of-a-passage record-a-passage choose-the-app-language start-an-organization make-a-role add-a-language share-templates-and-flows move-a-passage-along study-a-passage finish-and-ask-for-a-check read-bibles-beside-a-passage key-words do-a-check bring-in-your-own-material'),
    ('id', '2026-12-19T23:29:45Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage add-a-language follow-progress-as-a-viewer bring-in-your-own-material'),
    ('hi', '2026-12-19T23:30:25Z', 'how-langquest-works the-path-of-a-passage record-a-passage get-a-language-ready invite-your-team move-a-passage-along follow-a-language follow-progress-as-a-viewer back-translate-a-passage'),
    ('my', '2026-12-20T00:17:57Z', 'how-langquest-works the-path-of-a-passage work-without-internet record-a-passage choose-the-app-language add-a-language set-up-the-review-checks move-a-passage-along choose-reference-material study-a-passage something-else answer-feedback back-translate-a-passage consultant-check'),
    ('ne', '2026-12-20T00:34:56Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team add-a-language invite-your-team move-a-passage-along follow-a-language answer-feedback do-a-check consultant-check back-translate-a-passage follow-progress-as-a-viewer reports-on-the-web'),
    ('pt', '2026-12-20T00:56:13Z', 'how-langquest-works the-path-of-a-passage record-a-passage create-an-account work-without-internet add-a-language move-a-passage-along finish-and-ask-for-a-check give-each-part-its-verse answer-feedback follow-progress-as-a-viewer'),
    ('th', '2026-12-20T01:07:49Z', 'how-langquest-works the-path-of-a-passage work-without-internet choose-the-app-language record-a-passage edit-a-finished-version add-a-language answer-feedback consultant-check follow-progress-as-a-viewer'),
    ('sw', '2026-12-20T01:19:11Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage divide-books-into-passages something-else follow-progress-as-a-viewer reports-on-the-web'),
    ('zh-Hans', '2026-12-20T02:28:09Z', 'how-langquest-works the-path-of-a-passage record-a-passage edit-a-finished-version create-an-account work-without-internet invite-your-team follow-a-language study-a-passage finish-and-ask-for-a-check give-each-part-its-verse consultant-check'),
    ('tl', '2026-12-20T03:34:14Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team create-an-account create-your-account-and-look-around report-or-block-someone add-a-language change-a-role set-up-the-review-checks choose-reference-material divide-books-into-passages follow-a-language hear-move-delete-parts answer-feedback something-else do-a-check follow-progress-as-a-viewer'),
    ('en', '2026-12-20T21:19:13Z', 'record-a-passage divide-books-into-passages consultant-check take-back-a-review follow-progress-as-a-viewer'),
    ('es', '2026-12-20T21:28:25Z', 'how-langquest-works the-path-of-a-passage record-a-passage divide-books-into-passages move-a-passage-along read-bibles-beside-a-passage take-back-a-review follow-progress-as-a-viewer'),
    ('am', '2026-12-20T22:20:21Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team choose-the-app-language work-without-internet your-account get-a-language-ready add-a-language divide-books-into-passages invite-your-team give-each-part-its-verse read-bibles-beside-a-passage finish-and-ask-for-a-check something-else edit-a-finished-version do-a-check back-translate-a-passage follow-progress-as-a-viewer'),
    ('bn', '2026-12-20T22:21:06Z', 'how-langquest-works the-path-of-a-passage record-a-passage choose-the-app-language work-without-internet your-account get-a-language-ready divide-books-into-passages add-a-language invite-your-team follow-a-language finish-and-ask-for-a-check give-each-part-its-verse read-bibles-beside-a-passage answer-feedback versions-and-history edit-a-finished-version do-a-check consultant-check back-translate-a-passage take-back-a-review follow-progress-as-a-viewer'),
    ('fr', '2026-12-20T22:21:36Z', 'how-langquest-works the-path-of-a-passage record-a-passage divide-books-into-passages get-a-language-ready consultant-check'),
    ('ar', '2026-12-20T22:35:53Z', 'how-langquest-works the-path-of-a-passage record-a-passage report-or-block-someone work-without-internet add-a-language get-a-language-ready invite-your-team divide-books-into-passages set-up-the-review-checks hear-move-delete-parts finish-and-ask-for-a-check key-words read-bibles-beside-a-passage versions-and-history something-else edit-a-finished-version take-back-a-review do-a-check follow-progress-as-a-viewer'),
    ('ha', '2026-12-20T23:29:52Z', 'how-langquest-works the-path-of-a-passage record-a-passage choose-the-app-language your-account work-without-internet start-an-organization get-a-language-ready add-a-language invite-your-team make-a-role share-templates-and-flows move-a-passage-along divide-books-into-passages study-a-passage finish-and-ask-for-a-check give-each-part-its-verse read-bibles-beside-a-passage key-words take-back-a-review edit-a-finished-version do-a-check bring-in-your-own-material'),
    ('id', '2026-12-20T23:54:37Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage work-without-internet add-a-language invite-your-team get-a-language-ready read-bibles-beside-a-passage finish-and-ask-for-a-check do-a-check edit-a-finished-version follow-progress-as-a-viewer bring-in-your-own-material'),
    ('hi', '2026-12-21T00:09:16Z', 'how-langquest-works the-path-of-a-passage record-a-passage choose-the-app-language work-without-internet your-account get-a-language-ready invite-your-team add-a-language move-a-passage-along follow-a-language finish-and-ask-for-a-check give-each-part-its-verse do-a-check edit-a-finished-version follow-progress-as-a-viewer back-translate-a-passage'),
    ('ne', '2026-12-21T00:24:02Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team work-without-internet choose-the-app-language your-account get-a-language-ready add-a-language invite-your-team divide-books-into-passages move-a-passage-along follow-a-language finish-and-ask-for-a-check answer-feedback do-a-check edit-a-finished-version consultant-check back-translate-a-passage follow-progress-as-a-viewer reports-on-the-web'),
    ('my', '2026-12-21T00:33:18Z', 'how-langquest-works the-path-of-a-passage work-without-internet record-a-passage choose-the-app-language report-or-block-someone your-account get-a-language-ready add-a-language invite-your-team set-up-the-review-checks ask-someone move-a-passage-along choose-reference-material divide-books-into-passages study-a-passage answer-feedback finish-and-ask-for-a-check read-bibles-beside-a-passage something-else edit-a-finished-version back-translate-a-passage do-a-check take-back-a-review consultant-check follow-progress-as-a-viewer'),
    ('pt', '2026-12-21T01:22:36Z', 'how-langquest-works the-path-of-a-passage record-a-passage create-an-account your-account work-without-internet get-a-language-ready add-a-language move-a-passage-along divide-books-into-passages give-each-part-its-verse finish-and-ask-for-a-check answer-feedback read-bibles-beside-a-passage do-a-check edit-a-finished-version follow-progress-as-a-viewer'),
    ('sw', '2026-12-21T01:41:00Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage your-account work-without-internet get-a-language-ready invite-your-team add-a-language finish-and-ask-for-a-check give-each-part-its-verse something-else edit-a-finished-version follow-progress-as-a-viewer do-a-check reports-on-the-web'),
    ('th', '2026-12-21T01:52:15Z', 'how-langquest-works the-path-of-a-passage work-without-internet choose-the-app-language record-a-passage edit-a-finished-version add-a-language your-account get-a-language-ready divide-books-into-passages give-each-part-its-verse finish-and-ask-for-a-check answer-feedback read-bibles-beside-a-passage take-back-a-review consultant-check follow-progress-as-a-viewer do-a-check'),
    ('zh-Hans', '2026-12-21T02:24:59Z', 'how-langquest-works the-path-of-a-passage record-a-passage edit-a-finished-version create-an-account work-without-internet choose-the-app-language get-a-language-ready add-a-language invite-your-team divide-books-into-passages follow-a-language study-a-passage read-bibles-beside-a-passage finish-and-ask-for-a-check consultant-check take-back-a-review do-a-check'),
    ('tl', '2026-12-21T04:12:54Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team create-an-account use-the-help create-your-account-and-look-around find-your-way-around choose-the-app-language work-without-internet your-account report-or-block-someone start-an-organization add-a-language get-a-language-ready invite-your-team let-people-in make-a-role change-a-role show-a-language-to-the-public group-languages-into-a-cluster get-the-blue-check share-templates-and-flows remove-from-the-record set-up-the-review-checks ask-someone move-a-passage-along choose-reference-material choose-a-content-template divide-books-into-passages follow-a-language write-a-study-guide study-a-passage hear-move-delete-parts give-each-part-its-verse answer-feedback finish-and-ask-for-a-check read-bibles-beside-a-passage key-words versions-and-history edit-a-finished-version something-else do-a-check back-translate-a-passage take-back-a-review consultant-check look-around-without-an-account follow-progress-as-a-viewer reports-on-the-web bring-in-your-own-material'),
    ('en', '2026-12-21T21:22:15Z', 'record-a-passage consultant-check follow-progress-as-a-viewer'),
    ('es', '2026-12-21T21:22:23Z', 'how-langquest-works the-path-of-a-passage record-a-passage move-a-passage-along follow-progress-as-a-viewer'),
    ('ar', '2026-12-21T22:05:12Z', 'how-langquest-works the-path-of-a-passage record-a-passage report-or-block-someone work-without-internet get-a-language-ready add-a-language answer-feedback key-words versions-and-history follow-progress-as-a-viewer'),
    ('bn', '2026-12-21T22:09:08Z', 'how-langquest-works the-path-of-a-passage record-a-passage get-a-language-ready invite-your-team follow-a-language finish-and-ask-for-a-check versions-and-history answer-feedback do-a-check back-translate-a-passage consultant-check follow-progress-as-a-viewer reports-on-the-web'),
    ('am', '2026-12-21T22:19:56Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team choose-the-app-language give-each-part-its-verse consultant-check back-translate-a-passage follow-progress-as-a-viewer'),
    ('fr', '2026-12-21T22:24:56Z', 'how-langquest-works the-path-of-a-passage record-a-passage consultant-check'),
    ('ha', '2026-12-21T23:19:45Z', 'how-langquest-works the-path-of-a-passage record-a-passage start-an-organization choose-the-app-language invite-your-team make-a-role share-templates-and-flows add-a-language divide-books-into-passages move-a-passage-along study-a-passage finish-and-ask-for-a-check give-each-part-its-verse read-bibles-beside-a-passage key-words bring-in-your-own-material'),
    ('id', '2026-12-21T23:33:43Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage add-a-language bring-in-your-own-material follow-progress-as-a-viewer'),
    ('hi', '2026-12-21T23:44:21Z', 'how-langquest-works the-path-of-a-passage record-a-passage invite-your-team follow-a-language back-translate-a-passage follow-progress-as-a-viewer'),
    ('ne', '2026-12-22T00:11:41Z', 'how-langquest-works the-path-of-a-passage record-a-passage your-account move-a-passage-along invite-your-team follow-a-language do-a-check back-translate-a-passage consultant-check follow-progress-as-a-viewer reports-on-the-web'),
    ('my', '2026-12-22T00:19:41Z', 'how-langquest-works the-path-of-a-passage work-without-internet record-a-passage add-a-language choose-reference-material move-a-passage-along study-a-passage back-translate-a-passage consultant-check follow-progress-as-a-viewer'),
    ('pt', '2026-12-22T00:53:15Z', 'how-langquest-works the-path-of-a-passage record-a-passage trailer create-an-account your-account add-a-language finish-and-ask-for-a-check give-each-part-its-verse answer-feedback follow-progress-as-a-viewer'),
    ('sw', '2026-12-22T01:03:13Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage invite-your-team something-else edit-a-finished-version follow-progress-as-a-viewer reports-on-the-web'),
    ('th', '2026-12-22T01:11:27Z', 'how-langquest-works the-path-of-a-passage work-without-internet choose-the-app-language record-a-passage edit-a-finished-version add-a-language give-each-part-its-verse consultant-check follow-progress-as-a-viewer'),
    ('zh-Hans', '2026-12-22T02:03:27Z', 'how-langquest-works the-path-of-a-passage record-a-passage edit-a-finished-version your-account choose-the-app-language add-a-language follow-a-language study-a-passage give-each-part-its-verse consultant-check'),
    ('tl', '2026-12-22T03:11:04Z', 'how-langquest-works the-path-of-a-passage record-a-passage create-an-account join-your-team create-your-account-and-look-around add-a-language change-a-role remove-from-the-record set-up-the-review-checks choose-reference-material follow-a-language hear-move-delete-parts something-else do-a-check follow-progress-as-a-viewer'),
    ('en', '2026-12-22T04:19:04Z', 'record-a-passage consultant-check follow-progress-as-a-viewer'),
    ('es', '2026-12-22T04:19:19Z', 'how-langquest-works the-path-of-a-passage record-a-passage move-a-passage-along follow-progress-as-a-viewer'),
    ('ar', '2026-12-22T04:53:40Z', 'how-langquest-works the-path-of-a-passage record-a-passage report-or-block-someone work-without-internet add-a-language get-a-language-ready key-words versions-and-history edit-a-finished-version take-back-a-review follow-progress-as-a-viewer'),
    ('am', '2026-12-22T04:59:26Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team give-each-part-its-verse back-translate-a-passage'),
    ('bn', '2026-12-22T05:07:51Z', 'how-langquest-works the-path-of-a-passage record-a-passage follow-a-language read-bibles-beside-a-passage answer-feedback versions-and-history consultant-check back-translate-a-passage follow-progress-as-a-viewer'),
    ('fr', '2026-12-22T05:16:11Z', 'how-langquest-works the-path-of-a-passage record-a-passage consultant-check'),
    ('ha', '2026-12-22T06:06:52Z', 'how-langquest-works the-path-of-a-passage record-a-passage start-an-organization share-templates-and-flows add-a-language move-a-passage-along divide-books-into-passages study-a-passage give-each-part-its-verse finish-and-ask-for-a-check read-bibles-beside-a-passage key-words do-a-check reports-on-the-web'),
    ('hi', '2026-12-22T06:35:44Z', 'how-langquest-works the-path-of-a-passage record-a-passage add-a-language invite-your-team follow-a-language do-a-check back-translate-a-passage follow-progress-as-a-viewer'),
    ('id', '2026-12-22T06:38:45Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage add-a-language give-each-part-its-verse follow-progress-as-a-viewer bring-in-your-own-material'),
    ('ne', '2026-12-22T06:55:56Z', 'how-langquest-works the-path-of-a-passage record-a-passage choose-the-app-language get-a-language-ready invite-your-team move-a-passage-along add-a-language follow-a-language give-each-part-its-verse back-translate-a-passage consultant-check reports-on-the-web'),
    ('my', '2026-12-22T07:06:12Z', 'how-langquest-works the-path-of-a-passage work-without-internet record-a-passage add-a-language get-a-language-ready move-a-passage-along choose-reference-material study-a-passage consultant-check back-translate-a-passage follow-progress-as-a-viewer'),
    ('pt', '2026-12-22T07:44:23Z', 'how-langquest-works the-path-of-a-passage record-a-passage create-an-account finish-and-ask-for-a-check give-each-part-its-verse answer-feedback follow-progress-as-a-viewer'),
    ('th', '2026-12-22T08:08:24Z', 'how-langquest-works the-path-of-a-passage work-without-internet choose-the-app-language record-a-passage edit-a-finished-version add-a-language consultant-check do-a-check follow-progress-as-a-viewer'),
    ('sw', '2026-12-22T08:14:06Z', 'how-langquest-works the-path-of-a-passage choose-the-app-language record-a-passage divide-books-into-passages get-a-language-ready give-each-part-its-verse something-else edit-a-finished-version reports-on-the-web follow-progress-as-a-viewer'),
    ('zh-Hans', '2026-12-22T08:50:25Z', 'how-langquest-works the-path-of-a-passage record-a-passage edit-a-finished-version invite-your-team add-a-language follow-a-language study-a-passage answer-feedback consultant-check'),
    ('tl', '2026-12-22T10:19:30Z', 'how-langquest-works the-path-of-a-passage record-a-passage join-your-team create-an-account create-your-account-and-look-around use-the-help report-or-block-someone get-a-language-ready add-a-language invite-your-team change-a-role group-languages-into-a-cluster remove-from-the-record set-up-the-review-checks choose-reference-material divide-books-into-passages follow-a-language study-a-passage give-each-part-its-verse answer-feedback do-a-check follow-progress-as-a-viewer'),
    ('en', '2026-12-22T18:01:44Z', 'consultant-check follow-progress-as-a-viewer'),
    ('es', '2026-12-22T18:12:05Z', 'move-a-passage-along follow-progress-as-a-viewer record-a-passage'),
    ('bn', '2026-12-22T18:45:36Z', 'how-langquest-works work-without-internet invite-your-team follow-a-language record-a-passage versions-and-history answer-feedback back-translate-a-passage follow-progress-as-a-viewer'),
    ('am', '2026-12-22T19:00:10Z', 'join-your-team how-langquest-works record-a-passage give-each-part-its-verse read-bibles-beside-a-passage finish-and-ask-for-a-check consultant-check back-translate-a-passage'),
    ('ar', '2026-12-22T19:01:14Z', 'the-path-of-a-passage work-without-internet report-or-block-someone how-langquest-works add-a-language record-a-passage versions-and-history key-words consultant-check follow-progress-as-a-viewer'),
    ('fr', '2026-12-22T19:23:42Z', 'the-path-of-a-passage record-a-passage'),
    ('ha', '2026-12-22T20:01:57Z', 'choose-the-app-language start-an-organization share-templates-and-flows divide-books-into-passages move-a-passage-along add-a-language study-a-passage record-a-passage give-each-part-its-verse finish-and-ask-for-a-check key-words do-a-check reports-on-the-web'),
    ('hi', '2026-12-22T20:31:57Z', 'invite-your-team follow-a-language record-a-passage back-translate-a-passage follow-progress-as-a-viewer'),
    ('id', '2026-12-22T20:48:42Z', 'choose-the-app-language record-a-passage add-a-language bring-in-your-own-material follow-progress-as-a-viewer'),
    ('my', '2026-12-22T21:14:52Z', 'work-without-internet add-a-language set-up-the-review-checks move-a-passage-along choose-reference-material versions-and-history answer-feedback consultant-check back-translate-a-passage'),
    ('ne', '2026-12-22T21:21:53Z', 'get-a-language-ready invite-your-team follow-a-language record-a-passage do-a-check back-translate-a-passage consultant-check'),
    ('pt', '2026-12-22T21:52:24Z', 'create-an-account divide-books-into-passages add-a-language record-a-passage give-each-part-its-verse answer-feedback'),
    ('sw', '2026-12-22T22:12:04Z', 'choose-the-app-language the-path-of-a-passage give-each-part-its-verse record-a-passage something-else edit-a-finished-version follow-progress-as-a-viewer reports-on-the-web'),
    ('th', '2026-12-22T22:31:55Z', 'work-without-internet choose-the-app-language edit-a-finished-version add-a-language record-a-passage consultant-check do-a-check follow-progress-as-a-viewer'),
    ('zh-Hans', '2026-12-22T23:24:53Z', 'edit-a-finished-version the-path-of-a-passage invite-your-team add-a-language follow-a-language study-a-passage answer-feedback record-a-passage finish-and-ask-for-a-check consultant-check')
  ) v(language, at, stopped);

  -- The changes: asked (a person had to answer) until answered; Claude's to make from the yes until its pull request
  -- opened, or its last state came; a repeat of a problem goes with that problem's own answer.
  create temporary table sug (tutorial text, language text, made_at timestamptz, asked boolean, answered_at timestamptz, yes_at timestamptz, opened_at timestamptz, done text, done_at timestamptz, over_at timestamptz) on commit drop;
  insert into sug select s.tutorial, s.language, s.made_at, not coalesce(s.clear, false), coalesce(s.decided_at, lead.decided_at),
    case when s.decision = 'accepted' and (s.kind in ('script', 'screen', 'voice', 'instruction') or s.kind = 'code' and s.clear) then s.decided_at end,
    pulls.at::timestamptz, s.fix_state, s.fix_at, coalesce(s.fixed_at, s.gone_at)
  from ops.tutorial_suggestions s
  left join ops.tutorial_suggestions lead on lead.id = s.problem and lead.decision = 'accepted'
  left join (values (1397, '2026-12-22T10:25:43Z'), (1418, '2026-12-22T21:59:06Z'), (1419, '2026-12-22T21:59:07Z'), (1420, '2026-12-22T21:59:08Z'), (1422, '2026-12-22T22:26:21Z')) pulls(pr, at) on pulls.pr = s.fix_pr
  where s.tutorial is not null;

  insert into ops.tutorial_places (tutorial, language, at, places, seen)
  select tutorial, language, at, places, false from (
    select p.*, lag(p.places) over (partition by p.language, p.tutorial order by p.at) as was from (
      select v.tutorial, v.language, t.at,
        case when newest.made_at is null or exists (select 1 from sug s where s.tutorial = v.tutorial and (s.language is null or s.language = v.language) and s.done = 'merged' and s.done_at <= t.at and s.done_at > coalesce(night.at, '-infinity')) then 'f' else '' end ||
        case
          when exists (select 1 from sug s where s.tutorial = v.tutorial and (s.language is null or s.language = v.language) and (s.done = 'open' and s.done_at <= t.at or s.opened_at <= t.at and s.done_at > t.at)) then 't'
          when exists (select 1 from sug s where s.tutorial = v.tutorial and (s.language is null or s.language = v.language) and s.yes_at <= t.at and (s.done_at is null or s.done_at > t.at or s.done = 'working')) then 'c'
          when exists (select 1 from sug s where s.tutorial = v.tutorial and (s.language is null or s.language = v.language) and (s.asked and s.made_at <= t.at and (s.answered_at is null or s.answered_at > t.at)
            or s.done = 'failed' and s.done_at <= t.at and (s.over_at is null or s.over_at > t.at))) then 'p'
          when v.tutorial = any (night.stopped) then 'l'
          else '' end ||
        case when newest.chosen_at is not null and (newest.published_at is null or newest.published_at > t.at) then 'y' else '' end ||
        case when newest.published_at <= t.at and not coalesce(v.tutorial = any (night.stopped), false) then 'n'
          when exists (select 1 from ops.tutorial_videos f where f.tutorial = v.tutorial and f.language = v.language and f.published_at <= t.at) then 'o'
          else 'x' end as places
      from (select distinct tutorial, language from ops.tutorial_videos) v
      cross join lateral (
        select v_from as at
        union select x.at from ops.tutorial_videos f cross join lateral (values (f.made_at), (f.published_at)) x(at) where f.tutorial = v.tutorial and f.language = v.language
        union select n.at from nights n where n.language = v.language
        union select x.at from sug s cross join lateral (values (s.made_at), (s.answered_at), (s.yes_at), (s.opened_at), (s.done_at), (s.over_at)) x(at)
          where s.tutorial = v.tutorial and (s.language is null or s.language = v.language)
      ) t
      left join lateral (select f.made_at, f.chosen_at, f.published_at from ops.tutorial_videos f
        where f.tutorial = v.tutorial and f.language = v.language and f.made_at <= t.at order by f.made_at desc limit 1) newest on true
      left join lateral (select n.at, n.stopped from nights n where n.language = v.language and n.at <= t.at order by n.at desc limit 1) night on true
      where t.at >= v_from and t.at < now()
    ) p
  ) q where was is distinct from places;
end $$;
