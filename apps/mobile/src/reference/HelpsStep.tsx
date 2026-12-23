// What will help them (Get ready's question 2, screens/getReady.tsx; decision
// 71, demo ADR-039, SIMPLE-12, the prototype's simple/admin.tsx Helps): the
// language of the team's reference material on a page of its own (decision
// 84, 130), then the Bibles, study guides, key words and notes offered to the
// team, searched from a bar at the top, with what goes with what (decision
// 172). `HelpsPage` is the same list on a ready language's Reference material
// (Get ready's `step: 'helps'`, decision 138). Each kind is one row that opens
// to its list, as New language's step 4 shows it (KindFold.tsx, decision 146).
import {
  goesWith, helpsSize, libraryCredit, isTemplateDoc, keyTermFieldsFor, keyTermsFor, languageName, materialsFor,
  type CollectionDoc, type LibraryDoc, type SourceDoc
} from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatBytes, formatNumber } from '../i18n/format';
import { Badge, Banner, Group, Header, PrimaryBtn, Row, Screen, SearchField, SectionLabel, Sheet, CheckRow, Question, RowLink, SwitchRow } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { space, TINT } from '../ui/theme';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import { mediaLine } from '../sources/model';
import { questionLabel } from '../admin/adminModel';
import { StepBack, type StepProps } from '../admin/ready';
import { NumberingNote } from '../breakup/parts';
import { useVerseNumbering } from '../breakup/useBreakup';
import { helpsCount, sourceFacts } from './model';
import { KindFold } from './KindFold';
import type { KindRow } from './kindFoldModel';
import { helpName, helpSections, inLibrary, matchesWords, plainName, relatedLinks, searchHelps, type HelpItem } from './helpItemsModel';
import { useHelpItems, useReferenceLanguageSave } from './useHelpItems';
import { GuideLanguageSheet } from './GuideLanguageSheet';
import { patternOf, guideShortName } from './guideSets';
import { docCodes, docInLanguages, docLanguage, languagesLine, readerLanguage, teamLanguages, languageLabel } from './languages';
import { ReferenceLanguagePage } from './ReferenceLanguagePage';
import { ResourceLanguages } from './ResourceLanguages';
import { useReferenceLanguages } from './useReferenceLanguages';
import { ContentTypesRow } from './ContentTypesRow';
import { LicenceLink } from '../sources/LicenceSheet';

/** A question's page, as Get ready's others: padded at the sides, its parts apart. */
const PAD = { paddingHorizontal: 20, gap: 14 } as const;

/**
 * A guide set's row asks which language, including when the set is already
 * on. Turning it off is the sheet's own control ("Don't offer …"). A
 * patterned collection that is on is the same choice, never a switch off.
 */
function onHelpPress(x: HelpItem, items: readonly HelpItem[], open: (x: HelpItem) => void, toggle: (x: HelpItem) => void) {
  if (x.set) { open(x); return; }
  const joined = x.itemId ? items.find((i) => i.set?.set.members.some((m) => m.itemId === x.itemId)) : undefined;
  if (joined) { open(joined); return; }
  if (x.on && x.kind === 'guide' && x.doc.format === 'collection@1' && patternOf(x.doc)) return;
  toggle(x);
}

/**
 * Under a row: its licence by its one name ("CC BY-SA 4.0"), a tap from its
 * details (LAN-2; Caleb, 2026-12-15), then what else goes there. Nothing
 * when it names no licence and nothing else goes there.
 */
function withLicence(x: HelpItem, other: ReactNode): ReactNode {
  const credit = libraryCredit(x.doc);
  if (!credit?.licence) return other;
  const licence = <LicenceLink name={x.name} credit={credit} />;
  return other ? <View style={{ gap: 2 }}>{licence}{other}</View> : licence;
}

/** What help mode says a help's switch does, as onHelpPress decides it: a guide set asks which language; anything else is offered or not. */
function helpItemLine(x: HelpItem, items: readonly HelpItem[]): string {
  if (x.waits) return t('getReady.helps.lookingForGuides');
  if (x.set || (x.itemId && items.some((i) => i.set?.set.members.some((m) => m.itemId === x.itemId)))) return t('getReady.helps.setHelp');
  if (x.on && x.kind === 'guide' && x.doc.format === 'collection@1' && patternOf(x.doc)) return t('getReady.helps.patternOnHelp');
  return x.on ? t('admin.checkRow.offered') : t('admin.checkRow.notOffered');
}

/** What a guide or key-word row says of its language: the set's languages chosen, or how many it comes in; a single one's own. */
function guideLanguageLine(h: HelpItem): string {
  if (h.set) return h.set.reach.length ? languagesLine(h.set.reach.map((m) => m.language)) : t('getReady.helps.inLanguages', { count: h.set.set.members.length });
  return languagesLine([docLanguage(h.doc)]);
}

/** The language sheet for a guide set row, while one is open. */
function useSetSheet(h: ReturnType<typeof useHelpItems>, team: string) {
  const [open, setOpen] = useState<string | null>(null);
  const item = h.items.find((x) => x.key === open && x.set) ?? null;
  const close = () => setOpen(null);
  const sheet = item?.set ? (
    <GuideLanguageSheet key={item.key} set={item.set.set} chosen={item.set.reach} team={team} prefer={h.reads} busy={h.busy}
      onUse={(m) => void h.chooseLanguage(item, m).then(close)} onUseMany={(ms) => void h.chooseLanguages(item, ms).then(close)}
      {...(item.on ? { onOff: () => void h.setOff(item).then(close) } : {})} onClose={close} />
  ) : null;
  return { open: (x: HelpItem) => setOpen(x.key), sheet };
}

/**
 * What a Bible holds, by testament: "Audio only · Old Testament only" (LAN-381), so
 * a New Testament Bible is not taken for an Old Testament passage. A Bible Brain
 * Bible not in the library yet is its listing, with no books: what it has is what
 * Bible Brain says. "Listed" when nothing is known yet.
 */
function holdsLine(doc: SourceDoc, get: (h: string | null | undefined) => LibraryDoc | null): string {
  const media = doc.provider.kind === 'biblebrain' && doc.books.length === 0
    ? { text: doc.provider.text ?? {}, audio: doc.provider.audio ?? {} }
    : sourceFacts(doc, get);
  const any = !!(media.text.OT || media.text.NT || media.audio.OT || media.audio.NT);
  return any ? mediaLine(media) : t('getReady.media.listed');
}

/**
 * Whether a guide set was made for how this language's Bible is broken up
 * (decision 74): "goes with your FIA passages", or, when it is broken up
 * another way, that the guides follow FIA's passages.
 */
function useComesWith(ctx: Ctx) {
  const sel = ctx.language.state?.template?.value;
  const docs = useLibraryDocs(ctx.language.orgId, [sel?.docHash], { deps: false });
  const tpl = docs.get(sel?.docHash);
  return (g: HelpItem): string => {
    if (g.kind !== 'guide' || g.doc.format !== 'collection@1') return '';
    const c = g.doc as CollectionDoc;
    const pattern = c.pattern ?? (/\bFIA\b/.test(c.title) ? 'FIA' : undefined);
    if (!pattern || !tpl || !isTemplateDoc(tpl) || !tpl.bible) return '';
    return goesWith(tpl, pattern) ? t('getReady.helps.goesWith', { pattern }) : t('getReady.helps.madeFor', { pattern });
  };
}

/** What will help them: the language of their reference material on a page of its own, then what is offered in it (decision 84). */
export function HelpsStep(props: StepProps) {
  const [page, setPage] = useState<'language' | 'helps'>('language');
  // Opened from a ready language's Languages (org/LanguoidLinks.tsx) to change the language: back there once it is saved.
  const languageOnly = props.only && props.ctx.params['page'] === 'language';
  // A phone's Back from what is offered goes back to the language, the page before (decision 137).
  useHardwareBack(page === 'helps', () => setPage('language'));
  return page === 'language'
    ? <ReferenceLanguageStep {...props} onDone={() => (languageOnly ? props.next() : setPage('helps'))} />
    : <HelpsList {...props} onLanguage={() => setPage('language')} />;
}

/**
 * The team's reference language: saved when it changes, and a guide set
 * (FIA) the team has follows it into that language when it is there.
 */
function ReferenceLanguageStep({ ctx, lang, header, back, onDone }: StepProps & { onDone: () => void }) {
  const state = ctx.language.state!;
  const org = ctx.org.state;
  const languageId = ctx.language.languageId;
  // The languages the team's material may be in, the main one first (decision 130).
  const current = teamLanguages(org, state, languageId);
  const [picked, setPicked] = useState<string[] | null>(null);
  const values = picked ?? current;
  const refs = useReferenceLanguages(ctx, [...values, readerLanguage(), 'eng']);
  // The question names Bibles only for a language that translates one (LAN-143).
  const tplHash = state.template?.value?.docHash;
  const tpl = useLibraryDocs(ctx.language.orgId, [tplHash], { deps: false }).get(tplHash);
  const bible = tpl && isTemplateDoc(tpl) ? !!tpl.bible : undefined;
  const saving = useReferenceLanguageSave(ctx);
  const { busy, may } = saving;

  async function save() {
    if (busy) return;
    if (await saving.save({ current, values, sets: refs.sets, team: lang })) onDone();
  }

  return (
    <Screen header={header} bodyStyle={PAD} footer={<>
      <PrimaryBtn label={t('common.next')} icon="right" busy={busy} help={t('getReady.language.nextHelp')} onPress={() => void save()} />
      <StepBack onPress={back} />
    </>}>
      <ReferenceLanguagePage team={lang} choices={refs.choices} value={values} first={current} onChange={setPicked} loading={refs.loading}
        {...(bible === undefined ? {} : { bible })} />
      {!may ? <Banner icon="lock" title={t('common.viewOnly')} body={t('getReady.helps.viewOnly')} /> : null}
    </Screen>
  );
}

/** The team's resource languages as pills over its material, each change kept at once; a guide set the team has follows the main one. */
function TeamLanguages({ ctx, helps, team }: { ctx: Ctx; helps: ReturnType<typeof useHelpItems>; team: string }) {
  const saving = useReferenceLanguageSave(ctx);
  const current = helps.languages;
  const change = (values: string[]) => {
    if (saving.busy) return;
    void saving.save({ current, values, sets: helps.items.flatMap((x) => (x.set ? [x.set.set] : [])), team });
  };
  return <ResourceLanguages ctx={ctx} languages={current} busy={saving.busy || helps.busy} mainWaits={helps.loading} onChange={saving.may ? change : undefined} />;
}

/** A "Goes with" filter in the search bar: the family it shows, the row whose link put it there, and that row's name. */
interface GoesWith { family: string; key: string; name: string }

/** A help as its kind's fold lists it (KindFold.tsx): its name without the team's language, and the languages it is in. */
type HelpRowOf = KindRow & { item: HelpItem };
const foldRows = (items: readonly HelpItem[], reads: string): HelpRowOf[] =>
  items.map((x) => ({ key: x.key, label: helpName(x, reads), on: x.on, languages: docCodes(x.doc), item: x }));

const NO_LINKS: ReadonlyMap<string, number> = new Map();

/**
 * The search bar over a list of helps (decision 172): words typed, and a
 * "Goes with" filter a row's related link puts in it; the two combine.
 * Either one looks through everything, past the team's language, with what
 * the organization does not have yet listed last (`helpSections`).
 */
function useHelpSearch(items: readonly HelpItem[]) {
  const [query, setQuery] = useState('');
  const [goesWith, setGoesWith] = useState<GoesWith | null>(null);
  const searching = !!query.trim() || !!goesWith;
  const found = searching ? searchHelps(items, query, goesWith?.family ?? null) : [];
  const filter = goesWith ? {
    filter: {
      label: t('getReady.helps.goesWithFilter', { name: goesWith.name }), clearLabel: t('getReady.helps.clearGoesWith'),
      clearHelp: t('getReady.helps.clearGoesWithHelp'), onClear: () => setGoesWith(null)
    }
  } : {};
  const bar = (
    <View style={{ gap: space.xs }}>
      <SearchField value={query} onChangeText={setQuery} placeholder={t('getReady.helps.search')} help={t('getReady.helps.searchHelp')} {...filter} />
      {goesWith ? <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{t('getReady.helps.familyNote', { name: goesWith.name })}</Text>
        : searching ? <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{t('getReady.helps.searchHint')}</Text> : null}
    </View>
  );
  /**
   * Under a row: while "Goes with" filters the list, that it goes with the
   * row the filter names; otherwise, on the row `links` names, how many
   * related resources are on, a tap from showing only them.
   */
  const below = (x: HelpItem, name: string, links: ReadonlyMap<string, number>): ReactNode => {
    if (goesWith) {
      return x.key !== goesWith.key && x.family === goesWith.family
        ? <View style={{ flexDirection: 'row' }}><Badge label={t('getReady.helps.goesWithFilter', { name: goesWith.name })} tone="brand" /></View>
        : undefined;
    }
    const n = links.get(x.key);
    return n && x.family ? <RowLink label={t('getReady.helps.relatedOn', { count: n })} help={t('getReady.helps.relatedHelp')}
      onPress={() => setGoesWith({ family: x.family!, key: x.key, name })} /> : undefined;
  };
  /** Nothing found: what was typed, or the filter. */
  const nothing = query.trim() ? t('common.nothingMatches', { query: query.trim() }) : t('reference.guides.nothingMatches');
  return { query, searching, found, goesWith, bar, below, nothing };
}

/** "302 words": a key-word set's, in the language chosen (nothing while it is off); a single list's own. */
function wordsLine(x: HelpItem): string {
  const count = x.set ? x.set.reach.reduce((n, m) => Math.max(n, m.passages), 0) : x.doc.format === 'material@1' ? x.doc.terms?.length ?? 0 : 0;
  return count ? t('reference.words', { count }) : '';
}

/** "16,923 notes", "15,882 questions" or "1,054 pictures": a set's, in the language chosen (nothing while it is off); a single set's own. Nothing for other notes. */
function notesLine(x: HelpItem): string {
  const count = x.set ? x.set.reach.reduce((n, m) => Math.max(n, m.passages), 0) : x.doc.format === 'helps@1' ? helpsSize(x.doc) : 0;
  if (x.kind === 'dictionary') {
    // In several languages (Caleb, 2026-12-07): what a phone downloads for all of them.
    const reach = x.set?.reach ?? [];
    if (reach.length > 1 && reach.every((m) => m.bytes !== undefined)) return formatBytes(reach.reduce((n, m) => n + m.bytes!, 0));
    const articles = x.set ? count : x.doc.format === 'dictionary@1' ? x.doc.words.length : 0;
    return articles ? t('reference.dictionary.articles', { count: articles }) : '';
  }
  return count ? helpsCount(x.kind === 'questions' ? 'questions' : x.kind === 'pictures' ? 'pictures' : 'notes', count) : '';
}

function HelpsList({ ctx, lang, header, next, onLanguage }: StepProps & { onLanguage: () => void }) {
  const languageId = ctx.language.languageId;
  const h = useHelpItems(ctx);
  const sheet = useSetSheet(h, lang);
  const numbering = useVerseNumbering(ctx);
  const comes = useComesWith(ctx);
  const search = useHelpSearch(h.items);
  const reads = languageLabel(h.reads);
  // Only what is in the team's language, and what the team already has (decision 130 amended); a search looks through everything.
  const s = search.searching ? helpSections(search.found, true) : helpSections(h.items.filter((x) => inTeamLanguage(x, h.languages)), false);
  const links = search.searching ? NO_LINKS : relatedLinks([...s.bibles, ...s.guides, ...s.words, ...s.notes], h.items);
  const press = (x: HelpItem) => onHelpPress(x, h.items, sheet.open, (item) => void h.toggle(item));
  const onOff = (x: HelpItem) => (x.on ? t('getReady.helps.onInline') : t('getReady.helps.offInline'));
  const bibleRow = (b: HelpItem, last: boolean) => {
    const doc = b.doc as SourceDoc;
    return (
      <HelpRow key={b.key} of="getReady.bible">
        <CheckRow label={`${languageLabel(doc.language)} · ${doc.abbreviation}`} sub={holdsLine(doc, h.get)} checked={b.on} highlight={search.query} last={last}
          disabled={!h.may || h.busy} onToggle={() => void h.toggle(b)} playLabel={t('admin.checkRow.hear', { name: b.name })} playHelp={t('getReady.helps.openBibleHelp')}
          {...(b.itemId ? { onPlay: () => ctx.go('bible_explore', { itemId: b.itemId!, languageId }) } : {})} below={withLicence(b, undefined)} />
      </HelpRow>
    );
  };
  const guideRow = (g: HelpItem, last: boolean) => {
    const label = t('getReady.helps.namedGuides', { name: guideShortName(g.name) });
    return (
      <HelpRow key={g.key} of="getReady.guide">
        <SwitchRow icon="star" label={label} highlight={search.query} sub={[fromLine(g), guideLanguageLine(g), onOff(g), comes(g)].filter(Boolean).join(' · ')}
          on={g.on} disabled={!h.may || h.busy || !!g.waits} help={helpItemLine(g, h.items)} onToggle={() => press(g)} last={last} below={withLicence(g, search.below(g, label, links))} />
      </HelpRow>
    );
  };
  const wordRow = (x: HelpItem, last: boolean) => {
    const label = plainName(x.name, reads);
    return (
      <HelpRow key={x.key} of="getReady.words">
        <SwitchRow icon="key" iconColor={TINT.amberText} label={label} highlight={search.query} sub={[fromLine(x), guideLanguageLine(x), wordsLine(x), onOff(x)].filter(Boolean).join(' · ')}
          on={x.on} disabled={!h.may || h.busy || !!x.waits} help={helpItemLine(x, h.items)} onToggle={() => press(x)} last={last} below={withLicence(x, search.below(x, label, links))} />
      </HelpRow>
    );
  };
  const noteRow = (x: HelpItem, last: boolean) => (
    <HelpRow key={x.key} of="getReady.note">
      <SwitchRow icon="note" label={x.name} highlight={search.query}
        sub={[inLibrary(x) ? '' : fromLine(x), x.on ? t('getReady.helps.on') : t('getReady.helps.off'), guideLanguageLine(x), notesLine(x)].filter(Boolean).join(' · ')}
        on={x.on} disabled={!h.may || h.busy || !!x.waits} help={helpItemLine(x, h.items)} onToggle={() => press(x)} last={last} below={withLicence(x, search.below(x, x.name, links))} />
    </HelpRow>
  );
  const rowOf = (x: HelpItem, last: boolean) => (x.kind === 'source' ? bibleRow(x, last) : x.kind === 'guide' ? guideRow(x, last) : x.kind === 'words' ? wordRow(x, last) : noteRow(x, last));
  return (
    // An open kind's heading stays at the top while its list scrolls (KindFold).
    <Screen header={header} bodyStyle={PAD} sticky footer={<>
      <PrimaryBtn label={t('common.next')} icon="right" help={t('getReady.nextHelp')} onPress={next} />
      <StepBack onPress={onLanguage} />
    </>}>
      <TeamLanguages ctx={ctx} helps={h} team={lang} />
      <Question>{questionLabel('helps')}</Question>
      {search.bar}
      <KindFold kind="source" title={t('getReady.helps.biblesTheyUnderstand')} rows={foldRows(s.bibles, reads)} languages={h.languages} searching={search.searching}
        none={t('getReady.helps.noneChosen')} row={(x, last) => bibleRow(x.item, last)}
        // Finding another Bible belongs to the whole list, not to a search of it.
        after={search.searching ? null : (
          <Row icon="book" label={t('getReady.helps.findBible')} sub={s.bibles.length ? undefined : t('getReady.helps.noneChosen')} last
            help={t('getReady.helps.findBibleHelp')} onPress={() => ctx.go('reference_bibles', { languageId })} />
        )} />
      <KindFold kind="guide" rows={foldRows(s.guides, reads)} searching={search.searching} row={(x, last) => guideRow(x.item, last)} />
      {/* Other organizations' may still be coming, after the library's own. */}
      {h.loading && !search.searching ? <Text style={txt.smMuted}>{t('getReady.helps.lookingForGuides')}</Text> : null}
      {numbering.clash && !search.searching ? <NumberingNote clash={numbering.clash} onIgnore={numbering.ignore} /> : null}
      <KindFold kind="words" rows={foldRows(s.words, reads)} searching={search.searching} row={(x, last) => wordRow(x.item, last)} />
      <KindFold kind="note" rows={foldRows(s.notes, reads)} searching={search.searching} row={(x, last) => noteRow(x.item, last)} />
      {s.notYet.length ? (
        <>
          <SectionLabel label={t('getReady.helps.notInLibrary')} />
          <Group>{s.notYet.map((x, i) => rowOf(x, i === s.notYet.length - 1))}</Group>
        </>
      ) : null}
      {search.searching && !search.found.length ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{search.nothing}</Text> : null}
      {!h.may ? <Banner icon="lock" title={t('common.viewOnly')} body={t('getReady.helps.viewOnly')} /> : null}
      {sheet.sheet}
    </Screen>
  );
}

/**
 * Reference material, on a ready language: every kind of help with a switch each, Add more, and the organization's whole shelf (decision 138),
 * searched from a bar at the top, the team's own key terms beside the key-word lists (decision 172).
 */
export function HelpsPage({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state!;
  const languageId = ctx.language.languageId;
  const lang = languageName(ctx.org.state, languageId);
  const h = useHelpItems(ctx);
  const sheet = useSetSheet(h, lang);
  const search = useHelpSearch(h.items);
  const reads = languageLabel(h.reads);
  const [adding, setAdding] = useState(false);
  // A note for every language goes to the organization's library; without that, it is written in this language (UI audit, finding 54).
  const noteTo: Record<string, string> = useLibrary(ctx).canWrite('material') ? { itemId: 'new', kind: 'note', languageId } : { languageId };
  const terms = useMemo(() => keyTermsFor(state), [state]);
  const wordFields = useMemo(() => keyTermFieldsFor(ctx.org.state?.keyTermFields, state.keyTermFields), [ctx.org.state, state]);
  const written = useMemo(() => materialsFor(state).filter((m) => m.kind !== 'questions' && m.kind !== 'key_terms' && m.kind !== 'fia_study'), [state]);
  // Only what is in the team's language, and what the team already has (decision 130 amended); a search looks through everything.
  const s = search.searching ? helpSections(search.found, true) : helpSections(h.items.filter((x) => inTeamLanguage(x, h.languages)), false);
  const links = search.searching ? NO_LINKS : relatedLinks([...s.bibles, ...s.guides, ...s.words, ...s.notes], h.items);
  const switchRow = (x: HelpItem, last: boolean, sub: string) => {
    const label = plainName(x.name, reads);
    return (
      <HelpRow key={x.key} of={`getReady.${x.kind}`}>
        <SwitchRow label={label} sub={sub} on={x.on} highlight={search.query} disabled={!h.may || h.busy || !!x.waits} help={helpItemLine(x, h.items)}
          onToggle={() => onHelpPress(x, h.items, sheet.open, (item) => void h.toggle(item))} last={last} below={withLicence(x, search.below(x, label, links))} />
      </HelpRow>
    );
  };
  const bibleRow = (b: HelpItem, last: boolean) => {
    const doc = b.doc as SourceDoc;
    return switchRow(b, last, `${languageLabel(doc.language)} · ${holdsLine(doc, h.get)}`);
  };
  const guideRow = (g: HelpItem, last: boolean) => {
    // A set counts the passages of the languages chosen; off, none.
    const entries = g.set ? g.set.reach.reduce((n, m) => Math.max(n, m.passages), 0) : g.doc.format === 'collection@1' ? (g.doc as CollectionDoc).entries.length : 0;
    return switchRow(g, last, [fromLine(g), guideLanguageLine(g), entries ? t('getReady.page.passagesCovered', { count: entries }) : ''].filter(Boolean).join(' · '));
  };
  const wordRow = (x: HelpItem, last: boolean) => switchRow(x, last, [fromLine(x), guideLanguageLine(x), wordsLine(x)].filter(Boolean).join(' · '));
  const noteRow = (x: HelpItem, last: boolean) => switchRow(x, last, [x.owner, guideLanguageLine(x), notesLine(x)].filter(Boolean).join(' · '));
  const rowOf = (x: HelpItem, last: boolean) => (x.kind === 'source' ? bibleRow(x, last) : x.kind === 'guide' ? guideRow(x, last) : x.kind === 'words' ? wordRow(x, last) : noteRow(x, last));
  const none = (label: string) => <Row label={label} sub={t('getReady.page.addToOffer')} muted last />;
  // While searching, the team's own key terms and the notes written here show when the words typed are in them; "Goes with" shows neither.
  const showTerms = !search.goesWith && matchesWords(t('getReady.page.keyWords'), search.query);
  const ownNotes = search.goesWith ? [] : written.filter((m) => matchesWords(m.title, search.query));
  const rendered = terms.filter((term) => term.renderings.length > 0).length;
  const ownWords = t('getReady.page.keyTermsSub', { count: terms.length, rendered: formatNumber(rendered), language: lang });
  // The notes offered, then the ones written here, which the team always has.
  const notes: (HelpRowOf | KindRow)[] = [...foldRows(s.notes, reads), ...ownNotes.map((m) => ({ key: m.materialId, label: m.title, on: true }))];
  const found = search.found.length + ownNotes.length + (showTerms ? 1 : 0);
  const go = (to: Parameters<Ctx['go']>[0], params: Record<string, string>) => { setAdding(false); ctx.go(to, params); };
  return (
    <Screen header={<Header title={t('org.language.referenceMaterial')} sub={lang} onBack={ctx.back} />} bodyStyle={{ gap: space.sm }} sticky
      footer={h.may ? <PrimaryBtn label={t('getReady.page.addMore')} icon="plus" help={t('getReady.page.addMoreHelp')} onPress={() => setAdding(true)} /> : undefined}>
      <TeamLanguages ctx={ctx} helps={h} team={lang} />
      {search.bar}
      <KindFold kind="source" rows={foldRows(s.bibles, reads)} languages={h.languages} searching={search.searching} none={t('getReady.page.noBibles')}
        row={(x, last) => bibleRow(x.item, last)} after={s.bibles.length || search.searching ? null : none(t('getReady.page.noBibles'))} />
      <KindFold kind="guide" rows={foldRows(s.guides, reads)} searching={search.searching} none={h.loading ? t('getReady.helps.lookingForGuides') : t('getReady.page.noGuides')}
        row={(x, last) => guideRow(x.item, last)}
        // Other organizations' may still be coming, after the library's own.
        after={h.loading && (s.guides.length || !search.searching)
          ? <Text style={[txt.smMuted, { paddingHorizontal: space.lg, paddingVertical: space.md }]}>{t('getReady.helps.lookingForGuides')}</Text>
          : s.guides.length || search.searching ? null : none(t('getReady.page.noGuides'))} />
      <KindFold kind="words" rows={foldRows(s.words, reads)} searching={search.searching} none={ownWords} row={(x, last) => wordRow(x.item, last)}
        // The team's own words first, then the lists it is offered (FIA's key words).
        before={showTerms ? (
          <>
            {/* Named by what it holds: the row above already says Key words (UI audit, finding 18). */}
            <Row label={ownWords} help={t('getReady.page.keyTermsHelp')} onPress={() => ctx.go('key_terms', { languageId })} />
            {/* Which fields this team's key words hold (docs/decisions/2026-11-30-key-word-fields.md). */}
            {h.may ? (
              <Row testID="key-word-fields" icon="sliders" label={t('screens.key_word_fields')}
                sub={t('keyWordFields.row.sub', { shown: wordFields.filter((f) => f.shown).length, all: wordFields.length })}
                help={t('keyWordFields.row.helpLanguage', { language: lang })} onPress={() => ctx.go('key_word_fields', { languageId })} />
            ) : null}
            {/* The organization's shared key words, which this team links its own words to (docs/decisions/2026-11-30-shared-key-words.md). */}
            <Row testID="shared-key-words" icon="globe" label={t('screens.shared_key_words')} last={!s.words.length}
              help={t('sharedWords.row.help')} onPress={() => ctx.go('shared_key_words', { languageId })} />
          </>
        ) : null} />
      <KindFold kind="note" rows={notes} searching={search.searching} none={t('getReady.page.noNotes')}
        row={(x, last) => ('item' in x ? noteRow(x.item, last) : (
          <HelpRow key={x.key} of="getReady.writtenNote">
            <Row label={x.label} sub={t('getReady.page.writtenHere')} last={last} help={t('getReady.page.noteHelp')}
              onPress={h.may ? () => ctx.go('material_editor', { materialId: x.key, languageId }) : undefined} />
          </HelpRow>
        ))}
        after={notes.length || search.searching ? null : none(t('getReady.page.noNotes'))} />
      {s.notYet.length ? (
        <>
          <SectionLabel label={t('getReady.helps.notInLibrary')} />
          <Group>{s.notYet.map((x, i) => rowOf(x, i === s.notYet.length - 1))}</Group>
        </>
      ) : null}
      {search.searching && !found ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{search.nothing}</Text> : null}
      {/* Which types of reference material the team's phones may download
          (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). */}
      {!search.searching ? (
        <>
          <SectionLabel label={t('contentTypes.section')} />
          <Group><ContentTypesRow ctx={ctx} level="language" may={h.may} /></Group>
        </>
      ) : null}
      {/* Last, the organization's whole shelf (decision 138). */}
      {ctx.session.can('manage_reference') ? (
        <Group>
          <Row icon="layers" label={t('getReady.helps.all')} help={t('getReady.helps.allHelp')} last onPress={() => ctx.go('reference_home', { languageId })} />
        </Group>
      ) : null}
      <Sheet visible={adding} title={t('getReady.page.addMore')} sub={t('getReady.add.sub', { language: lang })} onClose={() => setAdding(false)}>
        <Group>
          <Row icon="book" label={t('getReady.add.bible')} sub={t('getReady.add.bibleSub')} onPress={() => go('reference_bibles', { languageId })} />
          <Row icon="star" label={t('getReady.add.guide')} sub={t('getReady.add.guideSub')} onPress={() => go('reference_guides', { languageId })} />
          <Row icon="note" label={t('getReady.add.note')} sub={t('getReady.add.noteSub')} onPress={() => go('material_editor', noteTo)} />
          <Row icon="key" label={t('getReady.page.keyWords')} sub={t('getReady.add.keyWordsSub')} last onPress={() => go('key_terms', { languageId })} />
        </Group>
      </Sheet>
      {sheet.sheet}
    </Screen>
  );
}

/**
 * Is a help offered to the team: in the language its material is in
 * (`reads`, set once for the language), or one the team already has. A
 * guide set (FIA) follows the team's language by itself.
 */
function inTeamLanguage(x: HelpItem, languages: readonly string[]): boolean {
  if (x.on || x.set) return true;
  return docInLanguages(x.doc, languages);
}

/** "From LangQuest" for one followed from or shared by another organization, else where it comes from. */
function fromLine(h: HelpItem): string {
  return h.from ? t('getReady.helps.fromOrg', { org: h.from }) : h.owner;
}
