/**
 * State of the external tools: what is installed, what is running, logs,
 * per-case run history, reruns, and batch execution across selected entities.
 * Lives outside the Tools view so long runs continue while the user works in
 * other tabs.
 */
import { useSyncExternalStore } from 'react';
import type { Entity, EntityType } from '@/types';
import type { ImportBatch } from '@/services/import/types';
import { TOOL_CATALOG, getToolSpec, isSystemTool, normaliseToolInput, type ToolId, type ToolSpec } from './catalog';
import { countBatchHits, mergeImportBatches, toolOutputToBatch } from './parsers';
import type { LogLine } from './toolLog';

type ToolsApi = NonNullable<NonNullable<Window['electronAPI']>['tools']>;
export type ToolsStatus = Awaited<ReturnType<ToolsApi['status']>>;
export type ToolJob = 'install' | 'update' | 'uninstall' | 'run';

export interface ToolRunTarget {
  value: string;
  entityId?: string;
  entityName?: string;
  entityType?: EntityType;
}

export interface ToolRunRecord {
  id: string;
  caseId: string;
  toolId: ToolId;
  toolName: string;
  /** Display value (single input, or e.g. "3 entities" / comma list for batch runs). */
  value: string;
  targets: ToolRunTarget[];
  startedAt: string;
  durationMs: number;
  outcome: 'done' | 'stopped' | 'failed';
  hits: number;
  summary: string;
  added?: boolean;
  batch: ImportBatch;
}

export interface RunResult {
  /** Saved run record id if persisted to a case. */
  recordId?: string;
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
  batchProgress?: { current: number; total: number; label: string };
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
  /** Per-case historical tool runs (loaded from `<case>/.trace/runs/`). */
  runsByCase: Record<string, ToolRunRecord[]>;
}

const MAX_LOG = 2000;
const MAX_HISTORY = 100;
const IDLE: ToolState = { log: [] };

let state: ToolsState = {
  status: null,
  tools: {},
  python: { busy: false, error: '', log: [] },
  updates: {},
  updateCheck: { busy: false, error: '' },
  runsByCase: {},
};
const listeners = new Set<() => void>();
/** Cancelled batch tool ids so multi-entity loops stop immediately on cancelTool. */
const cancelledTools = new Set<string>();

function set(patch: Partial<ToolsState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function patchTool(id: string, patch: Partial<ToolState>) {
  set({ tools: { ...state.tools, [id]: { ...(state.tools[id] ?? IDLE), ...patch } } });
}
function appendToolLog(id: string, line: LogLine) {
  const cur = state.tools[id] ?? IDLE;
  patchTool(id, { log: [...cur.log, line].slice(-MAX_LOG) });
}

const api = () => (typeof window !== 'undefined' ? window.electronAPI?.tools : undefined);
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

export async function pickToolFile(): Promise<string | null> {
  return (await api()?.pickFile?.()) ?? null;
}

const busy = (id: string) => !!state.tools[id]?.job;

async function setUp(spec: ToolSpec, job: 'install' | 'update') {
  const a = api();
  if (!a || busy(spec.id) || isSystemTool(spec)) return;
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
  if (!a || busy(spec.id) || isSystemTool(spec)) return;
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
  patchTool(spec.id, {
    job: undefined,
    log: r.ok ? [] : (state.tools[spec.id]?.log ?? []),
    error: r.ok ? undefined : { during: 'uninstall', message: r.error || 'Uninstall failed' },
  });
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
        error:
          r.failed.length > 0
            ? `Could not check ${r.failed.map((id) => TOOL_CATALOG.find((t) => t.id === id)?.name ?? id).join(', ')}`
            : '',
      },
    });
  } catch (e) {
    set({ updateCheck: { ...state.updateCheck, busy: false, error: messageOf(e) } });
  }
}

// ── Per-case run history ────────────────────────────────────────────────────

export async function loadCaseToolRuns(caseId: string): Promise<ToolRunRecord[]> {
  if (!caseId) return [];
  const a = api();
  if (!a?.listRuns) return state.runsByCase[caseId] ?? [];
  try {
    const runs = (await a.listRuns(caseId)) as ToolRunRecord[];
    set({ runsByCase: { ...state.runsByCase, [caseId]: runs } });
    return runs;
  } catch {
    return state.runsByCase[caseId] ?? [];
  }
}

async function recordRunInHistory(record: ToolRunRecord) {
  const list = [record, ...(state.runsByCase[record.caseId] ?? []).filter((r) => r.id !== record.id)].slice(0, MAX_HISTORY);
  set({ runsByCase: { ...state.runsByCase, [record.caseId]: list } });
  try {
    await api()?.saveRun?.(record.caseId, record);
  } catch {
    /* in-memory copy remains available for the session */
  }
}

export async function deleteCaseToolRun(caseId: string, runId: string) {
  const next = (state.runsByCase[caseId] ?? []).filter((r) => r.id !== runId);
  set({ runsByCase: { ...state.runsByCase, [caseId]: next } });
  try {
    await api()?.deleteRun?.(caseId, runId);
  } catch {
    /* ignore */
  }
}

/** Resolves a natural input string from a case entity (e.g. phone/email/url attribute fallback when the entity's display name is a person's name). */
export function entityInputForTool(spec: ToolSpec, entity: Entity): string {
  const rawName = entity.name.replace(/^@/, '').trim();
  const direct = normaliseToolInput(spec.input.kind, rawName);
  if (direct.ok) return direct.value;

  const attrs = entity.attributes || {};
  const attrKeys: string[] =
    spec.input.kind === 'username'
      ? ['username', 'handle', 'login', 'screen_name']
      : spec.input.kind === 'email'
        ? ['email', 'e-mail']
        : spec.input.kind === 'phone'
          ? ['phone', 'tel', 'mobile']
          : spec.input.kind === 'file'
            ? ['path', 'file_path', 'file', 'local_path']
            : ['domain', 'hostname', 'url', 'ip', 'address'];

  for (const k of attrKeys) {
    const val = attrs[k];
    if (typeof val === 'string' && val.trim()) {
      const n = normaliseToolInput(spec.input.kind, val);
      if (n.ok) return n.value;
    }
  }
  for (const alias of entity.aliases || []) {
    const n = normaliseToolInput(spec.input.kind, alias);
    if (n.ok) return n.value;
  }
  return rawName;
}

// ── Single & Batch Execution ────────────────────────────────────────────────

export async function runTool(spec: ToolSpec, rawInput: string, opts: { target?: Entity; caseId?: string }) {
  const a = api();
  if (!a || busy(spec.id)) return;
  const input = normaliseToolInput(spec.input.kind, rawInput);
  if (!input.ok) {
    patchTool(spec.id, { error: { during: 'run', message: input.error } });
    return;
  }
  cancelledTools.delete(spec.id);
  listen();
  const runId = `run-${spec.id}-${Date.now().toString(36)}`;
  patchTool(spec.id, {
    job: 'run',
    startedAt: Date.now(),
    runId,
    batchProgress: undefined,
    log: [],
    logOf: 'run',
    error: undefined,
    result: undefined,
  });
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
  const batch = toolOutputToBatch(
    spec,
    { value: r.value, entity: target ? { type: target.type, name: target.name } : undefined },
    r.stdout,
    new Date(r.startedAt),
  );
  const hits = countBatchHits(spec, batch, !!target);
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

  let recordId: string | undefined;
  if (caseId) {
    recordId = runId;
    await recordRunInHistory({
      id: recordId,
      caseId,
      toolId: spec.id,
      toolName: spec.name,
      value: r.value,
      targets: [
        {
          value: r.value,
          entityId: target?.id,
          entityName: target?.name,
          entityType: target?.type,
        },
      ],
      startedAt: r.startedAt,
      durationMs: r.durationMs,
      outcome,
      hits,
      summary,
      batch,
    });
  }

  patchTool(spec.id, { job: undefined, result: { recordId, caseId, value: r.value, batch, hits, summary, outcome } });
}

/**
 * Runs a tool sequentially across multiple selected entities/inputs, combines
 * all discovered records into one reviewable ImportBatch, and saves the batch
 * run to the case's run history.
 */
export async function runToolBatch(
  spec: ToolSpec,
  items: { rawInput: string; entity?: Entity }[],
  opts: { caseId?: string },
) {
  const a = api();
  if (!a || busy(spec.id) || items.length === 0) return;
  if (items.length === 1) {
    await runTool(spec, items[0].rawInput, { target: items[0].entity, caseId: opts.caseId });
    return;
  }

  const valid: { value: string; entity?: Entity }[] = [];
  const skippedWarnings: string[] = [];
  const seenValues = new Set<string>();

  for (const it of items) {
    const parsed = normaliseToolInput(spec.input.kind, it.rawInput);
    if (!parsed.ok) {
      skippedWarnings.push(`Skipped “${it.entity?.name ?? it.rawInput}”: ${parsed.error}`);
      continue;
    }
    const dedup = `${it.entity?.id ?? ''}|${parsed.value}`;
    if (seenValues.has(dedup)) continue;
    seenValues.add(dedup);
    valid.push({ value: parsed.value, entity: it.entity });
  }

  if (valid.length === 0) {
    patchTool(spec.id, {
      error: { during: 'run', message: skippedWarnings[0] || `None of the selected entities have a valid ${spec.input.label.toLowerCase()}.` },
    });
    return;
  }

  cancelledTools.delete(spec.id);
  listen();
  const batchStarted = Date.now();
  const batchStartedIso = new Date(batchStarted).toISOString();
  const recordId = `batch-${spec.id}-${batchStarted.toString(36)}`;

  patchTool(spec.id, {
    job: 'run',
    startedAt: batchStarted,
    runId: undefined,
    batchProgress: { current: 1, total: valid.length, label: valid[0].value },
    log: skippedWarnings.map((w) => ({ line: w, stream: 'info' })),
    logOf: 'run',
    error: undefined,
    result: undefined,
  });

  const subBatches: ImportBatch[] = [];
  let totalHits = 0;
  let stopped = false;
  let failures = 0;
  let firstFatalError = '';

  for (let i = 0; i < valid.length; i++) {
    if (cancelledTools.has(spec.id)) {
      stopped = true;
      break;
    }
    const target = valid[i];
    const subRunId = `run-${spec.id}-${Date.now().toString(36)}-${i}`;
    appendToolLog(spec.id, {
      line: `[${i + 1}/${valid.length}] Running ${spec.name} on ${target.entity ? `${target.entity.name} (${target.value})` : target.value}…`,
      stream: 'info',
    });
    patchTool(spec.id, {
      runId: subRunId,
      batchProgress: { current: i + 1, total: valid.length, label: target.entity?.name ?? target.value },
    });

    let r: Awaited<ReturnType<ToolsApi['run']>>;
    try {
      r = await a.run(spec.id, target.value, subRunId);
    } catch (e) {
      r = { ok: false, error: messageOf(e) };
    }
    flushLogs();

    if (!r.ok) {
      failures++;
      if (!firstFatalError) firstFatalError = r.error;
      appendToolLog(spec.id, { line: `[${i + 1}/${valid.length}] Error: ${r.error}`, stream: 'stderr' });
      continue;
    }

    const sub = toolOutputToBatch(
      spec,
      { value: r.value, entity: target.entity ? { type: target.entity.type, name: target.entity.name } : undefined },
      r.stdout,
      new Date(r.startedAt),
    );
    subBatches.push(sub);
    totalHits += countBatchHits(spec, sub, !!target.entity);

    if (r.cancelled || cancelledTools.has(spec.id)) {
      stopped = true;
      break;
    }
    if (r.timedOut) stopped = true;
    else if (r.exitCode !== 0) failures++;
  }

  cancelledTools.delete(spec.id);

  if (subBatches.length === 0 && firstFatalError) {
    patchTool(spec.id, { job: undefined, batchProgress: undefined, error: { during: 'run', message: firstFatalError } });
    return;
  }

  const label = `${spec.name} (${valid.length} entities)`;
  const combined = mergeImportBatches(spec, subBatches, label);
  if (skippedWarnings.length > 0) combined.warnings.unshift(...skippedWarnings);

  const durationMs = Date.now() - batchStarted;
  const secs = Math.round(durationMs / 1000);
  const found = `${totalHits} result${totalHits === 1 ? '' : 's'}`;
  const outcome: RunResult['outcome'] = stopped ? 'stopped' : failures === valid.length ? 'failed' : 'done';
  const displayValue =
    valid.length <= 2
      ? valid.map((v) => v.value).join(', ')
      : `${valid[0].value}, ${valid[1].value} +${valid.length - 2} more`;
  const summary = stopped
    ? `Stopped after ${subBatches.length} of ${valid.length} targets (${secs}s), ${found}`
    : `Ran on ${valid.length} targets in ${secs}s, ${found}${failures > 0 ? ` (${failures} failed)` : ''}`;

  if (opts.caseId) {
    await recordRunInHistory({
      id: recordId,
      caseId: opts.caseId,
      toolId: spec.id,
      toolName: spec.name,
      value: displayValue,
      targets: valid.map((v) => ({
        value: v.value,
        entityId: v.entity?.id,
        entityName: v.entity?.name,
        entityType: v.entity?.type,
      })),
      startedAt: batchStartedIso,
      durationMs,
      outcome,
      hits: totalHits,
      summary,
      batch: combined,
    });
  }

  patchTool(spec.id, {
    job: undefined,
    batchProgress: undefined,
    result: {
      recordId: opts.caseId ? recordId : undefined,
      caseId: opts.caseId,
      value: displayValue,
      batch: combined,
      hits: totalHits,
      summary,
      outcome,
    },
  });
}

/** Re-runs a past single or batch run record against the open case. */
export async function rerunToolRecord(record: ToolRunRecord, caseEntities: Entity[] = []) {
  const spec = getToolSpec(record.toolId);
  if (!spec || busy(spec.id)) return;
  const byId = new Map(caseEntities.map((e) => [e.id, e]));
  if (record.targets.length <= 1) {
    const t = record.targets[0];
    const ent = t?.entityId ? byId.get(t.entityId) : undefined;
    await runTool(spec, t?.value ?? record.value, { target: ent, caseId: record.caseId });
    return;
  }
  await runToolBatch(
    spec,
    record.targets.map((t) => ({
      rawInput: t.value,
      entity: t.entityId ? byId.get(t.entityId) : undefined,
    })),
    { caseId: record.caseId },
  );
}

export async function cancelTool(spec: ToolSpec) {
  cancelledTools.add(spec.id);
  const id = state.tools[spec.id]?.runId;
  if (id) await api()?.cancel(id);
}

/** Remembers that a run's results were added, so they are not added twice by accident. */
export function markBatchAdded(batch: ImportBatch) {
  for (const [id, t] of Object.entries(state.tools)) {
    if (t.result?.batch === batch) {
      patchTool(id, { result: { ...t.result, added: true } });
    }
  }
  for (const [caseId, list] of Object.entries(state.runsByCase)) {
    const hit = list.find((r) => r.batch === batch);
    if (hit && !hit.added) {
      const updated = list.map((r) => (r.id === hit.id ? { ...r, added: true } : r));
      set({ runsByCase: { ...state.runsByCase, [caseId]: updated } });
      void api()?.markRunAdded?.(caseId, hit.id);
    }
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const getToolsState = () => state;
export const useTools = () => useSyncExternalStore(subscribe, getToolsState);
export const toolState = (s: ToolsState, id: string): ToolState => s.tools[id] ?? IDLE;
export const caseToolRuns = (s: ToolsState, caseId?: string): ToolRunRecord[] => (caseId ? (s.runsByCase[caseId] ?? []) : []);

export type CardStatus =
  | { kind: 'working'; job: ToolJob }
  | { kind: 'error'; text: string }
  | { kind: 'results'; hits: number }
  | { kind: 'update'; version: string }
  | { kind: 'installed'; version?: string; system?: boolean }
  | { kind: 'absent'; system?: boolean; installHint?: string };

/** The one thing about a tool that matters most right now. */
export function cardStatus(s: ToolsState, id: string): CardStatus {
  const t = toolState(s, id);
  const spec = getToolSpec(id);
  const sys = spec ? isSystemTool(spec) : false;
  const here = s.status?.tools.find((x) => x.id === id);
  if (t.job) return { kind: 'working', job: t.job };
  if (t.error) {
    return {
      kind: 'error',
      text: { install: 'Installation failed', update: 'Update failed', uninstall: 'Uninstall failed', run: 'Run failed' }[t.error.during],
    };
  }
  if (t.result?.outcome === 'failed' && t.result.hits === 0) return { kind: 'error', text: 'Run failed' };
  if (t.result && t.result.hits > 0 && !t.result.added) return { kind: 'results', hits: t.result.hits };
  if (here?.installed && !sys && s.updates[id]) return { kind: 'update', version: s.updates[id] };
  if (here?.installed) return { kind: 'installed', version: here.version, system: sys || here.system };
  return { kind: 'absent', system: sys || here?.system, installHint: here?.installHint };
}
