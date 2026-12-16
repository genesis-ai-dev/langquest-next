-- Bible dictionaries from Bible Aquifer (`aquifer-dict`, docs/publisher-imports.md;
-- docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
-- the Aquifer Open Bible Dictionary and the Dictionary of Bible Themes, a
-- `dictionary@1` a language, github.com/<source>/<repository> a folder a
-- language. Runs are asked for by language, as every importer's are.
alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes', 'aquifer-uw', 'aquifer-ubs', 'aquifer-bibles', 'aquifer-dict'));
