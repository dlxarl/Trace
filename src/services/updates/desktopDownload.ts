/**
 * Download links for the desktop app, taken from the newest published release.
 * GitHub is asked only when the user presses a download button.
 */
import type { ArchName, OsName } from '@/services/device';
import { checkForUpdates, type ReleaseInfo } from './updateChecker';

export const WEBSITE_URL = 'https://www.traceosint.com';
export const DOWNLOAD_PAGE_URL = `${WEBSITE_URL}/download`;

/** End of the file name per system, as electron-builder.json names the files. */
const FILES: { os: OsName; arch: ArchName; suffix: string; label: string }[] = [
  { os: 'mac', arch: 'arm64', suffix: '-mac-arm64.dmg', label: 'macOS, Apple Silicon' },
  { os: 'mac', arch: 'x86_64', suffix: '-mac-x86_64.dmg', label: 'macOS, Intel' },
  { os: 'win', arch: 'x86_64', suffix: '-win-x86_64.exe', label: 'Windows' },
  { os: 'linux', arch: 'x86_64', suffix: '-linux-x86_64.AppImage', label: 'Linux (AppImage)' },
];
export type DesktopFile = (typeof FILES)[number];

/** Files for a system, the likeliest one first. Both Macs are offered unless the browser knows. */
export function filesFor(system: { os: OsName; arch: ArchName; archKnown: boolean }): DesktopFile[] {
  const files = FILES.filter((f) => f.os === system.os);
  const exact = files.filter((f) => f.arch === system.arch);
  if (system.os === 'mac' && !system.archKnown) return [...exact, ...files.filter((f) => !exact.includes(f))];
  // There is one Windows and one Linux build; an ARM PC should see the full list instead.
  return exact;
}

/** Address of the file in the newest release, or null when it is not there (yet). */
export const findDownload = (release: ReleaseInfo | null, file: DesktopFile): string | null =>
  release?.assets?.find((a) => a.name.endsWith(file.suffix))?.url ?? null;

export async function resolveDownload(file: DesktopFile, opts?: Parameters<typeof checkForUpdates>[1]): Promise<string | null> {
  // Any installed version will do: what matters is the newest release.
  const result = await checkForUpdates(__APP_VERSION__, opts);
  return result.status === 'error' ? null : findDownload(result.latest, file);
}
