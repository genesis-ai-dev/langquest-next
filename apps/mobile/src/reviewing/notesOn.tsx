// Notes on what a check shows (decisions.md 149; Caleb, 2026-10-20 and 2026-12-03,
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md). A reviewer holds
// anything on Listen to note it: a part of the recording (or a verse of it), a
// key word, a study step the translator answered, what changed, one of the
// check's helps; the player's Note notes the part playing. Each opens a sheet
// about that one thing. Everything noted while reviewing is part of the one
// review: it waits in the review's draft, listed by what it is on in Feedback
// at the bottom of Listen and Decide, and is sent with the verdict, never
// before. Once sent they are passage notes (v1.NoteAdded) carrying the review;
// only their author takes one back (decision 111). Built from kit.tsx and the
// study's note card; every press explains itself in help mode.
import { repliesTo, type NoteAnchor, type PassageNote, type PassageState } from '@langquest-next/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Chip, ChipWrap, SmallBtn } from '../ui/kit';
import type { Noting } from './notesModel';
import { firstName } from '../ui/people';
import { firstVerse, pickedAnchor, pickedLabel, tapVerse, type PartChoices } from './noteOnModel';
import { summaryLine } from './capture';
import { StudyNote } from '../study/ui';
import { NoteSheet } from '../helps/reference';
import type { PassageView } from '../passage/passageView';
import { C, space } from '../ui/theme';

export type { Noting };

/**
 * The sheet for the note being written, or nothing. With `onAdd` the note
 * goes to the review being made instead of onto the record.
 */
type NotingProps = { ctx: Ctx; v: Pick<PassageView, 'unitId'>; noting: Noting | null; onClose: () => void;
  onAdd?: (anchor: NoteAnchor, c: { text: string; hash: string | null }) => void };

export function NotingSheet(props: NotingProps) {
  const { noting, onAdd } = props;
  if (!noting) return null;
  // Another part picks again: the pick is kept only while the sheet is on one part.
  if (noting.part) return <PartNoting key={JSON.stringify(noting.anchor)} {...props} noting={noting} part={noting.part} />;
  return <NoteSheet ctx={props.ctx} v={props.v} title={noting.title} where={noting.where} anchor={noting.anchor} onClose={props.onClose}
    {...(noting.sub ? { sub: noting.sub } : {})} {...(noting.top ? { on: { top: noting.top, anchor: noting.anchor } } : {})}
    {...(onAdd ? { onAdd: (c: { text: string; hash: string | null }) => onAdd(noting.anchor, c) } : {})} />;
}

/** A part's sheet: the part to play, then the whole part or one of its verses; its draft stays the part's, whatever is picked. */
function PartNoting(props: NotingProps & { noting: Noting; part: PartChoices }) {
  const { noting, part, onAdd } = props;
  const [verse, setVerse] = useState<string | null>(() => firstVerse(part));
  const anchor = pickedAnchor(part, verse);
  return (
    <NoteSheet ctx={props.ctx} v={props.v} title={noting.title} where={summaryLine([noting.where, pickedLabel(part, verse)])} anchor={noting.anchor} onClose={props.onClose}
      {...(noting.sub ? { sub: noting.sub } : {})}
      on={{ anchor, top: <PartTop ctx={props.ctx} part={part} verse={verse} onTap={(v) => setVerse((p) => tapVerse(p, v))} /> }}
      {...(onAdd ? { onAdd: (c: { text: string; hash: string | null }) => onAdd(anchor, c) } : {})} />
  );
}

/** The part to play, then a chip for the whole part and one for each verse it holds; only this part's verses, however long the passage. */
function PartTop(props: { ctx: Ctx; part: PartChoices; verse: string | null; onTap: (verse: string | null) => void }) {
  const { part, verse } = props;
  const name = t('recording.parts.part', { n: formatNumber(part.partN) });
  return (
    <View style={styles.on} testID="note-on">
      <AudioClip language={props.ctx.language} hashes={[part.part]} label={t('recording.player.playTitle', { title: name })} />
      {part.verses.length ? (
        <ChipWrap>
          <Chip label={t('review.hold.wholePart')} on={verse === null} onPress={() => props.onTap(null)} help={t('review.notesOn.onPartHelp')} />
          {part.verses.map((v) => (
            <HelpRow key={v.key} of="note.onVerse">
              <Chip label={v.label} on={verse === v.key} onPress={() => props.onTap(v.key)}
                accessibilityLabel={t('review.capture.anchor.verse', { verse: v.label })} help={t('review.notesOn.onVerseHelp')} />
            </HelpRow>
          ))}
        </ChipWrap>
      ) : null}
    </View>
  );
}

/**
 * A thing's notes under it, oldest first, each with its replies under it
 * and Reply on someone else's. A reply carries its note's anchor, so an app from before
 * replies shows it on the same thing.
 */
export function NotesUnder(props: {
  ctx: Ctx; p: PassageState; notes: PassageNote[];
  /** What each note is on; under the thing itself it needs no saying, and the card says Note or Voice note. */ label?: (n: PassageNote) => string | undefined;
  /** The version a note was made on, when it is not the one showing. */ older?: (n: PassageNote) => string | undefined;
  onReply?: (n: PassageNote) => void;
  /** What a note's Open goes to, with the name the button shows ("Part 3", "compassion"), or nothing. */
  open?: (n: PassageNote) => { label: string; onPress: () => void } | null;
}) {
  if (props.notes.length === 0) return null;
  return (
    <View style={styles.list}>
      {props.notes.map((n) => {
        const replies = repliesTo(props.p, n.id);
        const older = props.older?.(n);
        const label = props.label?.(n);
        const first = firstName(props.ctx.name(n.by));
        const open = props.open?.(n);
        const reply = props.onReply && n.by !== props.ctx.session.actorId;
        const extra = open || reply ? (
          <>
            {open ? <SmallBtn label={open.label} icon="arrowR" help={t('review.notesOn.openHelp')} onPress={open.onPress} /> : null}
            {reply ? <SmallBtn label={t('review.notesOn.reply')} icon="reply" help={t('review.notesOn.replyHelp', { name: first })} onPress={() => props.onReply!(n)} /> : null}
          </>
        ) : null;
        return (
          <View key={n.id} style={{ gap: space.xs }}>
            <HelpRow of="review.noteOn">
              <StudyNote ctx={props.ctx} note={n} {...(label ? { label } : {})} {...(older ? { older } : {})} {...(extra ? { extra } : {})} />
            </HelpRow>
            {replies.length ? (
              <View style={styles.replies}>
                {replies.map((r) => (
                  <HelpRow key={r.id} of="review.reply"><StudyNote ctx={props.ctx} note={r} label={t('review.capture.anchor.replyTo', { name: first })} /></HelpRow>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  replies: { gap: space.xs, marginLeft: space.lg, paddingLeft: space.sm, borderLeftWidth: 2, borderColor: C.border },
  on: { gap: space.sm, marginBottom: space.sm }
});
