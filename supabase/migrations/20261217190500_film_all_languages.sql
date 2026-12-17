-- Every language with a YouTube channel is filmed each night again (Caleb,
-- 2026-12-17: "Unpause all other languages ... We need to get content out
-- there in all our languages."). From 2026-11-01 only English, then also
-- French and Spanish, were filmed; the 12 other languages kept their films of
-- 2026-11-01 (46 or 47 of the 51 videos), and Tagalog had none. The
-- dashboard's switches (ops_tutorial_filming_set) still turn any one off.
insert into ops.tutorial_filming (language, nightly, set_at)
select l, true, now()
from unnest(array['pt', 'ar', 'sw', 'ha', 'am', 'hi', 'bn', 'ne', 'id', 'th', 'my', 'zh-Hans', 'tl']) l
on conflict (language) do update set nightly = true, set_at = now(), set_by = null;
