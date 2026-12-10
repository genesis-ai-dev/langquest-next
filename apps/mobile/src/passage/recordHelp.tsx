// What the record says in help mode and in its reason sheets (screens/passage.tsx and the parts in passage/).
import type { KindState } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import type { RowAction } from './recordTextModel';
import type { RecordMain } from './recordModel';
import { VoiceNote } from '../recording/voiceNote';

/** Quick reasons for setting a step aside; the one picked is the person's reason, in their language. */
export function skipReasons(): string[] {
  return [t('passage.page.skipReasons.nobody'), t('passage.page.skipReasons.covered'), t('passage.page.skipReasons.notNeeded')];
}

export function overrideReasons(): string[] {
  return [t('passage.page.overrideReasons.visitFar'), t('passage.page.overrideReasons.informal')];
}

/** What the record's main button does, as help mode says it. */
export function mainHelp(m: RecordMain): string {
  switch (m.id) {
    case 'hearFeedback': return t('passage.page.mainHelp.hearFeedback');
    case 'check': return m.produces ? t('passage.page.mainHelp.backTranslate') : t('passage.page.mainHelp.check');
    case 'study': return t('passage.page.mainHelp.study');
    case 'record': return t('passage.page.mainHelp.record');
    case 'ask': return t('passage.page.mainHelp.ask');
  }
}

/** What a check's round mark means (its colour and icon), as help mode says it. */
export function markHelp(state: KindState): string {
  switch (state) {
    case 'approved': return t('passage.page.marks.approved');
    case 'addressed': return t('passage.page.marks.addressed');
    case 'suggestions': return t('passage.page.marks.suggestions');
    case 'asked': return t('passage.page.marks.asked');
    case 'skipped': return t('passage.page.marks.skipped');
    case 'locked': return t('passage.page.marks.locked');
    case 'todo': return t('passage.page.marks.todo');
  }
}

/** What a step's action button does in the step sheet (recordModel's row actions), as help mode says it. */
export function actionHelp(id: RowAction['id']): string {
  switch (id) {
    case 'do': return t('passage.page.actionHelp.do');
    case 'send': return t('passage.page.actionHelp.send');
    case 'ask': return t('passage.page.actionHelp.ask');
    case 'log': return t('passage.page.actionHelp.log');
    case 'skip': return t('passage.page.actionHelp.skip');
    case 'undo': return t('passage.page.actionHelp.undo');
  }
}

/** The `voice` slot of ReasonSheet. */
export function voiceFor(ctx: Ctx, label?: string) {
  return ({ hash, onChange }: { hash: string | null; onChange: (h: string | null) => void }) => (
    <VoiceNote ctx={ctx} label={label ?? t('recording.voiceNote.sayWhyInstead')} hash={hash} onChange={onChange} />
  );
}
