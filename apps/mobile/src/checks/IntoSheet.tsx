// The language a step that makes something (back translation) makes it in
// (decisions.md 146): the organization's own languages first, then the
// team's reference languages, the one it has now among them, any other found
// in the language list or typed. A language is kept as an organization's is
// (decision 78): linked to the language list when the list has it, else by
// the typed name, linked later here
// (docs/decisions/2026-12-08-a-steps-language-links-to-the-language-list.md).
import { useState } from 'react';
import { View } from 'react-native';
import { PrimaryBtn, SearchField, SectionLabel, Sheet } from '../ui/kit';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { QuietLink, RadioRow } from '../admin/admin';
import { languageLabel } from '../reference/languages';
import { LanguoidPicker } from '../org/languoidPicker';
import { useLanguoidLinks, useLanguoidSearch } from '../org/useLanguoids';
import { referenceChoice, sameStepLanguage, stepLanguageChoices, type StepLanguage, type StepLanguageChoice } from './stepLanguageModel';

export function IntoSheet(props: {
  visible: boolean;
  /** The check, as its sheet's line names it. */
  check: string;
  /** The language it is made in now. */
  current: StepLanguage;
  /** The organization's name, over its languages. */
  orgName?: string;
  /** The organization's own languages (orgChoices): shown first. */
  org: readonly StepLanguageChoice[];
  /** The team's reference languages, by code: the likely answers. */
  languages: readonly string[];
  onPick: (language: StepLanguage) => void;
  onClose: () => void;
}) {
  // Searching for another language, or for the one it is in now, to link it.
  const [searching, setSearching] = useState<'another' | 'link' | null>(null);
  const [q, setQ] = useState('');
  const search = useLanguoidSearch(q, searching !== null);
  const links = useLanguoidLinks(props.languages, props.visible);
  const { org, reference } = stepLanguageChoices({
    current: props.current, org: props.org,
    reference: props.languages.map((code) => referenceChoice(code, languageLabel(code), links))
  });
  const close = () => { setSearching(null); setQ(''); props.onClose(); };
  const pick = (l: StepLanguage) => { setSearching(null); setQ(''); props.onPick(l); };
  const typed = q.trim();
  // Not linked, and no language offered is it linked: search the list for it, keeping its name.
  const unlinked = !props.current.languoid && !!props.current.name && ![...org, ...reference].some((c) => c.languoid && sameStepLanguage(c, props.current));
  const row = (c: StepLanguageChoice) => {
    const on = sameStepLanguage(c, props.current);
    const sub = c.languoid ? c.languoid.code.toUpperCase() : c.key === 'current' ? t('org.link.notLinked') : undefined;
    return (
      <HelpRow key={c.key} of="checks.into">
        <RadioRow icon="globe" label={c.name} {...(sub ? { sub } : {})} on={on} help={t('checks.into.pickHelp')}
          onPress={() => pick({ name: c.name, ...(c.languoid ? { languoid: c.languoid } : {}) })} />
      </HelpRow>
    );
  };
  return (
    <Sheet visible={props.visible} title={t('checks.into.title')} sub={props.check} onClose={close}
      footer={searching === 'another' && typed && (search.status === 'none' || search.status === 'unreachable')
        ? <PrimaryBtn label={t('checks.into.useTyped', { name: typed })} icon="check" help={t('checks.into.useTypedHelp')} onPress={() => pick({ name: typed })} /> : undefined}>
      {org.length ? (
        <View style={{ gap: 10 }}>
          {props.orgName ? <SectionLabel label={props.orgName} /> : null}
          {org.map(row)}
        </View>
      ) : null}
      <View style={{ gap: 10 }}>
        {org.length ? <SectionLabel label={t('config.reference.title')} /> : null}
        {reference.map(row)}
      </View>
      {searching ? (
        <>
          <SearchField value={q} onChangeText={setQ} placeholder={searching === 'link' ? t('org.link.searchPlaceholder') : t('reference.language.searchPlaceholder')} />
          {/* Linking keeps the name it has, as linking an organization's language does; another language takes the list's name. */}
          <LanguoidPicker search={search} picked={null} unlisted={searching === 'link' ? t('org.link.unlisted') : t('checks.into.unlisted')} unreachable={t('reference.language.unreachable')}
            onPick={(h) => {
              if (!h) return;
              const languoid = { id: h.id, code: h.code };
              pick(searching === 'link' ? { name: props.current.name, languoid } : { name: h.name, languoid });
            }} />
        </>
      ) : (
        <View style={{ gap: 4 }}>
          {unlinked ? (
            <QuietLink icon="globe" label={t('org.link.linkIt')} detail={t('org.link.rowLinkHelp')}
              onPress={() => { setQ(props.current.name); setSearching('link'); }} />
          ) : null}
          <QuietLink icon="search" label={t('reference.language.another')} detail={t('checks.into.anotherHelp')} onPress={() => setSearching('another')} />
        </View>
      )}
    </Sheet>
  );
}
