import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolManager } from '../../electron/tools';
import { deleteToolRun, listToolRuns, markToolRunAdded, saveToolRun } from '../../electron/toolRuns';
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

describe('per-case run history, rerun, and batch execution', () => {
  let caseDir: string;
  beforeEach(() => {
    caseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-case-runs-'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(caseDir, { recursive: true, force: true });
  });

  it('persists, marks added, lists newest first, and deletes run records in .trace/runs/', async () => {
    expect(await listToolRuns(caseDir)).toEqual([]);
    const rec1: any = {
      id: 'run-1',
      caseId: 'case-a',
      toolId: 'sherlock',
      toolName: 'Sherlock',
      value: 'alice',
      targets: [{ value: 'alice' }],
      startedAt: '2026-12-14T08:00:00.000Z',
      durationMs: 1200,
      outcome: 'done',
      hits: 1,
      summary: 'Finished in 1s, 1 result',
      batch: { format: 'tool:sherlock', tool: 'Sherlock', fileName: 'sherlock alice', entities: [], relationships: [], unmapped: [], warnings: [] },
    };
    const rec2: any = { ...rec1, id: 'run-2', value: 'bob', startedAt: '2026-12-14T09:00:00.000Z' };
    await saveToolRun(caseDir, rec1);
    await saveToolRun(caseDir, rec2);

    const listed = await listToolRuns(caseDir);
    expect(listed.map((r) => r.id)).toEqual(['run-2', 'run-1']);

    expect(await markToolRunAdded(caseDir, 'run-1')).toBe(true);
    expect((await listToolRuns(caseDir)).find((r) => r.id === 'run-1')?.added).toBe(true);

    expect(await deleteToolRun(caseDir, 'run-2')).toBe(true);
    expect((await listToolRuns(caseDir)).map((r) => r.id)).toEqual(['run-1']);
    await expect(saveToolRun(caseDir, { ...rec1, id: '../evil' })).rejects.toThrow(/Invalid tool run/);
  });

  it('runs a batch across selected entities, records history, marks added, and supports rerun', async () => {
    vi.resetModules();
    const saved: any[] = [];
    const run = vi.fn(async (_id: string, input: string) => ({
      ok: true,
      value: input,
      exitCode: 0,
      stdout: `[+] GitHub: https://github.com/${input}\n`,
      stderrTail: '',
      timedOut: false,
      cancelled: false,
      durationMs: 500,
      startedAt: '2026-12-14T09:10:00.000Z',
    }));

    vi.stubGlobal('window', {
      electronAPI: {
        tools: {
          status: async () => ({ python: { found: true }, platform: 'darwin', tools: [{ id: 'sherlock', installed: true, version: '0.16' }] }),
          onLog: () => () => {},
          run,
          listRuns: async () => saved,
          saveRun: async (_cid: string, rec: any) => {
            saved.unshift(rec);
            return { ok: true };
          },
          markRunAdded: async (_cid: string, rid: string) => {
            const hit = saved.find((s) => s.id === rid);
            if (hit) hit.added = true;
            return true;
          },
        },
      },
    });

    const store = await import('@/services/tools/toolStore');
    const spec = getToolSpec('sherlock')!;
    const entities: any[] = [
      { id: 'e1', type: 'account', name: '@alice', aliases: [], tags: [], attributes: {}, created_at: '', updated_at: '', markdownBody: '' },
      { id: 'e2', type: 'account', name: '@bob', aliases: [], tags: [], attributes: {}, created_at: '', updated_at: '', markdownBody: '' },
    ];

    await store.runToolBatch(
      spec,
      entities.map((e) => ({ rawInput: e.name, entity: e })),
      { caseId: 'case-batch' },
    );

    expect(run).toHaveBeenCalledTimes(2);
    const t = store.toolState(store.getToolsState(), 'sherlock');
    expect(t.result).toMatchObject({ caseId: 'case-batch', hits: 2, outcome: 'done' });
    const history = store.caseToolRuns(store.getToolsState(), 'case-batch');
    expect(history).toHaveLength(1);
    expect(history[0].targets).toHaveLength(2);

    store.markBatchAdded(t.result!.batch);
    expect(store.caseToolRuns(store.getToolsState(), 'case-batch')[0].added).toBe(true);

    await store.rerunToolRecord(history[0], entities);
    expect(run).toHaveBeenCalledTimes(4);
  });
});
