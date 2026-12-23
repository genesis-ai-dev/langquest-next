import type { SupabaseClient } from '@supabase/supabase-js';
import type { Env } from './env';

/**
 * Keeps where each tutorial video is, for the slider over the last 72 hours on the ops dashboard's map of the videos
 * (docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md): asks the dashboard's Worker, which
 * writes nowhere itself, and hands the answer to the database, which keeps the videos that moved. Returns how many did:
 * 0 when the dashboard is not there or could not read the videos, since a gap is true and a guess is not.
 */
export async function keepVideoPlaces(lines: Env['OPS_LINES'], service: Pick<SupabaseClient, 'rpc'>): Promise<number> {
  const places = (await lines?.places?.()) ?? null;
  if (!places?.length) return 0;
  const { data, error } = await service.rpc('ops_tutorial_places_note', { p_places: places });
  if (error) throw error;
  return typeof data === 'number' ? data : 0;
}
