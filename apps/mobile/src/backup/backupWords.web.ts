import { addWords, type UiLanguage } from '../i18n';
import en from './webWords.json';

/**
 * Backups' words on the web (backupWords.ts): English comes with the fold that shows them
 * (BackupFold.web.tsx imports this), not on every visit, and another language's come inside its
 * catalog file, which the export and Metro serve with these merged in (scripts/export-web.mjs,
 * metro.config.js). A browser only uploads a backup, so `webWords.json` is the `outcome` and
 * `upload` sections of i18n/en.json and not the phone's screens, three quarters of it (the web
 * budget, decision 233). test/i18n.test.ts holds the two alike.
 */
addWords((code: UiLanguage) => (code === 'en' ? en : null));
