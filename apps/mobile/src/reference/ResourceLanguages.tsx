// Resource languages, above the Bibles, guides and key words they decide
// (Caleb, 2026-12-22): a pill for each language with × to take it off, and
// + to add another without leaving the screen. New language's step 4, a
// ready language's Reference material and Get ready's question 2 all show
// it. The main language is the first (decision 130), and the last one left
// has no ×: a team always has one.
import { useState } from 'react';
import { View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { ChipWrap, Group, Ico, IconBtn, RemovableChip, Row, SectionLabel, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { TOP_LANGUAGES } from './languageChoices';
import { LanguageFinder } from './LanguageFinder';
import { useLanguageFinder } from './useLanguageFinder';
import { languageLabel, readerLanguage, sameLanguage } from './languages';
import { useReferenceLanguages } from './useReferenceLanguages';

export function ResourceLanguages(props: {
  ctx: Ctx;
  /** The languages chosen, the main one first. */
  languages: readonly string[];
  /** Left out for someone who may only look: the pills alone. */
  onChange?: ((codes: string[]) => void) | undefined;
  /** A change is being saved. */
  busy?: boolean;
  /** The main language cannot go yet: what follows it (a guide set) is still arriving. */
  mainWaits?: boolean;
}) {
  const { languages, onChange } = props;
  const [adding, setAdding] = useState(false);
  return (
    <View testID="resource-languages" style={{ gap: space.sm }}>
      <SectionLabel label={t('referenceLanguage.pills')} />
      <ChipWrap>
        {/* help-each: each pill is a different language */}
        {languages.map((code, i) => (
          <HelpRow key={code} of="referenceLanguage.pill">
            <RemovableChip label={languageLabel(code)} removeLabel={t('known.remove', { name: languageLabel(code) })} removeHelp={t('referenceLanguage.removeHelp')}
              disabled={!!props.busy || (i === 0 && !!props.mainWaits)}
              onRemove={onChange && languages.length > 1 ? () => onChange(languages.filter((l) => l !== code)) : undefined} />
          </HelpRow>
        ))}
        {onChange ? (
          <IconBtn testID="add-resource-language" name="plus" label={t('referenceLanguage.add')} help={t('referenceLanguage.addHelp')} bg={C.primary} color={C.white}
            disabled={!!props.busy} onPress={() => setAdding(true)} />
        ) : null}
      </ChipWrap>
      {adding && onChange ? (
        <AddLanguageSheet ctx={props.ctx} languages={languages} onClose={() => setAdding(false)}
          onAdd={(code) => {
            setAdding(false);
            if (!languages.some((l) => sameLanguage(l, code))) onChange([...languages, code]);
          }} />
      ) : null}
    </View>
  );
}

/** The languages to add, those with the most to read first, and a search of every other. A tap adds one and closes. */
function AddLanguageSheet(props: { ctx: Ctx; languages: readonly string[]; onAdd: (code: string) => void; onClose: () => void }) {
  const refs = useReferenceLanguages(props.ctx, [...props.languages, readerLanguage(), 'eng']);
  // A language is in one place only: those chosen are the pills behind this sheet.
  const listed = refs.choices.filter((c) => !props.languages.some((l) => sameLanguage(l, c.language))).slice(0, TOP_LANGUAGES);
  const finder = useLanguageFinder({ choices: refs.choices, listed });
  return (
    <Sheet visible title={t('referenceLanguage.add')} onClose={props.onClose}>
      <LanguageFinder finder={finder} onPick={props.onAdd} />
      {finder.searching ? null : (
        <Group>
          {/* help-each: each row is a different language */}
          {listed.map((c, i) => (
            <HelpRow key={c.language} of="referenceLanguage.toAdd">
              <Row icon="globe" label={languageLabel(c.language)} sub={finder.line(c)} help={t('referenceLanguage.pickHelp')} last={i === listed.length - 1}
                right={<Ico name="plus" size={22} color={C.primary} />}
                onPress={() => props.onAdd(c.language)} />
            </HelpRow>
          ))}
        </Group>
      )}
      {refs.loading ? <Text style={txt.smMuted}>{t('common.loading')}</Text> : null}
    </Sheet>
  );
}
