// What someone who may edit templates changes on a language's map (LAN-239,
// docs/decisions/2026-11-20-add-folders-and-stories-on-the-map.md): on an
// outline, a lesson added to a folder, a folder added or renamed, and all of
// it moved or removed on a page of its own (ArrangeOutline.tsx); on a Bible
// language, a book added at the end of its list. The buttons say the team's
// own words, the names of its template's levels. Each change is for this
// language only (useMapTemplateEdit.ts). Loaded when shown (lazyMapEdit.tsx).
import { bookNameOf, type LanguageState } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { Field, Group, Ico, PrimaryBtn, Row, SearchField, Sheet, ShowMore } from '../ui/kit';
import { C, radius, space, target, type as T } from '../ui/theme';
import { matchRanges } from '../ui/textMatch';
import { bookNameOf as appBookName } from '../templates/contentTemplatesModel';
import { levelNameAt, lower } from '../templates/outlineModel';
import { QuietIconLink } from './mapParts';
import { nameReady, outlineAdds } from './outlineEditModel';
import type { MapFolder } from './outlineFolders';
import { OutlineFolders, type OutlineProps } from './OutlineMap';
import { useMapTemplateEdit, type MapTemplateEdit } from './useMapTemplateEdit';

type Naming = { kind: 'item'; parentId: string | null } | { kind: 'folder' } | { kind: 'rename'; nodeId: string; was: string };

/** The outline map of someone who may change it: the same map, with the changes on it once its template is here. */
export function EditableOutline(props: OutlineProps & { onArrange: () => void }) {
  const edit = useMapTemplateEdit(props.ctx);
  const [naming, setNaming] = useState<Naming | null>(null);
  const adds = useMemo(() => outlineAdds(edit.doc), [edit.doc]);
  if (!edit.ready || edit.doc?.structure !== 'outline') return <OutlineFolders {...props} />;
  const levels = edit.doc.levels;
  // The team's own words: the template's first level names a folder, its last one what people record.
  const folderWord = lower(levelNameAt(levels, 0));
  const itemWord = lower(levelNameAt(levels, levels.length - 1));
  const beside = (f: MapFolder) => (f.nodeId ? (
    <QuietIconLink icon="edit" label={t('map.edit.rename')} color={C.primary} detail={t('map.edit.renameHelp')} onPress={() => setNaming({ kind: 'rename', nodeId: f.nodeId!, was: f.name })} />
  ) : null);
  const under = (f: MapFolder) => (adds.itemIn(f.nodeId) ? (
    <HelpRow of="map.edit.addItem">
      <AddSlot label={t('content.outline.addItem', { level: itemWord })} help={t('map.edit.addItemHelp')} icon="plus" testID={`map-add-item-${f.nodeId ?? 'top'}`}
        onPress={() => setNaming({ kind: 'item', parentId: f.nodeId })} />
    </HelpRow>
  ) : null);
  return (
    <>
      <OutlineFolders {...props} edits={{
        top: <QuietIconLink icon="list" label={t('map.edit.arrange')} color={C.primary} detail={t('map.edit.arrangeHelp')} onPress={props.onArrange} />,
        beside, under,
        end: adds.newFolder ? (
          <HelpRow of="map.edit.newFolder">
            <AddSlot label={t('content.outline.addItem', { level: folderWord })} help={t('map.edit.newFolderHelp')} icon="folder" testID="map-new-folder" onPress={() => setNaming({ kind: 'folder' })} />
          </HelpRow>
        ) : null
      }} />
      {naming ? <NameSheet naming={naming} edit={edit} word={naming.kind === 'item' ? itemWord : folderWord} onClose={() => setNaming(null)} /> : null}
    </>
  );
}

/** A dashed place to add something, where it will go: a lesson at the end of its folder, a folder or a book at the end of the map. */
function AddSlot(props: { label: string; help: string; icon: 'plus' | 'folder' | 'book'; onPress: () => void; testID?: string }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label}
      style={({ pressed }) => [styles.slot, pressed && { opacity: 0.7 }]}>
      <Ico name={props.icon} size={20} color={C.primary} />
      <Text style={styles.slotText}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A short sheet to name something new, or to rename a folder. */
function NameSheet(props: { naming: Naming; edit: MapTemplateEdit; word: string; onClose: () => void }) {
  const { naming: n, edit, word } = props;
  const was = n.kind === 'rename' ? n.was : '';
  const [name, setName] = useState(was);
  const ready = nameReady(name, was) && !edit.busy;
  const save = async () => {
    if (!ready) return;
    const done = n.kind === 'item' ? await edit.addItem(n.parentId, name)
      : n.kind === 'folder' ? await edit.addFolder(name)
        : await edit.rename(n.nodeId, name);
    if (done) props.onClose();
  };
  return (
    <Sheet visible title={n.kind === 'rename' ? t('map.edit.rename') : t('content.outline.newNode', { level: word })} onClose={props.onClose}
      footer={<PrimaryBtn label={n.kind === 'rename' ? t('map.edit.rename') : t('map.edit.add')} disabled={!ready} busy={edit.busy} help={t('map.edit.saveHelp')} onPress={() => void save()} />}>
      <Field label={t('map.edit.name')} value={name} onChangeText={setName} autoFocus autoCapitalize="sentences" help={t('map.edit.nameHelp')}
        onSubmit={() => void save()} testID="map-name-field" />
    </Sheet>
  );
}

/** "Add a book" at the end of a Bible language's book list, for someone who may edit templates. */
export function AddBook(props: { ctx: Ctx; state: LanguageState }) {
  const edit = useMapTemplateEdit(props.ctx);
  const [open, setOpen] = useState(false);
  if (!edit.ready || edit.books.length === 0) return null;
  return (
    <>
      <HelpRow of="map.edit.addBook">
        <AddSlot label={t('map.edit.addBook')} help={t('map.edit.addBookHelp')} icon="book" testID="map-add-book" onPress={() => setOpen(true)} />
      </HelpRow>
      {open ? <BookPicker edit={edit} state={props.state} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The books to add, typed to search; a tap adds one and closes. */
function BookPicker(props: { edit: MapTemplateEdit; state: LanguageState; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(20);
  const nameOf = (book: string) => bookNameOf(props.state, book) ?? appBookName(book);
  const list = props.edit.books.filter((b) => !query.trim() || matchRanges(`${nameOf(b)} ${b}`, query).length > 0);
  const pick = async (book: string) => {
    if (await props.edit.addBook(book, nameOf(book))) props.onClose();
  };
  return (
    <Sheet visible title={t('map.edit.addBook')} onClose={props.onClose}>
      <SearchField value={query} onChangeText={(v) => { setQuery(v); setLimit(20); }} placeholder={t('map.edit.findBook')} help={t('map.edit.findBookHelp')} testID="map-book-search" />
      {list.length === 0 ? <Text style={styles.none}>{t('map.edit.noBook')}</Text> : (
        <Group>
          {list.slice(0, limit).map((b, i, shown) => (
            <HelpRow key={b} of="map.edit.book">
              <Row icon="plus" label={nameOf(b)} help={t('map.edit.bookHelp')} onPress={() => void pick(b)} last={i === shown.length - 1} />
            </HelpRow>
          ))}
        </Group>
      )}
      <ShowMore remaining={list.length - limit} step={20} onMore={() => setLimit((l) => l + 20)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  slot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: target.min + 8,
    borderRadius: radius.lg, borderWidth: 2, borderStyle: 'dashed', borderColor: C.primary, paddingHorizontal: space.md, marginHorizontal: space.md },
  slotText: { fontSize: T.base, fontWeight: '700', color: C.primary, flexShrink: 1, textAlign: 'center' },
  none: { color: C.muted, fontSize: T.sm, paddingHorizontal: space.xs }
});
