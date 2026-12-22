// `t('area.key')` only accepts keys that exist in the English catalog, so a
// typo or a removed key fails `npm run typecheck`. The disguise's words are
// kept beside it (src/disguise/i18n, added by addWords on Android), and so are
// nearby sync's (src/nearby/i18n, nearbyWords.ts), which the web loads only with its screens,
// and backups' (src/backup/i18n, backupWords.ts), which it loads only with their fold.
import 'i18next';
import type backup from '../backup/i18n/en.json';
import type disguise from '../disguise/i18n/en.json';
import type nearby from '../nearby/i18n/en.json';
import type en from './en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en & typeof disguise & typeof nearby & typeof backup };
    returnNull: false;
  }
}
