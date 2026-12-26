// Adding, renaming, moving and removing the folders and lessons of an outline
// language's map, and adding a Bible book to a Bible language's map (LAN-239,
// docs/decisions/2026-11-20-add-folders-and-stories-on-the-map.md). Pure:
// the template each change makes. Publishing it for this language only is
// breakup/breakupActions.ts `publishChange`; the folders the map lists are
// outlineFolders.ts.
import { templateBooks, type LanguageState, type LibraryItemView, type OutlineNode, type TemplateDoc } from '@langquest-next/core';
import { copyName } from '../breakup/model';
import { addNode, findNode, removeNode, siblingsOf } from '../templates/contentTemplatesModel';
import { outlineHolds } from '../templates/outlineModel';

/** What the map may add to an outline template: lessons into a folder of lessons, folders at the top when the top holds folders. */
export function outlineAdds(doc: TemplateDoc | null): { newFolder: boolean; itemIn: (nodeId: string | null) => boolean } {
  const outline = doc?.structure === 'outline' ? doc.outline ?? [] : null;
  if (!outline) return { newFolder: false, itemIn: () => false };
  return {
    newFolder: outlineHolds(outline) !== 'items',
    itemIn: (nodeId) => {
      // A folder holds folders or lessons, never both (the template editor's rule).
      const list = nodeId === null ? outline : findNode(outline, nodeId)?.children;
      return !!list && outlineHolds(list) !== 'folders';
    }
  };
}

/** An id for a new folder or lesson, as the template editor makes them: stable, no '/' or '@'. */
export function newNodeId(random: string): string {
  return `n${random.replace(/-/g, '').slice(0, 10)}`;
}

/** The template with a new lesson at the end of a folder (or at the top), or a new empty folder at the top. */
export function withOutlineAdded(doc: TemplateDoc, c: { parentId: string | null; id: string; name: string; folder: boolean }): TemplateDoc {
  if (doc.structure !== 'outline') throw new Error(`${doc.name} is not an outline template`);
  return { ...doc, outline: addNode(doc.outline ?? [], c.folder ? null : c.parentId, { id: c.id, title: c.name.trim(), folder: c.folder }) };
}

/**
 * The template's outline as the map reads it: each folder and lesson by the
 * team's own title where it has one (`v1.UnitTitleSet`), so what is renamed
 * or moved is named as people see it.
 */
export function shownOutline(state: LanguageState, doc: TemplateDoc): OutlineNode[] {
  const prefix = state.template?.value.unitPrefix ?? '';
  const named = (list: readonly OutlineNode[]): OutlineNode[] => list.map((n) => ({
    ...n, title: state.unitTitles?.[`${prefix}/${n.id}`]?.value || n.title, ...(n.children ? { children: named(n.children) } : {})
  }));
  return named(doc.outline ?? []);
}

/**
 * What saving an outline changed on the map writes: the template's next
 * outline, and the team's own titles that were changed. A new name goes where
 * the name people see comes from, so a team title is changed as a team title
 * and never becomes the template's.
 */
export function outlineChange(state: LanguageState, doc: TemplateDoc, shown: readonly OutlineNode[]): { outline: OutlineNode[]; titles: { unitId: string; title: string }[] } {
  const prefix = state.template?.value.unitPrefix ?? '';
  const titles: { unitId: string; title: string }[] = [];
  const back = (list: readonly OutlineNode[]): OutlineNode[] => list.map((n) => {
    const unitId = `${prefix}/${n.id}`;
    const own = state.unitTitles?.[unitId]?.value;
    const was = own ? findNode(doc.outline ?? [], n.id) : undefined;
    if (was && n.title !== own) titles.push({ unitId, title: n.title });
    return { ...n, title: was ? was.title : n.title, ...(n.children ? { children: back(n.children) } : {}) };
  });
  return { outline: back(shown), titles };
}

/** Every folder and lesson of an outline, each after the folder it is in. */
export function flatOutline(list: readonly OutlineNode[]): OutlineNode[] {
  return list.flatMap((n) => [n, ...(n.children ? flatOutline(n.children) : [])]);
}

/** What was taken out of an outline, a folder standing for what went with it. */
export function removedNodes(was: readonly OutlineNode[], now: readonly OutlineNode[]): OutlineNode[] {
  const left = new Set(flatOutline(now).map((n) => n.id));
  return was.flatMap((n) => (left.has(n.id) ? removedNodes(n.children ?? [], now) : [n]));
}

/**
 * Where a folder or lesson can be moved: into another folder, or to the top
 * (null). A folder holds folders or lessons, never both (the template
 * editor's rule), and a folder never goes inside itself.
 */
export function moveTargets(outline: OutlineNode[], nodeId: string): { id: string | null; title: string }[] {
  const node = findNode(outline, nodeId);
  if (!node) return [];
  const mixed = node.children ? 'items' : 'folders';
  const siblings = siblingsOf(outline, nodeId);
  const inside = new Set(flatOutline([node]).map((n) => n.id));
  const fits = (list: readonly OutlineNode[]) => list !== siblings && outlineHolds([...list]) !== mixed;
  return [
    ...(fits(outline) ? [{ id: null, title: '' }] : []),
    ...flatOutline(outline).filter((n) => n.children && !inside.has(n.id) && fits(n.children)).map((n) => ({ id: n.id, title: n.title }))
  ];
}

/** The outline with a folder or lesson at the end of another folder, or at the end of the top. */
export function movedInto(outline: OutlineNode[], nodeId: string, parentId: string | null): OutlineNode[] {
  const node = findNode(outline, nodeId);
  if (!node || !moveTargets(outline, nodeId).some((m) => m.id === parentId)) return outline;
  const rest = removeNode(outline, nodeId);
  const put = (list: OutlineNode[]): OutlineNode[] => list.map((n) => (!n.children ? n
    : n.id === parentId ? { ...n, children: [...n.children, node] } : { ...n, children: put(n.children) }));
  return parentId === null ? [...rest, node] : put(rest);
}

/** Whether a typed name may be saved: something to say, and not the name it has. */
export function nameReady(typed: string, was = ''): boolean {
  const name = typed.trim();
  return name.length > 0 && name !== was.trim();
}

/**
 * Books the team's Bible numbering has that the language does not, in canon
 * order, for "Add a book": those its template leaves out, and those the
 * template has but the language does not cover (`covered`, a New Testament
 * team on a whole-Bible template).
 */
export function booksToAdd(doc: TemplateDoc | null, numberingBooks: readonly string[], covered?: readonly string[]): string[] {
  if (!doc?.bible) return [];
  const have = new Set(covered ?? templateBooks(doc).map((b) => b.book));
  return numberingBooks.filter((b) => !have.has(b));
}

/** Whether the template already has a book, so adding it only widens the books the language covers. */
export function templateHasBook(doc: TemplateDoc, book: string): boolean {
  return templateBooks(doc).some((b) => b.book === book);
}

/**
 * Whether a template is the language's own copy, made by its first change on
 * the map ("Village stories (Tessa)"): this organization's, named for the
 * language alone. Any other template is copied for the language first.
 */
export function ownCopy(item: Pick<LibraryItemView, 'name' | 'source'>, language: string): boolean {
  return item.source !== 'subscription' && !!language && item.name === copyName(item.name, [language]);
}
