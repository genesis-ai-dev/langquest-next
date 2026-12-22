import { addWords, type UiLanguage } from '../i18n';
import en from './i18n/en.json';

/**
 * Backups' words (src/backup/i18n), kept out of the app's catalogs so the web, where only a few
 * people upload a backup, does not carry them on every visit (the web budget, decision 233), as
 * nearby sync's are (src/nearby/nearbyWords.ts). A phone loads them all at start
 * (backupWordsAtStart.ts). The web's are in backupWords.web.ts.
 */
function wordsFor(code: UiLanguage): object | null {
  switch (code) {
    case 'en': return en;
    case 'es': return require('./i18n/es.json');
    case 'pt': return require('./i18n/pt.json');
    case 'fr': return require('./i18n/fr.json');
    case 'ar': return require('./i18n/ar.json');
    case 'sw': return require('./i18n/sw.json');
    case 'ha': return require('./i18n/ha.json');
    case 'am': return require('./i18n/am.json');
    case 'hi': return require('./i18n/hi.json');
    case 'bn': return require('./i18n/bn.json');
    case 'ne': return require('./i18n/ne.json');
    case 'id': return require('./i18n/id.json');
    case 'zh-Hans': return require('./i18n/zh-Hans.json');
    case 'th': return require('./i18n/th.json');
    case 'my': return require('./i18n/my.json');
    case 'tl': return require('./i18n/tl.json');
    default: return null;
  }
}

addWords(wordsFor);
