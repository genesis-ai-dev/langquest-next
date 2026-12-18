// A key-word list's word's pictures and videos
// (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md): the
// built-in field `picture`, under the word's meaning, on the list word's page,
// on the team's word made from it, and in the sheet open while recording. Each
// picture shows whole, a tap opening it to zoom; each video plays where it is;
// its title and its credit are under it. The list's publisher put them in the
// list: no one adds one in the app (Caleb, 2026-12-18: no files of the team's
// own, and no pictures from another set, which a team with only the list would
// not have). Loaded the first time a word's page shows it (lazyPictures.tsx).
import { mediaFileOf, type KeyWordMedia } from '@langquest-next/core';
import { Platform, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { SectionLabel } from '../ui/kit';
import { C, space } from '../ui/theme';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { WordMedia } from '../study/ui';

const PHONE = Platform.OS !== 'web';

/** The file to show: on a phone its smaller copy, as the phone keeps it (core `libraryFilesOf`); a video's phone copy everywhere. */
function shownFile(m: KeyWordMedia): { hash: string; format: string } | undefined {
  const kind = m.kind === 'video' ? 'video' : 'image';
  return mediaFileOf(m, kind, PHONE || m.kind === 'video') ?? mediaFileOf(m, kind, true);
}

/** The word's pictures and videos, each with its title and its credit (its own, else the list's). Nothing when it has none. */
export function WordPictures(props: { orgId: string | null | undefined; media: readonly KeyWordMedia[] | undefined; source: string }) {
  const media = props.media ?? [];
  if (!media.length) return null;
  return (
    <>
      <SectionLabel label={t('keyWordFields.builtIn.picture')} />
      {media.map((m, i) => {
        const credit = m.credit || props.source;
        return (
          <HelpRow key={`${m.lowHash ?? m.hash ?? m.url ?? ''}:${i}`} of="keyWordPictures.item">
            <View testID="key-word-picture" style={styles.item}>
              <WordMedia kind={m.kind} title={m.title} url={m.url} file={shownFile(m)} poster={m.poster} seconds={m.seconds} orgId={props.orgId} />
              <Text style={[txt.sm, styles.title]}>{m.title}</Text>
              {credit ? <Text style={txt.xs}>{credit}</Text> : null}
            </View>
          </HelpRow>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  item: { gap: space.xs, marginBottom: space.md },
  title: { fontWeight: '700', color: C.dark }
});
