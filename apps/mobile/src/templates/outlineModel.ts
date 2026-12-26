// What an outline's scroll and sheets decide (OutlineScroll.tsx), apart from
// the rest of the template screens (model.ts): a language's map reads it too
// (map/OutlineEdit.tsx). Pure: no React, no I/O.
import { t } from '../i18n';
import { countOutline, type TemplateForm } from './contentTemplatesModel';

export const lower = (s: string) => s.toLowerCase();

/** What an outline level holds, so only the matching add buttons show: folders, items, or either while it is empty. */
export function outlineHolds(list: TemplateForm['outline']): 'either' | 'folders' | 'items' {
  return list.length === 0 ? 'either' : list[0]!.children ? 'folders' : 'items';
}

/** "3 folders" or "5 items": what a folder in the outline holds. */
export function outlineSummary(children: NonNullable<TemplateForm['outline'][number]['children']>): string {
  const c = countOutline(children);
  return c.folders ? t('content.outline.folders', { count: c.folders }) : t('content.outline.items', { count: c.items });
}

/** The name for a level at a depth: the level's own, the last for anything deeper, else "part". */
export function levelNameAt(levels: TemplateForm['levels'], depth: number): string {
  return levels[Math.min(depth, levels.length - 1)]?.name ?? t('content.levels.part');
}

/** What a part sheet renames to: the trimmed title when it is filled in and different, else nothing. */
export function renamedTitle(title: string, current: string): string | null {
  const next = title.trim();
  return next && next !== current ? next : null;
}
