// Me → Languages I read (docs/decisions/2026-12-04-each-person-sees-their-languages-first.md):
// the row, and its sheet (ReadingSheet.tsx), which loads when opened. In a
// review, the check's helps and the Bibles in these languages come first;
// the others wait under Other languages.
import { Suspense, useState, type ComponentProps } from 'react';
import { t } from '../i18n';
import { joinAnd, languageLabel } from '../admin/adminModel';
import { readModule, registerLoader } from '../shell/lazyModules';
import type { Ctx } from '../shell/ctx';
import { Row } from '../ui/kit';
import type * as Sheet from './ReadingSheet';
import { useReadingLanguages } from './useReadingLanguages';

const loadSheet = () => import('./ReadingSheet');
registerLoader(loadSheet);
function LoadedSheet(props: ComponentProps<typeof Sheet.ReadingSheet>) { const Shown = readModule(loadSheet).ReadingSheet; return <Shown {...props} />; }

/** Me's row: the languages this person reads, by name. */
export function ReadingRow(props: { ctx: Ctx; last?: boolean }) {
  const [open, setOpen] = useState(false);
  const { reads } = useReadingLanguages(props.ctx.session.actorId);
  return (
    <>
      <Row icon="book" label={t('reading.row')} sub={joinAnd(reads.map(languageLabel))} help={t('reading.help')}
        onPress={() => setOpen(true)} {...(props.last ? { last: true } : {})} />
      {open ? <Suspense fallback={null}><LoadedSheet ctx={props.ctx} onClose={() => setOpen(false)} /></Suspense> : null}
    </>
  );
}
