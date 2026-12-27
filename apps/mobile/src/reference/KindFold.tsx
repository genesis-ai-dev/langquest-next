// One kind of reference material (Bibles, study guides, key words, notes) as
// a row that opens to its list, so a long list of Bibles never hides the
// kinds under it (decision 146, amended 2026-11-30). New language's step 4
// (org/MaterialPicker.tsx), a ready language's Reference material and Get
// ready's question 2 (reference/HelpsStep.tsx) show their lists with it, so
// they open, close and count the same way (amended 2026-12-22). It draws the
// row, the headings and the search; each page draws its own rows.
//
// The Screen it is on needs `sticky`: an open kind's heading stays at the top
// while its list scrolls. When its rows are in two or more of the team's
// languages, each language is one part; one opens at a time and shows alone,
// its heading just under the kind's (Caleb, 2026-12-10).
import { useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { CLIP } from '../ui/clip';
import { Disclosure, FoldHeading, Group, SearchField, SectionLabel, type IconName } from '../ui/kit';
import { StickyOffsetContext } from '../ui/stickyScroll';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';
import { useStickyHead } from '../ui/useStickyHead';
import { FIND_FROM, findRows, foldSummary, languageParts, onCount, type FoldKind, type KindRow, type LanguagePart } from './kindFoldModel';
import { languageLabel } from './languages';

function kindName(kind: FoldKind): string {
  switch (kind) {
    case 'source': return t('getReady.page.bibles');
    case 'guide': return t('getReady.helps.studyGuides');
    case 'words': return t('getReady.page.keyWords');
    case 'note': return t('getReady.helps.notesForTranslators');
  }
}

/** A kind's icon, as Get ready's rows show it. */
const KIND_ICON: Record<FoldKind, IconName> = { source: 'book', guide: 'star', words: 'key', note: 'note' };

export function KindFold<T extends KindRow>(props: {
  kind: FoldKind;
  /** Its name, when the page calls the kind something of its own. */
  title?: string;
  rows: readonly T[];
  /** One row; `query` is what the search inside finds, to mark. */
  row: (x: T, last: boolean, query: string) => ReactNode;
  /** The team's languages, the main one first: rows in two or more of them show a part for each. */
  languages?: readonly string[];
  /** A long list gets a search inside. Left out where the page has a search of its own. */
  find?: boolean;
  /** Rows of the page's own, above and below the list. */
  before?: ReactNode;
  after?: ReactNode;
  /** What the closed row says when the list has nothing in it. */
  none?: string;
  /** The page's own search is on: what it found shows at once, under the kind's name. */
  searching?: boolean;
}) {
  const { kind, rows, before, after } = props;
  // Closed at first, so every kind is in sight at once; its languages too.
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [openPart, setOpenPart] = useState<string>();
  if (!rows.length && !before && !after) return null;
  const title = props.title ?? kindName(kind);
  const list = (items: readonly T[], query: string, end: boolean) => items.map((x, i) => props.row(x, end && i === items.length - 1, query));
  if (props.searching) {
    return (
      <>
        <SectionLabel label={title} />
        <Group>{before}{list(rows, '', !after)}{after}</Group>
      </>
    );
  }
  const long = !!props.find && rows.length >= FIND_FROM;
  const query = long ? typed : '';
  const finding = !!query.trim();
  const found = findRows(rows, query);
  const parts = languageParts(found, props.languages ?? []);
  // A search opens every language with something found; else an open language shows alone.
  const alone = finding ? undefined : parts.find((p) => p.language === openPart);
  const shown = alone ? [alone] : parts;
  return (
    <HelpRow of="newLanguage.material.kinds">
      <Disclosure testID={`material-${kind}`} icon={KIND_ICON[kind]} title={title} summary={rows.length ? foldSummary(rows) : props.none ?? ''}
        open={open} onToggle={() => setOpen((o) => !o)} sticky>
        <View style={{ gap: space.sm }}>
          {long ? <SearchField value={query} onChangeText={setTyped} placeholder={t('org.newLanguage.material.find')} /> : null}
          {finding && !found.length ? (
            <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('common.nothingMatches', { query: query.trim() })}</Text>
          ) : (
            <Group style={CLIP}>
              {before}
              {parts.length ? shown.map((p, i) => (
                <HelpRow key={p.language} of={`newLanguage.material.${kind}.languages`}>
                  <LanguageRows kind={kind} part={p} last={!after && i === shown.length - 1} open={finding || p === alone}
                    onToggle={() => setOpenPart((cur) => (cur === p.language ? undefined : p.language))}>
                    {list(p.rows, query, true)}
                  </LanguageRows>
                </HelpRow>
              )) : list(found, query, !after)}
              {after}
            </Group>
          )}
        </View>
      </Disclosure>
    </HelpRow>
  );
}

/**
 * One language's part of an open kind: a heading with the language's name
 * and how many of its rows are on, which opens and closes its rows. Open, the
 * heading stays just under the kind's while its rows scroll.
 */
function LanguageRows(props: { kind: FoldKind; part: LanguagePart<KindRow>; open: boolean; onToggle: () => void; last: boolean; children: ReactNode }) {
  const { language, rows } = props.part;
  const { box, onBoxLayout, onHeadLayout, headStyle, below } = useStickyHead(props.open);
  return (
    <View ref={box} onLayout={onBoxLayout} style={!props.last && styles.partEnd}>
      <Animated.View onLayout={onHeadLayout} style={[styles.head, props.open && styles.headOpen, headStyle]}>
        <FoldHeading testID={`material-${props.kind}-${language}`} title={languageLabel(language)} count={onCount(rows)} countAtEnd open={props.open}
          onToggle={props.onToggle} help={props.open ? t('help.details.disclosureOpen') : t('help.details.disclosure')} />
      </Animated.View>
      {props.open ? <StickyOffsetContext.Provider value={below}>{props.children}</StickyOffsetContext.Provider> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { backgroundColor: TINT.gray },
  headOpen: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  partEnd: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border }
});
