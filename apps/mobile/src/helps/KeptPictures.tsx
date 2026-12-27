// A glance at pictures already on the phone. Opening the sheet still works
// when none has arrived. Merely scrolling past costs no data.
import type { PlacedRow } from '@langquest-next/core';
import { Image, View } from 'react-native';
import { useStudyFileUri } from '../study/useStudyFileUri';
import { space } from '../ui/theme';

function Preview({ row }: PlacedRow) {
  const { uri } = useStudyFileUri(null, row.pictureFile, undefined, { fetch: false });
  return uri ? <Image accessible accessibilityLabel={row.text} source={{ uri }}
    resizeMode="contain" style={{ width: 72, height: 72 }} /> : null;
}

export function KeptPictures({ notes }: { notes: readonly PlacedRow[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {notes.filter((n) => n.row.pictureFile).slice(0, 3).map((n) => <Preview key={n.row.id} {...n} />)}
    </View>
  );
}
