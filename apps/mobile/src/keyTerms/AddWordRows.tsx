// The rows in Key Words that a typed word is in, on Add a key word (Caleb,
// 2026-12-04; the 12-04 mockup 3-pick-translate-add.png, part 7;
// docs/decisions/2026-12-07-key-words-in-rows.md): a small table of each
// row in every language it uses, the open language's column last, each line
// ending with +. + picks the row the new word goes in when it is added (a
// tap again takes the pick off); the picked row shows the word typed for
// the language. Nothing shows while nothing typed matches a row.
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { readerLanguage } from '../reference/languages';
import { rowsMatching, rowsTable, TEAM } from './columnsModel';
import { RowPlus, RowTable } from './RowTable';
import { useKeyWordRows } from './useKeyWordRows';

export function AddWordRows(props: { ctx: Ctx; typed: string; rendering: string; language: string; picked: string | null; onPick: (rowId: string | null) => void }) {
  const rows = useKeyWordRows(props.ctx, true);
  const found = useMemo(() => rowsMatching(rows.index, rows.placed, props.typed), [rows.index, rows.placed, props.typed]);
  const table = useMemo(() => rowsTable(found, rows.placed, ['eng', readerLanguage()], true), [found, rows.placed]);
  if (!table.rows.length) return null;
  const team = table.columns.indexOf(TEAM);
  const said = props.rendering.trim();
  const cells = table.rows.map((r) => (r.rowId === props.picked && said
    ? r.cells.map((c, at) => (at === team ? [...c, { termId: 'new', label: said, gloss: '', team: true, status: '' }] : c))
    : r.cells));
  return (
    <RowTable columns={table.columns.map((k) => (k === TEAM ? props.language : rows.name(k)))} rows={cells} mark={team} testID="add-word-rows"
      plus={(i) => {
        const rowId = table.rows[i]!.rowId!;
        const on = rowId === props.picked;
        return <RowPlus on={on} label={t('reference.keyWords.inRow', { language: props.language })} help={t('reference.keyWords.inRowHelp', { language: props.language })}
          testID={`add-word-row-${i}`} onPress={() => props.onPick(on ? null : rowId)} />;
      }} />
  );
}
