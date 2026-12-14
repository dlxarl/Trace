/**
 * Finds out which cloud service keeps a folder in sync, from its path only.
 * Nothing is read from the files and nothing is sent anywhere.
 *
 * Conservative by design: if the provider cannot be determined unambiguously,
 * returns `null` rather than guessing the wrong service.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface CloudContext {
  platform: string;
  home: string;
  /** macOS: “Desktop & Documents Folders” is on in iCloud settings (sets both Documents & Desktop). */
  icloudDesktopDocuments?: boolean;
  /** macOS: ~/Documents is synced by iCloud Drive. */
  icloudDocuments?: boolean;
  /** macOS: ~/Desktop is synced by iCloud Drive. */
  icloudDesktop?: boolean;
  /** Folders a service reports itself (verified environment variables, Dropbox's info.json). */
  roots?: { path: string; service: string }[];
  /** Windows: allow matching a bare `OneDrive` folder name when OneDrive is actually configured. */
  allowOneDriveFolderGuess?: boolean;
}

/** ~/Library/CloudStorage/<Provider>-<account> (macOS 12.3 and later). */
const MAC_PROVIDERS: Record<string, string> = {
  googledrive: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
  box: 'Box',
  protondrive: 'Proton Drive',
};

/** Well-known synced folder names on Windows / Linux (macOS uses CloudStorage / Mobile Documents instead). */
const NON_MAC_FOLDERS: [RegExp, string][] = [
  [/^onedrive( - .+)?$/i, 'OneDrive'],
  [/^dropbox( \(.+\))?$/i, 'Dropbox'],
  [/^(google ?drive|my drive)$/i, 'Google Drive'],
  [/^icloud ?drive$/i, 'iCloud'],
  [/^(box|box sync)$/i, 'Box'],
  [/^proton ?drive$/i, 'Proton Drive'],
  [/^pcloud ?drive$/i, 'pCloud'],
  [/^nextcloud$/i, 'Nextcloud'],
  [/^mega(sync)?$/i, 'MEGA'],
];

/**
 * Name of the service that syncs `target`, or `null` when local or ambiguous.
 */
export function cloudServiceOf(target: string, ctx: CloudContext): string | null {
  const ignoreCase = ctx.platform === 'win32' || ctx.platform === 'darwin';
  const parts = (p: string) => p.normalize('NFC').split(ctx.platform === 'win32' ? /[\\/]+/ : /\/+/).filter(Boolean);
  const same = (a: string, b: string) => (ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b);
  const all = parts(target);
  const homeParts = parts(ctx.home);

  /** Path segments below `root`, or null when the target is elsewhere. */
  const below = (root: string): string[] | null => {
    const r = parts(root);
    return r.length > 0 && r.length <= all.length && r.every((s, i) => same(s, all[i])) ? all.slice(r.length) : null;
  };

  /** Rejects broad roots such as `/` or `$HOME` itself that would falsely claim every folder. */
  const isBroadRoot = (root: string): boolean => {
    const r = parts(root);
    if (r.length <= 1) return true;
    if (homeParts.length > 0 && r.length <= homeParts.length && r.every((s, i) => same(s, homeParts[i]))) {
      return true;
    }
    return false;
  };

  const matches = new Set<string>();

  for (const r of ctx.roots ?? []) {
    if (r.path && !isBroadRoot(r.path) && below(r.path)) {
      matches.add(r.service);
    }
  }

  const inHome = below(ctx.home);
  if (ctx.platform === 'darwin') {
    if (inHome) {
      const [a, b, c] = inHome;
      if (same(a, 'Library') && same(b ?? '', 'Mobile Documents')) {
        matches.add('iCloud');
      } else if (same(a, 'Library') && same(b ?? '', 'CloudStorage') && c) {
        const provider = c.split('-')[0].toLowerCase();
        const known = MAC_PROVIDERS[provider];
        if (known) matches.add(known);
      } else {
        const docsSynced = ctx.icloudDocuments ?? ctx.icloudDesktopDocuments ?? false;
        const desktopSynced = ctx.icloudDesktop ?? ctx.icloudDesktopDocuments ?? false;
        if (docsSynced && same(a, 'Documents')) matches.add('iCloud');
        if (desktopSynced && same(a, 'Desktop')) matches.add('iCloud');
      }
    }
    return matches.size === 1 ? [...matches][0] : null;
  }

  // Windows & Linux
  const allowOneDrive = ctx.allowOneDriveFolderGuess !== false;
  const top = inHome ? inHome[0] : ctx.platform === 'win32' ? all[1] : undefined;
  if (top) {
    for (const [name, service] of NON_MAC_FOLDERS) {
      if (service === 'OneDrive' && !allowOneDrive) continue;
      if (name.test(top)) matches.add(service);
    }
  }
  // Google Drive for desktop on Windows keeps a drive letter with “My Drive” and “Shared drives”.
  if (ctx.platform === 'win32' && /^shared drives$/i.test(all[1] ?? '')) {
    matches.add('Google Drive');
  }

  return matches.size === 1 ? [...matches][0] : null;
}

async function realpath(p: string): Promise<string | null> {
  try {
    return await fs.promises.realpath(p);
  } catch {
    return null;
  }
}

async function isExistingDir(p: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function isMacIcloudFolderLinked(cloudLinkPath: string, localFolderPath: string): Promise<boolean> {
  const [linkedReal, localReal] = await Promise.all([realpath(cloudLinkPath), realpath(localFolderPath)]);
  if (linkedReal !== null && localReal !== null && linkedReal === localReal) return true;
  try {
    const rawTarget = await fs.promises.readlink(cloudLinkPath);
    const resolved = path.resolve(path.dirname(cloudLinkPath), rawTarget);
    if (resolved === path.resolve(localFolderPath) || (localReal !== null && resolved === localReal)) {
      return true;
    }
  } catch {
    /* not a readable symlink */
  }
  return false;
}

async function dropboxRoots(files: string[]): Promise<{ path: string; service: string }[]> {
  const out: { path: string; service: string }[] = [];
  for (const file of files) {
    try {
      const info = JSON.parse(await fs.promises.readFile(file, 'utf8')) as Record<string, { path?: unknown }>;
      for (const account of Object.values(info)) {
        if (typeof account?.path === 'string' && (await isExistingDir(account.path))) {
          out.push({ path: account.path, service: 'Dropbox' });
        }
      }
    } catch {
      /* Dropbox is not installed */
    }
  }
  return out;
}

async function hasActiveWindowsOneDriveAccount(localAppData: string | undefined): Promise<boolean> {
  if (!localAppData) return false;
  const settingsRoot = path.join(localAppData, 'Microsoft', 'OneDrive', 'settings');
  for (const sub of ['Personal', 'Business1', 'Business2']) {
    try {
      const files = await fs.promises.readdir(path.join(settingsRoot, sub));
      // OneDrive writes `<cid>.ini` (not just `global.ini`) only while an account is signed in and linked.
      if (files.some((f) => /\.ini$/i.test(f) && f.toLowerCase() !== 'global.ini')) {
        return true;
      }
    } catch {
      /* folder missing */
    }
  }
  return false;
}

/** Looks at this computer's setup, then names the service for `target` (or `null` if local or uncertain). */
export async function detectCloudService(
  target: string,
  env: NodeJS.ProcessEnv,
  home: string,
  platform: string = process.platform,
): Promise<string | null> {
  const roots: { path: string; service: string }[] = [];

  // OneDrive environment variables are Windows-only, and Windows leaves both the
  // env vars and `C:\Users\<user>\OneDrive\Documents` behind even when OneDrive
  // is unlinked. Only trust OneDrive on Windows when an active account .ini exists.
  const winOneDriveActive =
    platform === 'win32' &&
    (env.LOCALAPPDATA ? await hasActiveWindowsOneDriveAccount(env.LOCALAPPDATA) : false);

  const oneDriveEnvPaths =
    platform === 'win32' && winOneDriveActive
      ? ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer']
          .map((k) => env[k])
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [];

  for (const p of oneDriveEnvPaths) {
    if (await isExistingDir(p)) {
      roots.push({ path: p, service: 'OneDrive' });
    }
  }

  const appData =
    platform === 'win32'
      ? [env.APPDATA, env.LOCALAPPDATA].filter((p): p is string => !!p).map((p) => path.join(p, 'Dropbox'))
      : [path.join(home, '.dropbox')];
  roots.push(...(await dropboxRoots(appData.map((d) => path.join(d, 'info.json')))));

  let icloudDocuments = false;
  let icloudDesktop = false;
  if (platform === 'darwin') {
    const cloudDocs = path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
    [icloudDocuments, icloudDesktop] = await Promise.all([
      isMacIcloudFolderLinked(path.join(cloudDocs, 'Documents'), path.join(home, 'Documents')),
      isMacIcloudFolderLinked(path.join(cloudDocs, 'Desktop'), path.join(home, 'Desktop')),
    ]);
  }

  const allowOneDriveFolderGuess = platform === 'win32' ? winOneDriveActive : false;

  const ctx: CloudContext = {
    platform,
    home,
    icloudDocuments,
    icloudDesktop,
    roots,
    allowOneDriveFolderGuess,
  };

  const real = await realpath(target);
  const byTarget = cloudServiceOf(target, ctx);
  const byReal = real && real !== target ? cloudServiceOf(real, ctx) : byTarget;

  if (byTarget && byReal && byTarget !== byReal) {
    return null; // Conflicting signals: better to report none than the wrong provider.
  }
  return byReal ?? byTarget ?? null;
}
