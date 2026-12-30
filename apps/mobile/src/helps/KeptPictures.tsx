// The passage may request small covers. Elsewhere, use only held copies.
import type { PlacedRow } from '@langquest-next/core';
import { Image, View } from 'react-native';
import { useStudyFileUri } from '../study/useStudyFileUri';
import { space } from '../ui/theme';

function Preview({ row, orgId }: PlacedRow & { orgId?: string | undefined }) {
  const small = (row.pictureFile?.bytes ?? Infinity) <= 16 * 1024;
  const { uri } = useStudyFileUri(orgId, row.pictureFile, undefined, { fetch: !!orgId && small });
  return uri ? <Image accessible accessibilityLabel={row.text} source={{ uri }}
    resizeMode="contain" style={{ width: 72, height: 72 }} /> : null;
}

export function KeptPictures({ notes, orgId }: { notes: readonly PlacedRow[]; orgId?: string | undefined }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {notes.filter((n) => n.row.pictureFile).slice(0, 3).map((n) =>
        <Preview key={n.row.pictureFile?.hash} {...n} orgId={orgId} />)}
    </View>
  );
}
