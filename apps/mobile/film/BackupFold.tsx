// The filming build's Backup on Sync and offline (film/README.md): a phone's own, with the folder picker drawn over it,
// when the film runs as a phone; the web app's Upload a backup, as it is, when it runs on a computer.
import type { ComponentProps } from 'react';
import { BackupFold as WebFold } from '../src/backup/BackupFold.web';
import { AS_PHONE } from './asPhone';
import { FolderPicker } from './FolderPicker';
import './stage';

type Phone = typeof import('../src/backup/BackupFold');
// By its whole name: a web build would take BackupFold.web.tsx for it.
const { BackupFold: PhoneFold } = require('../src/backup/BackupFold.tsx') as Phone;

export function BackupFold(props: ComponentProps<Phone['BackupFold']>) {
  if (!AS_PHONE) return <WebFold {...props} />;
  return (
    <>
      <PhoneFold {...props} />
      <FolderPicker />
    </>
  );
}
