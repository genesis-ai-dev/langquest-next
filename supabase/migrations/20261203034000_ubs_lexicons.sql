-- The United Bible Societies' lexicons of animals, plants and human-made
-- things, from Bible Aquifer's copies of them (`aquifer-ubs`,
-- docs/publisher-imports.md; docs/decisions/2026-12-03-ubs-lexicons-are-key-word-lists.md):
-- github.com/<source>/UBSFaunaLexicon, UBSFloraLexicon and UBSRealiaLexicon.
-- Runs are asked for by language, as every importer's are (_import_request).
alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes', 'aquifer-uw', 'aquifer-ubs'));
