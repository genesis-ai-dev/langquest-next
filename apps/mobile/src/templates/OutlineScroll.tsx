// A template's outline in one scroll and the sheet of one part of it: the
// template editor draws them (TemplateEditorForm.tsx), and so does a
// language's map when its folders are put in order (map/ArrangeOutline.tsx).
import * as Crypto from 'expo-crypto';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { Field, GhostBtn, Ico, PrimaryBtn, Sheet, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, tile, TINT } from '../ui/theme';
import { addNode, type TemplateForm } from './contentTemplatesModel';
import { levelNameAt, lower, outlineHolds, outlineSummary, renamedTitle } from './outlineModel';

/**
 * The outline in one scroll (the demo's OutlineScroll): folders are headers
 * and what's recorded sits under them. A folder holds folders or items,
 * never both; a folder of items is what a phone downloads for offline use.
 */
export function OutlineScroll(props: {
  outline: TemplateForm['outline']; levels: TemplateForm['levels']; readOnly: boolean;
  onChange: (outline: TemplateForm['outline'], edit?: string) => void; onEdit: (id: string) => void;
}) {
  const levelName = (d: number) => levelNameAt(props.levels, d);

  function add(parentId: string | null, folder: boolean, depth: number) {
    const id = `n${Crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    // Opened straight away so it can be named.
    props.onChange(addNode(props.outline, parentId, { id, title: t('content.outline.newNode', { level: lower(levelName(depth)) }), folder }), id);
  }

  function render(list: TemplateForm['outline'], depth: number, parentId: string | null) {
    const holds = outlineHolds(list);
    return (
      <View style={depth ? styles.outlineIndent : null}>
        {list.map((n) => n.children ? (
          // Each depth is its own kind of row, so a folder inside the first folder speaks too.
          <HelpRow key={n.id} of={`content.outlineFolder${depth}`}>
            <View>
              <OutlineFolder title={n.title} summary={outlineSummary(n.children)} depth={depth} readOnly={props.readOnly} onEdit={() => props.onEdit(n.id)} />
              {render(n.children, depth + 1, n.id)}
            </View>
          </HelpRow>
        ) : (
          <HelpRow key={n.id} of="content.outlineItem">
            <OutlineItem title={n.title} level={levelName(depth)} readOnly={props.readOnly} onEdit={() => props.onEdit(n.id)} />
          </HelpRow>
        ))}
        {!props.readOnly ? (
          <View style={styles.addRow}>
            {holds !== 'items' ? <SmallBtn label={t('content.outline.addFolder', { level: lower(levelName(depth)) })} icon="folder" help={t('content.outline.addFolderHelp')} onPress={() => add(parentId, true, depth)} /> : null}
            {holds !== 'folders' ? <SmallBtn label={t('content.outline.addItem', { level: lower(levelName(depth)) })} icon="media" help={t('content.outline.addItemHelp')} onPress={() => add(parentId, false, depth)} /> : null}
          </View>
        ) : null}
      </View>
    );
  }

  if (props.readOnly && props.outline.length === 0) return <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.outline.empty')}</Text>;
  return render(props.outline, 0, null);
}

/** A folder of the outline, as a header over what it holds: tap to rename, move or remove it. */
function OutlineFolder(props: { title: string; summary: string; depth: number; readOnly: boolean; onEdit: () => void }) {
  const spot = useHelpSpot(props.title, t('content.outline.folderHelp'), props.readOnly ? undefined : props.onEdit);
  return (
    <Pressable disabled={props.readOnly} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('content.outline.editLabel', { name: props.title })}
      style={({ pressed }) => [styles.outlineHead, pressed && { opacity: 0.7 }]}>
      <Ico name="folder" size={props.depth ? 18 : 22} color={C.primary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[props.depth ? txt.body : txt.h3, { fontWeight: '700' }]} numberOfLines={1}>{props.title}</Text>
        <Text style={txt.smMuted}>{props.summary}</Text>
      </View>
      {!props.readOnly ? <Ico name="edit" size={20} color={C.muted} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** Something people record, in the outline: tap to rename, move or remove it. */
function OutlineItem(props: { title: string; level: string; readOnly: boolean; onEdit: () => void }) {
  const spot = useHelpSpot(props.title, t('content.outline.itemHelp'), props.readOnly ? undefined : props.onEdit);
  return (
    <Pressable disabled={props.readOnly} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('content.outline.editLabel', { name: props.title })}
      style={({ pressed }) => [styles.outlineItem, pressed && { opacity: 0.7 }]}>
      <View style={[styles.tile, { backgroundColor: TINT.green }]}><Ico name="media" size={20} color={TINT.greenText} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.body, { fontWeight: '600' }]} numberOfLines={1}>{props.title}</Text>
        <Text style={txt.smMuted}>{props.level}</Text>
      </View>
      {!props.readOnly ? <Ico name="edit" size={20} color={C.muted} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** One part of the outline: rename, move, or remove it (the demo's NodeSheet). */
export function NodeSheet(props: {
  node: TemplateForm['outline'][number]; index: number; count: number;
  onClose: () => void; onRename: (title: string) => void; onMove: (by: number) => void; onRemove: () => void;
  /** What removing it means, where that is not said of every language using the template (the map, for one language). */ removeNote?: string;
  /** More ways to move it: into another folder (the map). */ children?: ReactNode;
}) {
  const [title, setTitle] = useState(props.node.title);
  const folder = !!props.node.children;
  const removeNote = props.removeNote ?? t('content.node.removeNote');
  const done = () => {
    const renamed = renamedTitle(title, props.node.title);
    if (renamed) props.onRename(renamed);
    props.onClose();
  };
  return (
    <Sheet visible title={folder ? t('content.node.folder') : t('content.node.item')} sub={folder ? t('content.node.folderSub') : t('content.node.itemSub')} onClose={done}
      footer={<PrimaryBtn label={t('common.done')} disabled={!title.trim()} help={t('content.keepNameHelp')} onPress={done} />}>
      <Field label={t('content.name')} value={title} onChangeText={setTitle} placeholder={t('content.name')} autoCapitalize="sentences" help={t('content.node.nameHelp')} />
      <View style={styles.pair}>
        <View style={{ flex: 1 }}><GhostBtn label={t('content.node.moveUp')} icon="up" disabled={props.index <= 0} help={t('content.node.moveUpHelp')} onPress={() => props.onMove(-1)} /></View>
        <View style={{ flex: 1 }}><GhostBtn label={t('content.node.moveDown')} icon="down" disabled={props.index >= props.count - 1} help={t('content.node.moveDownHelp')} onPress={() => props.onMove(1)} /></View>
      </View>
      {props.children}
      <GhostBtn label={folder ? t('content.node.removeFolder') : t('content.node.removeItem')} icon="trash" tone="red" help={removeNote} onPress={props.onRemove} />
      <Text style={txt.smMuted}>{removeNote}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tile: { width: tile.sm, height: tile.sm, borderRadius: 14, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  pair: { flexDirection: 'row', gap: space.sm },
  outlineIndent: { marginLeft: space.lg, paddingLeft: space.md, borderLeftWidth: 2, borderColor: C.border },
  outlineHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min, paddingTop: space.sm },
  outlineItem: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, marginTop: space.sm,
    paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card
  },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.sm }
});
