// New language's Reference material (decisions.md 146): what its team will
// have, ticked, in the languages chosen on the page before. It comes before
// the review flow, so each check can then say what of it its people see.
// Each kind is one row that opens to its list (decision 146, amended
// 2026-11-30): a long list of Bibles no longer hides the study guides and key
// words under it.
import { useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { Disclosure, Group, SearchField, type IconName, CheckRow, Question } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { OrgLine } from '../verified/VerifiedSeal';
import { joinAnd } from '../i18n/format';
import { languageLabel } from '../reference/languages';
import { ReferenceLanguageChip } from '../reference/ReferenceLanguagePage';
import type { MaterialChoice } from './newLanguage';
import { FIND_FROM, findRows, groupSummary, materialGroups, type MaterialKind } from './materialPickerModel';

/** A kind's name, as Get ready's lists name it. */
function kindName(kind: MaterialKind): string {
  switch (kind) {
    case 'source': return t('getReady.page.bibles');
    case 'guide': return t('getReady.helps.studyGuides');
    case 'words': return t('getReady.page.keyWords');
    case 'note': return t('getReady.helps.notesForTranslators');
  }
}

/** A kind's icon, as Get ready's rows show it. */
const KIND_ICON: Record<MaterialKind, IconName> = { source: 'book', guide: 'star', words: 'key', note: 'note' };

export function MaterialPicker(props: {
  /** The language whose team it is for, by name. */
  team: string;
  /** The languages its material is in, the main one first. */
  languages: readonly string[];
  items: readonly MaterialChoice[];
  on: (key: string) => boolean;
  onToggle: (key: string) => void;
  onLanguages: () => void;
  loading: boolean;
}) {
  // Every row starts closed, so every kind is in sight at once.
  const [open, setOpen] = useState<ReadonlySet<MaterialKind>>(() => new Set());
  const [queries, setQueries] = useState<Partial<Record<MaterialKind, string>>>({});
  const toggle = (kind: MaterialKind) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    return next;
  });
  const groups = materialGroups(props.items, props.on);
  return (
    <>
      <ReferenceLanguageChip languages={props.languages} onPress={props.onLanguages} />
      <Question>{t('org.newLanguage.material.question', { language: props.team })}</Question>
      {groups.map((g) => {
        const long = g.rows.length >= FIND_FROM;
        const query = long ? queries[g.kind] ?? '' : '';
        const rows = query.trim() ? findRows(g.rows, query) : g.rows;
        return (
          <HelpRow key={g.kind} of="newLanguage.material.kinds">
            <Disclosure testID={`material-${g.kind}`} icon={KIND_ICON[g.kind]} title={kindName(g.kind)} summary={groupSummary(g)}
              open={open.has(g.kind)} onToggle={() => toggle(g.kind)}>
              <View style={{ gap: space.sm }}>
                {long ? (
                  <SearchField value={query} onChangeText={(v) => setQueries((cur) => ({ ...cur, [g.kind]: v }))} placeholder={t('org.newLanguage.material.find')} />
                ) : null}
                {rows.length ? (
                  <Group>
                    {rows.map((x, i) => (
                      <HelpRow key={x.key} of={`newLanguage.material.${g.kind}`}>
                        <CheckRow label={x.label} sub={x.sub} drawSub={x.shared ? (style) => <OrgLine text={x.sub ?? ''} orgName={x.shared?.org_name} orgId={x.shared?.org_id} style={style} /> : undefined} checked={props.on(x.key)}
                          last={i === rows.length - 1} highlight={query}
                          detail={props.on(x.key) ? t('org.newLanguage.material.onHelp', { language: props.team }) : t('org.newLanguage.material.offHelp', { language: props.team })}
                          onToggle={() => props.onToggle(x.key)} />
                      </HelpRow>
                    ))}
                  </Group>
                ) : (
                  <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('common.nothingMatches', { query: query.trim() })}</Text>
                )}
              </View>
            </Disclosure>
          </HelpRow>
        );
      })}
      {props.items.length === 0 ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
          {props.loading ? t('common.loading') : t('org.newLanguage.material.nothing', { languages: joinAnd(props.languages.map(languageLabel)) })}
        </Text>
      ) : null}
    </>
  );
}
