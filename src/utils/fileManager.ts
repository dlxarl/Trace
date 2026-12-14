/** What the operating system calls its file manager. */

export function fileManagerName(platform: string): string {
  if (platform === 'darwin') return 'Finder';
  if (platform === 'win32') return 'Explorer';
  return 'file manager';
}

/** Operating system the app runs on (Node's names: darwin, win32, linux…). */
export function currentPlatform(): string {
  const desktop = typeof window !== 'undefined' ? window.electronAPI?.platform : undefined;
  if (desktop) return desktop;
  const agent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Mac/i.test(agent)) return 'darwin';
  if (/Win/i.test(agent)) return 'win32';
  return 'linux';
}

/** Label of every button that shows files in the file manager. */
export const showInFileManager = (platform = currentPlatform()): string => `Show in ${fileManagerName(platform)}`;
