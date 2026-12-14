import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { WorkspaceReader, isMcpAccessEnabled, isMcpWriteEnabled } from '../core/fsWorkspace';
import { InvestigationIndex } from '../core/investigation';
import { ALL_TOOL_DEFINITIONS, TOOL_DEFINITIONS, WRITE_DISABLED_MESSAGE, WRITE_TOOL_DEFINITIONS, callTool } from '../mcp/tools';
import { createMcpHandler } from '../mcp/server';
import { proposalsToImportBatch } from '../services/mcp/proposals';
import { buildImportRecords, planImport } from '../services/import/plan';
import { lockCase } from '../../electron/vault';
import { createSampleProject } from '../services/storage/sampleData';
import {
  serializeEntityFile,
  serializeNoteFile,
  serializeProjectFile,
  serializeRelationshipFile,
  serializeSourceFile,
} from '../services/markdownParser';
import type { ProjectData } from '../types';

let ws: string;
let outside: string;
let sample: ProjectData;

/** Hash of every file under a directory — used to prove nothing was written. */
function snapshot(dir: string): string {
  const h = crypto.createHash('sha256');
  const walk = (d: string) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name);
      const st = fs.lstatSync(p);
      h.update(p + st.mtimeMs);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) h.update(fs.readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
}

function writeProject(root: string, data: ProjectData) {
  const dir = path.join(root, 'projects', data.project.id);
  for (const sub of ['entities', 'relationships', 'sources', 'notes']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.md'), serializeProjectFile(data.project));
  data.entities.forEach((e) => fs.writeFileSync(path.join(dir, 'entities', `${e.id}.md`), serializeEntityFile(e)));
  data.relationships.forEach((r) => fs.writeFileSync(path.join(dir, 'relationships', `${r.id}.md`), serializeRelationshipFile(r)));
  data.sources.forEach((s) => fs.writeFileSync(path.join(dir, 'sources', `${s.id}.md`), serializeSourceFile(s)));
  data.notes.forEach((n) => fs.writeFileSync(path.join(dir, 'notes', `${n.id}.md`), serializeNoteFile(n)));
}

beforeAll(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-mcp-'));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-outside-'));
  sample = createSampleProject();
  writeProject(ws, sample);
  // A project directory that is a symlink pointing outside the workspace.
  fs.mkdirSync(path.join(outside, 'secret'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'secret', 'project.md'), '---\nid: secret\ntype: project\nname: Secret\ncreated_at: x\nupdated_at: x\n---\n');
  fs.symlinkSync(path.join(outside, 'secret'), path.join(ws, 'projects', 'escape'));
  // A symlinked entity file inside a legit project is ignored too.
  fs.writeFileSync(path.join(outside, 'leak.md'), '---\nid: leak\ntype: person\nname: LEAKED\ncreated_at: x\nupdated_at: x\n---\n');
  fs.symlinkSync(path.join(outside, 'leak.md'), path.join(ws, 'projects', sample.project.id, 'entities', 'leak.md'));
});

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

const reader = () => new WorkspaceReader(ws);
const call = (name: string, args?: unknown, allowWrite = false) => callTool(reader(), name, args, { allowWrite });

describe('WorkspaceReader (sandboxed)', () => {
  it('lists real projects and skips symlinked escapes', () => {
    const ids = reader().listProjects().map((p) => p.id);
    expect(ids).toEqual([sample.project.id]);
  });

  it('loads a project but ignores symlinked files', () => {
    const data = reader().loadProject(sample.project.id)!;
    expect(data.entities.length).toBe(sample.entities.length);
    expect(data.entities.some((e) => e.name === 'LEAKED')).toBe(false);
  });

  it('rejects traversal and malformed ids', () => {
    for (const bad of ['..', '.', '../outside', 'a/b', '/etc', 'escape', '', 'x'.repeat(200)]) {
      expect(reader().loadProject(bad as string)).toBeNull();
    }
  });
});

describe('MCP read-only tools', () => {
  it('exposes the eight read-only tools by default and four proposal tools separately', () => {
    expect(TOOL_DEFINITIONS.map((t) => t.name).sort()).toEqual(
      ['find_paths', 'get_entity', 'get_entity_neighbors', 'get_evidence', 'get_project_summary', 'get_relationship', 'list_projects', 'search_entities'].sort(),
    );
    for (const t of TOOL_DEFINITIONS) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t.annotations.destructiveHint).toBe(false);
      expect(t.name).not.toMatch(/create|update|delete|set|add|write|remove/);
    }
    expect(WRITE_TOOL_DEFINITIONS.map((t) => t.name).sort()).toEqual(
      ['attach_source', 'propose_entity', 'propose_note', 'propose_relationship'],
    );
    for (const t of WRITE_TOOL_DEFINITIONS) {
      expect(t.annotations.readOnlyHint).toBe(false);
      expect(t.annotations.destructiveHint).toBe(false);
    }
    expect(ALL_TOOL_DEFINITIONS).toHaveLength(12);
  });

  it('lists projects and summarises one', async () => {
    const list = await call('list_projects');
    expect(list.ok).toBe(true);
    const s: any = await call('get_project_summary', { project_id: sample.project.id });
    expect(s.ok).toBe(true);
    expect(s.data.counts.entities).toBe(sample.entities.length);
    expect(s.data.counts.relationships).toBe(sample.relationships.length);
    expect(Object.keys(s.data.relationships_by_evidence_class)).toEqual(['observed', 'hypothesis', 'disproven']);
  });

  it('searches, details, neighbours, relationships and evidence', async () => {
    const pid = sample.project.id;
    const rel = sample.relationships.find((r) => r.evidence.length > 0) ?? sample.relationships[0];
    const ent = sample.entities.find((e) => e.id === rel.source_entity)!;

    const search: any = await call('search_entities', { project_id: pid, query: ent.name.slice(0, 4) });
    expect(search.data.results.some((r: any) => r.id === ent.id)).toBe(true);

    const det: any = await call('get_entity', { project_id: pid, entity_id: ent.id });
    expect(det.data).toMatchObject({ id: ent.id, name: ent.name, provenance: { origin: 'manual' } });

    const nb: any = await call('get_entity_neighbors', { project_id: pid, entity_id: ent.id, depth: 1 });
    expect(nb.data.relationships.length).toBeGreaterThan(0);
    for (const r of nb.data.relationships) {
      const ids = new Set([ent.id, ...nb.data.nodes.map((n: any) => n.id)]);
      expect(ids.has(r.source) && ids.has(r.target)).toBe(true);
    }

    const rd: any = await call('get_relationship', { project_id: pid, relationship_id: rel.id });
    expect(rd.data.source_entity.id).toBe(rel.source_entity);
    expect(rd.data.evidence.length).toBe(rel.evidence.length);

    const ev: any = await call('get_evidence', { project_id: pid, entity_id: ent.id });
    expect(ev.data.entity.id).toBe(ent.id);
    expect(await call('get_evidence', { project_id: pid })).toMatchObject({ ok: false });
    expect(await call('get_evidence', { project_id: pid, entity_id: ent.id, relationship_id: rel.id })).toMatchObject({ ok: false });
  });

  it('finds shortest paths between entities', async () => {
    const rel = sample.relationships[0];
    const p: any = await call('find_paths', { project_id: sample.project.id, from_entity_id: rel.source_entity, to_entity_id: rel.target_entity });
    expect(p.data.found).toBe(true);
    expect(p.data.length).toBe(1);
    expect(p.data.paths[0].nodes[0].id).toBe(rel.source_entity);
  });

  it('handles malformed requests and missing data safely', async () => {
    expect(await call('get_entity', { project_id: '../../etc', entity_id: 'passwd' })).toMatchObject({ ok: false });
    expect(await call('get_entity', { project_id: sample.project.id, entity_id: 'nope' })).toMatchObject({ ok: false, error: 'Entity not found: nope' });
    expect(await call('get_project_summary', { project_id: 'missing' })).toMatchObject({ ok: false });
    expect(await call('get_project_summary', 'string-args')).toMatchObject({ ok: false });
    expect(await call('get_project_summary', { project_id: sample.project.id, extra: 1 })).toMatchObject({ ok: false });
    expect(await call('search_entities', { project_id: sample.project.id, query: 5 })).toMatchObject({ ok: false });
    expect(await call('delete_entity', { project_id: sample.project.id })).toMatchObject({ ok: false });
  });

  it('never modifies the workspace during read calls', async () => {
    const before = snapshot(ws);
    const pid = sample.project.id;
    for (const t of TOOL_DEFINITIONS) await call(t.name, { project_id: pid });
    await call('search_entities', { project_id: pid, query: '' });
    await call('find_paths', { project_id: pid, from_entity_id: sample.entities[0].id, to_entity_id: sample.entities[1].id });
    expect(snapshot(ws)).toBe(before);
  });
});

describe('MCP write proposals, review gate, audit log and locked cases', () => {
  it('keeps "Allow write" off by default in app config resolution', () => {
    const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-cfg-'));
    try {
      const cfgFile = path.join(cfgDir, 'Trace', 'trace-config.json');
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });

      fs.writeFileSync(cfgFile, JSON.stringify({ mcpEnabled: true }));
      expect(isMcpAccessEnabled({}, [cfgFile])).toBe(true);
      expect(isMcpWriteEnabled({}, [cfgFile])).toBe(false);

      fs.writeFileSync(cfgFile, JSON.stringify({ mcpEnabled: false, mcpWriteEnabled: true }));
      expect(isMcpAccessEnabled({}, [cfgFile])).toBe(false);
      expect(isMcpWriteEnabled({}, [cfgFile])).toBe(false);

      fs.writeFileSync(cfgFile, JSON.stringify({ mcpEnabled: true, mcpWriteEnabled: true }));
      expect(isMcpWriteEnabled({}, [cfgFile])).toBe(true);
    } finally {
      fs.rmSync(cfgDir, { recursive: true, force: true });
    }
  });

  it('hides and refuses write tools when Allow write is off, logging denied attempts', async () => {
    const pid = sample.project.id;
    const caseDir = path.join(ws, 'projects', pid);
    const caseBefore = snapshot(caseDir);

    const handleReadOnly = createMcpHandler(reader(), '0.4.0-test', () => true, () => false);
    const listed: any = await handleReadOnly({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
    expect(listed.result.tools.map((t: any) => t.name)).toEqual(TOOL_DEFINITIONS.map((t) => t.name));

    const attempt: any = await handleReadOnly({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'propose_entity',
        arguments: { project_id: pid, entity_type: 'domain', name: 'blocked.example' },
      },
    });
    expect(attempt.result.isError).toBe(true);
    expect(attempt.result.content[0].text).toBe(WRITE_DISABLED_MESSAGE);

    expect(snapshot(caseDir)).toBe(caseBefore);
    expect(await reader().proposals.listProposals(pid)).toHaveLength(0);
    const audit = await reader().proposals.listAudit({ projectId: pid });
    expect(audit[0]).toMatchObject({ tool: 'propose_entity', projectId: pid, outcome: 'denied_disabled' });
  });

  it('queues Candidate proposals tagged mcp without modifying case files before confirmation', async () => {
    const pid = sample.project.id;
    const caseDir = path.join(ws, 'projects', pid);
    const caseBefore = snapshot(caseDir);
    const existingEntity = sample.entities[0];

    const handleWrite = createMcpHandler(reader(), '0.4.0-test', () => true, () => true);
    const listed: any = await handleWrite({ jsonrpc: '2.0', id: 20, method: 'tools/list' });
    expect(listed.result.tools).toHaveLength(12);

    // 1. propose_entity
    const entRes: any = await call(
      'propose_entity',
      {
        project_id: pid,
        entity_type: 'domain',
        name: 'shadow-gateway.example',
        aliases: ['gw.shadow-gateway.example'],
        attributes: { registrar: 'ExampleReg', asn: 64500, active: true },
        tags: ['infra'],
        rationale: 'Observed in passive DNS certificate logs.',
        source_url: 'https://crt.example/shadow-gateway',
      },
      true,
    );
    expect(entRes.ok).toBe(true);
    expect(entRes.data).toMatchObject({
      queued: true,
      project_id: pid,
      kind: 'entity',
      status: 'candidate',
      review_required: true,
    });
    expect(entRes.data.tags).toEqual(['mcp', 'infra']);
    const proposedEntityId: string = entRes.data.proposal_id;

    // 2. attach_source referencing the queued entity proposal
    const srcRes: any = await call(
      'attach_source',
      {
        project_id: pid,
        title: 'CT log entry for shadow-gateway.example',
        url: 'https://crt.example/shadow-gateway',
        source_type: 'registry',
        content: 'Certificate issued 2026-03-14 for shadow-gateway.example.',
        entity_id: proposedEntityId,
      },
      true,
    );
    expect(srcRes.ok).toBe(true);
    expect(srcRes.data).toMatchObject({ queued: true, kind: 'source', status: 'candidate', tags: ['mcp'] });
    const proposedSourceId: string = srcRes.data.proposal_id;

    // 3. propose_relationship linking an existing entity to the queued entity, citing the queued source
    const relRes: any = await call(
      'propose_relationship',
      {
        project_id: pid,
        source_entity_id: existingEntity.id,
        target_entity_id: proposedEntityId,
        relationship_type: 'operates',
        confidence: 75,
        valid_from: '2026-03',
        source_id: proposedSourceId,
        rationale: 'Shared PGP contact in certificate metadata.',
      },
      true,
    );
    expect(relRes.ok).toBe(true);
    expect(relRes.data).toMatchObject({ queued: true, kind: 'relationship', status: 'candidate', tags: ['mcp'] });

    // 4. propose_note referencing both existing and queued entities
    const noteRes: any = await call(
      'propose_note',
      {
        project_id: pid,
        title: 'Gateway infrastructure hypothesis',
        content: 'Certificate cadence matches operator activity window.',
        entity_ids: [existingEntity.id, proposedEntityId],
        tags: ['hypothesis'],
      },
      true,
    );
    expect(noteRes.ok).toBe(true);
    expect(noteRes.data).toMatchObject({ queued: true, kind: 'note', status: 'candidate', tags: ['mcp', 'hypothesis'] });

    // Rejects invalid arguments (e.g. non-http URL) and logs invalid_args without touching case
    const badUrl = await call(
      'attach_source',
      { project_id: pid, title: 'Bad URL', url: 'javascript:alert(1)' },
      true,
    );
    expect(badUrl.ok).toBe(false);

    // BEFORE user confirmation: the case folder on disk is 100% unchanged!
    expect(snapshot(caseDir)).toBe(caseBefore);
    const reloaded = reader().loadProject(pid)!;
    expect(reloaded.entities).toHaveLength(sample.entities.length);
    expect(reloaded.relationships).toHaveLength(sample.relationships.length);
    expect(reloaded.sources).toHaveLength(sample.sources.length);
    expect(reloaded.notes).toHaveLength(sample.notes.length);

    // All 4 proposals sit in the queue as Candidate with tag "mcp"
    const queued = await reader().proposals.listProposals(pid);
    expect(queued).toHaveLength(4);
    for (const q of queued) {
      expect(q.status).toBe('candidate');
      expect(q.tags).toContain('mcp');
    }

    // Audit log recorded every queued write and the invalid argument attempt
    const audit = await reader().proposals.listAudit({ projectId: pid });
    expect(audit.filter((a) => a.outcome === 'queued')).toHaveLength(4);
    expect(audit.some((a) => a.outcome === 'invalid_args' && a.tool === 'attach_source')).toBe(true);

    // Converting queued proposals through ImportReview's planImport + buildImportRecords
    // creates Candidate records tagged "mcp" and NEVER overwrites existing entities
    const batch = proposalsToImportBatch(queued, reloaded);
    const plan = planImport(batch, reloaded);
    const built = buildImportRecords(plan, { project: reloaded });

    expect(built.entities).toHaveLength(1);
    expect(built.entities[0]).toMatchObject({
      type: 'domain',
      name: 'shadow-gateway.example',
    });
    expect(built.entities[0].tags).toEqual(expect.arrayContaining(['mcp', 'infra']));
    expect(built.entities.some((e) => e.id === existingEntity.id)).toBe(false);

    expect(built.attachedSources).toHaveLength(1);
    expect(built.attachedSources[0].markdownBody).toContain('[[shadow-gateway.example]]');
    expect(built.attachedSources[0].extraFrontmatter?.tags).toContain('mcp');

    expect(built.relationships).toHaveLength(1);
    expect(built.relationships[0]).toMatchObject({
      source_entity: existingEntity.id,
      target_entity: built.entities[0].id,
      type: 'operates',
      status: 'candidate',
      confidence: 75,
      valid_from: '2026-03',
    });
    expect(built.relationships[0].evidence).toContain(built.attachedSources[0].id);
    expect(built.relationships[0].extraFrontmatter?.tags).toContain('mcp');

    expect(built.notes).toHaveLength(1);
    expect(built.notes[0].tags).toEqual(expect.arrayContaining(['mcp', 'hypothesis']));
    expect(built.notes[0].markdownBody).toContain(`[[${existingEntity.name}]]`);
    expect(built.notes[0].markdownBody).toContain('[[shadow-gateway.example]]');

    // Removing applied proposal ids empties the queue
    await reader().proposals.removeProposals(pid, built.appliedKeys);
    expect(await reader().proposals.listProposals(pid)).toHaveLength(0);
  });

  it('refuses both read and write operations on a locked (encrypted) case', async () => {
    const lockedId = 'project-locked-case';
    const lockedCase: ProjectData = {
      ...sample,
      project: { ...sample.project, id: lockedId, name: 'Classified Case' },
    };
    writeProject(ws, lockedCase);
    const lockedDir = path.join(ws, 'projects', lockedId);

    // Encrypt and lock the case (removes plain folder, creates vaults/<id>.trace-vault)
    await lockCase({
      workspace: ws,
      id: lockedId,
      caseDir: lockedDir,
      pass: 'correct-horse-battery-staple',
      kdf: { logN: 14, r: 8, p: 1 },
    });
    expect(fs.existsSync(lockedDir)).toBe(false);
    expect(reader().isProjectLocked(lockedId)).toBe(true);

    // Locked case is invisible in list_projects and refused on direct read
    const listed: any = await call('list_projects');
    expect(listed.data.projects.some((p: any) => p.id === lockedId)).toBe(false);
    const readRes = await call('get_project_summary', { project_id: lockedId });
    expect(readRes).toEqual({ ok: false, error: `Project is locked (encrypted): ${lockedId}` });

    // All four write tools refuse the locked case even when Allow write is enabled
    for (const [toolName, args] of [
      ['propose_entity', { project_id: lockedId, entity_type: 'person', name: 'Jane Doe' }],
      ['propose_relationship', { project_id: lockedId, source_entity_id: 'a', target_entity_id: 'b', relationship_type: 'knows' }],
      ['propose_note', { project_id: lockedId, title: 'Note', content: 'Body' }],
      ['attach_source', { project_id: lockedId, title: 'Source', url: 'https://example.com' }],
    ] as const) {
      const res = await call(toolName, args, true);
      expect(res).toEqual({ ok: false, error: `Project is locked (encrypted): ${lockedId}` });
    }

    // No proposals directory was created for the locked case, and every refusal was logged
    expect(fs.existsSync(path.join(ws, '.trace', 'proposals', lockedId))).toBe(false);
    const audit = await reader().proposals.listAudit({ projectId: lockedId });
    expect(audit).toHaveLength(4);
    expect(audit.every((a) => a.outcome === 'denied_locked')).toBe(true);
  });
});

describe('MCP JSON-RPC handler', () => {
  const handle = createMcpHandler(new WorkspaceReader(''), '0.0.0-test');

  it('initialises and advertises tools only', async () => {
    const r: any = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(r.result.protocolVersion).toBe('2025-06-18');
    expect(Object.keys(r.result.capabilities)).toEqual(['tools']);
  });

  it('returns protocol errors for bad input', async () => {
    expect(await handle({ jsonrpc: '1.0', id: 2, method: 'x' } as any)).toMatchObject({ error: { code: -32600 } });
    expect(await handle({ jsonrpc: '2.0', id: 3, method: 'resources/read' })).toMatchObject({ error: { code: -32601 } });
    expect(await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: {} })).toMatchObject({ error: { code: -32602 } });
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
  });

  it('wraps tool errors as isError results', async () => {
    const r: any = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_entity', arguments: { project_id: '..', entity_id: 'x' } } });
    expect(r.result.isError).toBe(true);
  });
});

describe('InvestigationIndex', () => {
  it('handles relationships with dangling endpoints', () => {
    const data: ProjectData = {
      ...sample,
      relationships: [...sample.relationships, { ...sample.relationships[0], id: 'dangling', target_entity: 'ghost' }],
    };
    const idx = new InvestigationIndex(data);
    expect(idx.summary().counts.relationships).toBe(sample.relationships.length + 1);
    expect(idx.findPaths(sample.relationships[0].source_entity, 'ghost')).toBeNull();
  });
});
