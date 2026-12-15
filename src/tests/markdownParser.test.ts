import { describe, it, expect } from 'vitest';
import {
  parseMarkdownFrontmatter,
  serializeMarkdownFrontmatter,
  parseEntityFile,
  serializeEntityFile,
  parseRelationshipFile,
  serializeRelationshipFile,
  parseNoteFile,
  serializeNoteFile,
  parseSourceFile,
  serializeSourceFile,
  parseProjectFile,
  serializeProjectFile,
} from '../services/markdownParser';

describe('Markdown Parser & Serializer', () => {
  it('parses frontmatter correctly', () => {
    const raw = `---
id: test-1
name: Test Subject
type: person
---

# Test Subject Body`;

    const { frontmatter, content } = parseMarkdownFrontmatter(raw);
    expect(frontmatter.id).toBe('test-1');
    expect(frontmatter.name).toBe('Test Subject');
    expect(content.trim()).toBe('# Test Subject Body');
  });

  it('preserves unknown metadata on notes and projects', () => {
    const noteRaw = `---
id: note-1
type: note
title: Investigation Notes
tags: [intel, cyber]
custom_field: secret_value
priority_level: 5
created_at: '2026-01-01T00:00:00.000Z'
updated_at: '2026-01-01T00:00:00.000Z'
---

# Investigation Notes Content`;

    const parsedNote = parseNoteFile(noteRaw, 'fallback');
    expect(parsedNote.title).toBe('Investigation Notes');
    expect(parsedNote.extraFrontmatter?.custom_field).toBe('secret_value');
    expect(parsedNote.extraFrontmatter?.priority_level).toBe(5);

    const reSerialized = serializeNoteFile(parsedNote);
    expect(reSerialized).toContain('custom_field: secret_value');
    expect(reSerialized).toContain('priority_level: 5');
  });

  it('handles Windows CRLF line endings in frontmatter', () => {
    const crlf = "---\r\nid: ent-win\r\ntype: person\r\nname: Windows User\r\n---\r\n\r\n# Hello CRLF";
    const entity = parseEntityFile(crlf, 'fallback');
    expect(entity.id).toBe('ent-win');
    expect(entity.name).toBe('Windows User');
    expect(entity.markdownBody.trim()).toBe('# Hello CRLF');
  });

  it('recovers gracefully from missing frontmatter', () => {
    const raw = '# Just Plain Markdown\n\nNo frontmatter delimiters here.';
    const entity = parseEntityFile(raw, 'fallback-id');
    expect(entity.id).toBe('fallback-id');
    expect(entity.name).toBe('fallback-id');
    expect(entity.markdownBody).toBe(raw);
  });

  it('recovers gracefully from invalid YAML syntax', () => {
    const raw = '---\nid: valid-id\nname: [unclosed array\n---\n\n# Body';
    const entity = parseEntityFile(raw, 'fallback');
    expect(entity.markdownBody.trim()).toBe('# Body');
  });

  it('gives note text back exactly as it was written, however often it is saved', () => {
    const note = { id: 'n1', type: 'note' as const, title: 'N', tags: [], created_at: '', updated_at: '', markdownBody: '' };
    for (const body of ['', 'one line', 'ends with a break\n', '\n\nstarts lower', '  - indented\n\n\n']) {
      let current = { ...note, markdownBody: body };
      for (let i = 0; i < 3; i++) current = { ...current, markdownBody: parseNoteFile(serializeNoteFile(current), 'n1').markdownBody };
      expect(current.markdownBody).toBe(body);
    }
  });
});

describe('handwritten files with an incomplete header', () => {
  // No dates at all, or dates without quotes (YAML reads those as Date): the header fails the schema.
  const headers = { 'no dates': '', 'bare dates': 'created_at: 2024-01-02\nupdated_at: 2024-01-02\naccessed_at: 2024-01-02\n' };
  for (const [label, dates] of Object.entries(headers)) {
    it(`keeps edits when the file is saved (${label})`, () => {
      const entity = parseEntityFile(`---\nid: p1\ntype: person\nname: Old\ntags: one\nmood: calm\n${dates}---\n\nText\n`, 'p1');
      expect(entity.tags).toEqual(['one']);
      const entityAgain = parseEntityFile(serializeEntityFile({ ...entity, name: 'New', tags: ['two'] }), 'p1');
      expect(entityAgain).toMatchObject({ name: 'New', tags: ['two'], markdownBody: 'Text' });
      expect(entityAgain.extraFrontmatter).toMatchObject({ mood: 'calm' });
      expect(entityAgain.extraFrontmatter).not.toHaveProperty('name');

      const rel = parseRelationshipFile(`---\nid: r1\ntype: knows\nsource_entity: a\ntarget_entity: b\n${dates}---\n\nText\n`, 'r1');
      expect(parseRelationshipFile(serializeRelationshipFile({ ...rel, type: 'owns', status: 'confirmed' }), 'r1')).toMatchObject({ type: 'owns', status: 'confirmed' });

      const source = parseSourceFile(`---\nid: s1\ntype: source\ntitle: Old\n${dates}---\n\nText\n`, 's1');
      expect(parseSourceFile(serializeSourceFile({ ...source, title: 'New' }), 's1').title).toBe('New');

      const note = parseNoteFile(`---\nid: n1\ntype: note\ntitle: Old\n${dates}---\n\nText\n`, 'n1');
      expect(parseNoteFile(serializeNoteFile({ ...note, title: 'New' }), 'n1').title).toBe('New');

      const project = parseProjectFile(`---\nid: c1\nname: Old\n${dates}---\n\nText\n`, 'c1');
      expect(parseProjectFile(serializeProjectFile({ ...project, name: 'New' }), 'c1').name).toBe('New');
    });
  }
});
