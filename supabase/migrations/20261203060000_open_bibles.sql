-- Open Bibles from Bible Aquifer (`aquifer-bibles`, docs/publisher-imports.md;
-- docs/decisions/2026-12-03-open-bibles-come-from-aquifer.md): a library
-- source for each open Bible Aquifer has that LangQuest does not offer yet,
-- github.com/<source>/<Bible> a folder a language. Runs are asked for by
-- language, as every importer's are (_import_request).
alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes', 'aquifer-uw', 'aquifer-ubs', 'aquifer-bibles'));
