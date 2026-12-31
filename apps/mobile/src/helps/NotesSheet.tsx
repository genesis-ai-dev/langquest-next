// A set of notes on one passage, read in full (Aquifer Open Study Notes on
// "What helps here"; docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md):
// the notes verse by verse, the passage's introduction first, each with its
// heading and the words it is about (unfoldingWord's Translation Notes), and
// who the notes are from and their licence at the end, as the licence asks.
// A set of questions (unfoldingWord's Translation Questions) shows each
// question over its answer; a set of pictures (UBS's) each picture over its
// title, from the web (docs/decisions/2026-12-03-ubs-pictures-are-a-set-on-verses.md).
import { creditLine, rowsByVerse, sourceLineCredit, type PlacedRow, type SourceLicence } from '@langquest-next/core';
import { View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { noteAt } from '../reference/passagesModel';
import { AddressPicture, StepPreview } from '../study/ui';
import { PrimaryBtn, SectionLabel, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { licenceName } from '../sources/licence';
import { LicenceLine } from '../sources/LicenceSheet';
import { DiscussionPlayer } from './DiscussionPlayer';

/** A picture's own credit and licence ('© H. Zell · CC BY-SA 3.0'), its licence the set's where it names none (LAN-2). */
function pictureCreditText(credit: string | undefined, setLicence: SourceLicence | null): string {
  if (!credit) return '';
  const c = creditLine(credit);
  const licence = c.licence ?? setLicence;
  return [c.owners ?? '', licence ? licenceName(licence) : ''].filter(Boolean).join(' · ');
}

export function NotesSheet(props: { name: string; sub: string; notes: readonly PlacedRow[]; source: string; orgId?: string | null; onClose: () => void }) {
  const groups = rowsByVerse(props.notes);
  const credit = sourceLineCredit(props.source);
  return (
    <Sheet visible title={props.name} sub={props.sub} onClose={props.onClose}
      footer={<PrimaryBtn label={t('common.done')} icon="check" help={t('help.details.done')} onPress={props.onClose} />}>
      {groups.map(([at, rows]) => (
        <HelpRow key={at || 'intro'} of="reference.studyNotes.verse">
          <View style={{ gap: space.sm }}>
            <SectionLabel label={noteAt(at || undefined)} />
            {rows.map((row) => (
              <HelpRow key={row.id} of="reference.studyNote">
                {row.picture ? (
                  <View style={{ gap: space.xs }}>
                    <AddressPicture url={row.picture} title={row.text} file={row.pictureFile} orgId={props.orgId} />
                    <Text style={txt.h3}>{row.text}</Text>
                    {row.pictureCredit ? <Text style={txt.xs}>{pictureCreditText(row.pictureCredit, credit?.licence ?? null)}</Text> : null}
                  </View>
                ) : (
                  <View style={{ gap: space.xs }}>
                    {row.title ? <Text style={txt.h3}>{row.title}</Text> : null}
                    {row.audio && props.orgId ? <DiscussionPlayer key={row.audio.hash} orgId={props.orgId} file={row.audio} label={row.title || row.ref} /> : null}
                    {row.quote ? <Text style={txt.h3}>{row.quote}</Text> : null}
                    {row.answer !== undefined ? <Text style={txt.h3}>{row.text}</Text> : null}
                    <StepPreview text={row.answer ?? row.text} />
                  </View>
                )}
              </HelpRow>
            ))}
          </View>
        </HelpRow>
      ))}
      <LicenceLine credit={credit} fallback={props.source} />
    </Sheet>
  );
}
