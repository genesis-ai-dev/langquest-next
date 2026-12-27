// A key word's own page, its two lists (decision 172; the agreed mocks
// "key-word-page" 1-3): every passage the word is in, with where the team
// stands, filtered by chips; and every note and review about the word.
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { Badge, Chip, ChipWrap, Group, Ico, Row, SectionLabel, ShowMore } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';
import { AudioClip } from '../audio/audioClip';
import { checkName } from '../flows/kindsModel';
import { deriveKinds } from '../i18n/coreText';
import { bookOf, verseRefs } from '../recording/model';
import { when } from '../passage/passageView';
import { wordPassageCounts, type WordNote, type WordPassage, type WordPassageStatus } from './wordPageModel';
import { olderWordRows } from './keyMarksModel';
import type { KeyWordFlag } from '@langquest-next/core';

/** Passages show a few at first, then the rest on asking (ADR-009). */
const FIRST = 4;
const STEP = 25;

/** `older`: a passage whose newest version is older than a change of the word (a key mark). */
type Filter = 'all' | 'older' | WordPassageStatus;

/**
 * Every passage the word is in (mock 1, and 3 for a word the team has not
 * taken): where its Bible says it, or that the list links it there, and
 * where the team stands. A passage with a version opens that version; one
 * with nothing recorded opens the passage.
 */
export function WordPassagesSection(props: {
  ctx: Ctx; passages: readonly WordPassage[]; own: boolean; loading: boolean;
  /** "FIA": the list that links it, for "Linked by FIA". */
  listName: string | null;
  /** Leaves out the tap where the screen must not go elsewhere (the sheet over a recording, LAN-233). */
  onOpen?: (p: WordPassage) => void;
  /** The language's key marks and this word's id: the "Older word" filter (docs/decisions/2026-12-02-key-word-change-flags.md). */
  marks?: ReadonlyMap<string, readonly KeyWordFlag[]>;
  termId?: string;
  /** Under the "Older word" list: ask someone to record those passages again. */
  askAgain?: (unitIds: string[]) => ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [n, setN] = useState(FIRST);
  const older = props.marks && props.termId ? olderWordRows(props.passages, props.marks, props.termId) : [];
  const olderIds = new Set(older.map((p) => p.unitId));
  const counts = { ...wordPassageCounts(props.passages), older: older.length };
  const shown = filter === 'older' ? older : props.passages.filter((p) => filter === 'all' || p.status === filter);
  const chips: { id: Filter; label: string }[] = props.own
    ? [
      { id: 'all', label: t('keyTerms.page.all', { n: counts.all }) },
      { id: 'older', label: t('keyTerms.marks.olderWord', { n: counts.older }) },
      { id: 'used', label: t('keyTerms.page.used', { n: counts.used }) },
      { id: 'notMarked', label: t('keyTerms.page.notMarked', { n: counts.notMarked }) },
      { id: 'notRecorded', label: t('keyTerms.page.notRecorded', { n: counts.notRecorded }) }
    ]
    : [
      { id: 'all', label: t('keyTerms.page.all', { n: counts.all }) },
      { id: 'recorded', label: t('keyTerms.page.recorded', { n: counts.recorded }) },
      { id: 'notRecorded', label: t('keyTerms.page.notRecorded', { n: counts.notRecorded }) }
    ];
  // A chip with nothing behind it is left out (All stays).
  const filters = chips.filter((f) => f.id === 'all' || counts[f.id] > 0);
  const linked = props.passages.filter((p) => p.linked).length;
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('keyTerms.page.passages', { count: counts.all })}
        {...(props.listName && linked ? { action: <Text style={[txt.xsStrong, { color: C.primary }]}>{t('keyTerms.page.linkedBy', { name: props.listName, count: linked })}</Text> } : {})} />
      {counts.all === 0 ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{props.loading ? t('common.loading') : t('keyTerms.page.noPassages')}</Text>
      ) : (
        <>
          <ChipWrap>
            {/* help-each: each chip keeps the passages where the team stands one way */}
            {filters.map((f) => (
              <Chip key={f.id} label={f.label} on={filter === f.id} help={f.id === 'older' ? t('keyTerms.marks.olderWordHelp') : t('keyTerms.page.filterHelp')}
                {...(f.id === 'older' ? { icon: 'key' as const } : {})} onPress={() => { setFilter(f.id); setN(FIRST); }} />
            ))}
          </ChipWrap>
          <Group>
            {shown.slice(0, n).map((p, i, a) => (
              <HelpRow key={p.unitId} of="keyTerms.wordPassage">
                <Row label={p.label} sub={whereLine(p, props.listName)} {...(props.onOpen ? { onPress: () => props.onOpen!(p) } : {})} last={i === a.length - 1}
                  help={p.takeId ? t('keyTerms.page.openVersionHelp') : t('keyTerms.page.openPassageHelp')}
                  below={<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>{olderIds.has(p.unitId) ? <OlderBadge ctx={props.ctx} p={p} /> : <StatusBadge p={p} />}</View>} />
              </HelpRow>
            ))}
          </Group>
          <ShowMore remaining={shown.length - n} step={STEP} onMore={() => setN(n + STEP)} />
          {filter === 'older' && props.askAgain ? props.askAgain(older.map((p) => p.unitId)) : null}
        </>
      )}
    </View>
  );
}

/** "Luke 13:33–34 · “prophet”, “prophets”", or "Linked by FIA" when its Bible does not say it here. */
function whereLine(p: WordPassage, listName: string | null): string {
  if (p.verses.length) {
    const refs = `${bookOf(p.label)} ${verseRefs(p.verses)}`;
    return p.said.length ? `${refs} · ${p.said.map((s) => `“${s}”`).join(', ')}` : refs;
  }
  return p.linked && listName ? t('keyTerms.page.linkedByOne', { name: listName }) : t('keyTerms.page.markedHere');
}

/** A key mark on the row: the newest version is older than the word said now; and who is asked to record it again. */
function OlderBadge(props: { ctx: Ctx; p: WordPassage }) {
  const line = props.ctx.language.lines.get(props.p.unitId);
  const asked = line.openRequests.find((r) => r.what === 'record' && r.profileId);
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: TINT.amber, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2 }}>
        <Ico name="key" size={13} color={TINT.amberText} />
        <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{t('keyTerms.page.version', { n: line.latest?.n ?? props.p.version ?? 1 })}</Text>
      </View>
      {asked?.profileId ? <Badge label={t('keyTerms.marks.askedBadge', { name: props.ctx.name(asked.profileId) })} /> : null}
    </>
  );
}

function StatusBadge(props: { p: WordPassage }) {
  const { p } = props;
  switch (p.status) {
    case 'used': return <Badge label={t('keyTerms.page.versionUsed', { n: p.version ?? 1 })} tone="green" />;
    case 'notMarked': return <Badge label={t('keyTerms.page.versionNotMarked', { n: p.version ?? 1 })} tone="amber" />;
    case 'recorded': return <Badge label={t('keyTerms.page.recordedVersion', { n: p.version ?? 1 })} tone="brand" />;
    case 'notRecorded': return <Badge label={t('keyTerms.page.notRecordedYet')} />;
  }
}

/**
 * Every note and review about the word (mock 2), newest first: who left it,
 * at which check, in which passage and on which version; what it says or a
 * recording of it; and how many replied. A tap opens it where it was left.
 */
export function WordNotesSection(props: { ctx: Ctx; notes: readonly WordNote[]; onOpen: (n: WordNote) => void }) {
  const [n, setN] = useState(3);
  if (!props.notes.length) return null;
  const state = props.ctx.language.state;
  const kinds = state ? deriveKinds(state) : [];
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('keyTerms.page.notes', { count: props.notes.length })} />
      <Group>
        {props.notes.slice(0, n).map((w, i, a) => (
          <HelpRow key={w.note.id} of="keyTerms.wordNote">
            <Row label={noteLine(props.ctx, w, kinds)} onPress={() => props.onOpen(w)} last={i === a.length - 1} help={t('keyTerms.page.openNoteHelp')}
              below={<NoteBody w={w} />}
              {...(w.note.blobHash ? { belowAction: <AudioClip language={props.ctx.language} hashes={[w.note.blobHash]} label={t('keyTerms.page.playNote')} /> } : {})} />
          </HelpRow>
        ))}
      </Group>
      <ShowMore remaining={props.notes.length - n} step={STEP} onMore={() => setN(n + STEP)} />
    </View>
  );
}

/** "Rose · Peer check · Luke 4:16–30 · Version 1", or "Peter · note on the word · Luke 13:31–35". */
function noteLine(ctx: Ctx, w: WordNote, kinds: Parameters<typeof checkName>[1]): string {
  const who = ctx.name(w.note.by);
  const at = w.kindId && w.kindId !== 'record' ? checkName(w.kindId, kinds) : t('keyTerms.page.noteOnWord');
  return [who, at, w.label, w.version !== null ? t('keyTerms.page.version', { n: w.version }) : null].filter(Boolean).join(' · ');
}

function NoteBody(props: { w: WordNote }): ReactNode {
  const { note } = props.w;
  const foot = [props.w.review ? t('keyTerms.page.withReview') : when(note.hlc), props.w.replies ? t('keyTerms.page.replies', { count: props.w.replies }) : null].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: space.xs }}>
      {note.text ? <Text style={txt.body}>{note.text}</Text> : null}
      <Text style={txt.xs}>{foot}</Text>
    </View>
  );
}
