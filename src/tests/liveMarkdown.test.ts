import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { describeMarkdown } from '@/components/common/markdownDecorations';

/** What the reader sees: hidden signs removed, widgets as characters. */
function shown(doc: string, editing: number[] = []) {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
  const spans = describeMarkdown(state, 0, doc.length, (l) => editing.includes(l));
  let text = doc;
  for (const s of spans.filter((x) => x.kind !== 'line' && x.kind !== 'mark').sort((a, b) => b.from - a.from)) {
    const to = 'to' in s ? s.to : s.from;
    text = text.slice(0, s.from) + (s.kind === 'bullet' ? '•' : s.kind === 'task' ? (s.done ? '☑' : '☐') : '') + text.slice(to);
  }
  return { text, spans };
}

describe('live Markdown', () => {
  it('hides the signs outside the line being edited', () => {
    const doc = '# Title\n**bold** and *it* and `code`\n~~old~~';
    expect(shown(doc).text).toBe('Title\nbold and it and code\nold');
    expect(shown(doc, [2]).text).toBe('Title\n**bold** and *it* and `code`\nold');
  });

  it('shows bullets and checkboxes, and leaves numbers alone', () => {
    expect(shown('- one\n- [ ] call\n- [x] sent\n\n1. first').text).toBe('• one\n☐ call\n☑ sent\n\n1. first');
  });

  it('turns links and wikilinks into clickable text', () => {
    const { text, spans } = shown('See [site](https://a.example/x) and [[Олена Р.]] or https://b.example');
    expect(text).toBe('See site and Олена Р. or https://b.example');
    const marks = spans.filter((s) => s.kind === 'mark');
    expect(marks.map((m) => m.href ?? m.wikilink).sort()).toEqual(['https://a.example/x', 'https://b.example', 'Олена Р.'].sort());
  });

  it('keeps code as typed', () => {
    const doc = '```\n**not bold** [[x]]\n```\n`[[y]]`';
    const { spans } = shown(doc);
    expect(spans.some((s) => s.kind === 'mark' && (s.wikilink || s.className === 'lm-strong'))).toBe(false);
  });

  it('hides quote signs and draws rules', () => {
    const { text, spans } = shown('> said\n\n---\n\nend');
    expect(text).toBe('said\n\n\n\nend');
    expect(spans.filter((s) => s.kind === 'line').map((s) => s.className)).toEqual(['lm-quote', 'lm-hr']);
  });
});
