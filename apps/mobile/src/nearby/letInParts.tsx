// Let someone in's parts, and the two pictures and waiting card Joining without internet shows too
// (screens/nearby.tsx LetSomeoneIn, JoinOffline).
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ChosenPicture } from '../auth/patternPad';
import type { letInBooks, LetInStage } from './letInModel';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Card, Group, Ico, MovingBar, ProgressBar, Row, SectionLabel, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';

/** The two pictures from the link both phones share (core `joinPictures`): the same two on both, or someone else is on the line. */
export function TwoPictures(props: { pictures: [number, number] }) {
  return (
    <View style={styles.pictures} accessible accessibilityLabel={t('nearby.letIn.picturesLabel')}>
      <ChosenPicture picture={props.pictures[0]} />
      <ChosenPicture picture={props.pictures[1]} />
    </View>
  );
}

/**
 * What the new person will work on, chosen with the role before the code
 * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md): one book, or nothing for now.
 * Its passages are kept offline on their phone, so the join brings this phone's recordings of it and
 * its guides' pictures and audio, and no other book's guides (2026-12-09). Chosen every time, as the
 * role is (`letInReady`), and only where the language has a book with passages.
 */
export function WorkSetChoice(props: { books: ReturnType<typeof letInBooks>; bookId: string | null; chosen: boolean; onChoose: (bookId: string | null) => void }) {
  const { books, bookId, chosen, onChoose } = props;
  const [open, setOpen] = useState(false);
  if (books.length === 0) return null;
  const book = chosen ? books.find((b) => b.key === bookId) ?? null : null;
  const pick = (id: string | null) => { onChoose(id); setOpen(false); };
  const mark = (on: boolean) => (on ? <Ico name="check" size={20} color={C.primary} strokeWidth={3} /> : <View />);
  const label = book ? book.name : chosen ? t('nearby.letIn.workNothing') : t('nearby.letIn.workNone');
  return (
    <>
      <SectionLabel label={t('nearby.letIn.workTitle')} />
      <Group>
        <HelpRow of="nearby.letInWork">
          <Row icon="book" label={label} sub={t('nearby.letIn.workSub')} help={t('nearby.letIn.workHelp')}
            onPress={() => setOpen(true)} last />
        </HelpRow>
      </Group>
      <Sheet visible={open} title={t('nearby.letIn.workSheet')} onClose={() => setOpen(false)}>
        <Group>
          {/* A choice, not a way somewhere: a check on the chosen one, as the role's rows draw it, and none until one is chosen. */}
          <Row label={t('nearby.letIn.workNothing')} sub={t('nearby.letIn.workNothingSub')} role="radio" selected={chosen && bookId === null}
            checked={chosen && bookId === null} right={mark(chosen && bookId === null)} help={t('nearby.letIn.workHelp')} onPress={() => pick(null)} />
          {books.map((b, i) => (
            <HelpRow key={b.key} of="nearby.letInWorkBook">
              <Row label={b.name} sub={t('nearby.letIn.workRecorded', { recorded: b.recorded, total: b.total })} role="radio"
                selected={chosen && bookId === b.key} checked={chosen && bookId === b.key} right={mark(chosen && bookId === b.key)} help={t('nearby.letIn.workHelp')}
                onPress={() => pick(b.key)} last={i === books.length - 1} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </>
  );
}

/**
 * The starting copy as it goes (2026-11-25): a bar once this phone knows how much the new phone
 * asks for, then, once the copy is whole, a moving one while the newest work and the guides'
 * pictures and audio follow on the same link, which no bar measures, with the files sent so far:
 * the new phone counts the same files as received (2026-12-03).
 */
export function Copying(props: { stage: Extract<LetInStage, { t: 'copying' }>; book: string | null }) {
  const { stage, book } = props;
  // The chosen book's guides go too, and no other's (2026-12-09).
  const rest = book ? t('nearby.letIn.copyRestBook', { name: stage.name, book, n: stage.files }) : t('nearby.letIn.copyRest', { name: stage.name, n: stage.files });
  const text = stage.rest ? rest : t('nearby.letIn.copying', { name: stage.name, n: stage.parts });
  return (
    <Card>
      <Text style={txt.body}>{text}</Text>
      {stage.rest || stage.shown === null ? <MovingBar /> : <ProgressBar value={stage.shown * 100} label={text} />}
    </Card>
  );
}

/** A step under way: a spinner and what it is doing (Let someone in, Joining without internet, Give the app). */
export function Waiting(props: { text: string }) {
  return (
    <Card>
      <View style={styles.line}>
        <ActivityIndicator color={C.primary} />
        <Text style={[txt.body, { flex: 1 }]}>{props.text}</Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pictures: { flexDirection: 'row', justifyContent: 'center', gap: space.xl }
});
