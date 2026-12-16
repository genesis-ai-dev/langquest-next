-- Bibles from eBible.org (`ebible`, docs/publisher-imports.md;
-- docs/decisions/2026-12-08-ebible-bibles-come-in-with-their-licences.md):
-- every Bible eBible.org lets anyone share, a library source each, into
-- LangQuest's own organization, a language a part. Its runs are asked for
-- by language, 40 at most as every importer's are; the Worker asks for the
-- next languages each time one is published (server/ebibleImport.ts).
alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes', 'aquifer-uw', 'aquifer-ubs', 'aquifer-bibles', 'aquifer-dict', 'dbl', 'ebible'));

-- What the daily look finds new, by part: eBible has about 1,100 languages,
-- and on a day it rebuilds many, more than 8 KB of them.
alter table public.import_checks drop constraint if exists import_checks_found_check;
alter table public.import_checks add constraint import_checks_found_check check (jsonb_typeof(found) = 'object' and octet_length(found::text) <= 65536);
