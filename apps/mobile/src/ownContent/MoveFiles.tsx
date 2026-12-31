// Files given to the wrong upload (docs/own-content.md, Files in the wrong
// upload): what they are, and the button that takes them to the right one.
import { fileName, kindOfFile, type GivenFile } from '@langquest-next/own-content';
import { View } from 'react-native';
import { t } from '../i18n';
import { Banner, SmallBtn } from '../ui/kit';
import { givenGroups } from './ownContentModel';
import { groupName } from './words';

/** `to`: the upload they belong in. */
export function MoveFiles(props: { files: readonly GivenFile[]; to: 'content' | 'recordings'; onMove: () => void }) {
  const { files, to } = props;
  if (!files.length) return null;
  const name = to === 'content' ? t('ownContent.choose.files') : t('ownContent.choose.recordings');
  const known = files.every((f) => kindOfFile(f.path) !== 'other');
  // A Paratext project's settings have no kind of their own, so a mixed set is said by its names.
  const what = known ? givenGroups(files).map((g) => groupName(g.kind, g.files.length)).join(', ') : t('ownContent.files', { count: files.length });
  const some = `${files.slice(0, 3).map((f) => fileName(f.path)).join(', ')}${files.length > 3 ? ` ${t('ownContent.give.more', { count: files.length - 3 })}` : ''}`;
  return (
    <Banner icon="folder" title={to === 'content' ? t('ownContent.move.forContent', { name, what }) : t('ownContent.move.perhaps', { what })} body={some} action={(
      <View testID="move-files" style={{ alignItems: 'flex-start' }}>
        <SmallBtn tone="primary" icon="right" label={t('ownContent.move.to', { name })} help={t('ownContent.move.toHelp')} onPress={props.onMove} />
      </View>
    )} />
  );
}
