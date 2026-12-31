// Backups' words, kept apart from the app's catalogs (backupWords.ts), joining them at start on a phone,
// which says on Me when a kept copy could not be written. Imported by App.tsx and not by shell/wiring.ts,
// which would put this folder in the ring of folders that import each other (test/folderCycles.test.ts).
import './backupWords';
