// `t('area.key')` only accepts keys that exist in the English catalog, so a
// typo or a removed key fails `npm run typecheck`. The disguise's words are
// kept beside it (src/disguise/i18n, added by addWords on Android), and so are
// nearby sync's (src/nearby/i18n, nearbyWords.ts), which the web loads only with its screens,
// backups' (src/backup/i18n, backupWords.ts), which it loads only with their fold, and those of an
// organization's own content (src/ownContent/i18n), which only the web has.
import 'i18next';
import type backup from '../backup/i18n/en.json';
import type disguise from '../disguise/i18n/en.json';
import type nearby from '../nearby/i18n/en.json';
import type en from './en.json';
import type ownContent from '../ownContent/i18n/en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en & typeof disguise & typeof nearby & typeof backup & typeof ownContent };
    returnNull: false;
  }
}
