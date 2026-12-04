// Under the helps and Bibles in the reader's languages (Me → Languages I read):
// the ones in other languages, one tap away, never hidden
// (docs/decisions/2026-12-04-each-person-sees-their-languages-first.md).
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Ico, Row } from '../ui/kit';
import { C } from '../ui/theme';

export function OtherLanguagesRow(props: { count: number; open: boolean; onPress: () => void; last?: boolean }) {
  return (
    <Row icon="globe" label={t('reading.other')} badge={formatNumber(props.count)} help={t('reading.otherHelp')} expanded={props.open}
      right={<Ico name={props.open ? 'up' : 'down'} size={22} color={C.muted} />} onPress={props.onPress} {...(props.last ? { last: true } : {})} />
  );
}
