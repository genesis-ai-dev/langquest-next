import { addWords, type UiLanguage } from '../i18n';
import en from './i18n/en.json';

/**
 * The words of Bring in our own content (src/ownContent/i18n), kept out of the app's catalogs: only
 * the web shows the page (OwnContentPage.web.tsx imports this), so a phone carries none of them and
 * a browser gets the English with the page, not on every visit (the web budget, decision 233).
 * Another language's come inside its catalog file, which the export and Metro serve with these
 * merged in (scripts/export-web.mjs, metro.config.js). What a phone shows of it, the row and "Use a
 * computer", is in the app's own catalogs.
 */
addWords((code: UiLanguage) => (code === 'en' ? en : null));
