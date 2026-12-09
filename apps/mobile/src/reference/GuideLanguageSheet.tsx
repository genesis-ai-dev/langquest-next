// Choosing a guide set's language (decision 84): FIA comes in several
// languages, so turning it on for a team asks which one, with the reader's
// own language picked when the set has it, else English. Each language says
// how many passages it covers, so the gaps show before anyone chooses. FIA's
// key words are chosen the same way, each language saying how many words it
// has (decision 172), and notes on verses, how many notes. A dictionary
// may come in several languages at once (Caleb, 2026-12-07), so each person
// reads it in one they know: its languages are ticked, each saying how much
// a phone downloads, and the button says the total. FIA's guides are
// ticked the same way (Caleb, 2026-12-08): each person reads a passage's guide
// in a language they know, or the team's where theirs has none.
import { useState } from 'react';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { GhostBtn, PrimaryBtn, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { RadioRow } from '../admin/admin';
import { guideShortName, languageLabel } from '../admin/adminModel';
import { formatBytes } from '../i18n/format';
import { space } from '../ui/theme';
import { setKindOf, suggestedMember, type GuideSet, type SetKind, type SetMember } from './guideSets';
import { languagesLine, readerLanguage, sameLanguage } from './languages';

export function GuideLanguageSheet(props: {
  set: GuideSet;
  /** The members the team has now (none when it is off). */
  chosen: readonly SetMember[];
  /** The language whose team it is for, by name. */
  team: string;
  /** The language to suggest when the set has it: the team's reference language; else the reader's. */
  prefer?: string;
  busy?: boolean;
  onUse: (m: SetMember) => void;
  /** For a dictionary: use every language ticked. */
  onUseMany?: (ms: SetMember[]) => void;
  /** Offered when the set is on: stop offering it to the team. */
  onOff?: () => void;
  onClose: () => void;
}) {
  const kind = setKindOf(props.set);
  if (props.onUseMany && (kind === 'dictionary' || kind === 'guide')) return <ManyLanguagesSheet {...props} onUseMany={props.onUseMany} />;
  return <OneLanguageSheet {...props} />;
}

/** A set's one language for the team, picked from its languages. */
function OneLanguageSheet(props: Parameters<typeof GuideLanguageSheet>[0]) {
  const { set } = props;
  const reader = readerLanguage();
  const [language, setLanguage] = useState(() => suggestedMember(set, props.prefer ?? reader, props.chosen).language);
  const picked = set.members.find((m) => m.language === language) ?? set.members[0]!;
  const short = guideShortName(set.name);
  const now = props.chosen.length === 1 && props.chosen[0]!.language === picked.language;
  // A set of key-word lists counts words, a set of notes notes, of questions questions and of pictures pictures, not passages.
  const kind = setKindOf(set);
  const say = (by: Record<SetKind, () => string>) => by[kind]();
  const size = (count: number) => say({
    words: () => t('reference.words', { count }), notes: () => t('reference.notesCount', { count }),
    questions: () => t('config.questions.count', { count }), pictures: () => t('reference.picturesCount', { count }), dictionary: () => t('reference.dictionary.articles', { count }), guide: () => t('reference.setLanguage.passages', { count })
  });
  const gaps = { name: short, language: languageLabel(picked.language), count: picked.passages };
  return (
    <Sheet visible title={t('reference.setLanguage.title', { name: short })} sub={t('reference.setLanguage.sub', { count: set.members.length, team: props.team })} onClose={props.onClose}
      footer={<>
        <PrimaryBtn label={now ? t('reference.setLanguage.keep', { language: languageLabel(picked.language) }) : t('reference.setLanguage.use', { language: languageLabel(picked.language) })}
          busy={props.busy} help={now ? t('reference.setLanguage.keepHelp') : say({
            words: () => t('reference.setLanguage.wordsUseHelp'), notes: () => t('reference.setLanguage.notesUseHelp'),
            questions: () => t('reference.setLanguage.questionsUseHelp'), pictures: () => t('reference.setLanguage.picturesUseHelp'), dictionary: () => t('reference.setLanguage.dictionaryUseHelp'), guide: () => t('reference.setLanguage.useHelp')
          })} onPress={() => (now ? props.onClose() : props.onUse(picked))} />
        {props.onOff ? <GhostBtn label={t('reference.setLanguage.off', { name: short })} disabled={props.busy} help={say({
          words: () => t('reference.setLanguage.wordsOffHelp'), notes: () => t('reference.setLanguage.notesOffHelp'),
          questions: () => t('reference.setLanguage.questionsOffHelp'), pictures: () => t('reference.setLanguage.picturesOffHelp'), dictionary: () => t('reference.setLanguage.dictionaryOffHelp'), guide: () => t('reference.setLanguage.offHelp')
        })} onPress={props.onOff} /> : null}
      </>}>
      {set.members.map((m) => (
        <HelpRow key={m.language} of="reference.setLanguage">
          <RadioRow icon="globe" label={languageLabel(m.language)} on={m.language === picked.language} onPress={() => setLanguage(m.language)}
            help={say({
              words: () => t('reference.setLanguage.wordsRowHelp'), notes: () => t('reference.setLanguage.notesRowHelp'),
              questions: () => t('reference.setLanguage.questionsRowHelp'), pictures: () => t('reference.setLanguage.picturesRowHelp'), dictionary: () => t('reference.setLanguage.dictionaryRowHelp'), guide: () => t('reference.setLanguage.rowHelp')
            })}
            sub={[size(m.passages), sameLanguage(m.language, reader) ? t('reference.setLanguage.yours') : ''].filter(Boolean).join(' · ')} />
        </HelpRow>
      ))}
      <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
        {say({
          words: () => t('reference.setLanguage.wordsGaps', gaps), notes: () => t('reference.setLanguage.notesGaps', gaps),
          questions: () => t('reference.setLanguage.questionsGaps', gaps), pictures: () => t('reference.setLanguage.picturesGaps', gaps), dictionary: () => t('reference.setLanguage.dictionaryGaps', gaps), guide: () => t('reference.setLanguage.gaps', gaps)
        })}
      </Text>
    </Sheet>
  );
}

/** A dictionary's or a guide set's languages, ticked: each with its articles or passages and its download size, the total on the button. */
function ManyLanguagesSheet(props: Parameters<typeof GuideLanguageSheet>[0] & { onUseMany: (ms: SetMember[]) => void }) {
  const { set } = props;
  const reader = readerLanguage();
  const [ticked, setTicked] = useState<readonly string[]>(() =>
    props.chosen.length ? props.chosen.map((m) => m.language) : [suggestedMember(set, props.prefer ?? reader).language]);
  const picked = set.members.filter((m) => ticked.includes(m.language));
  const short = guideShortName(set.name);
  const same = picked.length === props.chosen.length && picked.every((m) => props.chosen.some((c) => c.language === m.language));
  const total = picked.every((m) => m.bytes !== undefined) ? picked.reduce((n, m) => n + m.bytes!, 0) : null;
  const language = languagesLine(picked.map((m) => m.language));
  const toggle = (l: string) => setTicked((now) => (now.includes(l) ? now.filter((x) => x !== l) : [...now, l]));
  const guide = setKindOf(set) === 'guide';
  return (
    <Sheet visible title={t('reference.setLanguage.titleMany', { name: short })} sub={t('reference.setLanguage.subMany', { count: set.members.length, team: props.team })} onClose={props.onClose}
      footer={<>
        <PrimaryBtn label={same ? t('reference.setLanguage.keep', { language }) : total !== null ? t('reference.setLanguage.useSized', { language, size: formatBytes(total) }) : t('reference.setLanguage.use', { language })}
          disabled={!picked.length} busy={props.busy} help={same ? t('reference.setLanguage.keepHelp') : guide ? t('reference.setLanguage.guideManyUseHelp') : t('reference.setLanguage.dictionaryManyUseHelp')}
          onPress={() => (same ? props.onClose() : props.onUseMany(picked))} />
        {props.onOff ? <GhostBtn label={t('reference.setLanguage.off', { name: short })} disabled={props.busy} help={guide ? t('reference.setLanguage.offHelp') : t('reference.setLanguage.dictionaryOffHelp')} onPress={props.onOff} /> : null}
      </>}>
      {set.members.map((m) => (
        <HelpRow key={m.language} of="reference.setLanguage">
          <RadioRow many icon="globe" label={languageLabel(m.language)} on={ticked.includes(m.language)} onPress={() => toggle(m.language)}
            help={guide ? t('reference.setLanguage.guideRowHelpMany') : t('reference.setLanguage.dictionaryRowHelpMany')}
            sub={[guide ? t('reference.setLanguage.passages', { count: m.passages }) : t('reference.dictionary.articles', { count: m.passages }), m.bytes !== undefined ? formatBytes(m.bytes) : '', sameLanguage(m.language, reader) ? t('reference.setLanguage.yours') : ''].filter(Boolean).join(' · ')} />
        </HelpRow>
      ))}
    </Sheet>
  );
}
