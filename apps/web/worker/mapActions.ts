/**
 * The drafts of the map of the videos and the issues (docs/stage-map.md), kept for the team: a version saved, or a
 * draft taken off the list, checked here before opsActions.ts acts on them. A draft is a drawing: nothing in the
 * process reads it, so what a stage or a rule says is not checked here, only the size and the shape of what is kept.
 */

export type MapAction =
  | {
    kind: 'map-save'; draft: string; name: string;
    /** `after`: the last version of the team that the person started from; null for a new draft. */
    version: { id: string; claude: boolean; name: string | null; what: string[] }; after: string | null; map: object;
  }
  | { kind: 'map-remove'; draft: string };

/** As ops.map_versions' own check: today's map is about 40 KB. */
const MAP_MAX = 240_000;
const NAME_MAX = 60;
const WHAT_MAX = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const nameOf = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim().length <= NAME_MAX ? v.trim() : null);

/** What the dashboard sent, checked; null when it is not a map action, or not a good one. */
export function parseMapAction(input: unknown): MapAction | null {
  const a = input as { kind?: unknown; draft?: unknown; name?: unknown; version?: unknown; after?: unknown; map?: unknown };
  if (!isId(a.draft)) return null;
  if (a.kind === 'map-remove') return { kind: 'map-remove', draft: a.draft };
  const v = a.version as { id?: unknown; claude?: unknown; name?: unknown; what?: unknown } | null | undefined;
  const map = a.map as { v?: unknown; stages?: unknown; areas?: unknown } | null | undefined;
  const name = nameOf(a.name);
  if (a.kind !== 'map-save' || !name || !v || !isId(v.id) || typeof v.claude !== 'boolean' || (a.after !== null && !isId(a.after))) return null;
  if (!Array.isArray(v.what) || v.what.length > WHAT_MAX || !v.what.every((w) => typeof w === 'string' && w.length <= 400)) return null;
  const label = v.name === null || v.name === undefined ? null : nameOf(v.name);
  if (label === null && v.name) return null;
  if (typeof map !== 'object' || map === null || !Array.isArray(map.stages) || !Array.isArray(map.areas) || JSON.stringify(map).length > MAP_MAX) return null;
  return { kind: 'map-save', draft: a.draft, name, version: { id: v.id, claude: v.claude, name: label, what: v.what as string[] }, after: a.after, map };
}

export interface MapDeps {
  /** A version of a map kept by this person (`ops_map_save`): `saved`, `changed` (somebody else saved after the one they started from), or `full`. */
  saveMap(action: Extract<MapAction, { kind: 'map-save' }>, by: string): Promise<string>;
  /** A draft off the team's list, by this person (`ops_map_remove`): false when it was off already. */
  removeMap(draft: string, by: string): Promise<boolean>;
}
type Note = (row: { profileId: string; action: string; target: string; result: 'ok' | 'refused' | 'error'; detail?: string }) => Promise<void>;

/** A save that finds newer work answers `changed`: the page then keeps the person's own work as a draft of its own. */
export async function actOnMap(deps: MapDeps & { record: Note }, by: string, action: MapAction, name: string, target: string): Promise<{ ok: true; result: string } | { ok: false; status: 404 | 503; error: string }> {
  if (action.kind === 'map-remove') {
    const gone = await deps.removeMap(action.draft, by);
    await deps.record({ profileId: by, action: name, target, result: gone ? 'ok' : 'refused', ...(gone ? {} : { detail: 'not_found' }) });
    return gone ? { ok: true, result: 'removed' } : { ok: false, status: 404, error: 'That draft is not on the list.' };
  }
  const answer = await deps.saveMap(action, by);
  await deps.record({ profileId: by, action: name, target, result: answer === 'saved' ? 'ok' : 'refused', ...(answer === 'saved' ? {} : { detail: answer }) });
  return answer === 'full' ? { ok: false, status: 503, error: 'The team has 200 drafts. Delete one first.' } : { ok: true, result: answer };
}

type Rpc = (fn: string, args: object) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
export const mapDeps = (rpc: Rpc): MapDeps => ({
  saveMap: async (a, by) => {
    const { data, error } = await rpc('ops_map_save', {
      p_draft: a.draft, p_name: a.name, p_version: a.version.id, p_after: a.after, p_claude: a.version.claude,
      p_label: a.version.name, p_what: a.version.what, p_map: a.map, p_by: by
    });
    if (error) throw new Error(`ops_map_save: ${error.message}`);
    return String(data);
  },
  removeMap: async (draft, by) => {
    const { data, error } = await rpc('ops_map_remove', { p_draft: draft, p_by: by });
    if (error) throw new Error(`ops_map_remove: ${error.message}`);
    return data === true;
  }
});
