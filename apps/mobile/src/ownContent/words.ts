// What the pages of Bring in our own content call things (docs/own-content.md):
// what a paragraph shows as, what a table's row makes, what an item holds,
// and why a part is not in the app or how it was changed to fit.
import type { CountGroup, FileKind, Shown, TableField, TableRule } from '@langquest-next/own-content';
import { t } from '../i18n';
import { calloutLabel } from '../study/studyText';
import type { IconName } from '../ui/kit';
import type { Holds } from './publishContent';

export function reasonText(reason: CountGroup['reason'], detail?: string): string {
  switch (reason) {
    case 'left_out': return t('ownContent.why.left_out');
    case 'no_rule': return t('ownContent.why.no_rule');
    case 'page_edge': return t('ownContent.why.page_edge');
    case 'no_passage': return t('ownContent.why.no_passage');
    case 'same_passage': return t('ownContent.why.same_passage');
    case 'no_place': return t('ownContent.why.no_place');
    case 'missing_file': return t('ownContent.why.missing_file');
    case 'missing_words': return t('ownContent.why.missing_words');
    case 'copy': return t('ownContent.why.copy');
    case 'not_shown': return t('ownContent.why.not_shown');
    case 'pdf': return t('ownContent.why.pdf');
    case 'old_office': return t('ownContent.why.old_office');
    case 'unknown_type': return t('ownContent.why.unknown_type');
    case 'broken': return t('ownContent.why.broken');
    case 'too_big': return t('ownContent.why.too_big');
    case 'empty': return t('ownContent.why.empty');
    case 'table_to_list': return t('ownContent.why.table_to_list');
    case 'drawing_text': return t('ownContent.why.drawing_text');
    case 'footnote': return t('ownContent.why.footnote');
    case 'link_address': return t('ownContent.why.link_address');
    case 'columns': return t('ownContent.why.columns', { columns: detail ?? '' });
    case 'first_step': return t('ownContent.why.first_step');
    case 'picture_in_text': return t('ownContent.why.picture_in_text');
  }
}

export function shownName(as: Shown | null): string {
  switch (as) {
    case null: return t('ownContent.looks.same');
    case 'text': return t('ownContent.looks.text');
    case 'heading': return t('ownContent.looks.heading');
    case 'item': return t('ownContent.looks.item');
    case 'leave_out': return t('ownContent.leaveOut');
    default: return calloutLabel(as);
  }
}

export function makesName(m: TableRule['makes']): string {
  switch (m) {
    case 'guides': return t('ownContent.makes.guide');
    case 'notes': return t('ownContent.makes.note');
    case 'questions': return t('ownContent.makes.question');
    case 'key_words': return t('ownContent.makes.word');
    case 'none': return t('ownContent.leaveOut');
  }
}

export function fieldName(f: TableField): string {
  switch (f) {
    case 'ref': return t('ownContent.fields.ref');
    case 'id': return t('ownContent.fields.id');
    case 'title': return t('ownContent.fields.title');
    case 'text': return t('ownContent.fields.text');
    case 'quote': return t('ownContent.fields.quote');
    case 'answer': return t('ownContent.fields.answer');
    case 'term': return t('ownContent.fields.term');
    case 'gloss': return t('ownContent.fields.gloss');
    case 'body': return t('ownContent.fields.body');
    case 'match': return t('ownContent.fields.match');
    case 'picture': return t('ownContent.fields.picture');
    case 'video': return t('ownContent.fields.video');
    case 'recording': return t('ownContent.fields.recording');
  }
}

export const FILE_ICON: Record<FileKind, IconName> = { document: 'file', table: 'list', picture: 'media', recording: 'listen', video: 'video', other: 'warning' };

export const HOLDS_ICON: Record<Holds, IconName> = { guides: 'sparkle', notes: 'note', questions: 'chat', words: 'key' };
export function holdsName(h: Holds): string {
  switch (h) {
    case 'guides': return t('ownContent.tabs.guides');
    case 'notes': return t('ownContent.tabs.notes');
    case 'questions': return t('ownContent.tabs.questions');
    case 'words': return t('ownContent.tabs.words');
  }
}
