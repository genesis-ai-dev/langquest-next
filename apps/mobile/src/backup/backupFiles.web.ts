/**
 * The browser's file chooser for Upload a backup (docs/backups.md): every file of a backup at
 * once. It opens in the tap itself, before anything waits, or a browser refuses to open it.
 */
/** The files chosen; empty when the person backed out. */
export function chooseBackupFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.lqb,.bin,application/octet-stream';
    input.addEventListener('change', () => resolve([...(input.files ?? [])]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
