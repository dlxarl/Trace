import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolManager } from '../../electron/tools';
import { getToolSpec } from '@/services/tools/catalog';
import { filterLog, installProgress } from '@/services/tools/toolLog';

const out = (line: string, stream = 'stdout') => ({ line, stream });

describe('tool log', () => {
  it('picks findings and stderr', () => {
    const lines = [out('$ sherlock neo', 'info'), out('[*] Checking username neo'), out('[+] GitHub: https://github.com/neo'), out('[+] progress', 'stderr')];
    expect(filterLog('sherlock', lines, 'findings').map((l) => l.line)).toEqual(['[+] GitHub: https://github.com/neo']);
    expect(filterLog('sherlock', lines, 'stderr')).toHaveLength(1);
    expect(filterLog('dnsrecon', [out('[*] \t A example.com 93.184.216.34'), out('[*] std: Performing General Enumeration')], 'findings')).toHaveLength(1);
  });

  it('follows an installation', () => {
    const log = [out('Creating virtual environment (python3 3.12.1)…', 'info')];
    expect(installProgress([]).step).toBe(1);
    expect(installProgress(log).step).toBe(2);
    log.push(out('pip install holehe', 'info'), out('Collecting holehe'), out('  Downloading holehe-1.61.tar.gz (15 kB)'), out('Collecting httpx'));
    expect(installProgress(log)).toEqual({ step: 3, label: 'Downloading packages (2)' });
    log.push(out('Installing collected packages: httpx, holehe'));
    expect(installProgress(log).step).toBe(4);
  });
});

describe('tool state', () => {
  const run = vi.fn();
  let log: (e: { runId: string; line: string; stream: string }) => void = () => {};
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', {
      electronAPI: {
        tools: {
          status: async () => ({ python: { found: true }, platform: 'darwin', tools: [{ id: 'sherlock', installed: true, version: '0.15' }] }),
          onLog: (cb: typeof log) => ((log = cb), () => {}),
          run,
          checkUpdates: async () => ({ updates: [{ id: 'sherlock', version: '0.16' }], failed: [] }),
          update: async () => ({ ok: false, error: 'offline' }),
        },
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps a run and its case until the results are added', async () => {
    const store = await import('@/services/tools/toolStore');
    const spec = getToolSpec('sherlock')!;
    await store.refreshTools();
    let finish: (v: unknown) => void = () => {};
    run.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const running = store.runTool(spec, 'neo', { caseId: 'case-1' });
    expect(store.cardStatus(store.getToolsState(), 'sherlock')).toEqual({ kind: 'working', job: 'run' });
    void store.runTool(spec, 'other', { caseId: 'case-1' });
    expect(run).toHaveBeenCalledTimes(1);

    const { runId } = store.toolState(store.getToolsState(), 'sherlock');
    log({ runId: runId!, line: '[+] GitHub: https://github.com/neo', stream: 'stdout' });
    finish({ ok: true, value: 'neo', exitCode: 0, stdout: '[+] GitHub: https://github.com/neo\n', stderrTail: '', timedOut: false, cancelled: false, durationMs: 2000, startedAt: new Date().toISOString() });
    await running;
    const t = store.toolState(store.getToolsState(), 'sherlock');
    expect(t.log).toHaveLength(1);
    expect(t.result).toMatchObject({ caseId: 'case-1', hits: 1, outcome: 'done', summary: 'Finished in 2s, 1 result' });
    expect(store.cardStatus(store.getToolsState(), 'sherlock')).toEqual({ kind: 'results', hits: 1 });
    store.markBatchAdded(t.result!.batch);
    expect(store.cardStatus(store.getToolsState(), 'sherlock')).toEqual({ kind: 'installed', version: '0.15' });
  });

  it('shows an update, and the error when updating fails', async () => {
    const store = await import('@/services/tools/toolStore');
    await store.refreshTools();
    await store.checkToolUpdates();
    expect(store.cardStatus(store.getToolsState(), 'sherlock')).toEqual({ kind: 'update', version: '0.16' });
    await store.updateTool(getToolSpec('sherlock')!);
    expect(store.cardStatus(store.getToolsState(), 'sherlock')).toEqual({ kind: 'error', text: 'Update failed' });
    expect(store.getToolsState().updates.sherlock).toBe('0.16');
  });
});

describe.skipIf(process.platform === 'win32')('updating tools (fake pip, no network)', () => {
  let root: string;
  const marker = (id: string) => JSON.parse(fs.readFileSync(path.join(root, id, '.trace-tool.json'), 'utf8'));
  const fake = (id: string, python: string) => {
    const bin = path.join(root, id, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, id), '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'python'), `#!/bin/sh\n${python}\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(root, id, '.trace-tool.json'), JSON.stringify({ version: '1.0', extras: ['PySocks'] }));
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-upd-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('reports and installs newer versions, and survives pip errors', async () => {
    fake('sherlock', `case "$*" in *--dry-run*) echo '{"install":[{"metadata":{"version":"2.0"}}]}';; *show*) echo "Version: 2.0";; esac`);
    fake('maigret', `case "$*" in *--dry-run*) echo '{"install":[]}';; esac`);
    fake('holehe', 'exit 1');
    const mgr = new ToolManager(root);
    expect(await mgr.checkUpdates()).toEqual({ updates: [{ id: 'sherlock', version: '2.0' }], failed: ['holehe'] });
    expect(await mgr.update('sherlock', () => {})).toEqual({ ok: true });
    expect(marker('sherlock')).toMatchObject({ version: '2.0', extras: ['PySocks'] });
    expect(await mgr.update('holehe', () => {})).toMatchObject({ ok: false });
    expect(marker('holehe').version).toBe('1.0');
    expect(await mgr.update('dnstwist', () => {})).toMatchObject({ ok: false, error: 'dnstwist is not installed' });
  });
});
