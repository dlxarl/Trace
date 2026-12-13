/**
 * State of the external tools: what is installed, what is running, logs and
 * results. It lives outside the Tools view, so a run of several minutes goes on
 * and keeps its result while the user works in other tabs.
 */
import { useSyncExternalStore } from 'react';
import type { Entity } from '@/types';
import type { ImportBatch } from '@/services/import/types';
import { TOOL_CATALOG, normaliseToolInput, type ToolSpec } from './catalog';
import { toolOutputToBatch } from './parsers';
import type { LogLine } from './toolLog';

type ToolsApi = NonNullable<NonNullable<Window['electronAPI']>['tools']>;
export type ToolsStatus = Awaited<ReturnType<ToolsApi['status']>>;
export type ToolJob = 'install' | 'update' | 'uninstall' | 'run';

export interface RunResult {
  /** The case the tool was run for: its results must not end up in another one. */
  caseId?: string;
  value: string;
  batch: ImportBatch;
  hits: number;
  summary: string;
  /** Finished normally, stopped early (cancelled, time limit), or ended with an error code. */
  outcome: 'done' | 'stopped' | 'failed';
  added?: boolean;
}

export interface ToolState {
  job?: ToolJob;
  startedAt?: number;
  runId?: string;
  log: LogLine[];
  logOf?: 'install' | 'run';
  error?: { during: ToolJob; message: string };
  result?: RunResult;
}

export interface ToolsState {
  status: ToolsStatus | null;
  tools: Record<string, ToolState>;
  python: { busy: boolean; error: string; log: LogLine[] };
  /** Newer version per tool, known only after the user asked to check. */
  updates: Record<string, string>;
  updateCheck: { busy: boolean; error: string; checkedAt?: number };
}

const MAX_LOG = 2000;
const IDLE: ToolState = { log: [] };

let state: ToolsState = {
  status: null,
  tools: {},
  python: { busy: false, error: '', log: [] },
  updates: {},
  updateCheck: { busy: false, error: '' },
};
const listeners = new Set<() => void>();

function set(patch: Partial<ToolsState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function patchTool(id: string, patch: Partial<ToolState>) {
  set({ tools: { ...state.tools, [id]: { ...(state.tools[id] ?? IDLE), ...patch } } });
}

const api = () => window.electronAPI?.tools;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Tools can print hundreds of lines a second; collect them and update the screen ten times a second.
let pending: { runId: string; line: LogLine }[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
function flushLogs() {
  clearTimeout(flushTimer);
  flushTimer = undefined;
  if (pending.length === 0) return;
  const added = new Map<string, LogLine[]>();
  for (const p of pending) added.set(p.runId, [...(added.get(p.runId) ?? []), p.line]);
  pending = [];
  const merge = (old: LogLine[], more: LogLine[]) => [...old, ...more].slice(-MAX_LOG);
  const tools = { ...state.tools };
  let python = state.python;
  for (const [runId, lines] of added) {
    if (runId === 'install:python') {
      python = { ...python, log: merge(python.log, lines) };
      continue;
    }
    const id = runId.startsWith('install:') ? runId.slice(8) : Object.keys(tools).find((t) => tools[t].runId === runId);
    if (id && tools[id]) tools[id] = { ...tools[id], log: merge(tools[id].log, lines) };
  }
  set({ tools, python });
}

let listening = false;
function listen() {
  const a = api();
  if (!a || listening) return;
  listening = true;
  a.onLog(({ runId, line, stream }) => {
    pending.push({ runId, line: { line, stream } });
    flushTimer ??= setTimeout(flushLogs, 100);
  });
}

export async function refreshTools() {
  const a = api();
  if (!a) return;
  listen();
  set({ status: await a.status() });
}

const busy = (id: string) => !!state.tools[id]?.job;

async function setUp(spec: ToolSpec, job: 'install' | 'update') {
  const a = api();
  if (!a || busy(spec.id)) return;
  listen();
  patchTool(spec.id, { job, startedAt: Date.now(), log: [], logOf: 'install', error: undefined, runId: undefined });
  let r: { ok: boolean; error?: string };
  try {
    r = await (job === 'install' ? a.install(spec.id) : a.update(spec.id));
  } catch (e) {
    r = { ok: false, error: messageOf(e) };
  }
  flushLogs();
  await refreshTools().catch(() => {});
  if (r.ok) {
    const { [spec.id]: _done, ...updates } = state.updates;
    set({ updates });
  }
  patchTool(spec.id, { job: undefined, error: r.ok ? undefined : { during: job, message: r.error || 'Something went wrong. See the log.' } });
}
export const installTool = (spec: ToolSpec) => setUp(spec, 'install');
export const updateTool = (spec: ToolSpec) => setUp(spec, 'update');

export async function uninstallTool(spec: ToolSpec) {
  const a = api();
  if (!a || busy(spec.id)) return;
  patchTool(spec.id, { job: 'uninstall', error: undefined });
  let r: { ok: boolean; error?: string };
  try {
    r = await a.uninstall(spec.id);
  } catch (e) {
    r = { ok: false, error: messageOf(e) };
  }
  await refreshTools().catch(() => {});
  const { [spec.id]: _gone, ...updates } = state.updates;
  set({ updates });
  patchTool(spec.id, { job: undefined, log: r.ok ? [] : (state.tools[spec.id]?.log ?? []), error: r.ok ? undefined : { during: 'uninstall', message: r.error || 'Uninstall failed' } });
}

export async function installPython() {
  const a = api();
  if (!a || state.python.busy) return;
  listen();
  set({ python: { busy: true, error: '', log: [] } });
  let error = '';
  try {
    const r = await a.installPython();
    if (!r.ok) error = r.error || 'Python installation failed';
  } catch (e) {
    error = messageOf(e);
  }
  flushLogs();
  set({ python: { ...state.python, busy: false, error } });
  await refreshTools().catch(() => {});
}

export async function checkToolUpdates() {
  const a = api();
  if (!a || state.updateCheck.busy) return;
  set({ updateCheck: { ...state.updateCheck, busy: true, error: '' } });
  try {
    const r = await a.checkUpdates();
    set({
      updates: Object.fromEntries(r.updates.map((u) => [u.id, u.version])),
      updateCheck: {
        busy: false,
        checkedAt: Date.now(),
        error: r.failed.length > 0 ? `Could not check ${r.failed.map((id) => TOOL_CATALOG.find((t) => t.id === id)?.name ?? id).join(', ')}` : '',
      },
    });
  } catch (e) {
    set({ updateCheck: { ...state.updateCheck, busy: false, error: messageOf(e) } });
  }
}

export async function runTool(spec: ToolSpec, rawInput: string, opts: { target?: Entity; caseId?: string }) {
  const a = api();
  if (!a || busy(spec.id)) return;
  const input = normaliseToolInput(spec.input.kind, rawInput);
  if (!input.ok) {
    patchTool(spec.id, { error: { during: 'run', message: input.error } });
    return;
  }
  listen();
  const runId = `run-${spec.id}-${Date.now().toString(36)}`;
  patchTool(spec.id, { job: 'run', startedAt: Date.now(), runId, log: [], logOf: 'run', error: undefined, result: undefined });
  let r: Awaited<ReturnType<ToolsApi['run']>>;
  try {
    r = await a.run(spec.id, input.value, runId);
  } catch (e) {
    r = { ok: false, error: messageOf(e) };
  }
  flushLogs();
  if (!r.ok) {
    patchTool(spec.id, { job: undefined, error: { during: 'run', message: r.error } });
    return;
  }
  const { target, caseId } = opts;
  const batch = toolOutputToBatch(spec, { value: r.value, entity: target ? { type: target.type, name: target.name } : undefined }, r.stdout, new Date(r.startedAt));
  const hits = batch.entities.length - 1;
  const secs = Math.round(r.durationMs / 1000);
  const found = `${hits} result${hits === 1 ? '' : 's'}`;
  const outcome: RunResult['outcome'] = r.cancelled || r.timedOut ? 'stopped' : r.exitCode === 0 ? 'done' : 'failed';
  const summary = r.cancelled
    ? `Cancelled after ${secs}s, ${found} so far`
    : r.timedOut
      ? `Stopped at the ${spec.timeoutSec}s limit, ${found} so far`
      : r.exitCode === 0
        ? `Finished in ${secs}s, ${found}`
        : `Exited with code ${r.exitCode} after ${secs}s, ${found}`;
  patchTool(spec.id, { job: undefined, result: { caseId, value: r.value, batch, hits, summary, outcome } });
}

export async function cancelTool(spec: ToolSpec) {
  const id = state.tools[spec.id]?.runId;
  if (id) await api()?.cancel(id);
}

/** Remembers that a run's results were added, so they are not added twice by accident. */
export function markBatchAdded(batch: ImportBatch) {
  for (const [id, t] of Object.entries(state.tools)) if (t.result?.batch === batch) patchTool(id, { result: { ...t.result, added: true } });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const getToolsState = () => state;
export const useTools = () => useSyncExternalStore(subscribe, getToolsState);
export const toolState = (s: ToolsState, id: string): ToolState => s.tools[id] ?? IDLE;

export type CardStatus =
  | { kind: 'working'; job: ToolJob }
  | { kind: 'error'; text: string }
  | { kind: 'results'; hits: number }
  | { kind: 'update'; version: string }
  | { kind: 'installed'; version?: string }
  | { kind: 'absent' };

/** The one thing about a tool that matters most right now. */
export function cardStatus(s: ToolsState, id: string): CardStatus {
  const t = toolState(s, id);
  const here = s.status?.tools.find((x) => x.id === id);
  if (t.job) return { kind: 'working', job: t.job };
  if (t.error) return { kind: 'error', text: { install: 'Installation failed', update: 'Update failed', uninstall: 'Uninstall failed', run: 'Run failed' }[t.error.during] };
  if (t.result?.outcome === 'failed' && t.result.hits === 0) return { kind: 'error', text: 'Run failed' };
  if (t.result && t.result.hits > 0 && !t.result.added) return { kind: 'results', hits: t.result.hits };
  if (here?.installed && s.updates[id]) return { kind: 'update', version: s.updates[id] };
  if (here?.installed) return { kind: 'installed', version: here.version };
  return { kind: 'absent' };
}
