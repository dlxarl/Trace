/**
 * Reads case files without ever blocking the app. A file in a cloud folder may
 * exist only online; opening it then waits for the download, which can take
 * minutes. All waiting here happens in the background.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface RawFile {
  id: string;
  raw: string;
}
export interface RawCase {
  projectRaw: string;
  entities: RawFile[];
  relationships: RawFile[];
  sources: RawFile[];
  notes: RawFile[];
}
export interface ReadOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** Some files are still online or cannot be read. A partly read case must never be used as the whole case. */
export class CloudFilesError extends Error {
  readonly files: string[];
  constructor(files: string[]) {
    super(`${files.length} file${files.length === 1 ? '' : 's'} could not be read: ${files.slice(0, 3).join(', ')}${files.length > 3 ? '…' : ''}`);
    this.name = 'CloudFilesError';
    this.files = files;
  }
}

const SECTIONS = ['entities', 'relationships', 'sources', 'notes'] as const;
const PARALLEL = 8;

/** Older macOS replaces a file that is only online with a hidden “.name.icloud” file. */
const STUB = /^\.(.+)\.icloud$/;
const stubTarget = (name: string) => STUB.exec(name)?.[1] ?? null;
const requestDownload = (file: string) => {
  if (process.platform === 'darwin') execFile('brctl', ['download', file], () => {});
};

const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

let waiting = 0;
/** File reads that have not returned yet, including cancelled ones still stuck in the system. */
export const waitingReads = () => waiting;
function counted<T>(read: Promise<T>): Promise<T> {
  waiting++;
  return read.finally(() => {
    waiting--;
  });
}
/** Reads a text file that may first have to be downloaded. */
export const readText = (file: string, signal?: AbortSignal): Promise<string> =>
  abortable(counted(fs.promises.readFile(file, { encoding: 'utf-8', signal })), signal);

/** Rejects as soon as `signal` fires, even while the system is still waiting for a download. */
export function abortable<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

async function eachParallel<T>(items: T[], fn: (item: T, index: number) => Promise<void>, signal?: AbortSignal) {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !signal?.aborted) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await abortable(Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker)), signal);
}

/** Reads a whole case. Null when the case does not exist; throws CloudFilesError when any file cannot be read. */
export async function readCase(dir: string, { signal, onProgress }: ReadOptions = {}): Promise<RawCase | null> {
  const failed: string[] = [];
  const files: { rel: string; section: (typeof SECTIONS)[number] | null; name: string }[] = [];

  try {
    await abortable(fs.promises.lstat(path.join(dir, 'project.md')), signal);
    files.push({ rel: 'project.md', section: null, name: 'project.md' });
  } catch (e) {
    if (signal?.aborted) throw e;
    if (!missing(e)) failed.push('project.md');
    else if (await exists(path.join(dir, '.project.md.icloud'))) {
      requestDownload(path.join(dir, 'project.md'));
      failed.push('project.md');
    } else return null;
  }

  for (const section of SECTIONS) {
    let names: string[];
    try {
      names = await abortable(fs.promises.readdir(path.join(dir, section)), signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      if (!missing(e)) failed.push(`${section}/`);
      continue;
    }
    const present = new Set(names);
    for (const name of names) {
      if (name.endsWith('.md')) files.push({ rel: `${section}/${name}`, section, name });
      const online = stubTarget(name);
      if (online?.endsWith('.md') && !present.has(online)) {
        requestDownload(path.join(dir, section, online));
        failed.push(`${section}/${online}`);
      }
    }
  }

  const texts = new Array<string | null>(files.length).fill(null);
  let done = 0;
  onProgress?.(0, files.length);
  await eachParallel(
    files,
    async (f, i) => {
      try {
        texts[i] = await readText(path.join(dir, f.rel), signal);
      } catch (e) {
        if (signal?.aborted) return;
        // Deleted by another program since the folder was listed.
        if (!missing(e) || f.section === null) failed.push(f.rel);
      }
      onProgress?.(++done, files.length);
    },
    signal,
  );
  if (failed.length > 0) throw new CloudFilesError(failed.sort());

  const out: RawCase = { projectRaw: texts[0] ?? '', entities: [], relationships: [], sources: [], notes: [] };
  files.forEach((f, i) => {
    const raw = texts[i];
    if (f.section && raw !== null) out[f.section].push({ id: f.name.replace('.md', ''), raw });
  });
  return out;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fs.promises.lstat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Downloads whatever below `target` is only online, so that code which reads the
 * files afterwards does not wait. Local files are not read. Throws CloudFilesError
 * when something cannot be downloaded.
 */
export async function ensureLocal(target: string, { signal, skip }: { signal?: AbortSignal; skip?: (rel: string) => boolean } = {}): Promise<void> {
  const online: string[] = [];
  const failed: string[] = [];
  const relative = (abs: string) => path.relative(target, abs).split(path.sep).join('/') || path.basename(target);

  const look = async (abs: string, entry?: fs.Dirent): Promise<void> => {
    const rel = relative(abs);
    if (entry?.isSymbolicLink() || (entry && skip?.(rel))) return;
    try {
      if (entry && !entry.isDirectory()) {
        const stub = stubTarget(entry.name);
        if (stub && !(await exists(path.join(path.dirname(abs), stub)))) {
          requestDownload(path.join(path.dirname(abs), stub));
          failed.push(relative(path.join(path.dirname(abs), stub)));
          return;
        }
      }
      const st = await fs.promises.lstat(abs);
      if (st.isDirectory()) {
        for (const e of await fs.promises.readdir(abs, { withFileTypes: true })) await look(path.join(abs, e.name), e);
      } else if (st.isFile() && st.size > 0 && st.blocks === 0) {
        online.push(abs); // has a size but takes no space here
      }
    } catch (e) {
      if (!missing(e)) failed.push(rel);
    }
  };
  await abortable(look(target), signal);

  await eachParallel(
    online,
    async (abs) => {
      try {
        // Reading is what makes the system download the file.
        await counted(
          (async () => {
            for await (const _chunk of fs.createReadStream(abs, { signal }));
          })(),
        );
      } catch (e) {
        if (!signal?.aborted && !missing(e)) failed.push(relative(abs));
      }
    },
    signal,
  );
  if (failed.length > 0) throw new CloudFilesError(failed.sort());
}

/** Text of a small file, or null when it does not arrive in time. The download goes on in the background. */
export async function readSoon(file: string, waitMs: number): Promise<string | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  try {
    return await Promise.race([readText(file).catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

export interface CaseSummary {
  id: string;
  name: string;
  entityCount: number;
  relationshipCount: number;
  sourceCount: number;
  noteCount: number;
  updated_at: string;
}

/** Cases in the projects folder. One whose files are still online is listed by its folder name. */
export async function listCases(projectsDir: string, nameWaitMs = 8000): Promise<CaseSummary[]> {
  const dirs = (await fs.promises.readdir(projectsDir, { withFileTypes: true })).filter((e) => e.isDirectory());
  const count = async (dir: string) => {
    try {
      const ids = (await fs.promises.readdir(dir)).map((n) => stubTarget(n) ?? n).filter((n) => n.endsWith('.md'));
      return new Set(ids).size;
    } catch {
      return 0;
    }
  };
  const all = await Promise.all(
    dirs.map(async ({ name: id }): Promise<CaseSummary | null> => {
      const dir = path.join(projectsDir, id);
      const file = path.join(dir, 'project.md');
      let changed: Date;
      let online = false;
      try {
        changed = (await fs.promises.stat(file)).mtime;
      } catch (e) {
        // Not "no such case": reporting it as missing could get it replaced.
        if (!missing(e)) throw e;
        const stub = await fs.promises.stat(path.join(dir, '.project.md.icloud')).catch(() => null);
        if (!stub) return null;
        changed = stub.mtime;
        online = true;
      }
      const [raw, entityCount, relationshipCount, sourceCount, noteCount] = await Promise.all([
        online ? null : readSoon(file, nameWaitMs),
        ...SECTIONS.map((s) => count(path.join(dir, s))),
      ]);
      const name = raw?.match(/^name:\s*["']?([^"'\n\r]+)["']?/m)?.[1].trim() || id;
      return { id, name, entityCount, relationshipCount, sourceCount, noteCount, updated_at: changed.toISOString() };
    }),
  );
  return all.filter((c): c is CaseSummary => c !== null);
}

/** Runs the reads and writes of one case strictly one after another; different cases do not wait for each other. */
export function createCaseQueue() {
  const tails = new Map<string, Promise<unknown>>();
  function run<T>(id: string, work: () => T | Promise<T>): Promise<T> {
    const before = tails.get(id);
    const result = before ? before.then(work, work) : (async () => work())();
    const tail = result.catch(() => {});
    tails.set(id, tail);
    void tail.then(() => {
      if (tails.get(id) === tail) tails.delete(id);
    });
    return result;
  }
  return {
    run,
    busy: () => tails.size > 0,
    /** Resolves when everything queued so far is done. */
    drain: async () => {
      await Promise.all(tails.values());
    },
  };
}
