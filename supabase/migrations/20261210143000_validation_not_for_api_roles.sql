-- validate_payload, event_privilege and role_may_emit_event are not for API
-- roles, as their family functions are not
-- (20261210091800_validation_by_event_family.sql; Carl Sauder, 2026-12-10).
-- Only functions that run as their owner call them (append_events,
-- library_seed_events, import_publish_staff_runs, may_emit, blob_named_by),
-- and role_may_emit_event only the parity check, as postgres. No app,
-- Worker or Edge Function calls them, and an API role that called them
-- directly already got "permission denied" from the families.

revoke all on function public.validate_payload(text, jsonb) from public, anon, authenticated;
revoke all on function public.event_privilege(text, jsonb) from public, anon, authenticated;
revoke all on function public.role_may_emit_event(text, text, jsonb) from public, anon, authenticated;
