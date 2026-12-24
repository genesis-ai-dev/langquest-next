// Each stand-in offers what the module it stands in for does, by type: a change to the app's module that a film's lacks
// fails the typecheck here, not a film at night (film/README.md). test/filmSwaps.test.ts holds the names.
type Fits<App, Film extends App> = Film;

export type Checked = [
  // The app's web copy says `false` here, and the film's says `true`: that is what it is for.
  Fits<Omit<typeof import('../src/backup/backupPhone'), 'BACKUPS_BUILT'>, typeof import('./backupPhone')>,
  Fits<typeof import('../src/backup/backupPassword'), typeof import('./backupPassword')>,
  Fits<Pick<typeof import('../src/backup/backupRestorePhone.native'), 'lookAtPicked' | 'openPicked' | 'restoreBackups' | 'filesToSend'>, typeof import('./backupRestorePhone')>,
  Fits<typeof import('../src/backup/BackupFold'), typeof import('./BackupFold')>,
  Fits<typeof import('../src/nearby/useNearby'), typeof import('./useNearby')>,
  Fits<typeof import('../src/nearby/useNearbySwitch'), typeof import('./useNearbySwitch')>,
  Fits<typeof import('../src/nearby/useLetIn'), typeof import('./useLetIn')>,
  Fits<typeof import('../src/nearby/useCarriedApk'), typeof import('./useCarriedApk')>,
  Fits<typeof import('../src/nearby/useGiveApp'), typeof import('./useGiveApp')>,
  Fits<typeof import('../src/nearby/useJoinOffline'), typeof import('./useJoinOffline')>
];
