/**
 * The browser's file and folder choosers for Upload a backup (docs/backups.md): every file of a
 * backup at once, or a folder a phone kept one in. It opens in the tap itself, before anything waits, or a browser refuses to open it.
 */
function choose(what: { multiple?: true; accept?: string; webkitdirectory?: true }): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', ...what });
    input.addEventListener('change', () => resolve([...(input.files ?? [])]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

/** The files chosen; empty when the person backed out. */
export const chooseBackupFiles = () => choose({ multiple: true, accept: '.lqb,.bin,application/octet-stream' });

/** Whether this browser can choose a folder: a phone's browser mostly cannot. */
export function canChooseFolder(): boolean {
  return typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input');
}

/** Every file in the folder the person chooses, and in the folders below it; empty when they backed out. */
export const chooseBackupFolder = () => choose({ webkitdirectory: true });
