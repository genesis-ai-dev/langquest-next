// The names of the types of reference material, as people read them
// (docs/offline-content-plan.md section 3). Core's table says which types
// there are (`CONTENT_TYPES`); a type added there needs its words here.
import type { ContentTypeId } from '@langquest-next/core';
import { t } from '../i18n';

const NAME: Record<ContentTypeId, () => string> = {
  'bible-text': () => t('contentTypes.name.bibleText'),
  'bible-audio': () => t('contentTypes.name.bibleAudio'),
  guides: () => t('contentTypes.name.guides'),
  helps: () => t('contentTypes.name.helps'),
  videos: () => t('contentTypes.name.videos')
};

const HOLDS: Record<ContentTypeId, () => string> = {
  'bible-text': () => t('contentTypes.holds.bibleText'),
  'bible-audio': () => t('contentTypes.holds.bibleAudio'),
  guides: () => t('contentTypes.holds.guides'),
  helps: () => t('contentTypes.holds.helps'),
  videos: () => t('contentTypes.holds.videos')
};

/** "Bible audio". */
export const contentTypeName = (id: ContentTypeId): string => NAME[id]();
/** What the type holds, in a line: "Bibles to listen to". */
export const contentTypeHolds = (id: ContentTypeId): string => HOLDS[id]();
