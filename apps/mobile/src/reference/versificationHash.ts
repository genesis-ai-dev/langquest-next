import { CommandError, type LibraryDoc, type VersificationDoc } from '@langquest-next/core';
import { t } from '../i18n';
import { loadDocs } from '../library/docStore';
import type { SharedItem } from '../library/model';
import type { useLibrary } from '../library/useLibrary';

/**
 * The hash of this organization's versification with `code` ("eng"): one
 * it has, else LangQuest's, followed now so documents may depend on it.
 */
export async function versificationHash(lib: ReturnType<typeof useLibrary>, code: string, shared: SharedItem[]): Promise<string> {
  const own = lib.items('versification').filter((v) => v.current && !v.archived);
  const docs = await loadDocs(lib.orgId, own.map((v) => v.current)).catch(() => new Map<string, LibraryDoc>());
  const hit = own.find((v) => (docs.get(v.current!) as VersificationDoc | undefined)?.code === code);
  if (hit) return hit.current!;
  const row = shared.find((s) => s.org_id === 'langquest' && s.item_id === `langquest.versification.${code}`)
    ?? shared.find((s) => s.item_id.endsWith(`.versification.${code}`));
  if (!row) throw new CommandError(t('reference.errors.noVersification', { code: code.toUpperCase() }));
  await lib.subscribe(row, true);
  return row.latest_hash;
}
