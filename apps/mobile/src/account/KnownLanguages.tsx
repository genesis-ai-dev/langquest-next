// Me → Languages I know (docs/decisions/2026-12-04-each-person-sees-their-languages-first.md):
// the row, and its sheet (KnownSheet.tsx), which loads when opened. In a
// review, the check's helps and the Bibles in these languages come first;
// the others wait under Other languages.
import { Suspense, useState, type ComponentProps } from 'react';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { languageLabel } from '../reference/languages';
import { readModule, registerLoader } from '../shell/lazyModules';
import type { Ctx } from '../shell/ctx';
import { Row } from '../ui/kit';
import type * as Sheet from './KnownSheet';
import { useKnownLanguages } from './useKnownLanguages';

const loadSheet = () => import('./KnownSheet');
registerLoader(loadSheet);
function LoadedSheet(props: ComponentProps<typeof Sheet.KnownSheet>) { const Shown = readModule(loadSheet).KnownSheet; return <Shown {...props} />; }

/** Me's row: the languages this person knows, by name. */
export function KnownRow(props: { ctx: Ctx; last?: boolean }) {
  const [open, setOpen] = useState(false);
  const { knows } = useKnownLanguages(props.ctx.session.actorId);
  return (
    <>
      <Row icon="book" label={t('known.row')} sub={joinAnd(knows.map(languageLabel))} help={t('known.help')}
        onPress={() => setOpen(true)} {...(props.last ? { last: true } : {})} />
      {open ? <Suspense fallback={null}><LoadedSheet ctx={props.ctx} onClose={() => setOpen(false)} /></Suspense> : null}
    </>
  );
}
