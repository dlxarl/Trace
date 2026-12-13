import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cloudServiceOf, detectCloudService } from '../../electron/cloudStorage';
import { CloudFilesError, createCaseQueue, ensureLocal, listCases, readCase } from '../../electron/caseReader';

describe('naming the cloud service of a folder', () => {
  const mac = { platform: 'darwin', home: '/Users/ann' };
  const win = { platform: 'win32', home: 'C:\\Users\\Ann' };

  it('knows the macOS locations', () => {
    const at = (p: string, extra = {}) => cloudServiceOf(`/Users/ann/${p}`, { ...mac, ...extra });
    expect(at('Library/Mobile Documents/com~apple~CloudDocs/trace')).toBe('iCloud');
    expect(at('Library/CloudStorage/GoogleDrive-ann@example.com/My Drive/trace')).toBe('Google Drive');
    expect(at('Library/CloudStorage/OneDrive-Personal/trace')).toBe('OneDrive');
    expect(at('Library/CloudStorage/Dropbox/trace')).toBe('Dropbox');
    expect(at('Library/CloudStorage/SomeDrive-x/trace')).toBe('SomeDrive');
    expect(at('Documents/trace')).toBeNull();
    expect(at('Documents/trace', { icloudDesktopDocuments: true })).toBe('iCloud');
    expect(at('Downloads/trace', { icloudDesktopDocuments: true })).toBeNull();
  });

  it('knows the Windows locations', () => {
    expect(cloudServiceOf('C:\\Users\\Ann\\OneDrive - Work\\Documents\\trace', win)).toBe('OneDrive');
    expect(cloudServiceOf('c:\\users\\ann\\iCloudDrive\\trace', win)).toBe('iCloud');
    expect(cloudServiceOf('G:\\My Drive\\trace', win)).toBe('Google Drive');
    expect(cloudServiceOf('D:\\Sync\\trace', { ...win, roots: [{ path: 'D:\\Sync', service: 'OneDrive' }] })).toBe('OneDrive');
    expect(cloudServiceOf('C:\\Users\\Ann\\Documents\\trace', win)).toBeNull();
  });

  it('does not guess from similar names', () => {
    expect(cloudServiceOf('/Users/ann/work/Dropbox/trace', mac)).toBeNull();
    expect(cloudServiceOf('/Users/anna/Library/Mobile Documents/x', mac)).toBeNull();
    expect(cloudServiceOf('/home/ann/Dropbox (Team)/trace', { platform: 'linux', home: '/home/ann' })).toBe('Dropbox');
  });
});

describe('reading cases in the background', () => {
  let root: string;
  const write = (rel: string, text: string) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  };
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'trace-cloud-')));
    write('projects/a/project.md', '---\nid: a\nname: "Case A"\n---\n');
    write('projects/a/entities/e1.md', 'one');
    write('projects/a/entities/e2.md', 'two');
    write('projects/a/notes/n1.md', 'note');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = () => path.join(root, 'projects/a');

  it('follows a link into a cloud folder', async () => {
    const home = path.join(root, 'home');
    fs.mkdirSync(path.join(home, 'Dropbox/trace'), { recursive: true });
    fs.symlinkSync(path.join(home, 'Dropbox/trace'), path.join(root, 'link'));
    expect(await detectCloudService(path.join(root, 'link'), {}, home, 'linux')).toBe('Dropbox');
  });

  it('reads everything and reports progress', async () => {
    const seen: number[][] = [];
    const c = await readCase(dir(), { onProgress: (d, t) => seen.push([d, t]) });
    expect(c?.entities.map((e) => [e.id, e.raw]).sort()).toEqual([['e1', 'one'], ['e2', 'two']]);
    expect(c?.notes).toHaveLength(1);
    expect(seen[0]).toEqual([0, 4]);
    expect(seen.at(-1)).toEqual([4, 4]);
    expect(await readCase(path.join(root, 'projects/none'))).toBeNull();
  });

  it('never returns a partly downloaded case', async () => {
    fs.renameSync(path.join(dir(), 'entities/e2.md'), path.join(dir(), 'entities/.e2.md.icloud'));
    await expect(readCase(dir())).rejects.toMatchObject({ name: 'CloudFilesError', files: ['entities/e2.md'] });
    await expect(ensureLocal(dir())).rejects.toBeInstanceOf(CloudFilesError);
    await expect(ensureLocal(dir(), { skip: (r) => r.startsWith('entities') })).resolves.toBeUndefined();
  });

  it('reports files that fail to download', async () => {
    const real = fs.promises.readFile;
    vi.spyOn(fs.promises, 'readFile').mockImplementation(((f: string, o: never) =>
      String(f).endsWith('e1.md') ? Promise.reject(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })) : real(f, o)) as never);
    await expect(readCase(dir())).rejects.toMatchObject({ files: ['entities/e1.md'] });
  });

  it('stays responsive and can be cancelled while a file hangs', async () => {
    const real = fs.promises.readFile;
    vi.spyOn(fs.promises, 'readFile').mockImplementation(((f: string, o: never) => (String(f).endsWith('e1.md') ? new Promise(() => {}) : real(f, o))) as never);
    const stop = new AbortController();
    const loading = readCase(dir(), { signal: stop.signal });
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    setTimeout(() => stop.abort(new Error('cancelled')), 60);
    await expect(loading).rejects.toThrow('cancelled');
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(3);
  });

  it('lists a case whose name is still downloading', async () => {
    write('projects/b/.project.md.icloud', 'stub');
    write('projects/c/readme.txt', 'not a case');
    const list = await listCases(path.join(root, 'projects'));
    expect(list.map((c) => [c.id, c.name, c.entityCount]).sort()).toEqual([['a', 'Case A', 2], ['b', 'b', 0]]);
    vi.spyOn(fs.promises, 'readFile').mockImplementation((() => new Promise(() => {})) as never);
    expect((await listCases(path.join(root, 'projects'), 20)).find((c) => c.id === 'a')?.name).toBe('a');
  });

  it('keeps the order of work on one case', async () => {
    const q = createCaseQueue();
    const log: string[] = [];
    const slow = q.run('a', () => new Promise<void>((r) => setTimeout(() => (log.push('read a'), r()), 20)));
    const write1 = q.run('a', () => void log.push('write a'));
    const failing = q.run('a', () => Promise.reject(new Error('x')));
    failing.catch(() => {});
    await q.run('b', () => void log.push('write b'));
    expect(log).toEqual(['write b']);
    await Promise.all([slow, write1]);
    await q.drain();
    expect(log).toEqual(['write b', 'read a', 'write a']);
    expect(await q.run('a', () => 1)).toBe(1);
  });
});
