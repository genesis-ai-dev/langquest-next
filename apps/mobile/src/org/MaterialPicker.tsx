// New language's Reference material (decisions.md 146): what its team will
// have, ticked, in the languages chosen on the page before. It comes before
// the review flow, so each check can then say what of it its people see.
// Each kind is one row that opens to its list (decision 146, amended
// 2026-11-30): a long list of Bibles no longer hides the study guides and key
// words under it. An open kind's heading stays at the top while its list
// scrolls, and when the team reads more than one language its list is one
// part for each language. One opens at a time and shows alone, its heading
// just under the kind's (Caleb, 2026-12-10; decision 146 amended 2026-12-10).
import { useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { Disclosure, Group, Ico, SearchField, type IconName, CheckRow, Question } from '../ui/kit';
import { CLIP } from '../ui/clip';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, TINT, type as T } from '../ui/theme';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { OrgLine } from '../verified/VerifiedSeal';
import { joinAnd } from '../i18n/format';
import { languageLabel } from '../reference/languages';
import { ReferenceLanguageChip } from '../reference/ReferenceLanguagePage';
import { a11yState } from '../ui/a11yModel';
import { StickyOffsetContext } from '../ui/stickyScroll';
import { useStickyHead } from '../ui/useStickyHead';
import type { MaterialChoice } from './newLanguage';
import { FIND_FROM, findRows, groupSummary, languageParts, materialGroups, partSummary, type LanguagePart, type MaterialKind } from './materialPickerModel';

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
  // A kind's language parts start closed too, so each language is in sight at once. One opens at a time, and
  // while it is open the kind's other languages hide (Caleb, 2026-12-10): its heading closes it and they come back.
  const [openPart, setOpenPart] = useState<Partial<Record<MaterialKind, string>>>({});
  const togglePart = (kind: MaterialKind, language: string) =>
    setOpenPart((cur) => ({ ...cur, [kind]: cur[kind] === language ? undefined : language }));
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
        const searching = !!query.trim();
        const rows = searching ? findRows(g.rows, query) : g.rows;
        const parts = languageParts(rows, props.languages, props.on);
        // A search opens every language with something found; else an open language shows alone.
        const alone = searching ? undefined : parts.find((p) => p.language === openPart[g.kind]);
        const shown = alone ? [alone] : parts;
        const row = (x: MaterialChoice, last: boolean) => (
          <HelpRow key={x.key} of={`newLanguage.material.${g.kind}`}>
            <CheckRow label={x.label} sub={x.sub} drawSub={x.shared ? (style) => <OrgLine text={x.sub ?? ''} orgName={x.shared?.org_name} orgId={x.shared?.org_id} style={style} /> : undefined} checked={props.on(x.key)}
              last={last} highlight={query}
              detail={props.on(x.key) ? t('org.newLanguage.material.onHelp', { language: props.team }) : t('org.newLanguage.material.offHelp', { language: props.team })}
              onToggle={() => props.onToggle(x.key)} />
          </HelpRow>
        );
        return (
          <HelpRow key={g.kind} of="newLanguage.material.kinds">
            <Disclosure testID={`material-${g.kind}`} icon={KIND_ICON[g.kind]} title={kindName(g.kind)} summary={groupSummary(g)}
              open={open.has(g.kind)} onToggle={() => toggle(g.kind)} sticky>
              <View style={{ gap: space.sm }}>
                {long ? (
                  <SearchField value={query} onChangeText={(v) => setQueries((cur) => ({ ...cur, [g.kind]: v }))} placeholder={t('org.newLanguage.material.find')} />
                ) : null}
                {parts.length ? (
                  <Group style={CLIP}>
                    {shown.map((p, i) => (
                      <HelpRow key={p.language} of={`newLanguage.material.${g.kind}.languages`}>
                        <LanguageRows kind={g.kind} part={p} last={i === shown.length - 1}
                          open={searching || p === alone} onToggle={() => togglePart(g.kind, p.language)}>
                          {p.rows.map((x, j) => row(x, j === p.rows.length - 1))}
                        </LanguageRows>
                      </HelpRow>
                    ))}
                  </Group>
                ) : rows.length ? (
                  <Group>
                    {rows.map((x, i) => row(x, i === rows.length - 1))}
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

/**
 * One language's part of an open kind: a heading with the language's name
 * and how many of its rows are ticked, which opens and closes its rows. Open,
 * the heading stays just under the kind's while its rows scroll.
 */
function LanguageRows(props: { kind: MaterialKind; part: LanguagePart; open: boolean; onToggle: () => void; last: boolean; children: ReactNode }) {
  const title = languageLabel(props.part.language);
  const summary = partSummary(props.part);
  const spot = useHelpSpot(title, props.open ? t('help.details.disclosureOpen') : t('help.details.disclosure'), props.onToggle);
  const stick = useStickyHead(props.open);
  return (
    <View ref={stick.box} onLayout={stick.onBoxLayout} style={!props.last && styles.partEnd}>
      <Animated.View onLayout={stick.onHeadLayout} style={[styles.head, props.open && styles.headOpen, stick.headStyle]}>
        <Pressable testID={`material-${props.kind}-${props.part.language}`} onPress={spot.onPress} accessibilityRole="button" {...a11yState({ expanded: props.open }, 'button')}
          // The web reads only aria-*: whether its rows show.
          aria-expanded={props.open}
          accessibilityLabel={t('shell.a11y.labelDetail', { label: title, detail: summary })}
          accessibilityHint={props.open ? t('shell.kit.hidesDetails') : t('shell.kit.showsDetails')}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
          <Ico name={props.open ? 'down' : 'right'} size={22} color={TINT.grayText} />
          <Text style={styles.title}>{title}</Text>
          <View style={styles.count}><Text style={[txt.xsStrong, { color: TINT.grayText }]}>{summary}</Text></View>
          <HelpBadge spot={spot} inset />
        </Pressable>
      </Animated.View>
      {props.open ? <StickyOffsetContext.Provider value={stick.below}>{props.children}</StickyOffsetContext.Provider> : null}
    </View>
  );
}

// As the language groups on the organization's home (clusters/parts.tsx), so a language's heading reads the same.
const styles = StyleSheet.create({
  head: { backgroundColor: TINT.gray },
  headOpen: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  partEnd: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.row, paddingVertical: space.sm, paddingStart: space.lg, paddingEnd: space.sm },
  title: { flex: 1, fontSize: T.base, fontWeight: '700', color: C.dark },
  count: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: C.card, alignItems: 'center' },
  pressed: { opacity: 0.7 }
});
