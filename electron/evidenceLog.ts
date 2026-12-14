/**
 * Keeps `evidence/log.jsonl` of a case (format: src/services/evidence/custody.ts).
 * Entries are only ever added. Callers run these inside the case queue, so two
 * entries are never written at the same time.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { checkLog, loggedFiles, logLine, splitLog, EVIDENCE_LOG, type CustodyReport, type FileState, type LogDetails, type LoggedFile } from '../src/services/evidence/custody';
import { exists, readText } from './caseReader';
import { evidenceFilePaths } from './evidenceStore';

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

async function readLog(projectDir: string): Promise<string> {
  try {
    return await readText(path.join(projectDir, EVIDENCE_LOG));
  } catch (e) {
    if (missing(e)) return '';
    throw e;
  }
}

/** Hashes a file piece by piece, so large captures do not freeze the app. Null when it does not exist. */
async function hashFile(file: string): Promise<{ sha256: string; bytes: number } | null> {
  try {
    if (!(await fs.promises.lstat(file)).isFile()) return null;
    const hash = createHash('sha256');
    let bytes = 0;
    for await (const chunk of fs.createReadStream(file)) {
      hash.update(chunk as Buffer);
      bytes += (chunk as Buffer).length;
    }
    return { sha256: hash.digest('hex'), bytes };
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
}

async function hashAll(projectDir: string, paths: string[]): Promise<LoggedFile[]> {
  const out: LoggedFile[] = [];
  for (const p of paths) {
    const h = await hashFile(path.join(projectDir, p));
    if (h) out.push({ path: p, ...h });
  }
  return out;
}

/** Adds one entry. A log that starts late first records the evidence that was already there. */
export async function appendEvidenceLog(projectDir: string, details: LogDetails, app: string, now = new Date()): Promise<void> {
  // Never bring back the folder of a case that was locked or removed in the meantime.
  if (!(await exists(path.join(projectDir, 'project.md')))) throw new Error('The case is locked or was removed.');
  const raw = await readLog(projectDir);
  const { entries } = checkLog(raw, sha256);
  let last = entries.at(-1);
  const lines: string[] = [];
  const add = (d: LogDetails) => {
    const line = logLine(d, now.toISOString(), app, last, sha256);
    last = JSON.parse(line);
    lines.push(line);
  };
  if (raw.trim() === '') {
    const own = new Set(details.files?.map((f) => f.path));
    const before = await hashAll(projectDir, evidenceFilePaths(projectDir).filter((p) => !own.has(p)));
    if (before.length > 0) add({ action: 'log-started', files: before });
  }
  add(details);
  const file = path.join(projectDir, EVIDENCE_LOG);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  // A line cut short by a crash stays as it is and is reported by the check.
  await fs.promises.appendFile(file, `${raw && !raw.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`, 'utf8');
}

/** Records a new capture: the hashes taken when it was written, plus its capture.json. */
export async function logCapture(projectDir: string, source: string, capture: { id: string; url: string; files: { name: string; sha256: string; bytes: number }[] }, app: string): Promise<void> {
  const base = `evidence/${source}/${capture.id}`;
  const files = [...capture.files.map((f) => ({ path: `${base}/${f.name}`, sha256: f.sha256, bytes: f.bytes })), ...(await hashAll(projectDir, [`${base}/capture.json`]))];
  await appendEvidenceLog(projectDir, { action: 'captured', source, capture: capture.id, url: capture.url, files }, app);
}

/** Records files that were just restored from an archive. */
export async function logImport(projectDir: string, paths: string[], app: string): Promise<void> {
  if (paths.length > 0) await appendEvidenceLog(projectDir, { action: 'imported', files: await hashAll(projectDir, paths) }, app);
}

/** Checks the chain and re-hashes every file it mentions, then records that the check took place. */
export async function checkCustody(projectDir: string, app: string, now = new Date()): Promise<CustodyReport> {
  const onDisk = evidenceFilePaths(projectDir);
  if (onDisk.length > 0 && (await readLog(projectDir)).trim() === '') {
    await appendEvidenceLog(projectDir, { action: 'log-started', files: await hashAll(projectDir, onDisk) }, app, now);
  }
  const known = loggedFiles(checkLog(await readLog(projectDir), sha256).entries);
  const allowed = new Set(onDisk);
  const files: CustodyReport['files'] = [];
  for (const f of known) {
    // Paths come from the log; only real evidence files of this case are opened.
    const h = allowed.has(f.path) ? await hashFile(path.join(projectDir, f.path)) : null;
    const status: FileState = !h ? 'missing' : h.sha256 === f.sha256 ? 'ok' : 'modified';
    files.push({ ...f, status });
  }
  if (known.length > 0) {
    const bad = (s: FileState) => files.filter((f) => f.status === s).map((f) => f.path);
    await appendEvidenceLog(projectDir, { action: 'verified', checked: files.length, modified: bad('modified'), missing: bad('missing') }, app, now);
  }
  const raw = await readLog(projectDir);
  const logged = new Set(known.map((f) => f.path));
  return { checkedAt: now.toISOString(), log: checkLog(raw, sha256), lines: splitLog(raw), files, unlogged: onDisk.filter((p) => !logged.has(p)) };
}
