// The sheets of the passage record: a team step's checks, why a check is
// skipped or a step moved past, and a note on the passage.
import { checkName } from '../flows/kindsModel';
import { newCommandId, type FlowStepStatus, type KindStatus } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { GhostBtn, Group, ReasonSheet, Sheet } from '../ui/kit';
import type { RowAction } from './recordTextModel';
import { overrideInput, skipInput } from './recordInputsModel';
import type { stepSheet } from './recordModel';
import { HelpRow } from '../helpMode/helpBadge';
import { newId, perform } from './passageCommands';
import { overrideReasons, skipReasons, voiceFor } from './recordHelp';
import { AddNoteSheet, KindActionRow } from './recordParts';
import type { PassageView } from './passageView';

/** The check being left out, and its step. */
export interface Skipping { kindId: string; stepId: string }

export function RecordSheets(props: {
  ctx: Ctx; v: PassageView;
  openStep: FlowStepStatus | undefined; sheetOf: (step: FlowStepStatus) => ReturnType<typeof stepSheet>; setOpenStepId: (stepId: string | null) => void;
  onRowAction: (a: RowAction, k: KindStatus, step: FlowStepStatus, askedMe: boolean) => void;
  /** Runs once the step's sheet has closed. */
  afterSheet: (fn: () => void) => void;
  skipping: Skipping | null; setSkipping: (x: Skipping | null) => void;
  overriding: string | null; setOverriding: (stepId: string | null) => void;
  noting: null | 'note' | 'say'; setNoting: (x: null) => void;
}) {
  const { ctx, v, openStep, setOpenStepId, onRowAction, afterSheet, skipping, setSkipping, overriding, setOverriding, noting, setNoting } = props;
  const { unitId } = v;
  const openSheet = openStep ? props.sheetOf(openStep) : undefined;
  return (
    <>
      {openSheet && openStep ? (
        <Sheet visible title={openSheet.title} sub={openSheet.sub || undefined} onClose={() => setOpenStepId(null)}>
          <Group>{openSheet.rows.map((row, i) => (
            <HelpRow key={row.status.kindId} of="passage.stepCheck">
              <KindActionRow row={row} step={openStep} first={i === 0} compact={false}
                onAction={onRowAction} onMore={() => setOpenStepId(openStep.step.id)} />
            </HelpRow>
          ))}</Group>
          {openSheet.movePast ? (
            <GhostBtn label={t('passage.page.movePastThis')} tone="red" help={t('passage.page.movePastHelp')} onPress={() => afterSheet(() => setOverriding(openStep.step.id))} />
          ) : null}
        </Sheet>
      ) : null}
      {skipping ? (
        <ReasonSheet visible title={t('passage.page.skip.title', { kind: checkName(skipping.kindId, v.kinds) })}
          sub={t('passage.page.skip.sub')}
          quickReasons={skipReasons()} confirmLabel={t('passage.page.skip.confirm')} voice={voiceFor(ctx)} onClose={() => setSkipping(null)}
          onConfirm={(r) => {
            const { kindId, stepId } = skipping;
            setSkipping(null);
            void perform(ctx, (c) => c.depart(skipInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId, kindId, stepId, reason: r })),
              t('passage.page.skip.done', { kind: checkName(kindId, v.kinds) }));
          }} />
      ) : null}
      {overriding ? (
        <ReasonSheet visible title={t('passage.page.override.title')} tone="red"
          sub={t('passage.page.override.sub')}
          quickReasons={overrideReasons()} confirmLabel={t('passage.page.override.confirm')} voice={voiceFor(ctx)} onClose={() => setOverriding(null)}
          onConfirm={(r) => {
            const stepId = overriding;
            setOverriding(null);
            void perform(ctx, (c) => c.depart(overrideInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId, stepId, reason: r })),
              t('passage.page.override.done'));
          }} />
      ) : null}
      {noting ? <AddNoteSheet ctx={ctx} v={v} say={noting === 'say'} onClose={() => setNoting(null)} /> : null}
    </>
  );
}
