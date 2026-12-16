// "Key Words" on a key word's sheet over the recorder (Caleb, 2026-12-04:
// while translating and reviewing, the match among three languages shows;
// the 12-04 mockup 3-pick-translate-add.png, part 6): the rows the word is
// in, as a small table in every language the rows use, the open language's
// column last and in the primary colour
// (docs/decisions/2026-12-07-key-words-in-rows.md). Nothing here leaves the
// sheet, so a recording goes on under it. Nothing shows for a word in no row.
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { readerLanguage } from '../reference/languages';
import { SectionLabel } from '../ui/kit';
import { rowsTable, TEAM } from './columnsModel';
import { RowTable } from './RowTable';
import { useKeyWordRows } from './useKeyWordRows';

export function InKeyWords(props: { ctx: Ctx; termId: string }) {
  const rows = useKeyWordRows(props.ctx, true);
  const table = useMemo(() => rowsTable(rows.index.of(props.termId), rows.placed, ['eng', readerLanguage()]), [rows.index, rows.placed, props.termId]);
  if (!table.rows.length) return null;
  const mark = table.columns.indexOf(TEAM);
  return (
    <>
      <SectionLabel label={t('config.keyTerms.title')} />
      <RowTable columns={table.columns.map(rows.name)} rows={table.rows.map((r) => r.cells)} mark={mark >= 0 ? mark : undefined} testID="in-key-words" />
    </>
  );
}
