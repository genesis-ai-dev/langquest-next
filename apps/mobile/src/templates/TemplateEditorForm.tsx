// The content template editor's form, its sheets and the outline in one scroll (screens/content.tsx TemplateEditor).
import { LanguageField } from '../reference/LanguageField';
import { bookParts, chaptersInBook, type LibraryItemView, type TemplateDoc } from '@langquest-next/core';
import { BreakUpBook } from '../breakup/BreakUpBook';
import { DivideOwnWay } from '../breakup/DivideOwnWay';
import { booksLine, divisionLine, wayNow } from '../breakup/model';
import { RedoSheet } from '../breakup/parts';
import { useWays } from '../breakup/useBreakup';
import { useState, type ReactNode } from 'react';
import * as Crypto from 'expo-crypto';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import {
  bookNameOf, choiceLine, addNode, levelsForDivide, levelsForOutline, moveNode, removeNode, renameNode, siblingsOf, findNode,
  versificationBooks, type TemplateForm
} from './contentTemplatesModel';
import { bookName } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import {
  Banner, Card, Chip, ChipWrap, Field, GhostBtn, Group, Header, Ico, PrimaryBtn, QuietLinks, Row, Screen, SectionLabel, SmallBtn, Sheet,
  ShowMore
} from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { sourceLine } from '../library/model';
import { C, radius, space, target, tile, TINT } from '../ui/theme';
import type { Lib } from './useRunner';
import {
  bookRowSub, defaultDisplay, displayExample, joinNames, levelNameAt, levelSub, lower, missingBooks, outlineHolds, outlineSummary,
  renamedTitle
} from './model';
import { useTemplateEditor } from './useTemplateEditor';
import type { TemplateDraft } from '../drafts/editorDrafts';
import type { Draft } from '../drafts/useDraft';
import { SavedMark } from '../ui/SavedMark';
import { SharedOffline } from './templateParts';

/**
 * The editor itself (the demo's TemplateEditorScreen): name, description,
 * levels, and for Scripture the versification, the books and their names,
 * and how they divide; for an outline, the whole outline in one scroll.
 * What is changed is kept on this phone as it changes (`draft`, decision
 * 111); Done publishes the next version. A followed template opens read-only.
 */
export function TemplateEditorForm({ ctx, lib, item, initial, draft }: { ctx: Ctx; lib: Lib; item: LibraryItemView | null; initial: TemplateForm; draft: Draft<TemplateDraft | null> }) {
  const [editingLevel, setEditingLevel] = useState<number | null>(null);
  const [editingBook, setEditingBook] = useState<string | null>(null);
  const [addingBook, setAddingBook] = useState(false);
  const [choosingV11n, setChoosingV11n] = useState(false);
  const [editingNode, setEditingNode] = useState<string | null>(null);
  const [bookLimit, setBookLimit] = useState(12);
  // The book being divided (decision 107), and whether it is being divided its own way.
  const [dividing, setDividing] = useState<string | null>(null);
  const [ownWay, setOwnWay] = useState(false);
  const {
    f, set, busy, run, v, v11n, isNew, followed, readOnly, newer, users, bible, v11nName, ready, sub, done, doc, perBook, divide, redone, redoing, cancelRedo
  } = useTemplateEditor(ctx, lib, item, initial, draft);
  const ways = useWays(ctx, ctx.language.languageId, bible ? v11n?.code ?? null : null);
  const shownBooks = f.books.slice(0, bookLimit);
  const bookSheet = editingBook ? f.books.find((b) => b.book === editingBook) : undefined;
  const missing = missingBooks(v11n ? versificationBooks(v11n) : null, f.books);
  const node = editingNode ? findNode(f.outline, editingNode) : undefined;
  const nodeSiblings = editingNode ? siblingsOf(f.outline, editingNode) : [];
  const templateName = f.name.trim() || t('content.editor.untitled');
  const bookSheetView = bookSheet ? (
    <BookSheet book={bookSheet} onClose={() => setEditingBook(null)}
      onSave={(name) => { set({ books: f.books.map((b) => (b.book === bookSheet.book ? { ...b, name } : b)) }); setEditingBook(null); }}
      onRemove={() => { set({ books: f.books.filter((b) => b.book !== bookSheet.book) }); setEditingBook(null); setDividing(null); }} />
  ) : null;

  // A book of the template, divided here as it is from the map: your own way first, then the ready-made ways (decision 107).
  const divided = dividing ? f.books.find((b) => b.book === dividing) : undefined;
  if (bible && divided) {
    const apply = (way: TemplateDoc) => {
      divide(divided.book, way);
      setOwnWay(false);
      setDividing(null);
      ctx.toast(t('content.divide.done', { book: divided.name }));
    };
    if (ownWay) {
      return (
        <DivideOwnWay ctx={ctx} book={divided.book} bookName={divided.name} doc={doc} v11n={v11n} fallbackVerses={v11n?.maxVerses[divided.book] ?? []}
          item={item} redo={false} apply={apply} onClose={() => setOwnWay(false)} onDone={() => { setOwnWay(false); setDividing(null); }} />
      );
    }
    const page: ReactNode = (
      <BreakUpBook ctx={ctx} book={divided.book} bookName={divided.name} language={templateName} doc={doc} item={item}
        redo={!!bookParts(doc, divided.book)} apply={apply} self={item?.itemId ?? null}
        onClose={() => setDividing(null)} onOwn={() => setOwnWay(true)}
        extra={<QuietLinks items={[{ label: t('content.divide.nameOrRemove', { book: divided.name }), icon: 'edit', onPress: () => setEditingBook(divided.book), help: t('content.divide.nameOrRemoveHelp') }]} />} />
    );
    return <>{page}{bookSheetView}</>;
  }

  return (
    <Screen
      header={<Header title={f.name.trim() || t('content.editor.untitled')} sub={sub} onBack={ctx.back}
        action={readOnly ? undefined : <SavedMark status={draft.status} help={t('saved.draftHelp')} />} />}
      footer={readOnly ? undefined : (
        <PrimaryBtn label={isNew ? t('content.editor.create') : t('common.done')} icon="check" busy={busy} disabled={!ready} onPress={done}
          help={isNew ? t('content.editor.createHelp') : t('content.editor.doneHelp')} />
      )}>
      {newer && !readOnly && !busy ? <Banner icon="history" tone="amber" title={t('guides.editor.newer')} body={t('guides.editor.newerBody')} /> : null}
      {followed ? (
        <>
          <Banner icon="lock" title={t('content.editor.follows', { org: item!.subscription!.sourceOrgName })} body={t('content.editor.followsBody')} />
          {lib.canWrite('template') ? (
            <GhostBtn label={t('content.options.copyToChange')} icon="edit" disabled={busy} help={t('content.options.copyToChangeHelp')} onPress={() => void run('copy template', async () => { // i18n-ignore: log label
              await lib.copyFollowed(item!);
              ctx.toast(t('content.editor.copiedFind', { name: item!.name }));
              ctx.back();
            })} />
          ) : null}
        </>
      ) : null}

      {readOnly ? (
        f.description ? <Card><Text style={txt.body}>{f.description}</Text></Card> : null
      ) : (
        <>
          <Field label={t('content.name')} value={f.name} onChangeText={(name) => set({ name })} placeholder={t('content.editor.namePlaceholder')} autoCapitalize="words"
            help={t('content.editor.nameHelp')} />
          <Field help={t('help.stock.contentFor')} label={t('content.editor.whatFor')} value={f.description} onChangeText={(description) => set({ description })} placeholder={t('content.editor.whatForPlaceholder')} multiline />
          {/* What its names are in (decision 84): lists inside a language show it to teams that read it. */}
          <LanguageField label={t('reference.language.writtenIn')} value={f.language ?? null} onChange={(language) => set({ language })} />
        </>
      )}
      {users.length > 0 ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
          {t('content.editor.usedBy', { count: users.length, names: joinNames(users) })}
        </Text>
      ) : null}

      <SectionLabel label={t('content.editor.levels')} />
      <Group>
        {f.levels.map((l, i) => (
          <HelpRow key={`${l.name}-${i}`} of="content.level">
            <Row icon={i === f.levels.length - 1 ? 'media' : 'folder'} label={l.name}
              sub={levelSub(i, f.levels.length, defaultDisplay(l, bible))}
              help={bible && i === f.levels.length - 1 ? t('content.editor.lastLevelHelp') : t('content.editor.levelHelp')}
              onPress={readOnly ? undefined : () => setEditingLevel(i)} right={readOnly ? undefined : <Ico name="edit" size={20} color={C.muted} />}
              last={i === f.levels.length - 1} />
          </HelpRow>
        ))}
      </Group>

      {bible ? (
        <>
          <SectionLabel label={t('content.editor.versification')} />
          <Group>
            <Row icon="book" label={v11nName} sub={t('content.editor.versificationSub')} help={t('content.editor.versificationHelp')} last
              onPress={readOnly || perBook ? undefined : () => setChoosingV11n(true)} right={readOnly || perBook ? undefined : <Ico name="edit" size={20} color={C.muted} />} />
          </Group>

          {perBook ? null : (
            <>
              <SectionLabel label={t('content.editor.divideInto')} />
              <ChipWrap>
                <Chip label={t('content.editor.wholeBooks')} on={f.divide === 'books'} help={t('content.editor.eachBook')} onPress={() => !readOnly && set({ divide: 'books', levels: levelsForDivide(f.levels, 'books') })} />
                <Chip label={t('content.editor.chapters')} on={f.divide === 'chapters'} help={t('content.editor.eachChapter')} onPress={() => !readOnly && set({ divide: 'chapters', levels: levelsForDivide(f.levels, 'chapters') })} />
                {f.passages.length > 0 ? (
                  <Chip label={t('content.editor.passages')} on={f.divide === 'passages'} help={t('content.editor.passagesHelp')} onPress={() => !readOnly && set({ divide: 'passages', levels: levelsForDivide(f.levels, 'passages') })} />
                ) : null}
              </ChipWrap>
              <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
                {f.divide === 'passages'
                  ? t('content.editor.passagesNote', { count: f.passages.length })
                  : f.divide === 'books' ? t('content.editor.eachBook') : t('content.editor.eachChapter')}
              </Text>
            </>
          )}

          <SectionLabel label={t('content.editor.booksCount', { n: f.books.length })} />
          {f.books.length > 0 && !readOnly ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.divide.tapBook')}</Text> : null}
          {f.books.length === 0 ? (
            <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.editor.noBooks')}</Text>
          ) : (
            <Group>
              {shownBooks.map((b, i) => {
                const known = bookNameOf(b.book);
                const chapters = v11n ? chaptersInBook(v11n, b.book) : 0;
                // How it is divided: the ready-made way it matches, its own way, or waiting (decision 107).
                const way = perBook ? wayNow(ways.rows, (r) => ways.docOf(r.choice), doc, b.book, item?.itemId ?? null) : null;
                return (
                  <HelpRow key={b.book} of="content.editorBook">
                    <Row icon="book" label={b.name}
                      sub={perBook ? [...(known !== b.name ? [known] : []), divisionLine(doc, b.book, way?.choice.name ?? null, v11n)].join(' · ') : bookRowSub(b.book, b.name, known, chapters)}
                      help={t('content.editor.bookHelp')}
                      onPress={readOnly ? undefined : () => setDividing(b.book)} right={readOnly ? undefined : <Ico name="right" size={20} color={C.muted} />}
                      last={i === shownBooks.length - 1} />
                  </HelpRow>
                );
              })}
            </Group>
          )}
          <ShowMore remaining={f.books.length - bookLimit} step={12} onMore={() => setBookLimit((l) => l + 12)} />
          {!readOnly ? <GhostBtn label={t('content.editor.addBook')} icon="plus" disabled={!v11n || missing.length === 0} help={t('content.editor.addBookHelp')} onPress={() => setAddingBook(true)} /> : null}
        </>
      ) : (
        <>
          <SectionLabel label={t('content.editor.outline')} />
          <OutlineScroll outline={f.outline} levels={f.levels} readOnly={readOnly}
            onChange={(outline, edit) => { set({ outline, levels: levelsForOutline(outline, f.levels) }); if (edit) setEditingNode(edit); }}
            onEdit={setEditingNode} />
        </>
      )}

      {editingLevel !== null && f.levels[editingLevel] ? (
        <LevelSheet level={f.levels[editingLevel]!} last={editingLevel === f.levels.length - 1} bible={bible} onClose={() => setEditingLevel(null)}
          onSave={(l) => { set({ levels: f.levels.map((x, i) => (i === editingLevel ? l : x)) }); setEditingLevel(null); }} />
      ) : null}
      {bookSheetView}
      {addingBook ? (
        <AddBookSheet books={missing} onClose={() => setAddingBook(false)}
          onAdd={(book) => set({ books: [...f.books, { book, name: bookNameOf(book) }] })} />
      ) : null}
      {choosingV11n ? (
        <Sheet visible title={t('content.editor.versification')} sub={t('content.editor.versificationSheetSub')} onClose={() => setChoosingV11n(false)}>
          <SharedOffline error={v.error} empty={v.choices.length === 0} />
          <Group>
            {v.choices.map((c, i) => (
              <HelpRow key={c.key} of="content.versification">
                <Row label={c.name} sub={choiceLine(c, sourceLine)} role="radio" selected={c.hash === f.versification} help={t('content.editor.versificationChoiceHelp')}
                  onPress={() => { set({ versification: c.hash }); setChoosingV11n(false); }} last={i === v.choices.length - 1}
                  right={c.hash === f.versification ? <Ico name="check" size={22} color={C.primary} /> : <View style={{ width: 22 }} />} />
              </HelpRow>
            ))}
          </Group>
        </Sheet>
      ) : null}
      {node ? (
        <NodeSheet node={node} index={nodeSiblings.findIndex((s) => s.id === node.id)} count={nodeSiblings.length} onClose={() => setEditingNode(null)}
          onRename={(title) => set({ outline: renameNode(f.outline, node.id, title) })}
          onMove={(by) => set({ outline: moveNode(f.outline, node.id, by) })}
          onRemove={() => { const outline = removeNode(f.outline, node.id); set({ outline, levels: levelsForOutline(outline, f.levels) }); setEditingNode(null); }} />
      ) : null}
      <RedoSheet visible={redoing} book={booksLine(redone)} busy={busy} onClose={cancelRedo} onConfirm={done} />
    </Screen>
  );
}

/**
 * A level: what the team calls it, and for a Bible template's last level how
 * each part is shown (the demo's LevelSheet). Closing it keeps what was
 * changed, as Done does; an empty name is not kept.
 */
function LevelSheet(props: { level: TemplateForm['levels'][number]; last: boolean; bible: boolean; onClose: () => void; onSave: (l: TemplateForm['levels'][number]) => void }) {
  const [name, setName] = useState(props.level.name);
  const start = defaultDisplay(props.level, props.bible);
  const [display, setDisplay] = useState(start);
  const example = `${bookName('luk')} 15:11–32`;
  const done = () => {
    if (name.trim() && (name.trim() !== props.level.name || display !== start)) props.onSave({ name: name.trim(), ...(props.last ? { display } : {}) });
    else props.onClose();
  };
  return (
    <Sheet visible title={t('content.levelSheet.title')} sub={t('content.levelSheet.sub')} onClose={done}
      footer={<PrimaryBtn label={t('common.done')} disabled={!name.trim()} help={t('content.levelSheet.doneHelp')} onPress={done} />}>
      <Field label={t('content.name')} value={name} onChangeText={setName} placeholder={t('content.levelSheet.placeholder')} autoCapitalize="words" help={t('content.levelSheet.nameHelp')} />
      {props.last && props.bible ? (
        <>
          <Text style={txt.xsStrong}>{t('content.levelSheet.showBy')}</Text>
          <ChipWrap>
            <Chip label={t('content.levelSheet.reference')} on={display === 'reference'} help={t('content.levelSheet.referenceHelp', { example })} onPress={() => setDisplay('reference')} />
            <Chip label={t('content.name')} on={display === 'name'} help={t('content.levelSheet.byNameHelp')} onPress={() => setDisplay('name')} />
            <Chip label={t('content.levelSheet.both')} on={display === 'both'} help={t('content.levelSheet.bothHelp')} onPress={() => setDisplay('both')} />
          </ChipWrap>
          <Text style={txt.smMuted}>{displayExample(display, example)}</Text>
        </>
      ) : null}
    </Sheet>
  );
}

/** A book: its name in the language, or take it out of the template. Closing it keeps a name changed, as Done does. */
function BookSheet(props: { book: { book: string; name: string }; onClose: () => void; onSave: (name: string) => void; onRemove: () => void }) {
  const [name, setName] = useState(props.book.name);
  const done = () => (name.trim() && name.trim() !== props.book.name ? props.onSave(name.trim()) : props.onClose());
  return (
    <Sheet visible title={bookNameOf(props.book.book)} sub={t('content.bookSheet.sub')} onClose={done}
      footer={<PrimaryBtn label={t('common.done')} disabled={!name.trim()} help={t('content.keepNameHelp')} onPress={done} />}>
      <Field help={t('help.stock.bookName')} label={t('content.bookSheet.nameLabel')} value={name} onChangeText={setName} placeholder={bookNameOf(props.book.book)} autoCapitalize="words" />
      <GhostBtn label={t('content.bookSheet.remove')} icon="trash" tone="red" help={t('content.bookSheet.removeNote')} onPress={props.onRemove} />
      <Text style={txt.smMuted}>{t('content.bookSheet.removeNote')}</Text>
    </Sheet>
  );
}

/** Books the versification has that the template does not, to add. */
function AddBookSheet(props: { books: string[]; onClose: () => void; onAdd: (book: string) => void }) {
  const [limit, setLimit] = useState(20);
  const [added, setAdded] = useState<string[]>([]);
  const left = props.books.filter((b) => !added.includes(b));
  return (
    <Sheet visible title={t('content.editor.addBook')} sub={t('content.addBook.sub')} onClose={props.onClose}
      footer={<PrimaryBtn label={t('common.done')} help={t('content.addBook.doneHelp')} onPress={props.onClose} />}>
      {left.length === 0 ? <Text style={txt.smMuted}>{t('content.addBook.allIn')}</Text> : (
        <Group>
          {left.slice(0, limit).map((b, i, shown) => (
            <HelpRow key={b} of="content.addBook">
              <Row icon="plus" label={bookNameOf(b)} sub={b} help={t('content.addBook.bookHelp')} onPress={() => { props.onAdd(b); setAdded((a) => [...a, b]); }} last={i === shown.length - 1} />
            </HelpRow>
          ))}
        </Group>
      )}
      <ShowMore remaining={left.length - limit} step={20} onMore={() => setLimit((l) => l + 20)} />
    </Sheet>
  );
}

/**
 * The outline in one scroll (the demo's OutlineScroll): folders are headers
 * and what's recorded sits under them. A folder holds folders or items,
 * never both; a folder of items is what a phone downloads for offline use.
 */
function OutlineScroll(props: {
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
function NodeSheet(props: {
  node: TemplateForm['outline'][number]; index: number; count: number;
  onClose: () => void; onRename: (title: string) => void; onMove: (by: number) => void; onRemove: () => void;
}) {
  const [title, setTitle] = useState(props.node.title);
  const folder = !!props.node.children;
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
      <GhostBtn label={folder ? t('content.node.removeFolder') : t('content.node.removeItem')} icon="trash" tone="red" help={t('content.node.removeNote')} onPress={props.onRemove} />
      <Text style={txt.smMuted}>{t('content.node.removeNote')}</Text>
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
