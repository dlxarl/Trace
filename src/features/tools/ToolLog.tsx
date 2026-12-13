import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ToolId } from '@/services/tools/catalog';
import { filterLog, isFinding, type LogFilter, type LogLine } from '@/services/tools/toolLog';

interface ToolLogProps {
  tool: ToolId;
  title: string;
  lines: LogLine[];
  live: boolean;
}

/** Live output of a tool: filter, copy, findings highlighted. Follows new lines unless scrolled up. */
export const ToolLog: React.FC<ToolLogProps> = ({ tool, title, lines, live }) => {
  const [filter, setFilter] = useState<LogFilter>('all');
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const counts = useMemo(
    () => ({ all: lines.length, findings: filterLog(tool, lines, 'findings').length, stderr: filterLog(tool, lines, 'stderr').length }),
    [lines, tool],
  );
  const shown = useMemo(() => filterLog(tool, lines, filter), [lines, tool, filter]);

  useEffect(() => {
    if (follow.current) box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [shown]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = () => navigator.clipboard.writeText(shown.map((l) => l.line).join('\n')).then(() => setCopied(true), () => {});

  return (
    <div>
      <div className="flex items-center gap-1 mb-1.5">
        <span className="t-label mr-2">{title}</span>
        {(
          [
            ['all', 'All'],
            ['findings', 'Findings'],
            ['stderr', 'Errors and progress'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={`h-[22px] px-2 rounded-[3px] text-[11px] ${filter === id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-400 hover:bg-[var(--t-hover)]'}`}
            title={id === 'stderr' ? 'What the tool writes to stderr' : undefined}
          >
            {label} <span className="font-mono tabular-nums text-zinc-500">{counts[id]}</span>
          </button>
        ))}
        <div className="flex-1" />
        <button type="button" className="t-btn !h-[22px]" onClick={copy} disabled={shown.length === 0}>
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div
        ref={box}
        tabIndex={0}
        aria-label={title}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="h-[260px] overflow-y-auto rounded-[3px] border border-[var(--t-border)] bg-[var(--t-code-bg)] py-2 font-mono text-[11px] leading-[1.55] select-text"
      >
        {shown.map((l, i) => (
          <div
            key={i}
            className={`px-2.5 whitespace-pre-wrap break-all ${
              isFinding(tool, l)
                ? 'text-[var(--t-text-strong)] bg-[var(--t-accent-bg)] shadow-[inset_2px_0_0_var(--t-accent)]'
                : l.stream === 'stderr'
                  ? 'text-zinc-500'
                  : l.stream === 'info'
                    ? 'text-[var(--t-accent)]'
                    : 'text-zinc-300'
            }`}
          >
            {l.line}
          </div>
        ))}
        {shown.length === 0 && !live && <div className="px-2.5 text-zinc-500">{filter === 'findings' ? 'No findings in the output.' : 'No lines.'}</div>}
        {live && <div className="px-2.5 text-zinc-500 motion-safe:animate-pulse">…</div>}
      </div>
    </div>
  );
};
