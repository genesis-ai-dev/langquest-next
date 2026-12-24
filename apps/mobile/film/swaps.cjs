// What the filming build swaps (film/README.md): a module of the app, by its path from apps/mobile, and the one the web
// export takes instead when FILM_PHONE=1 (metro.config.js). Either a phone's own module, drawn as it is on a phone, or a
// stand-in from film/ for what a browser has none of: a memory card, a file picker, radios, a teammate's phone.
// test/filmSwaps.test.ts holds that both exist and offer the same names.
module.exports = {
  // Backup, as an Android phone has it.
  'src/backup/BackupFold.web.tsx': 'film/BackupFold.tsx',
  'src/backup/backupWords.web.ts': 'src/backup/backupWords.ts',
  'src/backup/backupWordsAtStart.web.ts': 'src/backup/backupWordsAtStart.ts',
  'src/backup/backupPhone.ts': 'film/backupPhone.ts',
  'src/backup/backupRestorePhone.native.ts': 'film/backupRestorePhone.ts',
  'src/backup/backupPassword.ts': 'film/backupPassword.ts',
  'src/backup/phoneCard.ts': 'film/phoneCard.ts',
  // Share nearby and joining without internet: the screens are a phone's, and the radios and the other phone are acted.
  'src/nearby/nearbyWords.web.ts': 'src/nearby/nearbyWords.ts',
  'src/nearby/nearbyWordsAtStart.web.ts': 'src/nearby/nearbyWordsAtStart.ts',
  'src/nearby/HeaderNearby.tsx': 'src/nearby/HeaderNearby.native.tsx',
  'src/nearby/NearbyRow.tsx': 'src/nearby/NearbyRow.native.tsx',
  'src/nearby/LetInCode.tsx': 'src/nearby/LetInCode.android.tsx',
  'src/nearby/GiveAppScreen.tsx': 'src/nearby/GiveAppScreen.android.tsx',
  'src/nearby/useNearby.ts': 'film/useNearby.ts',
  'src/nearby/useNearbySwitch.ts': 'film/useNearbySwitch.ts',
  'src/nearby/useLetIn.ts': 'film/useLetIn.ts',
  'src/nearby/useCarriedApk.ts': 'film/useCarriedApk.ts',
  'src/nearby/useGiveApp.ts': 'film/useGiveApp.ts',
  'src/nearby/useJoinOffline.ts': 'film/useJoinOffline.ts'
};
