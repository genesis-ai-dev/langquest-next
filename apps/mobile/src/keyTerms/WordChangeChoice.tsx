// When a team adds a word to a key word that has words already, it says
// whether the new word is said instead of an older one or as well
// (docs/decisions/2026-12-02-key-word-change-flags.md; the agreed mock
// "key-word-flags" replace). Only "Instead of" puts a key mark on the
// versions recorded before it.
import { View } from 'react-native';
import { t } from '../i18n';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { Group, Ico, Row } from '../ui/kit';
import { C, space } from '../ui/theme';
import type { TermWord } from './model';

/** The word an "Instead of" replaces, `AS_WELL` for "As well as", or null before the person picks. */
export type WordChange = string | null;
export const AS_WELL = '';

const wordName = (w: Pick<TermWord, 'rendering'>) => w.rendering || t('keyTerms.marks.saidWord');

export function WordChangeChoice(props: { ctx: Ctx; words: readonly TermWord[]; value: WordChange; onChange: (v: WordChange) => void }) {
  const { words } = props;
  return (
    <Group>
      {/* help-each: each "Instead of" names a different older word */}
      {words.map((w) => (
        <Row key={w.id} testID={`instead-of-${w.id}`} role="radio" selected={props.value === w.id} label={t('keyTerms.marks.instead')} sub={wordName(w)}
          help={t('keyTerms.marks.insteadHelp')} onPress={() => props.onChange(w.id)}
          leading={<Lead icon="swap" />}
          right={<Radio on={props.value === w.id} />}
          {...(w.voice ? { below: <AudioClip language={props.ctx.language} hashes={[w.voice]} label={t('keyTerms.marks.playWord')} /> } : {})} />
      ))}
      <Row testID="as-well-as" role="radio" selected={props.value === AS_WELL} label={t('keyTerms.marks.asWell')} sub={words.map(wordName).join(', ')}
        help={t('keyTerms.marks.asWellHelp')} onPress={() => props.onChange(AS_WELL)} last
        leading={<Lead icon="plus" />} right={<Radio on={props.value === AS_WELL} />} />
    </Group>
  );
}

function Lead(props: { icon: 'swap' | 'plus' }) {
  return (
    <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' }}>
      <Ico name={props.icon} size={22} color={C.primary} />
    </View>
  );
}

/** Drawn only: the row takes the tap and speaks as the radio. */
function Radio(props: { on: boolean }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: props.on ? C.primary : C.faint, alignItems: 'center', justifyContent: 'center', marginLeft: space.xs }}>
      {props.on ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: C.primary }} /> : null}
    </View>
  );
}
