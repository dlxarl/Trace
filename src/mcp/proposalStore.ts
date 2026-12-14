/**
 * On-disk MCP proposal queue and write audit log (Node only, async fs.promises).
 *
 * Layout under `<workspace>/.trace/`:
 *   `<workspace>/.trace/proposals/<projectId>/<proposalId>.json`
 *   `<workspace>/.trace/mcp-audit.jsonl`
 *
 * Security & safety guarantees:
 *  - Never writes to `<workspace>/projects/`: case Markdown files remain 100%
 *    untouched until the investigator reviews and applies proposals in the app.
 *  - Refuses access to locked cases (`<workspace>/vaults/<projectId>.trace-vault`).
 *  - Validates all IDs and checks resolved paths so traversal and symlinks cannot escape.
 *  - Uses async I/O (`fs.promises`, plus optional injected `readFile` such as
 *    Electron's `caseReader.readText`) so cloud-synced workspaces never freeze the UI.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isValidId } from '../core/ids';
import type { McpAuditEntry, McpAuditOutcome, McpProposal } from '../services/mcp/proposals';

export const MAX_PROPOSALS_PER_CASE = 500;
export const MAX_AUDIT_ENTRIES = 500;
const VAULT_EXT = '.trace-vault';

export class LockedProjectError extends Error {
  readonly projectId: string;
  constructor(projectId: string) {
    super(`Project is locked (encrypted): ${projectId}`);
    this.name = 'LockedProjectError';
    this.projectId = projectId;
  }
}

const isMissing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

export interface ProposalStoreOptions {
  /** Optional custom async file reader (e.g. `readText` from `electron/caseReader.ts`). */
  readFile?: (filePath: string) => Promise<string>;
}

export class WorkspaceProposalStore {
  private readonly workspaceRoot: string;
  private readonly proposalsRoot: string;
  private readonly vaultsRoot: string;
  private readonly auditPath: string;
  private readonly readTextFile: (filePath: string) => Promise<string>;

  constructor(workspacePath: string, opts: ProposalStoreOptions = {}) {
    this.workspaceRoot = path.resolve(workspacePath);
    this.proposalsRoot = path.join(this.workspaceRoot, '.trace', 'proposals');
    this.vaultsRoot = path.join(this.workspaceRoot, 'vaults');
    this.auditPath = path.join(this.workspaceRoot, '.trace', 'mcp-audit.jsonl');
    this.readTextFile = opts.readFile ?? ((file: string) => fs.promises.readFile(file, 'utf-8'));
  }

  async isLocked(projectId: string): Promise<boolean> {
    if (!isValidId(projectId)) return false;
    const target = path.resolve(this.vaultsRoot, `${projectId}${VAULT_EXT}`);
    if (!target.startsWith(this.vaultsRoot + path.sep)) return false;
    try {
      await fs.promises.lstat(target);
      return true;
    } catch {
      return false;
    }
  }

  private caseProposalsDir(projectId: string): string {
    if (!isValidId(projectId)) throw new Error('Invalid project identifier');
    const dir = path.resolve(this.proposalsRoot, projectId);
    if (!dir.startsWith(this.proposalsRoot + path.sep)) {
      throw new Error('Access denied: invalid project path');
    }
    return dir;
  }

  private proposalFilePath(projectId: string, proposalId: string): string {
    if (!isValidId(proposalId)) throw new Error('Invalid proposal identifier');
    const dir = this.caseProposalsDir(projectId);
    const file = path.resolve(dir, `${proposalId}.json`);
    if (!file.startsWith(dir + path.sep)) {
      throw new Error('Access denied: invalid proposal path');
    }
    return file;
  }

  private async ensureUnlocked(projectId: string): Promise<void> {
    if (await this.isLocked(projectId)) {
      throw new LockedProjectError(projectId);
    }
  }

  private async ensureNotSymlinkDir(dir: string): Promise<void> {
    try {
      const st = await fs.promises.lstat(dir);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        throw new Error('Refusing symlinked proposal directory');
      }
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
  }

  async listProposals(projectId: string): Promise<McpProposal[]> {
    await this.ensureUnlocked(projectId);
    const dir = this.caseProposalsDir(projectId);
    await this.ensureNotSymlinkDir(dir);
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (isMissing(e)) return [];
      throw e;
    }

    const files = entries.filter((e) => e.isFile() && !e.isSymbolicLink() && e.name.endsWith('.json') && isValidId(e.name.slice(0, -5)));
    const items = await Promise.all(
      files.map(async (entry): Promise<McpProposal | null> => {
        try {
          const raw = await this.readTextFile(path.join(dir, entry.name));
          const parsed = JSON.parse(raw) as McpProposal;
          if (!parsed || typeof parsed !== 'object' || parsed.projectId !== projectId || !isValidId(parsed.id)) {
            return null;
          }
          return parsed;
        } catch {
          return null;
        }
      }),
    );

    return items
      .filter((p): p is McpProposal => p !== null)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async listProposalCounts(): Promise<Record<string, number>> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(this.proposalsRoot, { withFileTypes: true });
    } catch (e) {
      if (isMissing(e)) return {};
      throw e;
    }
    const counts: Record<string, number> = {};
    await Promise.all(
      entries
        .filter((e) => e.isDirectory() && !e.isSymbolicLink() && isValidId(e.name))
        .map(async (e) => {
          if (await this.isLocked(e.name)) return;
          try {
            const names = await fs.promises.readdir(path.join(this.proposalsRoot, e.name));
            const n = names.filter((f) => f.endsWith('.json') && isValidId(f.slice(0, -5))).length;
            if (n > 0) counts[e.name] = n;
          } catch {
            /* ignore vanished folder */
          }
        }),
    );
    return counts;
  }

  async addProposal(proposal: McpProposal): Promise<McpProposal> {
    await this.ensureUnlocked(proposal.projectId);
    const dir = this.caseProposalsDir(proposal.projectId);
    await fs.promises.mkdir(this.proposalsRoot, { recursive: true });
    await this.ensureNotSymlinkDir(this.proposalsRoot);
    await fs.promises.mkdir(dir, { recursive: true });
    await this.ensureNotSymlinkDir(dir);

    const existing = await this.listProposals(proposal.projectId);
    if (existing.length >= MAX_PROPOSALS_PER_CASE) {
      throw new Error(`Proposal queue for ${proposal.projectId} is full (${MAX_PROPOSALS_PER_CASE} pending items)`);
    }

    const normalized: McpProposal = {
      ...proposal,
      status: 'candidate',
      tags: [...new Set(['mcp', ...(proposal.tags ?? []).filter(Boolean)])],
    };
    const file = this.proposalFilePath(proposal.projectId, normalized.id);
    const tmp = `${file}.tmp.${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await fs.promises.writeFile(tmp, JSON.stringify(normalized, null, 2), 'utf-8');
    await fs.promises.rename(tmp, file);
    return normalized;
  }

  async removeProposals(projectId: string, proposalIds: string[]): Promise<number> {
    await this.ensureUnlocked(projectId);
    let removed = 0;
    for (const id of proposalIds) {
      if (!isValidId(id)) continue;
      const file = this.proposalFilePath(projectId, id);
      try {
        await fs.promises.unlink(file);
        removed++;
      } catch (e) {
        if (!isMissing(e)) throw e;
      }
    }
    return removed;
  }

  async clearProposals(projectId: string): Promise<void> {
    const dir = this.caseProposalsDir(projectId);
    await fs.promises.rm(dir, { recursive: true, force: true });
  }

  async recordAudit(entry: {
    tool: string;
    projectId?: string;
    proposalId?: string;
    outcome: McpAuditOutcome;
    summary: string;
    at?: string;
  }): Promise<McpAuditEntry> {
    const at = entry.at ?? new Date().toISOString();
    const record: McpAuditEntry = {
      id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      at,
      tool: String(entry.tool).slice(0, 64),
      projectId: entry.projectId ? String(entry.projectId).slice(0, 128) : undefined,
      proposalId: entry.proposalId ? String(entry.proposalId).slice(0, 128) : undefined,
      outcome: entry.outcome,
      summary: String(entry.summary).slice(0, 400),
    };
    const dir = path.dirname(this.auditPath);
    await fs.promises.mkdir(dir, { recursive: true });
    let existingLines: string[] = [];
    try {
      const st = await fs.promises.lstat(this.auditPath);
      if (st.isSymbolicLink()) throw new Error('Refusing symlinked MCP audit log');
      const raw = await this.readTextFile(this.auditPath);
      existingLines = raw.split('\n').filter((l) => l.trim().length > 0);
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
    const nextLines = [...existingLines, JSON.stringify(record)].slice(-MAX_AUDIT_ENTRIES);
    const tmp = `${this.auditPath}.tmp.${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await fs.promises.writeFile(tmp, nextLines.join('\n') + '\n', 'utf-8');
    await fs.promises.rename(tmp, this.auditPath);
    return record;
  }

  async listAudit(opts: { projectId?: string; limit?: number } = {}): Promise<McpAuditEntry[]> {
    let raw: string;
    try {
      const st = await fs.promises.lstat(this.auditPath);
      if (st.isSymbolicLink() || !st.isFile()) return [];
      raw = await this.readTextFile(this.auditPath);
    } catch (e) {
      if (isMissing(e)) return [];
      throw e;
    }
    const entries: McpAuditEntry[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as McpAuditEntry;
        if (parsed && typeof parsed === 'object' && typeof parsed.tool === 'string') {
          if (!opts.projectId || parsed.projectId === opts.projectId) {
            entries.push(parsed);
          }
        }
      } catch {
        /* skip malformed line */
      }
    }
    entries.reverse(); // newest first
    return opts.limit ? entries.slice(0, opts.limit) : entries;
  }
}
