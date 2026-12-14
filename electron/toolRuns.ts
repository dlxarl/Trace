/**
 * Per-case tool run history stored in `<caseDir>/.trace/runs/<runId>.json`.
 *
 * - Never uses synchronous filesystem calls: cases may live in cloud-synced
 *   folders (iCloud, Google Drive, OneDrive), so reads go through `readText`
 *   from `caseReader.ts` and writes use `fs.promises`.
 * - Stored inside the case directory so locking a case (`vault.ts`) encrypts
 *   its run history alongside the case records and leaves no plaintext behind.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readText } from './caseReader';
import type { ToolRunRecord } from '../src/services/tools/toolStore';

const RUN_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const MAX_RUNS_PER_CASE = 100;

function runsDir(caseDir: string): string {
  return path.join(caseDir, '.trace', 'runs');
}

function runFilePath(caseDir: string, runId: string): string {
  if (!RUN_ID_RE.test(runId)) {
    throw new Error('Invalid tool run identifier');
  }
  const dir = path.resolve(runsDir(caseDir));
  const file = path.resolve(dir, `${runId}.json`);
  if (!file.startsWith(dir + path.sep)) {
    throw new Error('Access denied: invalid run path');
  }
  return file;
}

const isMissing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = `${filePath}.tmp.${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await fs.promises.writeFile(tmp, JSON.stringify(value, null, 2), 'utf-8');
  await fs.promises.rename(tmp, filePath);
}

/** Lists saved tool runs for a case, newest first. */
export async function listToolRuns(caseDir: string): Promise<ToolRunRecord[]> {
  const dir = runsDir(caseDir);
  let entries: string[];
  try {
    entries = await fs.promises.readdir(dir);
  } catch (e) {
    if (isMissing(e)) return [];
    throw e;
  }

  const jsonFiles = entries.filter((n) => n.endsWith('.json') && RUN_ID_RE.test(n.slice(0, -5)));
  const records = await Promise.all(
    jsonFiles.map(async (name): Promise<ToolRunRecord | null> => {
      try {
        const raw = await readText(path.join(dir, name));
        const parsed = JSON.parse(raw) as ToolRunRecord;
        if (!parsed || typeof parsed !== 'object' || !RUN_ID_RE.test(String(parsed.id || ''))) return null;
        return parsed;
      } catch {
        return null;
      }
    }),
  );

  return records
    .filter((r): r is ToolRunRecord => r !== null)
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')))
    .slice(0, MAX_RUNS_PER_CASE);
}

/** Saves a tool run record and prunes older runs beyond MAX_RUNS_PER_CASE. */
export async function saveToolRun(caseDir: string, record: ToolRunRecord): Promise<void> {
  const file = runFilePath(caseDir, record.id);
  await atomicWriteJson(file, record);

  // Prune oldest records if over the cap
  const all = await listToolRuns(caseDir).catch(() => []);
  if (all.length >= MAX_RUNS_PER_CASE) {
    const keepIds = new Set(all.slice(0, MAX_RUNS_PER_CASE).map((r) => `${r.id}.json`));
    const dir = runsDir(caseDir);
    const names = await fs.promises.readdir(dir).catch(() => []);
    await Promise.all(
      names
        .filter((n) => n.endsWith('.json') && !keepIds.has(n))
        .map((n) => fs.promises.unlink(path.join(dir, n)).catch(() => {})),
    );
  }
}

/** Marks an existing run record as added to the case. */
export async function markToolRunAdded(caseDir: string, runId: string): Promise<boolean> {
  const file = runFilePath(caseDir, runId);
  try {
    const raw = await readText(file);
    const parsed = JSON.parse(raw) as ToolRunRecord;
    await atomicWriteJson(file, { ...parsed, added: true });
    return true;
  } catch (e) {
    if (isMissing(e)) return false;
    throw e;
  }
}

/** Deletes a single run record from a case's history. */
export async function deleteToolRun(caseDir: string, runId: string): Promise<boolean> {
  const file = runFilePath(caseDir, runId);
  try {
    await fs.promises.unlink(file);
    return true;
  } catch (e) {
    if (isMissing(e)) return false;
    throw e;
  }
}
