import type { Database, SqlJsStatic } from 'sql.js';
import {
  Entity,
  EntityType,
  Note,
  ProjectData,
  Relationship,
  RelationshipStatus,
  SearchResult,
  Source,
} from '@/types';
import { parseSearchQuery, type ParsedSearchQuery } from '@/features/search/queryParser';

interface SearchDoc {
  doc_id: string;
  project_id: string;
  doc_type: 'entity' | 'relationship' | 'source' | 'note' | 'project';
  title: string;
  subtitle: string;
  content: string;
  capture_text: string;
  tags: string[];
  entity_type?: EntityType;
  rel_status?: RelationshipStatus;
}

function fmTags(extraFrontmatter?: Record<string, any>): string[] {
  const raw = extraFrontmatter?.tags;
  if (!Array.isArray(raw)) return [];
  return raw.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim());
}

function buildSnippet(content: string, captureText: string, terms: string[]): string | undefined {
  if (terms.length === 0) {
    const base = content.trim() || captureText.trim();
    if (!base) return undefined;
    const prefix = !content.trim() && captureText.trim() ? '[Captured page / OCR] ' : '';
    const line = base.replace(/\s+/g, ' ').slice(0, 120);
    return `${prefix}${line}${base.length > 120 ? '…' : ''}`;
  }

  const lowerContent = content.toLowerCase();
  for (const term of terms) {
    const idx = lowerContent.indexOf(term);
    if (idx !== -1) {
      const start = Math.max(0, idx - 36);
      const end = Math.min(content.length, idx + term.length + 64);
      const slice = content.slice(start, end).replace(/\s+/g, ' ').trim();
      return `${start > 0 ? '…' : ''}${slice}${end < content.length ? '…' : ''}`;
    }
  }

  if (captureText) {
    const lowerCap = captureText.toLowerCase();
    for (const term of terms) {
      const idx = lowerCap.indexOf(term);
      if (idx !== -1) {
        const start = Math.max(0, idx - 36);
        const end = Math.min(captureText.length, idx + term.length + 64);
        const slice = captureText.slice(start, end).replace(/\s+/g, ' ').trim();
        return `[Captured page / OCR] ${start > 0 ? '…' : ''}${slice}${end < captureText.length ? '…' : ''}`;
      }
    }
  }

  return undefined;
}

/** Lowercased text a free-text term is looked up in. SQLite's own LOWER() and LIKE only fold ASCII, so “Київ” is folded here. */
const searchText = (doc: SearchDoc) => `${doc.title}\n${doc.subtitle}\n${doc.content}\n${doc.capture_text}\n${doc.tags.join(' ')}`.toLowerCase();

/** More than anyone reads through; a broad query such as type:entity must still not hide most of a case. */
export const MAX_RESULTS = 500;

function matchesDoc(doc: SearchDoc, parsed: ParsedSearchQuery): boolean {
  if (parsed.hasOperators && doc.doc_type === 'project') return false;

  if (parsed.kinds.length > 0 && !parsed.kinds.includes(doc.doc_type as any)) {
    return false;
  }

  if (parsed.entityTypes.length > 0) {
    if (doc.doc_type === 'entity') {
      if (!doc.entity_type || !parsed.entityTypes.includes(doc.entity_type)) return false;
    } else if (parsed.kinds.length === 0) {
      return false;
    }
  }

  if (parsed.statuses.length > 0) {
    if (doc.doc_type === 'relationship') {
      if (!doc.rel_status || !parsed.statuses.includes(doc.rel_status)) return false;
    } else if (parsed.kinds.length === 0 && parsed.entityTypes.length === 0) {
      return false;
    }
  }

  if (parsed.tags.length > 0) {
    const lowerTags = doc.tags.map((t) => t.toLowerCase());
    for (const reqTag of parsed.tags) {
      if (!lowerTags.includes(reqTag)) return false;
    }
  }

  if (parsed.terms.length > 0) {
    const haystack = searchText(doc);
    for (const term of parsed.terms) {
      if (!haystack.includes(term)) return false;
    }
  }

  return true;
}

class SqliteIndexService {
  private SQL: SqlJsStatic | null = null;
  private db: Database | null = null;
  private fallbackDocs: Map<string, SearchDoc> = new Map();
  /** Cached captured-page and OCR text per `${projectId}:${sourceId}` so re-indexing a source keeps its capture text. */
  private captureTexts: Map<string, string> = new Map();
  /** Capture titles, addresses and inline OCR that come from the source record itself, same keys. */
  private captureMeta: Map<string, string> = new Map();
  private isInitializing: Promise<void> | null = null;

  async init(savedBinary?: Uint8Array): Promise<void> {
    if (this.db) return;
    if (this.isInitializing) return this.isInitializing;

    this.isInitializing = (async () => {
      try {
        const sqlModule = await import('sql.js');
        const initFn = (sqlModule as any).default?.default || (sqlModule as any).default || sqlModule;

        if (typeof initFn === 'function') {
          this.SQL = await initFn({
            locateFile: (file: string) => {
              if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
                return `./${file}`;
              }
              if (typeof window === 'undefined') {
                try {
                  return `./node_modules/sql.js/dist/${file}`;
                } catch {}
              }
              return `/${file}`;
            },
          });

          if (savedBinary && savedBinary.length > 0) {
            this.db = new this.SQL!.Database(savedBinary);
          } else {
            this.db = new this.SQL!.Database();
          }

          this.initSchema();
        }
      } catch (err) {
        console.warn('WASM SQLite init note (using in-memory search fallback if needed):', err);
      }
    })();

    return this.isInitializing;
  }

  private initSchema() {
    if (!this.db) return;

    try {
      this.db.run(`
        CREATE TABLE IF NOT EXISTS entities (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          type TEXT,
          name TEXT,
          aliases_json TEXT,
          attributes_json TEXT,
          tags_json TEXT,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS relationships (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          type TEXT,
          source_entity TEXT,
          target_entity TEXT,
          directed INTEGER,
          status TEXT,
          confidence REAL,
          evidence_json TEXT,
          created_at TEXT
        );

        CREATE TABLE IF NOT EXISTS sources (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          title TEXT,
          url TEXT,
          source_type TEXT,
          accessed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          title TEXT,
          tags_json TEXT,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS search_documents (
          doc_id TEXT PRIMARY KEY,
          project_id TEXT,
          doc_type TEXT,
          title TEXT,
          subtitle TEXT,
          content TEXT,
          capture_text TEXT DEFAULT '',
          tags_str TEXT,
          tags_json TEXT DEFAULT '[]',
          entity_type TEXT,
          rel_status TEXT,
          search_text TEXT DEFAULT ''
        );

        CREATE INDEX IF NOT EXISTS idx_entities_project ON entities(project_id);
        CREATE INDEX IF NOT EXISTS idx_relationships_project ON relationships(project_id);
        CREATE INDEX IF NOT EXISTS idx_search_project ON search_documents(project_id);
      `);
      // Ensure newer columns exist if loading a saved binary from an older schema
      for (const colDef of [
        "capture_text TEXT DEFAULT ''",
        "tags_json TEXT DEFAULT '[]'",
        'entity_type TEXT',
        'rel_status TEXT',
        "search_text TEXT DEFAULT ''",
      ]) {
        try {
          this.db.run(`ALTER TABLE search_documents ADD COLUMN ${colDef}`);
        } catch {
          /* column already exists */
        }
      }
    } catch (e) {
      console.warn('Error running initSchema:', e);
    }
  }

  private upsertSearchDoc(doc: SearchDoc) {
    this.fallbackDocs.set(`${doc.project_id}:${doc.doc_id}`, doc);
    if (!this.db) return;
    try {
      this.db.run(
        `INSERT OR REPLACE INTO search_documents (
          doc_id, project_id, doc_type, title, subtitle, content, capture_text, tags_str, tags_json, entity_type, rel_status, search_text
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          doc.doc_id,
          doc.project_id,
          doc.doc_type,
          doc.title,
          doc.subtitle,
          doc.content,
          doc.capture_text,
          doc.tags.join(' '),
          JSON.stringify(doc.tags),
          doc.entity_type ?? null,
          doc.rel_status ?? null,
          searchText(doc),
        ],
      );
    } catch (e) {
      console.warn('upsertSearchDoc db error:', e);
    }
  }

  public rebuildIndex(projectData: ProjectData, sourceCaptureTexts?: Record<string, string>) {
    const projectId = projectData.project.id;

    if (sourceCaptureTexts) {
      for (const [sourceId, text] of Object.entries(sourceCaptureTexts)) {
        this.captureTexts.set(`${projectId}:${sourceId}`, text);
      }
    }

    if (this.db) {
      try {
        this.db.run(`DELETE FROM entities WHERE project_id = ?`, [projectId]);
        this.db.run(`DELETE FROM relationships WHERE project_id = ?`, [projectId]);
        this.db.run(`DELETE FROM sources WHERE project_id = ?`, [projectId]);
        this.db.run(`DELETE FROM notes WHERE project_id = ?`, [projectId]);
        this.db.run(`DELETE FROM search_documents WHERE project_id = ?`, [projectId]);
      } catch (e) {
        console.warn('rebuildIndex db error:', e);
      }
    }

    for (const [key, doc] of this.fallbackDocs.entries()) {
      if (doc.project_id === projectId) {
        this.fallbackDocs.delete(key);
      }
    }

    this.upsertSearchDoc({
      doc_id: projectId,
      project_id: projectId,
      doc_type: 'project',
      title: projectData.project.name,
      subtitle: 'Investigation Project',
      content: projectData.project.markdownBody,
      capture_text: '',
      tags: [],
    });

    for (const ent of projectData.entities) {
      this.indexEntity(projectId, ent);
    }

    for (const rel of projectData.relationships) {
      this.indexRelationship(projectId, rel);
    }

    for (const src of projectData.sources) {
      this.indexSource(projectId, src, sourceCaptureTexts?.[src.id]);
    }

    for (const note of projectData.notes) {
      this.indexNote(projectId, note);
    }
  }

  /** Starts SQLite and copies the current records into it, including edits made while it was loading. */
  public async initAndSync(): Promise<void> {
    if (this.db) return;
    await this.init();
    for (const doc of this.fallbackDocs.values()) this.upsertSearchDoc(doc);
  }

  /** Updates indexed captured-page and OCR text for a project's sources asynchronously. */
  public setSourceCaptureTexts(projectId: string, texts: Record<string, string>) {
    for (const [sourceId, text] of Object.entries(texts)) {
      const key = `${projectId}:${sourceId}`;
      this.captureTexts.set(key, text);
      const existing = this.fallbackDocs.get(key);
      if (existing && existing.doc_type === 'source') {
        this.upsertSearchDoc({ ...existing, capture_text: [this.captureMeta.get(key), text].filter(Boolean).join('\n\n') });
      }
    }
  }

  public indexEntity(projectId: string, ent: Entity) {
    const attributesStr = Object.entries(ent.attributes || {})
      .filter(([k, v]) => k !== 'photo' || (typeof v === 'string' && !v.startsWith('data:')))
      .map(([k, v]) => `${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`)
      .join(' ');
    const aliasesStr = (ent.aliases || []).join(' ');
    const tags = ent.tags || [];
    const ocrAttr = typeof ent.attributes?.ocr_text === 'string' ? ent.attributes.ocr_text : '';
    const fullContent = `${aliasesStr} ${attributesStr} ${ent.markdownBody || ''}`.trim();

    if (this.db) {
      try {
        this.db.run(
          `INSERT OR REPLACE INTO entities (id, project_id, type, name, aliases_json, attributes_json, tags_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ent.id,
            projectId,
            ent.type,
            ent.name,
            JSON.stringify(ent.aliases || []),
            JSON.stringify(ent.attributes || {}),
            JSON.stringify(tags),
            ent.updated_at,
          ],
        );
      } catch (e) {
        console.warn('indexEntity db error:', e);
      }
    }

    this.upsertSearchDoc({
      doc_id: ent.id,
      project_id: projectId,
      doc_type: 'entity',
      title: ent.name,
      subtitle: `Entity (${ent.type})${ent.aliases && ent.aliases.length > 0 ? ` • Alias: ${ent.aliases[0]}` : ''}`,
      content: fullContent,
      capture_text: ocrAttr,
      tags,
      entity_type: ent.type,
    });
  }

  public indexRelationship(projectId: string, rel: Relationship) {
    const tags = fmTags(rel.extraFrontmatter);
    if (this.db) {
      try {
        this.db.run(
          `INSERT OR REPLACE INTO relationships (id, project_id, type, source_entity, target_entity, directed, status, confidence, evidence_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            rel.id,
            projectId,
            rel.type,
            rel.source_entity,
            rel.target_entity,
            rel.directed ? 1 : 0,
            rel.status,
            rel.confidence,
            JSON.stringify(rel.evidence),
            rel.created_at,
          ],
        );
      } catch (e) {
        console.warn('indexRelationship db error:', e);
      }
    }

    this.upsertSearchDoc({
      doc_id: rel.id,
      project_id: projectId,
      doc_type: 'relationship',
      title: `Relationship: ${rel.type}`,
      subtitle: `${rel.source_entity} → ${rel.target_entity} [${rel.status}]`,
      content: rel.markdownBody,
      capture_text: '',
      tags,
      rel_status: rel.status,
    });
  }

  public indexSource(projectId: string, src: Source, captureText?: string) {
    const key = `${projectId}:${src.id}`;
    if (captureText !== undefined) {
      this.captureTexts.set(key, captureText);
    }
    const storedCaptureText = this.captureTexts.get(key) ?? '';
    const captureMeta = (src.captures ?? [])
      .map((c) => [c.title, c.url, c.final_url].filter(Boolean).join(' '))
      .filter(Boolean)
      .join('\n');
    const inlineOcr =
      typeof src.extraFrontmatter?.ocr_text === 'string'
        ? src.extraFrontmatter.ocr_text
        : typeof src.extraFrontmatter?.captured_text === 'string'
          ? src.extraFrontmatter.captured_text
          : '';
    const ownText = [captureMeta, inlineOcr].filter(Boolean).join('\n\n');
    this.captureMeta.set(key, ownText);
    const combinedCaptureText = [ownText, storedCaptureText].filter(Boolean).join('\n\n');
    const tags = fmTags(src.extraFrontmatter);

    if (this.db) {
      try {
        this.db.run(
          `INSERT OR REPLACE INTO sources (id, project_id, title, url, source_type, accessed_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [src.id, projectId, src.title, src.url || '', src.source_type, src.accessed_at],
        );
      } catch (e) {
        console.warn('indexSource db error:', e);
      }
    }

    this.upsertSearchDoc({
      doc_id: src.id,
      project_id: projectId,
      doc_type: 'source',
      title: src.title,
      subtitle: `Source (${src.source_type})${src.url ? ` • ${src.url}` : ''}`,
      content: src.markdownBody,
      capture_text: combinedCaptureText,
      tags,
    });
  }

  public indexNote(projectId: string, note: Note) {
    const tags = note.tags || [];
    if (this.db) {
      try {
        this.db.run(
          `INSERT OR REPLACE INTO notes (id, project_id, title, tags_json, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          [note.id, projectId, note.title, JSON.stringify(tags), note.updated_at],
        );
      } catch (e) {
        console.warn('indexNote db error:', e);
      }
    }

    this.upsertSearchDoc({
      doc_id: note.id,
      project_id: projectId,
      doc_type: 'note',
      title: note.title,
      subtitle: 'Investigation Note',
      content: note.markdownBody,
      capture_text: '',
      tags,
    });
  }

  public removeDoc(docId: string) {
    if (this.db) {
      try {
        this.db.run(`DELETE FROM entities WHERE id = ?`, [docId]);
        this.db.run(`DELETE FROM relationships WHERE id = ?`, [docId]);
        this.db.run(`DELETE FROM sources WHERE id = ?`, [docId]);
        this.db.run(`DELETE FROM notes WHERE id = ?`, [docId]);
        this.db.run(`DELETE FROM search_documents WHERE doc_id = ?`, [docId]);
      } catch (e) {
        console.warn('removeDoc db error:', e);
      }
    }
    for (const key of [...this.fallbackDocs.keys()]) {
      if (key.endsWith(`:${docId}`)) this.fallbackDocs.delete(key);
    }
    for (const key of [...this.captureTexts.keys()]) {
      if (key.endsWith(`:${docId}`)) this.captureTexts.delete(key);
    }
    for (const key of [...this.captureMeta.keys()]) {
      if (key.endsWith(`:${docId}`)) this.captureMeta.delete(key);
    }
  }

  public search(projectId: string, query: string): SearchResult[] {
    if (!query.trim()) return [];
    const parsed = parseSearchQuery(query);
    if (!parsed.hasOperators && parsed.terms.length === 0) return [];

    const toSearchResult = (doc: SearchDoc): SearchResult => ({
      id: doc.doc_id,
      type: doc.doc_type,
      title: doc.title,
      subtitle: doc.subtitle,
      snippet: buildSnippet(doc.content, doc.capture_text, parsed.terms),
      tags: doc.tags,
      entityType: doc.entity_type,
      relStatus: doc.rel_status,
    });

    if (this.db) {
      try {
        const where: string[] = ['project_id = ?'];
        const params: (string | number)[] = [projectId];

        for (const term of parsed.terms) {
          where.push('instr(search_text, ?) > 0');
          params.push(term);
        }

        const stmt = this.db.prepare(`
          SELECT doc_id, project_id, doc_type, title, subtitle, content, capture_text, tags_json, tags_str, entity_type, rel_status
          FROM search_documents
          WHERE ${where.join(' AND ')}
        `);

        stmt.bind(params);

        const results: SearchResult[] = [];
        while (stmt.step()) {
          const row = stmt.getAsObject() as Record<string, any>;
          let tags: string[] = [];
          try {
            tags = row.tags_json ? JSON.parse(String(row.tags_json)) : [];
          } catch {
            tags = row.tags_str ? String(row.tags_str).split(' ').filter(Boolean) : [];
          }
          const doc: SearchDoc = {
            doc_id: String(row.doc_id),
            project_id: String(row.project_id),
            doc_type: String(row.doc_type) as SearchDoc['doc_type'],
            title: String(row.title ?? ''),
            subtitle: String(row.subtitle ?? ''),
            content: String(row.content ?? ''),
            capture_text: String(row.capture_text ?? ''),
            tags: Array.isArray(tags) ? tags : [],
            entity_type: row.entity_type ? (String(row.entity_type) as EntityType) : undefined,
            rel_status: row.rel_status ? (String(row.rel_status) as RelationshipStatus) : undefined,
          };
          if (matchesDoc(doc, parsed)) {
            results.push(toSearchResult(doc));
            if (results.length >= MAX_RESULTS) break;
          }
        }
        stmt.free();
        return results;
      } catch (err) {
        console.warn('SQLite query fallback:', err);
      }
    }

    const results: SearchResult[] = [];
    for (const doc of this.fallbackDocs.values()) {
      if (doc.project_id !== projectId) continue;
      if (matchesDoc(doc, parsed)) {
        results.push(toSearchResult(doc));
        if (results.length >= MAX_RESULTS) break;
      }
    }
    return results;
  }

  public exportBinary(): Uint8Array | null {
    if (!this.db) return null;
    return this.db.export();
  }
}

export const sqliteIndexService = new SqliteIndexService();
