/**
 * Finds out which cloud service keeps a folder in sync, from its path only.
 * Nothing is read from the files and nothing is sent anywhere.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface CloudContext {
  platform: string;
  home: string;
  /** macOS: “Desktop & Documents Folders” is on in the iCloud settings. */
  icloudDesktopDocuments?: boolean;
  /** Folders a service reports itself (environment variables, Dropbox's info.json). */
  roots?: { path: string; service: string }[];
}

/** ~/Library/CloudStorage/<Provider>-<account> (macOS 12.3 and later). */
const MAC_PROVIDERS: Record<string, string> = {
  googledrive: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
  box: 'Box',
  protondrive: 'Proton Drive',
};

/** Usual names of synced folders directly in the home folder or at the top of a drive. */
const FOLDERS: [RegExp, string][] = [
  [/^onedrive( - .+)?$/i, 'OneDrive'],
  [/^dropbox( \(.+\))?$/i, 'Dropbox'],
  [/^(google ?drive|my drive)$/i, 'Google Drive'],
  [/^icloud ?drive$/i, 'iCloud'],
  [/^(box|box sync)$/i, 'Box'],
  [/^proton ?drive$/i, 'Proton Drive'],
  [/^pcloud ?drive$/i, 'pCloud'],
  [/^nextcloud$/i, 'Nextcloud'],
  [/^mega(sync)?$/i, 'MEGA'],
  [/^yandex\.disk$/i, 'Yandex Disk'],
];

/** Name of the service that syncs `target`, or null for a folder only on this computer. */
export function cloudServiceOf(target: string, ctx: CloudContext): string | null {
  const ignoreCase = ctx.platform === 'win32' || ctx.platform === 'darwin';
  const parts = (p: string) => p.normalize('NFC').split(ctx.platform === 'win32' ? /[\\/]+/ : /\/+/).filter(Boolean);
  const same = (a: string, b: string) => (ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b);
  const all = parts(target);
  /** Path segments below `root`, or null when the target is elsewhere. */
  const below = (root: string): string[] | null => {
    const r = parts(root);
    return r.length > 0 && r.length <= all.length && r.every((s, i) => same(s, all[i])) ? all.slice(r.length) : null;
  };

  for (const r of ctx.roots ?? []) if (r.path && below(r.path)) return r.service;

  const inHome = below(ctx.home);
  if (inHome && ctx.platform === 'darwin') {
    const [a, b, c] = inHome;
    if (a === 'Library' && b === 'Mobile Documents') return 'iCloud';
    if (a === 'Library' && b === 'CloudStorage' && c) {
      const provider = c.split('-')[0];
      return MAC_PROVIDERS[provider.toLowerCase()] ?? provider;
    }
    if (ctx.icloudDesktopDocuments && (a === 'Documents' || a === 'Desktop')) return 'iCloud';
  }

  const top = inHome ? inHome[0] : ctx.platform === 'win32' ? all[1] : all[0] === 'Volumes' ? all[1] : undefined;
  if (top) for (const [name, service] of FOLDERS) if (name.test(top)) return service;
  // Google Drive for desktop on Windows keeps a drive letter with “My Drive” and “Shared drives”.
  if (ctx.platform === 'win32' && /^shared drives$/i.test(all[1] ?? '')) return 'Google Drive';
  return null;
}

async function realpath(p: string): Promise<string | null> {
  try {
    return await fs.promises.realpath(p);
  } catch {
    return null;
  }
}

async function dropboxRoots(files: string[]): Promise<{ path: string; service: string }[]> {
  const out: { path: string; service: string }[] = [];
  for (const file of files) {
    try {
      const info = JSON.parse(await fs.promises.readFile(file, 'utf8')) as Record<string, { path?: unknown }>;
      for (const account of Object.values(info)) if (typeof account?.path === 'string') out.push({ path: account.path, service: 'Dropbox' });
    } catch {
      /* Dropbox is not installed */
    }
  }
  return out;
}

/** Looks at this computer's setup, then names the service for `target`. */
export async function detectCloudService(target: string, env: NodeJS.ProcessEnv, home: string, platform: string = process.platform): Promise<string | null> {
  const roots = ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer'].flatMap((k) => (env[k] ? [{ path: env[k], service: 'OneDrive' }] : []));
  const appData = platform === 'win32' ? [env.APPDATA, env.LOCALAPPDATA].filter((p): p is string => !!p).map((p) => path.join(p, 'Dropbox')) : [path.join(home, '.dropbox')];
  roots.push(...(await dropboxRoots(appData.map((d) => path.join(d, 'info.json')))));

  let icloudDesktopDocuments = false;
  if (platform === 'darwin') {
    // With the setting on, iCloud Drive holds links to ~/Documents and ~/Desktop.
    const linked = await realpath(path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'Documents'));
    icloudDesktopDocuments = linked !== null && linked === (await realpath(path.join(home, 'Documents')));
  }
  const ctx: CloudContext = { platform, home, icloudDesktopDocuments, roots };
  const real = await realpath(target);
  return cloudServiceOf(target, ctx) ?? (real ? cloudServiceOf(real, ctx) : null);
}
