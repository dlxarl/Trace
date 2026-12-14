import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { appendEvidenceLog, checkCustody, logCapture, logImport } from '../../electron/evidenceLog';
import { evidencePath, importEvidenceFiles, listEvidenceFiles, writeCapture } from '../../electron/evidenceStore';
import { buildManifest, checkLog, EVIDENCE_LOG, FIRST_PREV, splitLog } from '../services/evidence/custody';
import { buildReportModel, renderReportHtml, renderReportMarkdown, reportFileName } from '../services/report/buildReport';
import { inlineRuns, pngOf, renderReportDocx } from '../services/report/docx';
import { normaliseSections, REPORT_TEMPLATES } from '../services/report/sections';
import { MAX_TIMELINE_ROWS, timelinePicture } from '../services/report/timelineSvg';
import { createSampleProject } from '../services/storage/sampleData';
import type { ProjectData } from '../types';
import { escapeXml } from '../utils/xml';

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const APP = 'TRACE test';
const URL_A = 'https://a.example/';

describe('evidence log', () => {
  let dir: string;
  const logFile = () => path.join(dir, EVIDENCE_LOG);
  const raw = () => fs.readFileSync(logFile(), 'utf-8');
  const capture = async (source: string, text = 'pdf') => {
    const c = writeCapture(dir, source, { url: URL_A }, { pdf: Buffer.from(text) }, new Date('2026-11-13T10:45:00Z'));
    await logCapture(dir, source, c, APP);
    return c;
  };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-log-'));
    fs.writeFileSync(path.join(dir, 'project.md'), '---\nid: c\n---\n');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('chains entries, and each line can be checked by hand as documented', async () => {
    await capture('s1');
    await capture('s2');
    const lines = splitLog(raw());
    expect(lines).toHaveLength(2);
    let prev = FIRST_PREV;
    for (const line of lines) {
      const m = /^(.*),"hash":"([0-9a-f]{64})"\}$/.exec(line)!;
      expect(sha(`${m[1]}}`)).toBe(m[2]);
      expect(JSON.parse(line).prev).toBe(prev);
      prev = m[2];
    }
    const state = checkLog(raw(), sha);
    expect(state).toMatchObject({ problem: null, head: prev });
    expect(state.entries[0].files?.map((f) => path.basename(f.path))).toEqual(['page.pdf', 'capture.json']);
  });

  it('finds changed, removed, swapped and unreadable entries', async () => {
    await capture('s1');
    await capture('s2');
    await capture('s3');
    const [a, b, c] = splitLog(raw());
    const problem = (...l: string[]) => checkLog(l.join('\n'), sha).problem;
    expect(problem(a, b, c)).toBeNull();
    expect(problem(a, b.replace('a.example', 'b.example'), c)).toMatchObject({ line: 2, reason: 'the entry was changed' });
    expect(problem(a, c)?.line).toBe(2);
    expect(problem(b, c)?.line).toBe(1);
    expect(problem(b, a, c)?.line).toBe(1);
    expect(problem(a, '{"seq":', c)?.line).toBe(2);
    expect(problem('null', '[]', '{"seq":1}')?.line).toBe(1);
    expect(problem(a, b)).toBeNull(); // a shortened log stays valid: only a kept hash shows it
  });

  it('keeps adding after a damaged line without hiding it', async () => {
    await capture('s1');
    fs.appendFileSync(logFile(), '{"seq":2,"at"');
    await capture('s2');
    const state = checkLog(raw(), sha);
    expect(state.entries.map((e) => e.seq)).toEqual([1, 2]);
    expect(state.problem).toEqual({ line: 2, reason: 'the entry cannot be read' });
  });

  it('records evidence that was there before the log', async () => {
    writeCapture(dir, 'old', { url: URL_A }, { pdf: Buffer.from('old') });
    await capture('new');
    const { entries } = checkLog(raw(), sha);
    expect(entries.map((e) => e.action)).toEqual(['log-started', 'captured']);
    expect(entries[0].files?.every((f) => f.path.startsWith('evidence/old/'))).toBe(true);
  });

  it('checks files against the log and writes the check down', async () => {
    const a = await capture('s1');
    const b = await capture('s2');
    expect((await checkCustody(dir, APP)).files.every((f) => f.status === 'ok')).toBe(true);
    fs.writeFileSync(evidencePath(dir, 's1', a.id, 'page.pdf'), 'tampered');
    fs.rmSync(evidencePath(dir, 's2', b.id, 'page.pdf'));
    fs.writeFileSync(evidencePath(dir, 's2', b.id, 'page.txt'), 'planted');
    const r = await checkCustody(dir, APP);
    expect(Object.fromEntries(r.files.map((f) => [f.path.split('/').filter((_, i) => i !== 2).join('/'), f.status]))).toEqual({
      'evidence/s1/page.pdf': 'modified',
      'evidence/s1/capture.json': 'ok',
      'evidence/s2/page.pdf': 'missing',
      'evidence/s2/capture.json': 'ok',
    });
    expect(r.unlogged).toEqual([`evidence/s2/${b.id}/page.txt`]);
    expect(r.log.entries.at(-1)).toMatchObject({ action: 'verified', checked: 4, modified: [`evidence/s1/${a.id}/page.pdf`] });
    expect(r.log.problem).toBeNull();
    const m = buildManifest({ id: 'c', name: 'Case' }, r, '1');
    expect(checkLog(m.log.lines.join('\n'), sha).head).toBe(m.log.last_hash);
  });

  it('creates no log for a case without evidence and never opens paths a log invents', async () => {
    expect(await checkCustody(dir, APP)).toMatchObject({ files: [], lines: [], unlogged: [] });
    expect(fs.existsSync(logFile())).toBe(false);
    await appendEvidenceLog(dir, { action: 'imported', files: [{ path: '../../etc/hosts', sha256: 'x', bytes: 1 }, { path: 'project.md', sha256: 'x', bytes: 1 }] }, APP);
    expect((await checkCustody(dir, APP)).files.map((f) => f.status)).toEqual(['missing', 'missing']);
  });

  it('does not bring back the folder of a locked case', async () => {
    fs.rmSync(dir, { recursive: true });
    await expect(appendEvidenceLog(dir, { action: 'verified' }, APP)).rejects.toThrow(/locked or was removed/);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('travels with a case and continues there', async () => {
    const c = await capture('s1');
    const files = listEvidenceFiles(dir).map((f) => ({ path: f.path, data: new Uint8Array(f.data) }));
    expect(files.some((f) => f.path === EVIDENCE_LOG)).toBe(true);
    files.find((f) => f.path.endsWith('page.pdf'))!.data = new Uint8Array([1]); // changed on the way
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-log-copy-'));
    fs.writeFileSync(path.join(copy, 'project.md'), 'x');
    const { written } = importEvidenceFiles(copy, files);
    expect(written).toHaveLength(2);
    await logImport(copy, written, APP);
    const r = await checkCustody(copy, APP);
    expect(r.log.entries.map((e) => e.action)).toEqual(['captured', 'imported', 'verified']);
    expect(r.files.find((f) => f.path === `evidence/s1/${c.id}/page.pdf`)?.status).toBe('modified');
    expect(importEvidenceFiles(copy, [{ path: EVIDENCE_LOG, data: new Uint8Array() }]).rejected).toBe(1); // never replaced
    fs.rmSync(copy, { recursive: true });
  });
});

describe('report templates, timeline and Word', () => {
  const base = createSampleProject();
  const data: ProjectData = {
    ...base,
    project: { ...base.project, name: 'Справа <1> & «Ко» 🕵️' },
    relationships: base.relationships.map((r, i) => ({ ...r, valid_from: `20${10 + i}-01-01`, valid_to: i % 2 ? `20${12 + i}-06` : undefined })),
  };
  const fixed = { generatedAt: new Date('2026-11-13T12:00:00Z'), appVersion: 'test' };
  const template = (id: string) => REPORT_TEMPLATES.find((t) => t.id === id)!;
  const custody = {
    checkedAt: '2026-11-13T12:00:00.000Z',
    log: { entries: [], head: 'f'.repeat(64), problem: { line: 2, reason: 'the entry was changed' } },
    lines: [],
    files: [{ path: 'evidence/s1/c/page.pdf', sha256: 'e'.repeat(64), bytes: 1, status: 'modified' as const }],
    unlogged: ['evidence/s1/c/<x>.pdf'],
  };
  const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 0, 0, 0, 1, 0]).toString('base64')}`;

  it('prints only the chosen sections, and sources whenever there are findings', () => {
    expect(normaliseSections(['notes', 'findings', 'summary'])).toEqual(['summary', 'findings', 'sources', 'notes']);
    const heads = (m: ReturnType<typeof buildReportModel>) => [...renderReportMarkdown(m).matchAll(/^## (.+)$/gm)].map((x) => x[1]);
    const brief = heads(buildReportModel(data, { ...fixed, ...template('brief') }));
    expect(brief).toContain('Findings');
    expect(brief).not.toContain('Entities');
    expect(brief).not.toContain('Timeline');
    expect(heads(buildReportModel(data, { ...fixed, ...template('custody'), custody }))).toEqual(['Sources', 'Chain of custody']);
    const html = renderReportHtml(buildReportModel(data, { ...fixed, ...template('custody'), custody }));
    expect(html).toContain('broken at line 2');
    expect(html).toContain('&lt;x&gt;.pdf');
    expect(html).not.toContain('<h2>Findings');
  });

  it('draws the timeline with escaped names and a limit', () => {
    const evil = { ...data, entities: data.entities.map((e) => ({ ...e, name: `<script>${e.name}` })) };
    const t = timelinePicture(evil, Date.parse('2026-11-13'))!;
    expect(t.svg).not.toContain('<script');
    expect(t.periods).toHaveLength(data.relationships.length);
    expect(t.svg).not.toMatch(/NaN|undefined/);
    const many = { ...data, relationships: Array.from({ length: 60 }, (_, i) => ({ ...data.relationships[0], id: `r${i}` })) };
    expect(timelinePicture(many, Date.now())!.left).toBe(60 - MAX_TIMELINE_ROWS);
    const undated = { ...data, relationships: data.relationships.map((r) => ({ ...r, valid_from: undefined, valid_to: undefined })) };
    expect(timelinePicture(undated, Date.now())).toBeUndefined();
  });

  it('writes a Word file whose links, pictures and styles all resolve', async () => {
    const model = buildReportModel(data, { ...fixed, sections: normaliseSections(['summary', 'stats', 'graph', 'timeline', 'keyEntities', 'findings', 'entities', 'custody', 'notes']), includeAttributes: true, custody, graphImage: png });
    const zip = await JSZip.loadAsync(await renderReportDocx(model, { timeline: png }));
    const doc = await zip.file('word/document.xml')!.async('string');
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');
    const styles = await zip.file('word/styles.xml')!.async('string');
    for (const [, id] of doc.matchAll(/r:(?:id|embed)="([^"]+)"/g)) expect(rels).toContain(`Id="${id}"`);
    for (const [, id] of doc.matchAll(/<w:pStyle w:val="([^"]+)"/g)) expect(styles).toContain(`w:styleId="${id}"`);
    for (const [, a] of doc.matchAll(/w:anchor="([^"]+)"/g)) expect(doc).toContain(`w:name="${a}"`);
    expect(doc.match(/<w:drawing>/g)).toHaveLength(2);
    expect(doc).toContain('Справа &lt;1&gt; &amp; «Ко» 🕵️');
    for (const tag of ['w:p', 'w:r', 'w:tbl', 'w:tr', 'w:tc', 'w:hyperlink']) {
      expect(doc.match(new RegExp(`<${tag}[ >]`, 'g'))?.length).toBe(doc.match(new RegExp(`</${tag}>`, 'g'))?.length);
    }
  });

  it('keeps unusual text safe', () => {
    expect(escapeXml('a\u0000\u0008<b>\ud800 🕵️')).toBe('a&lt;b&gt; 🕵️');
    expect(inlineRuns('**b** and `c` 2 * 3')).toContain('<w:b/>');
    expect(pngOf('data:image/png;base64,AAAA')).toBeNull();
    expect(pngOf('data:image/svg+xml,x')).toBeNull();
    expect(pngOf(png)).toMatchObject({ width: 512, height: 256 });
    expect(reportFileName('Справа №7: Київ', new Date('2026-11-13T00:00:00Z'))).toBe('справа-7-київ-report-2026-11-13');
  });
});
