import React, { useEffect, useRef } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap, placeholder as placeholderText } from '@codemirror/view';
import { isSafeUrl } from '@/utils/url';
import { liveMarkdown } from './markdownDecorations';

interface LiveMarkdownProps {
  value: string;
  onChange: (value: string) => void;
  /** Click on a [[wikilink]]. */
  onOpenWikilink?: (target: string) => void;
  placeholder?: string;
  label: string;
  autoFocus?: boolean;
  className?: string;
}

/** Markdown field that shows the formatting while you type. The value stays plain Markdown. */
const LiveMarkdown: React.FC<LiveMarkdownProps> = ({ value, onChange, onOpenWikilink, placeholder = '', label, autoFocus, className = '' }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const callbacks = useRef({ onChange, onOpenWikilink });
  useEffect(() => {
    callbacks.current = { onChange, onOpenWikilink };
  });

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: value,
        selection: { anchor: value.length },
        extensions: [
          history(),
          Prec.high(keymap.of(markdownKeymap)),
          // Tab moves to the next control, as in any other field; ⌘] or Ctrl+] indents. Mod-/ opens the shortcuts of the app.
          keymap.of([...defaultKeymap.filter((k) => k.key !== 'Mod-/'), ...historyKeymap]),
          markdown({ base: markdownLanguage, addKeymap: false }),
          liveMarkdown,
          EditorView.lineWrapping,
          placeholderText(placeholder),
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) callbacks.current.onChange(u.state.doc.toString());
          }),
          EditorView.domEventHandlers({
            mousedown: (e, v) => {
              const link = (e.target as HTMLElement).closest?.<HTMLElement>('[data-href], [data-wikilink]');
              if (!link || e.button !== 0) return false;
              // On the line being edited a click places the cursor; with ⌘ or Ctrl it follows the link.
              const line = v.state.doc.lineAt(v.posAtDOM(link)).number;
              const editing = v.hasFocus && v.state.doc.lineAt(v.state.selection.main.head).number === line;
              if (editing && !e.metaKey && !e.ctrlKey) return false;
              e.preventDefault();
              const { href, wikilink } = link.dataset;
              if (wikilink) callbacks.current.onOpenWikilink?.(wikilink);
              else if (isSafeUrl(href)) window.open(href, '_blank', 'noopener,noreferrer');
              return true;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (autoFocus) view.focus();
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor keeps its own state; later values arrive through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    const now = view?.state.doc.toString();
    if (!view || now === undefined || now === value) return;
    // Replace only the part that differs, so the cursor and the scroll position stay.
    const shorter = Math.min(now.length, value.length);
    let from = 0;
    while (from < shorter && now[from] === value[from]) from++;
    let end = 0;
    while (end < shorter - from && now[now.length - 1 - end] === value[value.length - 1 - end]) end++;
    view.dispatch({ changes: { from, to: now.length - end, insert: value.slice(from, value.length - end) } });
  }, [value]);

  return <div ref={hostRef} className={`lm ${className}`} />;
};

export default LiveMarkdown;
