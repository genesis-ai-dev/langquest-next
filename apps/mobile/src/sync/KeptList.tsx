// Which passages this device keeps for offline, with the room each takes: inside Sync and offline's Ready for offline
// (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md, amended 2026-12-26). The fold's own line says how
// many; this says which. Only the Sync screen shows it, and it loads when first opened (screens/sync.tsx).
import { unitTitle, unitOrder } from '@langquest-next/core';
import { useState } from 'react';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { HelpRow } from '../helpMode/helpBadge';
import { Group, Row, SectionLabel, ShowMore } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useKeptSizes } from '../study/useKeptSizes';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { keptRows, keptRowWords } from './keptListModel';
import { DownloadButton } from './offline';
import { joined } from './syncScreenModel';
import { useKeptOffline } from './useKeptOffline';
import { useReferenceRevision } from './useOfflineSummary';

/** Passages listed at first, so what is under the list stays near; then this many more a tap. */
const FIRST = 5;
const STEP = 15;

/**
 * "Passages kept on this device · 240 MB": each kept passage, a tap to open it, and its own download button, which says
 * whether all of it is here and stops keeping it. A passage let go here stays listed until the fold closes, so its
 * button can keep it again.
 */
export function KeptList(props: { ctx: Ctx }) {
  const { ctx } = props;
  const { state, languageId } = ctx.language;
  useReferenceRevision();
  const kept = useKeptOffline(ctx);
  // Every passage kept at some moment while the list was open.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  if ([...kept.keys()].some((unitId) => !seen.has(unitId))) setSeen(new Set([...seen, ...kept.keys()]));
  const [limit, setLimit] = useState(FIRST);
  const keptIds = keptRows(kept.keys(), [], (id) => (state ? unitOrder(state, id) : undefined));
  const sizes = useKeptSizes(ctx, keptIds);
  if (!state || !languageId) return null;
  const rows = keptRows(kept.keys(), seen, (id) => unitOrder(state, id));
  if (rows.length === 0) return null;
  const shown = rows.slice(0, limit);
  return (
    <>
      <SectionLabel label={joined(t('offline.kept.title'), sizes && sizes.total > 0 ? formatBytes(sizes.total) : null)} />
      <Group>
        {shown.map((unitId, i) => (
          <HelpRow key={unitId} of="sync.kept">
            <Row testID={`kept-${unitId}`} label={unitTitle(state, unitId)} sub={keptRowWords(kept.get(unitId) ?? null, sizes?.byUnit.get(unitId))}
              help={t('map.row.openHelp')} last={i === shown.length - 1} onPress={() => ctx.openPassage(unitId, languageId)}
              action={<DownloadButton ctx={ctx} unitId={unitId} testID={`kept-button-${unitId}`} />} />
          </HelpRow>
        ))}
      </Group>
      <ShowMore remaining={rows.length - limit} step={STEP} onMore={() => setLimit((n) => n + STEP)} />
      {sizes?.shared ? <Text style={txt.xs}>{t('offline.kept.shared')}</Text> : null}
    </>
  );
}
