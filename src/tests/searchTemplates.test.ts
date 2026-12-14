import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { applyFilters, hasFilters, NO_FILTERS, parseSavedSearches } from '../features/search/filters';
import { parseSearchQuery } from '../features/search/queryParser';
import { splitHighlights } from '../features/search/highlight';
import { extractTextFromMhtml } from '../services/evidence/captureText';
import { readProjectCaptureTexts, saveOcrText, tesseractLanguages } from '../../electron/captureText';
import { writeCapture } from '../../electron/evidenceStore';
import { sqliteIndexService } from '../services/sqliteIndex';
import { createSampleProject } from '../services/storage/sampleData';
import { CASE_TEMPLATES, buildTemplateRecords, getTemplate } from '../services/templates/caseTemplates';
import type { SearchResult } from '../types';

const r = (o: Partial<SearchResult> & Pick<SearchResult, 'id' | 'type'>): SearchResult => ({ title: o.id, subtitle: '', ...o });
const results: SearchResult[] = [
  r({ id: 'e1', type: 'entity', entityType: 'person' }),
  r({ id: 'e2', type: 'entity', entityType: 'domain' }),
  r({ id: 'l1', type: 'relationship', relStatus: 'confirmed' }),
  r({ id: 'l2', type: 'relationship', relStatus: 'candidate' }),
  r({ id: 's1', type: 'source' }),
  r({ id: 'n1', type: 'note' }),
  r({ id: 'p', type: 'project' }),
];
const ids = (f: Parameters<typeof applyFilters>[1]) => applyFilters(results, f).map((x) => x.id);

describe('search filters', () => {
  it('shows every record kind by default but never the project row', () => {
    expect(ids(NO_FILTERS)).toEqual(['e1', 'e2', 'l1', 'l2', 's1', 'n1']);
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });
  it('filters by kind', () => {
    expect(ids({ ...NO_FILTERS, kinds: ['source', 'note'] })).toEqual(['s1', 'n1']);
  });
  it('an entity type or status alone means only those records', () => {
    expect(ids({ ...NO_FILTERS, entityType: 'person' })).toEqual(['e1']);
    expect(ids({ ...NO_FILTERS, status: 'candidate' })).toEqual(['l2']);
  });
  it('combines kind with type', () => {
    expect(ids({ kinds: ['entity', 'source'], entityType: 'domain', status: '' })).toEqual(['e2', 's1']);
  });
  it('parses saved searches defensively', () => {
    const out = parseSavedSearches([
      { id: 'a', name: 'People', query: 'rostova', filters: { kinds: ['entity', 'bogus'], entityType: 'person' } },
      { id: 'b', name: '  ', query: 'x' },
      { name: 'no id', query: 'x' },
      'junk',
      { id: 'c', name: 'No filters', query: 'q' },
    ]);
    expect(out.map((s) => s.id)).toEqual(['a', 'c']);
    expect(out[0].filters.kinds).toEqual(['entity']);
    expect(out[1].filters).toEqual(NO_FILTERS);
    expect(parseSavedSearches('nope')).toEqual([]);
  });
});

describe('search operators, match highlighting, and captured page / OCR text indexing', () => {
  it('parses type:, tag: and status: operators alongside quoted phrases', () => {
    const q = parseSearchQuery('type:person type:"ip address" tag:#vip tag:"tier-1" status:candidate "shadow financial" rostova');
    expect(q.entityTypes).toEqual(['person', 'ip']);
    expect(q.tags).toEqual(['vip', 'tier-1']);
    expect(q.statuses).toEqual(['candidate']);
    expect(q.terms).toEqual(['shadow financial', 'rostova']);
    expect(q.hasOperators).toBe(true);

    const k = parseSearchQuery('type:links status:confirmed');
    expect(k.kinds).toEqual(['relationship']);
    expect(k.statuses).toEqual(['confirmed']);
  });

  it('splits text safely into highlighted and plain segments without HTML injection', () => {
    const segs = splitHighlights('Elena <script>alert(1)</script> Rostova', ['rostova', '<script>']);
    expect(segs.filter((s) => s.match).map((s) => s.text)).toEqual(['<script>', 'Rostova']);
    expect(segs.map((s) => s.text).join('')).toBe('Elena <script>alert(1)</script> Rostova');
  });

  it('extracts text from MHTML web archives and indexes captured page & OCR text for operator search', async () => {
    const mhtml = [
      'From: <Saved by Blink>',
      'Content-Type: multipart/related; type="text/html"; boundary="----MultipartBoundary--xyz----"',
      '',
      '------MultipartBoundary--xyz----',
      'Content-Type: text/html',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      '<html><head><style>.x{color:red}</style><script>var secret="ignore";</script></head>',
      '<body><h1> Corporate Registry Extract </h1><p>Beneficial owner: =C3=89lodie Vance, Director of Helios Maritime=2E</p></body></html>',
      '------MultipartBoundary--xyz------',
    ].join('\r\n');

    const extracted = extractTextFromMhtml(mhtml);
    expect(extracted).toContain('Corporate Registry Extract');
    expect(extracted).toContain('Élodie Vance, Director of Helios Maritime.');
    expect(extracted).not.toContain('var secret');

    const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-search-ocr-'));
    try {
      const sample = createSampleProject();
      const pid = sample.project.id;
      const src = sample.sources[0];
      sample.relationships[0] = { ...sample.relationships[0], status: 'candidate', extraFrontmatter: { tags: ['mcp'] } };

      writeCapture(
        tmpProject,
        src.id,
        { url: 'https://registry.example/helios', title: 'Helios Registry' },
        {
          mhtml: Buffer.from(mhtml, 'utf-8'),
          ocr: Buffer.from('SCANNED STAMP: PASSPORT SERIAL ZX-994821-KIEV', 'utf-8'),
        },
      );

      const captureTexts = await readProjectCaptureTexts(tmpProject);
      expect(captureTexts[src.id]).toContain('Helios Maritime');
      expect(captureTexts[src.id]).toContain('ZX-994821-KIEV');

      await sqliteIndexService.init();
      sqliteIndexService.rebuildIndex(sample, captureTexts);

      // Search inside MHTML captured page text
      const mhtmlHits = sqliteIndexService.search(pid, 'Helios Maritime');
      expect(mhtmlHits.map((h) => h.id)).toContain(src.id);
      expect(mhtmlHits.find((h) => h.id === src.id)?.snippet).toContain('[Captured page / OCR]');

      // Search inside OCR text with `type:source` operator
      const ocrHits = sqliteIndexService.search(pid, 'type:source ZX-994821-KIEV');
      expect(ocrHits.map((h) => h.id)).toEqual([src.id]);

      // Operator-only queries: `type:person tag:tier-1` and `status:candidate tag:mcp`
      const personHits = sqliteIndexService.search(pid, 'type:person tag:tier-1');
      expect(personHits.length).toBeGreaterThan(0);
      expect(personHits.every((h) => h.type === 'entity' && h.entityType === 'person')).toBe(true);

      const relHits = sqliteIndexService.search(pid, 'status:candidate tag:mcp');
      expect(relHits.map((h) => h.id)).toEqual([sample.relationships[0].id]);
    } finally {
      fs.rmSync(tmpProject, { recursive: true, force: true });
    }
  });
});

describe('search index in larger and non-English cases', () => {
  const indexed = async (change: (p: ReturnType<typeof createSampleProject>) => void) => {
    const sample = createSampleProject();
    change(sample);
    await sqliteIndexService.init();
    sqliteIndexService.rebuildIndex(sample);
    return sample;
  };

  it('ignores case in Cyrillic text', async () => {
    const p = await indexed((s) => (s.entities[0] = { ...s.entities[0], name: 'Олена Їжак', markdownBody: 'Живе у місті КИЇВ' }));
    for (const q of ['олена', 'ЇЖАК', 'київ']) {
      expect(sqliteIndexService.search(p.project.id, q).map((h) => h.id)).toContain(p.entities[0].id);
    }
  });

  it('finds links by operator even behind hundreds of entities', async () => {
    const p = await indexed((s) => {
      const base = s.entities[0];
      s.entities = [...s.entities, ...Array.from({ length: 400 }, (_, i) => ({ ...base, id: `bulk-${i}`, name: `Bulk ${i}` }))];
    });
    const links = sqliteIndexService.search(p.project.id, 'type:link');
    expect(links).toHaveLength(p.relationships.length);
  });

  it('treats % and _ as ordinary characters', async () => {
    const p = await indexed(() => {});
    expect(sqliteIndexService.search(p.project.id, '%_%')).toEqual([]);
  });

  it('keeps the capture title searchable after its page text arrives', async () => {
    const p = await indexed((s) => {
      s.sources[0] = { ...s.sources[0], captures: [{ id: 'c1', captured_at: '2026-01-01T00:00:00Z', url: 'https://x.test', title: 'Quarterly Ledger', files: [] }] };
    });
    sqliteIndexService.setSourceCaptureTexts(p.project.id, { [p.sources[0].id]: 'body of the page' });
    for (const q of ['quarterly ledger', 'body of the page']) {
      expect(sqliteIndexService.search(p.project.id, q).map((h) => h.id)).toEqual([p.sources[0].id]);
    }
  });
});

describe('offline OCR', () => {
  it('asks Tesseract for the system languages that are installed, plus English', () => {
    expect(tesseractLanguages(['uk-UA', 'en-PL', 'pl'], ['eng', 'osd', 'ukr'])).toEqual(['ukr', 'eng']);
    expect(tesseractLanguages(['ja'], ['eng'])).toEqual(['eng']);
    expect(tesseractLanguages(['uk'], [])).toEqual([]);
  });

  it('does not recreate a case that was locked while text was being recognised', async () => {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trace-ocr-')), 'case');
    await saveOcrText(dir, 'src-1', 'cap1', 'text');
    expect(fs.existsSync(dir)).toBe(false);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'project.md'), '');
    await saveOcrText(dir, 'src-1', 'cap1', 'text');
    expect(fs.readFileSync(path.join(dir, '.trace', 'ocr', 'src-1', 'cap1.txt'), 'utf8')).toBe('text');
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  });
});

describe('case templates', () => {
  it('has a blank template that adds nothing', () => {
    expect(CASE_TEMPLATES[0].id).toBe('blank');
    expect(buildTemplateRecords(getTemplate('blank'), 'x')).toEqual({});
  });
  it('unknown ids fall back to blank', () => {
    expect(getTemplate('nope').id).toBe('blank');
  });
  it('creates a subject entity and a checklist note, without inventing facts', () => {
    const { entity, note } = buildTemplateRecords(getTemplate('domain'), ' example.com ', new Date('2026-11-13T10:00:00Z'));
    expect(entity).toMatchObject({ type: 'website', name: 'example.com', tags: ['subject'], attributes: {}, aliases: [] });
    expect(note?.markdownBody).toMatch(/^# Checklist — domain\n\n- \[ \] /);
    expect(note?.tags).toEqual(['checklist']);
  });
  it('skips the entity when no subject is given', () => {
    const { entity, note } = buildTemplateRecords(getTemplate('person'), '   ');
    expect(entity).toBeUndefined();
    expect(note).toBeDefined();
  });
  it('every template is well formed', () => {
    const idsSeen = new Set<string>();
    for (const t of CASE_TEMPLATES) {
      expect(idsSeen.has(t.id)).toBe(false);
      idsSeen.add(t.id);
      if (t.id !== 'blank') {
        expect(t.checklist.length).toBeGreaterThan(3);
        expect(t.objective.length).toBeGreaterThan(20);
      }
    }
  });
});
