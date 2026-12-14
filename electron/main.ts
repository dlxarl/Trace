import './threadPool';
import { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, nativeTheme, safeStorage, session } from 'electron';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { ToolManager } from './tools';
import { deleteToolRun, listToolRuns, markToolRunAdded, saveToolRun } from './toolRuns';
import { readImportSelection } from './caseFiles';
import { CloudFilesError, createCaseQueue, ensureLocal, exists, listCases, readCase, readText, waitingReads } from './caseReader';
import { detectCloudService } from './cloudStorage';
import { capturePage } from './capturePage';
import { createCloseGuard, SAVE_TIMEOUT_MS } from './closeGuard';
import { ocrEvidenceCapture, readProjectCaptureTexts, runOfflineOcr, saveOcrText } from './captureText';
import { appendEvidenceLog, checkCustody, logCapture, logImport } from './evidenceLog';
import { evidencePath, importEvidenceFiles, listEvidenceFiles, verifyCapture, writeCapture } from './evidenceStore';
import { collectUsage, removeProjectDir, type RemoveMode } from './diskUsage';
import { createCaseSafety, normaliseBackupSettings, rewriteProjectIdentity, type CaseSafety } from './caseSafety';
import { KeyStore } from './keystore';
import { listVaults, lockCase, unlockCase, vaultPath, WrongPassphraseError } from './vault';
import { chromiumProxyRules, effectiveProxy, fillKeys, logTarget, maskProxy, NetLog, normaliseNetwork, parseProxyUrl, redactSecrets, type NetworkSettings } from '../src/services/tools/proxy';
import * as hist from './history';
import * as bk from './backups';
import { WorkspaceProposalStore } from '../src/mcp/proposalStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let configPath = '';
let currentWorkspacePath = '';
let toolManager: ToolManager | null = null;
let safety: CaseSafety | null = null;
let keystore: KeyStore | null = null;
/** Reads and writes of one case happen in order, also while its files are being downloaded. */
const caseQueue = createCaseQueue();
/** Cases being read for the screen; each can be cancelled. */
const openReads = new Set<AbortController>();
const netLog = new NetLog();
const networkSettings = (): NetworkSettings => normaliseNetwork(loadConfig().network);
const viaLabel = () => {
  const p = effectiveProxy(networkSettings());
  return p ? maskProxy(p) : 'direct';
};

interface AppConfig {
  workspacePath?: string;
  /** MCP server read access, toggled in Tools. Off by default. */
  mcpEnabled?: boolean;
  /** Separate MCP write-proposal access ("Allow write"), toggled in Tools. Off by default. */
  mcpWriteEnabled?: boolean;
  /** Appearance: follows the OS unless forced. */
  theme?: 'system' | 'light' | 'dark';
  /** Rolling backups of every case (renderer preferences are mirrored here). */
  backup?: { enabled?: boolean; intervalMin?: number; keep?: number };
  /** Proxy / Tor for outgoing traffic of tools, page capture and API requests. */
  network?: { mode?: string; url?: string; allowDirectTools?: boolean };
}

function loadConfig(): AppConfig {
  try {
    if (configPath && fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    }
  } catch {}
  return {};
}

function saveConfig(patch: AppConfig) {
  if (!configPath) return;
  try {
    ensureDirSync(path.dirname(configPath));
    // Merge so unrelated settings (e.g. mcpEnabled) are never dropped.
    atomicWriteFileSync(configPath, JSON.stringify({ ...loadConfig(), ...patch }, null, 2));
  } catch (err) {
    console.error('Failed to save config:', err);
  }
}

function ensureDirSync(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function atomicWriteFileSync(filePath: string, data: string | Buffer) {
  ensureDirSync(path.dirname(filePath));
  const tempPath = `${filePath}.tmp.${Date.now()}`;
  fs.writeFileSync(tempPath, data);
  fs.renameSync(tempPath, filePath);
}

function sanitizeRelativePath(baseDir: string, targetPath: string): string {
  const baseResolved = path.resolve(baseDir);
  const resolved = path.resolve(baseDir, targetPath);
  if (resolved !== baseResolved && !resolved.startsWith(baseResolved + path.sep)) {
    throw new Error('Access denied: path traversal detected');
  }
  return resolved;
}

function getProjectDir(projectId: string): string {
  if (
    !projectId ||
    typeof projectId !== 'string' ||
    !/^[a-zA-Z0-9_\-\.]+$/.test(projectId) ||
    projectId === '.' ||
    projectId === '..'
  ) {
    throw new Error('Access denied: invalid project identifier');
  }
  const projectsDir = path.resolve(currentWorkspacePath, 'projects');
  const projDir = path.resolve(projectsDir, projectId);
  if (projDir !== projectsDir && !projDir.startsWith(projectsDir + path.sep)) {
    throw new Error('Access denied: path traversal detected');
  }
  return projDir;
}

const CHROME = {
  dark: { bg: '#111113', panel: '#151517', symbol: '#cbd5e1' },
  light: { bg: '#f6f6f7', panel: '#ececee', symbol: '#2b2d31' },
};
const chrome = () => (nativeTheme.shouldUseDarkColors ? CHROME.dark : CHROME.light);

/** Pages that can save their edits when asked. A page that never loaded has none. */
const canSaveEdits = new Set<number>();

const closeGuard = createCloseGuard<BrowserWindow>({
  requestSave: (win) => {
    const page = win.webContents;
    if (page.isCrashed() || !canSaveEdits.has(page.id)) return Promise.resolve(0);
    return new Promise((resolve) => {
      const done = (unsaved: number | null) => {
        clearTimeout(timer);
        ipcMain.removeListener('edits:saved', onSaved);
        page.removeListener('destroyed', onGone);
        page.removeListener('render-process-gone', onGone);
        resolve(unsaved);
      };
      const onSaved = (event: Electron.IpcMainEvent, unsaved: unknown) => {
        if (event.sender === page) done(typeof unsaved === 'number' ? unsaved : null);
      };
      const onGone = () => done(0);
      const timer = setTimeout(() => done(null), SAVE_TIMEOUT_MS);
      ipcMain.on('edits:saved', onSaved);
      page.once('destroyed', onGone);
      page.once('render-process-gone', onGone);
      page.send('edits:save');
    });
  },
  confirmLoss: async (win, unsaved) => {
    if (win.isDestroyed()) return true;
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Keep Open', 'Close Without Saving'],
      defaultId: 0,
      cancelId: 0,
      message: unsaved === null ? 'Trace is still saving your changes.' : unsaved === 1 ? 'One change is not saved.' : `${unsaved} changes are not saved.`,
      detail: 'If you close now, these changes are lost.',
    });
    return response === 1;
  },
});

function createWindow() {
  const iconPath = path.join(__dirname, '../build/icon.png');
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 650,
    backgroundColor: chrome().bg,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    titleBarOverlay: isWin
      ? {
          color: chrome().panel,
          symbolColor: chrome().symbol,
          height: 30,
        }
      : undefined,
    trafficLightPosition: isMac ? { x: 14, y: 9 } : undefined,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  const win = mainWindow;
  win.on('close', (event) => {
    if (closeGuard.isCleared(win)) return;
    event.preventDefault();
    void closeGuard.clear(win).then((ok) => {
      if (ok && !win.isDestroyed()) win.close();
    });
  });

  // Track and notify renderer of macOS full-screen state
  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-change', true);
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-change', false);
  });

  // Intercept external links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  configPath = path.join(app.getPath('userData'), 'trace-config.json');
  const defaultTracePath = path.join(app.getPath('documents'), 'trace');
  const legacyTracePath = path.join(app.getPath('documents'), 'Trace-OSINT-Workspace');

  // Migrate legacy 'Trace-OSINT-Workspace' to 'trace' if needed
  try {
    if (!fs.existsSync(defaultTracePath) && fs.existsSync(legacyTracePath)) {
      fs.renameSync(legacyTracePath, defaultTracePath);
    }
  } catch (err) {
    console.error('Failed to migrate legacy directory to trace:', err);
  }

  const initialConfig = loadConfig();
  currentWorkspacePath =
    initialConfig.workspacePath && fs.existsSync(initialConfig.workspacePath)
      ? initialConfig.workspacePath
      : defaultTracePath;

  ensureDirSync(currentWorkspacePath);

  // Set macOS dock icon in development (in packaged app Info.plist sets icon.icns)
  if (process.platform === 'darwin' && app.dock && !app.isPackaged) {
    const iconPath = path.join(__dirname, '../build/icon.png');
    if (fs.existsSync(iconPath)) {
      try {
        const img = nativeImage.createFromPath(iconPath);
        if (!img.isEmpty()) {
          app.dock.setIcon(img);
        }
      } catch {}
    }
  }

  const savedTheme = loadConfig().theme;
  nativeTheme.themeSource = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system';
  keystore = new KeyStore(path.join(app.getPath('userData'), 'keystore.json'), {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (plain) => safeStorage.encryptString(plain),
    decrypt: (data) => safeStorage.decryptString(data),
  });
  toolManager = new ToolManager(path.join(app.getPath('userData'), 'tools'), undefined, networkSettings, (e) =>
    netLog.add({ kind: 'tool', target: e.tool, via: e.via }),
  );
  safety = createCaseSafety({
    getWorkspace: () => currentWorkspacePath,
    getCaseDir: getProjectDir,
    getSettings: () => normaliseBackupSettings(loadConfig().backup),
    makeLocal: (dir, skip) => ensureLocal(dir, { skip }),
  });
  safety.start();
  setupIpcHandlers();
  setupSafetyIpc();
  setupNetworkIpc();
  setupVaultIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

let readyToQuit = false;
app.on('before-quit', (event) => {
  // First the edits still in the window; only then stop everything else.
  const waiting = BrowserWindow.getAllWindows().filter((w) => w === mainWindow && !w.isDestroyed() && !closeGuard.isCleared(w));
  if (waiting.length > 0) {
    event.preventDefault();
    void closeGuard.clear(waiting[0]).then((ok) => {
      if (ok) app.quit();
    });
    return;
  }
  toolManager?.cancelAll();
  openReads.forEach((r) => r.abort(new Error('Closing')));
  if (!readyToQuit && (caseQueue.busy() || waitingReads() > 0)) {
    // Edits may still wait behind a slow read: let them reach the disk first.
    event.preventDefault();
    session.defaultSession.flushStorageData();
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void Promise.all([Promise.race([caseQueue.drain(), pause(5000)]), pause(300)]).then(() => {
      readyToQuit = true;
      app.quit();
    });
    return;
  }
  safety?.flush();
});

// A read stuck on a cloud download cannot be interrupted, and the process would wait for it
// after its windows are gone. Everything is saved by now, so end it.
app.on('quit', () => {
  if (waitingReads() > 0) process.kill(process.pid, 'SIGKILL');
});

function mcpScriptPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'mcp', 'trace-mcp.mjs')
    : path.join(__dirname, '../dist-mcp/trace-mcp.mjs');
}

function mcpProposalStore(): WorkspaceProposalStore {
  return new WorkspaceProposalStore(currentWorkspacePath, {
    readFile: (filePath) => readText(filePath),
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

/** Whether the file exists, counting one that iCloud keeps online only. */
async function onlineOrPresent(file: string): Promise<boolean> {
  return (await exists(file)) || (await exists(path.join(path.dirname(file), `.${path.basename(file)}.icloud`)));
}

const appName = () => `TRACE ${app.getVersion()}`;

function setupIpcHandlers() {
  // Dialog: Select directory
  ipcMain.handle('dialog:selectDirectory', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Trace Working Directory',
      defaultPath: currentWorkspacePath,
    });
    if (!result.canceled && result.filePaths.length > 0) {
      currentWorkspacePath = result.filePaths[0];
      ensureDirSync(currentWorkspacePath);
      ensureDirSync(path.join(currentWorkspacePath, 'projects'));
      saveConfig({ workspacePath: currentWorkspacePath });

      const wsFile = path.join(currentWorkspacePath, 'workspace.json');
      let ws: any = {
        id: 'workspace',
        name: path.basename(currentWorkspacePath),
        workspacePath: currentWorkspacePath,
        updated_at: new Date().toISOString(),
      };
      if (await onlineOrPresent(wsFile)) {
        try {
          ws = JSON.parse(await readText(wsFile));
          ws.workspacePath = currentWorkspacePath;
          atomicWriteFileSync(wsFile, JSON.stringify(ws, null, 2));
        } catch (err) {
          // Not downloaded yet or damaged: leave the file alone.
          console.error('Could not read workspace.json:', err);
        }
      } else {
        ws.created_at = new Date().toISOString();
        atomicWriteFileSync(wsFile, JSON.stringify(ws, null, 2));
      }

      mainWindow?.webContents.send('storage:changed', {
        type: 'workspace',
        action: 'updated',
        projectId: '',
      });

      return currentWorkspacePath;
    }
    return null;
  });

  // Workspace: Get
  ipcMain.handle('workspace:get', async () => {
    ensureDirSync(currentWorkspacePath);
    ensureDirSync(path.join(currentWorkspacePath, 'projects'));
    const wsFile = path.join(currentWorkspacePath, 'workspace.json');
    if (await onlineOrPresent(wsFile)) {
      // A file that cannot be read (still online, no connection) is an error: writing a new one would lose the settings in it.
      const raw = await readText(wsFile);
      try {
        const parsed = JSON.parse(raw);
        parsed.workspacePath = currentWorkspacePath;
        return parsed;
      } catch (err) {
        console.error('Failed to parse workspace.json:', err);
      }
    }
    const now = new Date().toISOString();
    const defaultWs = {
      id: 'default-workspace',
      name: path.basename(currentWorkspacePath) || 'trace',
      workspacePath: currentWorkspacePath,
      created_at: now,
      updated_at: now,
    };
    atomicWriteFileSync(wsFile, JSON.stringify(defaultWs, null, 2));
    return defaultWs;
  });

  // Workspace: Save
  ipcMain.handle('workspace:save', async (_, ws) => {
    const wsFile = path.join(currentWorkspacePath, 'workspace.json');
    atomicWriteFileSync(wsFile, JSON.stringify(ws, null, 2));
  });

  // Projects: List
  ipcMain.handle('projects:list', async () => {
    const projectsDir = path.join(currentWorkspacePath, 'projects');
    ensureDirSync(projectsDir);

    const summaries: any[] = await listCases(projectsDir);

    // Encrypted cases appear as locked entries until they are unlocked.
    const have = new Set(summaries.map((x) => x.id));
    for (const v of listVaults(currentWorkspacePath)) {
      if (have.has(v.id)) continue; // an unlocked folder wins over a stale vault
      summaries.push({ id: v.id, name: v.id, locked: true, entityCount: 0, relationshipCount: 0, sourceCount: 0, noteCount: 0, updated_at: v.mtime.toISOString() });
    }
    return summaries;
  });

  // Projects: Get
  ipcMain.handle('projects:get', async (_, id: string) => {
    const projDir = getProjectDir(id);
    const stop = new AbortController();
    openReads.add(stop);
    let progress: { done: number; total: number } | null = null;
    const report = () => {
      if (progress) mainWindow?.webContents.send('storage:readProgress', { projectId: id, ...progress });
      progress = null;
    };
    const reporting = setInterval(report, 100);
    try {
      return await caseQueue.run(id, () =>
        readCase(projDir, {
          signal: stop.signal,
          onProgress: (done, total) => {
            progress = { done, total };
          },
        }),
      );
    } catch (err) {
      if (stop.signal.aborted) return { problem: 'cancelled' as const };
      if (err instanceof CloudFilesError) return { problem: 'incomplete' as const, files: err.files };
      throw err;
    } finally {
      clearInterval(reporting);
      openReads.delete(stop);
    }
  });

  // Stop waiting for a case that is being read
  ipcMain.handle('projects:cancelRead', async () => {
    openReads.forEach((r) => r.abort(new Error('Cancelled')));
  });

  // Name of the cloud service that syncs the working folder, or null
  ipcMain.handle('storage:cloud', async () => detectCloudService(currentWorkspacePath, process.env, app.getPath('home')));

  // Projects: Create
  ipcMain.handle('projects:create', async (_, { name, description, id }) => {
    const slug = id || (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `proj-${Date.now()}`);
    const projDir = getProjectDir(slug);
    ensureDirSync(projDir);
    ensureDirSync(path.join(projDir, 'entities'));
    ensureDirSync(path.join(projDir, 'relationships'));
    ensureDirSync(path.join(projDir, 'sources'));
    ensureDirSync(path.join(projDir, 'notes'));

    const projFile = path.join(projDir, 'project.md');
    const now = new Date().toISOString();
    const proj = {
      id: slug,
      name,
      description: description || '',
      created_at: now,
      updated_at: now,
    };
    const content = `---\nid: "${slug}"\nname: "${name}"\ndescription: "${description || ''}"\ncreated_at: "${now}"\nupdated_at: "${now}"\n---\n\n# ${name}\n\n${description || ''}\n`;
    atomicWriteFileSync(projFile, content);
    return proj;
  });

  // Projects: Save
  ipcMain.handle('projects:save', async (_, raw: string) => {
    const idMatch = raw.match(/^id:\s*["']?([^"'\n\r]+)["']?/m);
    if (!idMatch) return;
    const projectId = idMatch[1].trim();
    const projDir = getProjectDir(projectId);
    ensureDirSync(projDir);
    const filePath = path.join(projDir, 'project.md');
    await caseQueue.run(projectId, () => atomicWriteFileSync(filePath, raw));
    safety?.touch(projectId);
  });

  // Projects: Delete
  // mode: 'delete' (permanent, default), 'keep' (moved to <workspace>/removed, files kept), 'trash' (system Trash)
  ipcMain.handle('projects:delete', async (_, id: string, mode?: RemoveMode) => {
    return caseQueue.run(id, async () => {
      const m: RemoveMode = mode === 'keep' || mode === 'trash' ? mode : 'delete';
      const dir = getProjectDir(id);
      const vault = vaultPath(currentWorkspacePath, id);
      if (!fs.existsSync(dir) && fs.existsSync(vault)) {
        // A locked case: the encrypted file is the case.
        if (m === 'trash') await shell.trashItem(vault);
        else if (m === 'keep') {
          const keepDir = path.join(currentWorkspacePath, 'removed');
          ensureDirSync(keepDir);
          fs.renameSync(vault, path.join(keepDir, path.basename(vault)));
        } else fs.rmSync(vault, { force: true });
        safety?.forget(id, m === 'delete');
        return {};
      }
      const result = await removeProjectDir(currentWorkspacePath, dir, m, (p) => shell.trashItem(p));
      // A permanent delete removes the case's history, backups and queued proposals too; 'keep'/'trash' leave them.
      safety?.forget(id, m === 'delete');
      if (m === 'delete') {
        await mcpProposalStore().clearProposals(id).catch(() => {});
      }
      return result;
    });
  });

  // Disk usage of cases, tools and the portable Python
  ipcMain.handle('storage:usage', async () => {
    const names: Record<string, string> = {};
    const projectsDir = path.join(currentWorkspacePath, 'projects');
    try {
      for (const c of await listCases(projectsDir)) names[c.id] = c.name;
    } catch {
      /* no projects */
    }
    return collectUsage({
      workspacePath: currentWorkspacePath,
      toolsDir: path.join(app.getPath('userData'), 'tools'),
      pythonDir: path.join(app.getPath('userData'), 'python'),
      names,
    });
  });

  // Entities: Save
  ipcMain.handle('entities:save', async (_, { projectId, entityId, raw }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'entities'),
        `${entityId}.md`
      );
      atomicWriteFileSync(filePath, raw);
    });
  });

  // Entities: Delete
  ipcMain.handle('entities:delete', async (_, { projectId, entityId }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const projDir = getProjectDir(projectId);
      const filePath = sanitizeRelativePath(
        path.join(projDir, 'entities'),
        `${entityId}.md`
      );
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      // Cascade delete connected relationships on disk to prevent dangling references
      const relsDir = path.join(projDir, 'relationships');
      const removedRelIds: string[] = [];
      if (fs.existsSync(relsDir)) {
        await ensureLocal(relsDir);
        const files = fs.readdirSync(relsDir).filter((f) => f.endsWith('.md'));
        for (const f of files) {
          try {
            const relPath = path.join(relsDir, f);
            const raw = fs.readFileSync(relPath, 'utf-8');
            if (
              raw.includes(`source_entity: "${entityId}"`) ||
              raw.includes(`source_entity: '${entityId}'`) ||
              raw.includes(`target_entity: "${entityId}"`) ||
              raw.includes(`target_entity: '${entityId}'`) ||
              raw.includes(`source_entity: ${entityId}`) ||
              raw.includes(`target_entity: ${entityId}`)
            ) {
              fs.unlinkSync(relPath);
              removedRelIds.push(f.replace('.md', ''));
            }
          } catch {}
        }
      }
      return { removedRelIds };
    });
  });

  // Relationships: Save
  ipcMain.handle('relationships:save', async (_, { projectId, relId, raw }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'relationships'),
        `${relId}.md`
      );
      atomicWriteFileSync(filePath, raw);
    });
  });

  // Relationships: Delete
  ipcMain.handle('relationships:delete', async (_, { projectId, relId }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'relationships'),
        `${relId}.md`
      );
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });
  });

  // Sources: Save
  ipcMain.handle('sources:save', async (_, { projectId, sourceId, raw }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'sources'),
        `${sourceId}.md`
      );
      atomicWriteFileSync(filePath, raw);
    });
  });

  // Sources: Delete
  ipcMain.handle('sources:delete', async (_, { projectId, sourceId }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'sources'),
        `${sourceId}.md`
      );
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });
  });

  // Notes: Save
  ipcMain.handle('notes:save', async (_, { projectId, noteId, raw }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'notes'),
        `${noteId}.md`
      );
      atomicWriteFileSync(filePath, raw);
    });
  });

  // Notes: Delete
  ipcMain.handle('notes:delete', async (_, { projectId, noteId }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        path.join(getProjectDir(projectId), 'notes'),
        `${noteId}.md`
      );
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });
  });

  // Graph Layout: Get & Save
  ipcMain.handle('graph:getLayout', async (_, projectId: string) => {
    const filePath = sanitizeRelativePath(
      getProjectDir(projectId),
      'graph-layout.json'
    );
    const stop = new AbortController();
    openReads.add(stop);
    try {
      return await caseQueue.run(projectId, async () => {
        // A layout that is there but cannot be read is an error: an empty one would be saved over it.
        if (!(await onlineOrPresent(filePath))) return { positions: {} };
        const raw = await readText(filePath, stop.signal);
        try {
          return JSON.parse(raw);
        } catch {
          return { positions: {} };
        }
      });
    } finally {
      openReads.delete(stop);
    }
  });

  ipcMain.handle('graph:saveLayout', async (_, { projectId, layout }) => {
    return caseQueue.run(projectId, async () => {
      safety?.touch(projectId);
      const filePath = sanitizeRelativePath(
        getProjectDir(projectId),
        'graph-layout.json'
      );
      atomicWriteFileSync(filePath, JSON.stringify(layout, null, 2));
    });
  });

  // Open Project / Workspace in Finder / File Explorer
  ipcMain.handle('workspace:openInExplorer', async (_, projectId?: string) => {
    let targetPath = currentWorkspacePath;
    if (projectId) {
      const projDir = getProjectDir(projectId);
      ensureDirSync(projDir);
      targetPath = projDir;
    } else {
      ensureDirSync(targetPath);
    }
    await shell.openPath(targetPath);
    return true;
  });

  // Import investigation: native picker for a case .zip, a case folder or its project.md.
  // macOS can pick files and folders in one dialog; Windows/Linux cannot, so the
  // renderer asks for 'zip' or 'folder' explicitly there.
  ipcMain.handle('import:pick', async (_, mode: 'any' | 'zip' | 'folder') => {
    const isMac = process.platform === 'darwin';
    const properties: ('openFile' | 'openDirectory')[] =
      mode === 'folder' ? ['openDirectory'] : mode === 'zip' ? ['openFile'] : isMac ? ['openFile', 'openDirectory'] : ['openFile'];
    const filters =
      mode === 'zip' ? [{ name: 'TRACE case archive', extensions: ['zip'] }]
      : mode === 'any' ? [{ name: 'Investigation (.zip, project.md)', extensions: ['zip', 'md'] }]
      : undefined;
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import investigation',
      properties,
      filters: mode === 'folder' ? undefined : filters,
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const picked = res.filePaths[0];
    // A case or archive picked from a cloud folder is downloaded before it is read.
    const isProjectFile = path.basename(picked).toLowerCase() === 'project.md';
    const source = isProjectFile ? path.dirname(picked) : picked;
    try {
      if (isProjectFile || /\.zip$/i.test(picked) || (await onlineOrPresent(path.join(picked, 'project.md')))) await ensureLocal(source);
    } catch (err: any) {
      return { ok: false as const, error: `Could not download the files from the cloud. ${err?.message ?? ''}`.trim() };
    }
    return readImportSelection(picked);
  });

  // Evidence: preserve a copy of a source's web page with SHA-256 hashes (see electron/evidenceStore.ts)
  ipcMain.handle('evidence:capture', async (_, req: { projectId: string; sourceId: string; url: string }) => {
    try {
      const projDir = getProjectDir(req.projectId);
      if (!fs.existsSync(path.join(projDir, 'project.md'))) throw new Error('Project not found');
      const proxy = effectiveProxy(networkSettings());
      if (!proxy && networkSettings().mode === 'custom') throw new Error('The proxy address in Settings is not valid. Fix it or turn the proxy off.');
      netLog.add({ kind: 'capture', target: logTarget(String(req.url)), via: viaLabel() });
      const page = await capturePage(String(req.url), { proxyRules: proxy ? chromiumProxyRules(proxy) : undefined });
      let ocrBuf: Buffer | undefined;
      if (page.screenshot && (!page.text || page.text.length < 200)) {
        const tmpImg = path.join(app.getPath('temp'), `trace-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`);
        try {
          await fs.promises.writeFile(tmpImg, page.screenshot);
          const ocrRes = await runOfflineOcr(tmpImg, app.getPreferredSystemLanguages());
          if (ocrRes.ok && ocrRes.text) ocrBuf = Buffer.from(ocrRes.text, 'utf-8');
        } catch {
          /* optional automatic OCR */
        } finally {
          await fs.promises.unlink(tmpImg).catch(() => {});
        }
      }
      return await caseQueue.run(String(req.projectId), async () => {
        // Loading and OCR take a while; a case locked or removed meanwhile must not be recreated.
        if (!fs.existsSync(path.join(projDir, 'project.md'))) throw new Error('The case was locked or removed during the capture.');
        const source = String(req.sourceId);
        const capture = writeCapture(
          projDir,
          source,
          { url: String(req.url), final_url: page.finalUrl, title: page.title, tool: appName() },
          { screenshot: page.screenshot, pdf: page.pdf, mhtml: page.mhtml, text: page.text, ocr: ocrBuf },
        );
        const warnings = [...page.warnings];
        try {
          await logCapture(projDir, source, capture, appName());
        } catch (err: any) {
          warnings.push(`The evidence log could not be updated: ${err?.message ?? err}`);
        }
        return { ok: true, capture, warnings };
      });
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Capture failed' };
    }
  });
  ipcMain.handle('evidence:import', async (_, req: { projectId: string; files: { path: string; data: Uint8Array }[] }) => {
    try {
      const dir = getProjectDir(req.projectId);
      return await caseQueue.run(String(req.projectId), async () => {
        const { written, rejected } = importEvidenceFiles(dir, Array.isArray(req.files) ? req.files : []);
        await logImport(dir, written, appName());
        return { ok: true, written: written.length, rejected };
      });
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Import failed' };
    }
  });
  ipcMain.handle('evidence:verify', async (_, req: { projectId: string; sourceId: string; capture: { id: string; files: { name: string; sha256: string }[] } }) => {
    try {
      const files = Array.isArray(req.capture?.files) ? req.capture.files.map((f) => ({ name: String(f.name), sha256: String(f.sha256) })) : [];
      await ensureLocal(evidencePath(getProjectDir(req.projectId), String(req.sourceId), String(req.capture?.id)));
      const dir = getProjectDir(req.projectId);
      const source = String(req.sourceId);
      const capture = String(req.capture?.id);
      const checks = verifyCapture(dir, source, { id: capture, files });
      const bad = (status: string) => checks.filter((c) => c.status === status).map((c) => `evidence/${source}/${capture}/${c.name}`);
      let warning: string | undefined;
      try {
        await caseQueue.run(String(req.projectId), () =>
          appendEvidenceLog(dir, { action: 'verified', source, capture, checked: checks.length, modified: bad('modified'), missing: bad('missing') }, appName()),
        );
      } catch (err: any) {
        warning = `The evidence log could not be updated: ${err?.message ?? err}`;
      }
      return { ok: true, files: checks, warning };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Verification failed' };
    }
  });
  ipcMain.handle('evidence:custody', async (_, projectId: string) => {
    try {
      const dir = getProjectDir(String(projectId));
      await ensureLocal(path.join(dir, 'evidence'));
      return await caseQueue.run(String(projectId), async () => ({ ok: true, custody: await checkCustody(dir, appName()) }));
    } catch (err: any) {
      return { ok: false, error: err?.message || 'The evidence could not be checked' };
    }
  });
  ipcMain.handle('evidence:open', async (_, req: { projectId: string; sourceId: string; captureId: string; name?: string }) => {
    try {
      const target = evidencePath(getProjectDir(req.projectId), String(req.sourceId), String(req.captureId), req.name === undefined ? undefined : String(req.name));
      if (!fs.existsSync(target)) return { ok: false, error: 'File not found' };
      if (req.name === undefined) shell.showItemInFolder(target);
      else await shell.openPath(target);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not open' };
    }
  });
  ipcMain.handle('evidence:export', async (_, projectId: string) => {
    try {
      await ensureLocal(path.join(getProjectDir(projectId), 'evidence'));
      return { ok: true, files: listEvidenceFiles(getProjectDir(projectId)).map((f) => ({ path: f.path, data: new Uint8Array(f.data) })) };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not read evidence' };
    }
  });
  ipcMain.handle('evidence:ocr', async (_, req: { projectId: string; sourceId: string; captureId: string }) => {
    try {
      const id = String(req.projectId || '');
      const dir = getProjectDir(id);
      await ensureLocal(evidencePath(dir, String(req.sourceId), String(req.captureId)));
      // Recognition takes seconds, so only the short write waits in line with saves.
      const res = await ocrEvidenceCapture(dir, String(req.sourceId), String(req.captureId), app.getPreferredSystemLanguages());
      if (res.ok) await caseQueue.run(id, () => saveOcrText(dir, String(req.sourceId), String(req.captureId), res.text));
      return res;
    } catch (err: any) {
      return { ok: false, error: err?.message || 'OCR failed' };
    }
  });
  ipcMain.handle('evidence:captureTexts', async (_, projectId: string) => {
    try {
      const id = String(projectId || '');
      const dir = getProjectDir(id);
      return await readProjectCaptureTexts(dir); // read only, so it must not hold up saves
    } catch {
      return {};
    }
  });

  // Report: render the generated HTML to PDF and let the user choose where to save it.
  ipcMain.handle('report:savePdf', async (_, req: { html: string; fileName: string }) => {
    const html = String(req?.html ?? '');
    if (!html || html.length > 30 * 1024 * 1024) return { ok: false, error: 'Report is empty or too large' };
    const name = String(req?.fileName || 'report').replace(/[<>:"/\\|?*\p{Cc}]+/gu, '_').slice(0, 80);
    const res = await dialog.showSaveDialog(mainWindow!, { title: 'Save report as PDF', defaultPath: `${name}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (res.canceled || !res.filePath) return { ok: false, cancelled: true };
    const tmpDir = fs.mkdtempSync(path.join(app.getPath('temp'), 'trace-report-'));
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      const file = path.join(tmpDir, 'report.html');
      fs.writeFileSync(file, html);
      await win.loadFile(file);
      const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } });
      atomicWriteFileSync(res.filePath, pdf);
      return { ok: true, path: res.filePath };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not create the PDF' };
    } finally {
      if (!win.isDestroyed()) win.destroy();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // External OSINT tools (catalog only; see electron/tools.ts)
  ipcMain.handle('tools:status', async () => {
    const [python] = await Promise.all([toolManager!.findPython(), toolManager!.probeSystemTools()]);
    return {
      python,
      tools: toolManager!.status(),
      platform: process.platform,
    };
  });
  ipcMain.handle('tools:pickFile', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose file to inspect',
      properties: ['openFile'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  ipcMain.handle('tools:listRuns', async (_, projectId: string) => {
    const id = String(projectId || '');
    const dir = getProjectDir(id);
    return caseQueue.run(id, () => listToolRuns(dir));
  });
  ipcMain.handle('tools:saveRun', async (_, projectId: string, record: any) => {
    const id = String(projectId || '');
    const dir = getProjectDir(id);
    await caseQueue.run(id, () => saveToolRun(dir, record));
    return { ok: true };
  });
  ipcMain.handle('tools:markRunAdded', async (_, projectId: string, runId: string) => {
    const id = String(projectId || '');
    const dir = getProjectDir(id);
    return caseQueue.run(id, () => markToolRunAdded(dir, String(runId || '')));
  });
  ipcMain.handle('tools:deleteRun', async (_, projectId: string, runId: string) => {
    const id = String(projectId || '');
    const dir = getProjectDir(id);
    return caseQueue.run(id, () => deleteToolRun(dir, String(runId || '')));
  });
  ipcMain.handle('tools:install', async (event, id: string) => {
    const send = (line: string, stream: string) => event.sender.send('tools:log', { runId: `install:${id}`, line, stream });
    return toolManager!.install(String(id), send);
  });
  ipcMain.handle('tools:installPython', async (event) => {
    const send = (line: string, stream: string) => event.sender.send('tools:log', { runId: 'install:python', line, stream });
    return toolManager!.installPython(send);
  });
  ipcMain.handle('tools:checkUpdates', async () => toolManager!.checkUpdates());
  ipcMain.handle('tools:update', async (event, id: string) => {
    const send = (line: string, stream: string) => event.sender.send('tools:log', { runId: `install:${id}`, line, stream });
    return toolManager!.update(String(id), send);
  });
  ipcMain.handle('tools:uninstall', async (_, id: string) => toolManager!.uninstall(String(id)));
  ipcMain.handle('tools:run', async (event, req: { id: string; input: string; runId: string }) => {
    const runId = String(req?.runId || '').slice(0, 64);
    if (!/^[a-zA-Z0-9_-]+$/.test(runId)) return { ok: false, error: 'Invalid run id' };
    const send = (line: string, stream: string) => event.sender.send('tools:log', { runId, line, stream });
    return toolManager!.run(String(req.id), String(req.input ?? ''), runId, send);
  });
  ipcMain.handle('tools:cancel', async (_, runId: string) => toolManager!.cancel(String(runId)));

  // MCP server: read + proposal-queue switches, pending proposals and audit log.
  // The bundled server is executed by this app's own binary in Node mode.
  ipcMain.handle('mcp:status', async () => {
    const script = mcpScriptPath();
    const cfg = loadConfig();
    return {
      enabled: cfg.mcpEnabled === true,
      writeEnabled: cfg.mcpWriteEnabled === true,
      available: fs.existsSync(script),
      command: process.execPath,
      args: [script],
      env: { ELECTRON_RUN_AS_NODE: '1' },
      workspacePath: currentWorkspacePath,
      configPath,
    };
  });
  ipcMain.handle('mcp:setEnabled', async (_, enabled: boolean) => {
    saveConfig({ mcpEnabled: enabled === true });
    return loadConfig().mcpEnabled === true;
  });
  ipcMain.handle('mcp:setWriteEnabled', async (_, enabled: boolean) => {
    saveConfig({ mcpWriteEnabled: enabled === true });
    return loadConfig().mcpWriteEnabled === true;
  });
  ipcMain.handle('mcp:listProposals', async (_, projectId: string) => {
    const id = String(projectId || '');
    getProjectDir(id);
    return caseQueue.run(id, () => mcpProposalStore().listProposals(id));
  });
  ipcMain.handle('mcp:proposalCounts', async () => {
    return mcpProposalStore().listProposalCounts();
  });
  ipcMain.handle('mcp:removeProposals', async (_, projectId: string, proposalIds: string[]) => {
    const id = String(projectId || '');
    getProjectDir(id);
    const ids = Array.isArray(proposalIds) ? proposalIds.map((x) => String(x || '')) : [];
    return caseQueue.run(id, () => mcpProposalStore().removeProposals(id, ids));
  });
  ipcMain.handle('mcp:clearProposals', async (_, projectId: string) => {
    const id = String(projectId || '');
    getProjectDir(id);
    await caseQueue.run(id, () => mcpProposalStore().clearProposals(id));
    return true;
  });
  ipcMain.handle('mcp:auditLog', async (_, opts?: { projectId?: string; limit?: number }) => {
    const projectId = typeof opts?.projectId === 'string' && opts.projectId ? opts.projectId : undefined;
    const limit = typeof opts?.limit === 'number' && Number.isFinite(opts.limit) ? Math.max(1, Math.min(500, Math.round(opts.limit))) : 100;
    return mcpProposalStore().listAudit({ projectId, limit });
  });

  // Appearance: persist the choice, make native dialogs match, recolour the window chrome.
  ipcMain.handle('app:setTheme', async (_, mode: string) => {
    const m = mode === 'light' || mode === 'dark' ? mode : 'system';
    saveConfig({ theme: m });
    nativeTheme.themeSource = m;
    const c = chrome();
    mainWindow?.setBackgroundColor(c.bg);
    if (process.platform === 'win32') mainWindow?.setTitleBarOverlay?.({ color: c.panel, symbolColor: c.symbol, height: 30 });
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  });

  // Window State & Platform
  ipcMain.on('edits:canSave', (event, can: unknown) => {
    if (can === true) canSaveEdits.add(event.sender.id);
    else canSaveEdits.delete(event.sender.id);
  });

  ipcMain.handle('window:isFullScreen', () => mainWindow?.isFullScreen() || false);
  ipcMain.handle('app:getPlatform', () => process.platform);
  ipcMain.handle('app:getVersion', () => app.getVersion());

  // Network Request (Proxy to bypass CORS for API Quick Sources)
  ipcMain.handle('net:request', async (_, req: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }) => {
    const startTime = Date.now();
    const secrets: string[] = [];
    try {
      const parsedUrl = new URL(req.url);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Only HTTP and HTTPS protocols are permitted');
      }
      // {{key:NAME}} placeholders are filled here, so secrets never pass through the window or a case file.
      const fill = (text: string) =>
        fillKeys(text, (name) => {
          const v = keystore?.get(name);
          if (v !== undefined) secrets.push(v);
          return v;
        });
      const url = fill(req.url);
      const headers = req.headers ? Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, fill(String(v))])) : undefined;
      const isBodyAllowed = req.method && !['GET', 'HEAD'].includes(req.method.toUpperCase());
      const body = isBodyAllowed && typeof req.body === 'string' ? fill(req.body) : undefined;

      const proxy = effectiveProxy(networkSettings());
      if (!proxy && networkSettings().mode === 'custom') throw new Error('The proxy address in Settings is not valid. Fix it or turn the proxy off.');
      netLog.add({ kind: 'api', target: logTarget(req.url), via: viaLabel() });
      let doFetch: typeof fetch = fetch;
      if (proxy) {
        const ses = session.fromPartition('trace-api');
        await ses.setProxy({ proxyRules: chromiumProxyRules(proxy) });
        doFetch = ((u: any, init: any) => ses.fetch(u, init)) as typeof fetch;
      }
      const response = await doFetch(url, { method: req.method || 'GET', headers, body });

      const contentType = response.headers.get('content-type') || '';
      let data: any;
      if (contentType.includes('application/json')) {
        try {
          data = await response.json();
        } catch {
          data = await response.text();
        }
      } else {
        data = await response.text();
      }
      if (secrets.length) data = typeof data === 'string' ? redactSecrets(data, secrets) : JSON.parse(redactSecrets(JSON.stringify(data), secrets));

      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((val, key) => {
        responseHeaders[key] = secrets.length ? redactSecrets(val, secrets) : val;
      });

      return {
        success: true,
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
        data,
        durationMs: Date.now() - startTime,
      };
    } catch (err: any) {
      return {
        success: false,
        error: redactSecrets(err.message || 'Network request failed', secrets),
        durationMs: Date.now() - startTime,
      };
    }
  });
}

/** Encrypted cases. */
function setupVaultIpc() {
  ipcMain.handle('vault:lock', async (_, id: string, pass: string) => {
    try {
      const caseDir = getProjectDir(id);
      if (!fs.existsSync(path.join(caseDir, 'project.md'))) return { ok: false as const, error: 'Case not found.' };
      // The plain folder is removed afterwards, so every file must really be here first.
      await ensureLocal(caseDir);
      // Plain copies in history, backups and pending proposals would defeat the lock, so they go too.
      const r = await lockCase({
        workspace: currentWorkspacePath,
        id,
        caseDir,
        pass: String(pass ?? ''),
        also: [
          path.join(currentWorkspacePath, '.trace', 'history', id),
          path.join(currentWorkspacePath, '.trace', 'backups', id),
          path.join(currentWorkspacePath, '.trace', 'proposals', id),
        ],
      });
      safety?.forget(id, false);
      return { ok: true as const, files: r.files };
    } catch (err: any) {
      return { ok: false as const, error: err?.message || 'Could not lock the case' };
    }
  });
  ipcMain.handle('vault:unlock', async (_, id: string, pass: string) => {
    try {
      await ensureLocal(vaultPath(currentWorkspacePath, id));
      const r = await unlockCase({ workspace: currentWorkspacePath, id, caseDir: getProjectDir(id), pass: String(pass ?? '') });
      safety?.touch(id);
      return { ok: true as const, files: r.files };
    } catch (err: any) {
      return { ok: false as const, wrong: err instanceof WrongPassphraseError, error: err?.message || 'Could not unlock the case' };
    }
  });
}

/** Proxy / Tor settings, the outbound log and the API-key store. */
function setupNetworkIpc() {
  ipcMain.handle('net:getSettings', async () => ({ ...networkSettings(), active: effectiveProxy(networkSettings()) ? viaLabel() : null }));
  ipcMain.handle('net:setSettings', async (_, raw: any) => {
    if (raw?.mode === 'custom') {
      const p = parseProxyUrl(String(raw.url ?? ''));
      if (!p.ok) return { ok: false as const, error: p.error };
      raw = { ...raw, url: p.url };
    }
    const next = normaliseNetwork(raw);
    saveConfig({ network: next });
    return { ok: true as const, settings: { ...next, active: effectiveProxy(next) ? viaLabel() : null } };
  });
  // Shows the address websites see. Goes through the proxy when one is set.
  ipcMain.handle('net:test', async () => {
    const proxy = effectiveProxy(networkSettings());
    try {
      let doFetch: typeof fetch = fetch;
      if (proxy) {
        const ses = session.fromPartition('trace-api');
        await ses.setProxy({ proxyRules: chromiumProxyRules(proxy) });
        doFetch = ((u: any, init: any) => ses.fetch(u, init)) as typeof fetch;
      }
      netLog.add({ kind: 'check', target: 'check.torproject.org/api/ip', via: viaLabel() });
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 20_000);
      try {
        const r = await doFetch('https://check.torproject.org/api/ip', { signal: ctl.signal });
        const j: any = await r.json();
        return { ok: true as const, ip: String(j.IP ?? ''), isTor: j.IsTor === true, via: viaLabel() };
      } finally {
        clearTimeout(timer);
      }
    } catch (err: any) {
      return { ok: false as const, error: proxy ? 'Could not connect through the proxy. Is it running?' : err?.message || 'Connection failed' };
    }
  });
  ipcMain.handle('net:log', async () => netLog.list());
  ipcMain.handle('net:clearLog', async () => {
    netLog.clear();
  });

  // Availability is NOT probed here: on macOS the first use of the system keychain can show a permission
  // prompt, and Settings must open without waiting for it. Saving reports a clear error if storage is missing.
  ipcMain.handle('keys:status', async () => ({ available: true, names: keystore?.names() ?? [] }));
  ipcMain.handle('keys:set', async (_, name: string, value: string) => {
    try {
      keystore!.set(String(name), String(value));
      return { ok: true as const };
    } catch (err: any) {
      return { ok: false as const, error: err?.message || 'Could not save the key' };
    }
  });
  ipcMain.handle('keys:delete', async (_, name: string) => keystore!.delete(String(name)));
}

/** History snapshots and backups of cases. */
function setupSafetyIpc() {
  const need = () => {
    if (!safety) throw new Error('Not ready');
    return safety;
  };
  const rel = (v: unknown) => {
    const r = String(v ?? '');
    if (!/^(project\.md|graph-layout\.json|(entities|relationships|sources|notes)\/[^/\\]+\.md)$/.test(r)) throw new Error('Not a case file');
    return r;
  };

  ipcMain.handle('history:list', async (_, projectId: string) => {
    getProjectDir(projectId);
    const dir = need().historyDir(projectId);
    await ensureLocal(dir);
    return hist.listSnapshots(dir);
  });
  ipcMain.handle('history:snapshot', async (_, projectId: string, label?: string, reason?: string) => {
    const r: hist.SnapshotReason = reason === 'import' ? 'import' : 'manual';
    return need().snapshotLocal(getProjectDir(projectId) && projectId, r, typeof label === 'string' && label.trim() ? label.trim() : undefined, true);
  });
  ipcMain.handle('history:changes', async (_, projectId: string, id: string, against: 'previous' | 'current') => {
    const s = need();
    await s.makeCaseLocal(projectId);
    return hist.changesOf(s.historyDir(projectId), String(id), against === 'current' ? { caseDir: getProjectDir(projectId) } : 'previous');
  });
  ipcMain.handle('history:file', async (_, projectId: string, id: string, file: string) => {
    const s = need();
    const r = rel(file);
    let now: string | null = null;
    try {
      now = await fs.promises.readFile(path.join(getProjectDir(projectId), r), 'utf8');
    } catch {
      now = null;
    }
    await ensureLocal(s.historyDir(projectId));
    return { snapshot: hist.readFileAt(s.historyDir(projectId), String(id), r), now };
  });
  ipcMain.handle('history:restore', async (_, projectId: string, id: string) => {
    const s = need();
    const caseDir = getProjectDir(projectId);
    await s.makeCaseLocal(projectId);
    s.snapshotNow(projectId, 'before-restore', 'Before restoring ' + id, true);
    const r = hist.restoreSnapshot(s.historyDir(projectId), caseDir, String(id));
    s.touch(projectId);
    return r;
  });

  ipcMain.handle('backup:list', async (_, projectId: string) => {
    getProjectDir(projectId);
    return bk.listBackups(need().backupDir(projectId));
  });
  ipcMain.handle('backup:create', async (_, projectId: string, reason?: string) => {
    const s = need();
    getProjectDir(projectId);
    const r: bk.BackupReason = reason === 'before-merge' ? 'before-merge' : 'manual';
    return s.backupNow(projectId, r);
  });
  ipcMain.handle('backup:delete', async (_, projectId: string, id: string) => {
    getProjectDir(projectId);
    bk.deleteBackup(need().backupDir(projectId), String(id));
  });
  ipcMain.handle('backup:reveal', async (_, projectId: string) => {
    getProjectDir(projectId);
    const dir = need().backupDir(projectId);
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
  // mode 'copy' restores as a new case; 'replace' overwrites the case after a safety backup.
  ipcMain.handle('backup:restore', async (_, projectId: string, id: string, mode: 'copy' | 'replace') => {
    const s = need();
    const dir = s.backupDir(projectId);
    await ensureLocal(dir, { skip: (file) => !file.includes(String(id)) });
    if (mode === 'replace') {
      const caseDir = getProjectDir(projectId);
      await s.backupNow(projectId, 'before-restore');
      await bk.restoreBackupInto(dir, String(id), caseDir, true);
      s.touch(projectId);
      return { id: projectId };
    }
    let newId = `${projectId}-restored`;
    for (let n = 2; fs.existsSync(getProjectDir(newId)); n++) newId = `${projectId}-restored-${n}`;
    const target = getProjectDir(newId);
    await bk.restoreBackupInto(dir, String(id), target, false);
    const pm = path.join(target, 'project.md');
    atomicWriteFileSync(pm, rewriteProjectIdentity(fs.readFileSync(pm, 'utf8'), newId, '(restored)'));
    s.touch(newId);
    return { id: newId };
  });
  ipcMain.handle('backup:getSettings', async () => normaliseBackupSettings(loadConfig().backup));
  ipcMain.handle('backup:setSettings', async (_, raw: unknown) => {
    const next = normaliseBackupSettings(raw);
    saveConfig({ backup: next });
    return next;
  });
}
