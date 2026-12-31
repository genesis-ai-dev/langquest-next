// A note at a moment, while back-translating (btWorkspace.tsx).
import { useState } from 'react';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatClock, formatNumber } from '../i18n/format';
import { Field, PrimaryBtn, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { VoiceNote } from './voiceNote';
import type { NotePlace } from './notePlace';

/** A note at a moment of a part, for whoever checks the back translation. */
export function MomentSheet(props: {
  ctx: Ctx; part: number; atMs: number; hash: string | null; checkedBy: string | undefined;
  /** An earlier note already holds the one voice note: this one is typed. */
  spokenTaken: boolean;
  /** The draft's one voice note (useBackTranslationDone.ts). */
  at: NotePlace;
  onHash: (h: string | null) => void; onClose: () => void; onSave: (text: string, spoken: boolean) => void;
}) {
  const [text, setText] = useState('');
  const spoken = !props.spokenTaken && !!props.hash;
  return (
    <Sheet visible title={t('backTranslation.noteAtPart', { time: formatClock(props.atMs), part: formatNumber(props.part + 1) })}
      sub={props.checkedBy ? t('backTranslation.noteSub', { check: props.checkedBy }) : t('backTranslation.noteSubNext')} onClose={props.onClose}
      footer={<PrimaryBtn help={t('help.stock.addNote')} label={t('backTranslation.addNote')} disabled={!text.trim() && !spoken} onPress={() => props.onSave(text.trim(), spoken)} />}>
      {props.spokenTaken
        ? <Text style={txt.smMuted}>{t('backTranslation.oneSpokenNote')}</Text>
        : <VoiceNote ctx={props.ctx} label={t('common.sayIt')} hash={props.hash} at={props.at} onChange={(h) => props.onHash(h)} />}
      <Field help={t('help.stock.typeOwnWords')} value={text} onChangeText={setText} placeholder={t('backTranslation.typeNoMatch')} multiline />
    </Sheet>
  );
}
