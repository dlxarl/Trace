/**
 * The evidence log of a case: `evidence/log.jsonl`, one JSON object per line.
 *
 * Every entry holds the hash of the one before it, so changing, removing or
 * reordering an entry breaks the chain from there on. A line is the JSON of the
 * entry without its hash, with `"hash"` appended as the last key:
 *
 *   body = {"seq":2,…,"prev":"<hash of entry 1>"}
 *   hash = SHA-256(body)
 *   line = {"seq":2,…,"prev":"<hash of entry 1>","hash":"<hash>"}
 *
 * The chain alone cannot show that the newest entries were cut off or that the
 * whole log was rewritten. For that, the last hash has to be kept somewhere else
 * too, which is why reports and the manifest print it.
 *
 * Pure: the caller passes the SHA-256 function.
 */
export const EVIDENCE_LOG = 'evidence/log.jsonl';
export const FIRST_PREV = '0'.repeat(64);

export type LogAction = 'log-started' | 'captured' | 'imported' | 'verified';
export interface LoggedFile {
  /** Relative to the case folder: evidence/<source>/<capture>/<name>. */
  path: string;
  sha256: string;
  bytes: number;
}
export interface LogDetails {
  action: LogAction;
  source?: string;
  capture?: string;
  url?: string;
  /** Files that were added. */
  files?: LoggedFile[];
  /** Result of a check. */
  checked?: number;
  modified?: string[];
  missing?: string[];
}
export interface LogEntry extends LogDetails {
  seq: number;
  at: string;
  app: string;
  prev: string;
  hash: string;
}
export interface LogState {
  entries: LogEntry[];
  /** Hash of the last readable entry, or FIRST_PREV for an empty log. */
  head: string;
  /** Line (from 1) and reason of the first break, or null when the chain is intact. */
  problem: { line: number; reason: string } | null;
}

export type FileState = 'ok' | 'modified' | 'missing';
export interface CustodyReport {
  checkedAt: string;
  log: LogState;
  /** The log exactly as stored, so that the manifest can be checked without Trace. */
  lines: string[];
  files: (LoggedFile & { status: FileState })[];
  /** Evidence files on disk that no log entry mentions. */
  unlogged: string[];
}

type Sha256 = (text: string) => string;
const HASH_RE = /^[0-9a-f]{64}$/;

export function logLine(details: LogDetails, at: string, app: string, last: Pick<LogEntry, 'seq' | 'hash'> | undefined, sha256: Sha256): string {
  const body = JSON.stringify({ seq: (last?.seq ?? 0) + 1, at, app, ...details, prev: last?.hash ?? FIRST_PREV });
  return `${body.slice(0, -1)},"hash":"${sha256(body)}"}`;
}

const list = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** A log may come from someone else's archive, so nothing about its shape is taken for granted. */
function toEntry(raw: string): LogEntry | null {
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== 'object' || !Number.isInteger(o.seq) || typeof o.hash !== 'string' || typeof o.prev !== 'string') return null;
    return {
      seq: o.seq as number,
      at: str(o.at) ?? '',
      app: str(o.app) ?? '',
      action: (str(o.action) ?? '') as LogAction,
      source: str(o.source),
      capture: str(o.capture),
      url: str(o.url),
      files: Array.isArray(o.files)
        ? o.files.filter((f) => f && typeof f.path === 'string' && typeof f.sha256 === 'string').map((f) => ({ path: f.path, sha256: f.sha256, bytes: Number(f.bytes) || 0 }))
        : undefined,
      checked: typeof o.checked === 'number' ? o.checked : undefined,
      modified: list(o.modified),
      missing: list(o.missing),
      prev: o.prev,
      hash: o.hash,
    };
  } catch {
    return null;
  }
}

export const splitLog = (raw: string): string[] => raw.split(/\r?\n/).filter((l) => l.trim() !== '');

/** Recomputes the whole chain. */
export function checkLog(raw: string, sha256: Sha256): LogState {
  const entries: LogEntry[] = [];
  let problem: LogState['problem'] = null;
  splitLog(raw).forEach((line, i) => {
    const fail = (reason: string) => {
      problem ??= { line: i + 1, reason };
    };
    const entry = toEntry(line);
    if (!entry) return fail('the entry cannot be read');
    const previous = entries.at(-1);
    const tail = `,"hash":"${entry.hash}"}`;
    if (!HASH_RE.test(entry.hash) || !line.endsWith(tail) || sha256(`${line.slice(0, -tail.length)}}`) !== entry.hash) fail('the entry was changed');
    else if (entry.prev !== (previous?.hash ?? FIRST_PREV) || entry.seq !== (previous?.seq ?? 0) + 1) fail('an entry before it was removed, added or moved');
    entries.push(entry);
  });
  return { entries, head: entries.at(-1)?.hash ?? FIRST_PREV, problem };
}

/** Every file the log says was added, with the hash from its first mention. */
export function loggedFiles(entries: LogEntry[]): LoggedFile[] {
  const out = new Map<string, LoggedFile>();
  for (const e of entries) for (const f of e.files ?? []) if (!out.has(f.path)) out.set(f.path, f);
  return [...out.values()];
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What happened, in words, for reports. */
export function describeEntry(e: LogEntry): string {
  const files = plural(e.files?.length ?? 0, 'file');
  if (e.action === 'captured') return `Captured ${e.url ?? 'a page'} (${files})`;
  if (e.action === 'imported') return `Imported ${files} with the case`;
  if (e.action === 'log-started') return `Log started; ${files} already in the case`;
  if (e.action === 'verified') {
    const bad = [e.modified?.length ? `${e.modified.length} modified` : '', e.missing?.length ? `${e.missing.length} missing` : ''].filter(Boolean).join(', ');
    return `Checked ${plural(e.checked ?? 0, 'file')}: ${bad || 'all intact'}`;
  }
  return 'Unknown entry';
}

/** One sentence about the state of the chain, for reports and the dialog. */
export function describeChain(log: LogState): string {
  if (log.entries.length === 0 && !log.problem) return 'The case has no evidence log yet.';
  if (log.problem) return `The evidence log is broken at line ${log.problem.line}: ${log.problem.reason}.`;
  return `The evidence log is intact (${log.entries.length} ${log.entries.length === 1 ? 'entry' : 'entries'}).`;
}

export function buildManifest(project: { id: string; name: string }, custody: CustodyReport, appVersion: string) {
  return {
    trace_manifest: 1,
    case: { id: project.id, name: project.name },
    generated_at: custody.checkedAt,
    tool: `TRACE ${appVersion}`,
    log: {
      intact: custody.log.problem === null,
      problem: custody.log.problem,
      last_hash: custody.log.head,
      how_to_check: 'For each line remove the final ,"hash":"…" so that the object closes after "prev"; its SHA-256 must equal that hash, and "prev" must equal the hash of the line before (64 zeros for the first).',
      lines: custody.lines,
    },
    files: custody.files,
    files_not_in_log: custody.unlogged,
  };
}
