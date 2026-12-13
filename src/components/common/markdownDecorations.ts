/**
 * Live Markdown for CodeMirror: text is shown formatted while it is being
 * written, and the Markdown signs appear only on the lines being edited.
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';

export type MarkdownSpan =
  | { kind: 'line'; from: number; className: string }
  | { kind: 'mark'; from: number; to: number; className: string; href?: string; wikilink?: string }
  | { kind: 'hide'; from: number; to: number }
  | { kind: 'bullet'; from: number; to: number }
  | { kind: 'task'; from: number; to: number; done: boolean };

const INLINE: Record<string, string> = {
  StrongEmphasis: 'lm-strong',
  Emphasis: 'lm-em',
  Strikethrough: 'lm-strike',
  InlineCode: 'lm-code',
};
const INLINE_SIGNS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);
const WIKILINK = /\[\[([^[\]\n]+)\]\]/g;

/** What to show between two positions. Lines for which `isEditing` is true keep their Markdown signs. */
export function describeMarkdown(state: EditorState, from: number, to: number, isEditing: (lineNumber: number) => boolean): MarkdownSpan[] {
  const out: MarkdownSpan[] = [];
  const doc = state.doc;
  const tree = ensureSyntaxTree(state, to, 50) ?? syntaxTree(state);
  const editing = (pos: number) => isEditing(doc.lineAt(pos).number);
  const inCode = (pos: number) => {
    for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1); n; n = n.parent) {
      if (n.name === 'InlineCode' || n.name === 'FencedCode' || n.name === 'CodeBlock') return true;
    }
    return false;
  };
  const eachLine = (a: number, b: number, fn: (lineFrom: number) => void) => {
    const last = doc.lineAt(Math.min(b, to)).number;
    for (let n = doc.lineAt(Math.max(a, from)).number; n <= last; n++) fn(doc.line(n).from);
  };
  /** A sign together with the space after it. */
  const withSpace = (end: number) => (doc.sliceString(end, end + 1) === ' ' ? end + 1 : end);

  const wikilinks: { from: number; to: number }[] = [];
  const start = doc.lineAt(from).from;
  for (const m of doc.sliceString(start, doc.lineAt(to).to).matchAll(WIKILINK)) {
    const a = start + m.index;
    const b = a + m[0].length;
    if (inCode(a)) continue;
    wikilinks.push({ from: a, to: b });
    out.push({ kind: 'mark', from: a + 2, to: b - 2, className: 'lm-link', wikilink: m[1].trim() });
    if (!editing(a)) out.push({ kind: 'hide', from: a, to: a + 2 }, { kind: 'hide', from: b - 2, to: b });
  }
  const inWikilink = (a: number, b: number) => wikilinks.some((w) => a < w.to && b > w.from);

  tree.iterate({
    from,
    to,
    enter: (node) => {
      const { name } = node;
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) {
        out.push({ kind: 'line', from: doc.lineAt(node.from).from, className: `lm-h lm-h${Math.min(Number(heading[1]), 4)}` });
      } else if (name === 'HeaderMark' && node.node.parent?.name.startsWith('ATX')) {
        if (!editing(node.from)) out.push({ kind: 'hide', from: node.from, to: withSpace(node.to) });
      } else if (INLINE[name]) {
        out.push({ kind: 'mark', from: node.from, to: node.to, className: INLINE[name] });
      } else if (INLINE_SIGNS.has(name) && INLINE[node.node.parent?.name ?? '']) {
        if (!editing(node.from)) out.push({ kind: 'hide', from: node.from, to: node.to });
      } else if (name === 'Blockquote') {
        eachLine(node.from, node.to, (l) => out.push({ kind: 'line', from: l, className: 'lm-quote' }));
      } else if (name === 'QuoteMark') {
        if (!editing(node.from)) out.push({ kind: 'hide', from: node.from, to: withSpace(node.to) });
      } else if (name === 'FencedCode' || name === 'CodeBlock') {
        eachLine(node.from, node.to, (l) => out.push({ kind: 'line', from: l, className: 'lm-codeblock' }));
      } else if (name === 'HorizontalRule') {
        if (!editing(node.from)) {
          out.push({ kind: 'line', from: doc.lineAt(node.from).from, className: 'lm-hr' }, { kind: 'hide', from: node.from, to: node.to });
        }
      } else if (name === 'ListMark') {
        const task = node.node.nextSibling?.name === 'Task';
        if (editing(node.from)) return;
        if (task) out.push({ kind: 'hide', from: node.from, to: withSpace(node.to) });
        else if (node.node.parent?.parent?.name === 'BulletList') out.push({ kind: 'bullet', from: node.from, to: node.to });
      } else if (name === 'TaskMarker') {
        const done = /x/i.test(doc.sliceString(node.from, node.to));
        if (!editing(node.from)) out.push({ kind: 'task', from: node.from, to: node.to, done });
        const line = doc.lineAt(node.from);
        if (done && node.to < line.to) out.push({ kind: 'mark', from: node.to, to: line.to, className: 'lm-done' });
      } else if (name === 'Link' || name === 'Image') {
        if (inWikilink(node.from, node.to)) return false;
        const url = node.node.getChild('URL');
        const signs = node.node.getChildren('LinkMark');
        // [text](address): signs are "[", "]", "(", ")". Other forms stay as typed.
        if (!url || signs.length < 4 || signs[0].to >= signs[1].from) return;
        out.push({ kind: 'mark', from: signs[0].to, to: signs[1].from, className: 'lm-link', href: doc.sliceString(url.from, url.to) });
        if (!editing(node.from) && doc.lineAt(node.from).number === doc.lineAt(node.to).number) {
          out.push({ kind: 'hide', from: signs[0].from, to: signs[0].to }, { kind: 'hide', from: signs[1].from, to: node.to });
        }
      } else if (name === 'URL' && !['Link', 'Image', 'LinkReference'].includes(node.node.parent?.name ?? '')) {
        const text = doc.sliceString(node.from, node.to);
        if (!inWikilink(node.from, node.to)) {
          out.push({ kind: 'mark', from: node.from, to: node.to, className: 'lm-link', href: /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : text.includes('@') ? `mailto:${text}` : `https://${text}` });
        }
      }
    },
  });
  return out;
}

class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'lm-bullet';
    el.textContent = '•';
    return el;
  }
}

class TaskBox extends WidgetType {
  readonly done: boolean;
  constructor(done: boolean) {
    super();
    this.done = done;
  }
  eq(other: TaskBox) {
    return other.done === this.done;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = this.done;
    box.className = 'lm-task';
    box.setAttribute('aria-label', this.done ? 'Done' : 'Not done');
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(box);
      if (!/^\[[ xX]\]$/.test(view.state.sliceDoc(pos, pos + 3))) return;
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.done ? ' ' : 'x' }, userEvent: 'input' });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

function toRange(s: MarkdownSpan): Range<Decoration> | null {
  if (s.kind === 'line') return Decoration.line({ class: s.className }).range(s.from);
  if (s.from >= s.to) return null;
  if (s.kind === 'hide') return Decoration.replace({}).range(s.from, s.to);
  if (s.kind === 'bullet') return Decoration.replace({ widget: new Bullet() }).range(s.from, s.to);
  if (s.kind === 'task') return Decoration.replace({ widget: new TaskBox(s.done) }).range(s.from, s.to);
  const attributes: Record<string, string> = {};
  if (s.href) attributes['data-href'] = s.href;
  if (s.wikilink) attributes['data-wikilink'] = s.wikilink;
  return Decoration.mark({ class: s.className, attributes }).range(s.from, s.to);
}

/** Numbers of the lines the cursor or selection touches while the editor is in use. */
function editedLines(view: EditorView): (line: number) => boolean {
  if (!view.hasFocus) return () => false;
  const { doc, selection } = view.state;
  const ranges = selection.ranges.map((r) => [doc.lineAt(r.from).number, doc.lineAt(r.to).number]);
  return (line) => ranges.some(([a, b]) => line >= a && line <= b);
}

function build(view: EditorView): DecorationSet {
  const isEditing = editedLines(view);
  const spans = view.visibleRanges.flatMap((r) => describeMarkdown(view.state, r.from, r.to, isEditing));
  return Decoration.set(spans.map(toRange).filter((r): r is Range<Decoration> => r !== null), true);
}

export const liveMarkdown = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      // While text is being composed (IME, dead keys) the line must not be redrawn under the cursor.
      if (u.view.composing && u.docChanged) {
        this.decorations = this.decorations.map(u.changes);
        return;
      }
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = build(u.view);
    }
  },
  { decorations: (p) => p.decorations },
);
