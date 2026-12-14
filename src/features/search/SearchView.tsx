import React, { useEffect, useMemo, useState } from 'react';
import { ENTITY_TYPES, RELATIONSHIP_STATUSES, SearchResult } from '@/types';
import {
  applyFilters,
  hasFilters,
  loadSavedSearches,
  NO_FILTERS,
  RECORD_KINDS,
  storeSavedSearches,
  type SavedSearch,
  type SearchFilters,
} from './filters';
import { parseSearchQuery } from './queryParser';
import { splitHighlights } from './highlight';
import { EmptyState } from '@/components/common/EmptyState';
import { Select } from '@/components/common/Select';
import { SkeletonRows } from '@/components/common/Skeleton';
import { Bookmark, Search, X } from 'lucide-react';

interface SearchViewProps {
  onSearch: (query: string) => Promise<SearchResult[]>;
  onSelectResult: (result: SearchResult) => void;
  initialQuery?: string;
  /** Saved searches are kept per case. */
  projectId?: string;
}

const EXAMPLE_OPERATORS = ['type:person', 'type:domain', 'tag:mcp', 'status:candidate'];

const HighlightedText: React.FC<{ text: string; terms: string[]; className?: string }> = ({ text, terms, className }) => {
  const segments = useMemo(() => splitHighlights(text, terms), [text, terms]);
  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.match ? (
          <mark
            key={idx}
            className="rounded-[2px] px-0.5 bg-amber-400/25 text-zinc-100 font-medium"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        ),
      )}
    </span>
  );
};

export const SearchView: React.FC<SearchViewProps> = ({
  onSearch,
  onSelectResult,
  initialQuery = '',
  projectId,
}) => {
  const [query, setQuery] = useState<string>(initialQuery);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [filters, setFilters] = useState<SearchFilters>(NO_FILTERS);
  const [saved, setSaved] = useState<SavedSearch[]>(() => (projectId ? loadSavedSearches(projectId) : []));
  const [savingName, setSavingName] = useState<string | null>(null);

  const parsed = useMemo(() => parseSearchQuery(query), [query]);

  useEffect(() => {
    setSaved(projectId ? loadSavedSearches(projectId) : []);
  }, [projectId]);

  const persist = (next: SavedSearch[]) => {
    setSaved(next);
    if (projectId) storeSavedSearches(projectId, next);
  };

  const saveCurrent = () => {
    const name = (savingName ?? '').trim();
    if (!name || !query.trim()) return;
    persist([...saved.filter((x) => x.name !== name), { id: `ss-${Date.now().toString(36)}`, name, query, filters }].slice(-50));
    setSavingName(null);
  };

  const toggleKind = (k: (typeof RECORD_KINDS)[number]['kind']) =>
    setFilters((f) => ({ ...f, kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] }));

  const appendOperator = (op: string) => {
    setQuery((prev) => {
      const trimmed = prev.trim();
      if (trimmed.toLowerCase().includes(op.toLowerCase())) return prev;
      return trimmed ? `${trimmed} ${op}` : `${op} `;
    });
  };

  useEffect(() => {
    let active = true;
    if (!query.trim()) {
      setResults([]);
      return;
    }

    setIsLoading(true);
    const timeout = setTimeout(async () => {
      try {
        const res = await onSearch(query);
        if (active) setResults(res);
      } catch (err) {
        console.error('Search error:', err);
      } finally {
        if (active) setIsLoading(false);
      }
    }, 120);

    return () => {
      active = false;
      clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Group by type
  const shown = applyFilters(results, filters);
  const entityResults = shown.filter((r) => r.type === 'entity');
  const relResults = shown.filter((r) => r.type === 'relationship');
  const sourceResults = shown.filter((r) => r.type === 'source');
  const noteResults = shown.filter((r) => r.type === 'note');

  const groups: { label: string; items: typeof results }[] = [
    { label: 'Entities', items: entityResults },
    { label: 'Relationships', items: relResults },
    { label: 'Sources', items: sourceResults },
    { label: 'Notes', items: noteResults },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="h-full flex flex-col bg-[var(--t-bg)]">
      <div className="h-[36px] shrink-0 flex items-center gap-2 px-2 border-b border-[var(--t-border)] bg-[var(--t-panel)]">
        <div className="relative flex-1 max-w-[680px]">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            placeholder="Search text, captured pages & OCR — supports type:, tag:, status:"
            aria-label="Full-text search query"
            className="t-input !h-[26px] !pl-7 !text-[12.5px]"
            spellCheck={false}
          />
        </div>
        {query && (
          <button type="button" onClick={() => setQuery('')} className="t-icon-btn" title="Clear" aria-label="Clear search">
            <X />
          </button>
        )}
        <div className="flex-1" />
        <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums">
          {isLoading ? 'searching…' : `${shown.length}${shown.length !== results.length ? ` of ${results.length}` : ''} ${shown.length === 1 && results.length === 1 ? 'match' : 'matches'}`}
        </span>
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-[var(--t-border)] text-[11.5px]">
        <span className="t-label mr-1">Show</span>
        {RECORD_KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={filters.kinds.includes(k.kind)}
            onClick={() => toggleKind(k.kind)}
            className={`px-2 h-[22px] rounded-full border ${
              filters.kinds.includes(k.kind)
                ? 'bg-[var(--t-active)] border-[var(--t-accent)] text-zinc-100'
                : 'border-[var(--t-border)] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {k.label}
          </button>
        ))}
        <Select
          aria-label="Entity type"
          className="t-input !h-[22px] !w-auto"
          value={filters.entityType}
          onChange={(e) => setFilters((f) => ({ ...f, entityType: e.target.value as SearchFilters['entityType'] }))}
        >
          <option value="">Any entity type</option>
          {ENTITY_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Link status"
          className="t-input !h-[22px] !w-auto"
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as SearchFilters['status'] }))}
        >
          <option value="">Any link status</option>
          {RELATIONSHIP_STATUSES.map((st) => (
            <option key={st.status} value={st.status}>
              {st.label}
            </option>
          ))}
        </Select>
        {hasFilters(filters) && (
          <button type="button" className="text-zinc-400 hover:text-zinc-200" onClick={() => setFilters(NO_FILTERS)}>
            Reset filters
          </button>
        )}

        <div className="flex-1" />

        {projectId &&
          (savingName === null ? (
            <button
              type="button"
              className="t-btn"
              disabled={!query.trim()}
              onClick={() => setSavingName(query.trim().slice(0, 40))}
              title="Remember this search and its filters"
            >
              <Bookmark className="w-3 h-3 opacity-70" />
              Save search
            </button>
          ) : (
            <span className="flex items-center gap-1">
              <input
                className="t-input !h-[22px] w-[160px]"
                autoFocus
                value={savingName}
                onChange={(e) => setSavingName(e.target.value)}
                onKeyDown={(e) => (e.key === 'Enter' ? saveCurrent() : e.key === 'Escape' && setSavingName(null))}
                aria-label="Name for this search"
              />
              <button type="button" className="t-btn t-btn-primary" onClick={saveCurrent}>
                Save
              </button>
              <button type="button" className="t-btn" onClick={() => setSavingName(null)}>
                Cancel
              </button>
            </span>
          ))}
      </div>

      {parsed.hasOperators && (
        <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1 border-b border-[var(--t-border-subtle)] bg-[var(--t-panel)] text-[11px]">
          <span className="t-label">Operators</span>
          {parsed.kinds.map((k) => (
            <span key={`k:${k}`} className="px-1.5 py-[1px] rounded bg-[var(--t-active)] border border-[var(--t-border)] font-mono text-zinc-200">
              type:{k}
            </span>
          ))}
          {parsed.entityTypes.map((et) => (
            <span key={`et:${et}`} className="px-1.5 py-[1px] rounded bg-[var(--t-active)] border border-[var(--t-border)] font-mono text-zinc-200">
              type:{et}
            </span>
          ))}
          {parsed.tags.map((t) => (
            <span key={`tag:${t}`} className="px-1.5 py-[1px] rounded bg-[var(--t-active)] border border-[var(--t-border)] font-mono text-zinc-200">
              tag:{t}
            </span>
          ))}
          {parsed.statuses.map((st) => (
            <span key={`st:${st}`} className="px-1.5 py-[1px] rounded bg-[var(--t-active)] border border-[var(--t-border)] font-mono text-zinc-200">
              status:{st}
            </span>
          ))}
        </div>
      )}

      {saved.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-[var(--t-border)] text-[11.5px]" aria-label="Saved searches">
          <span className="t-label mr-1">Saved</span>
          {saved.map((x) => (
            <span key={x.id} className="inline-flex items-center rounded-full border border-[var(--t-border)] overflow-hidden">
              <button
                type="button"
                className="pl-2 pr-1.5 h-[22px] text-zinc-300 hover:bg-[var(--t-hover)]"
                onClick={() => {
                  setQuery(x.query);
                  setFilters(x.filters);
                }}
                title={`“${x.query}”`}
              >
                {x.name}
              </button>
              <button
                type="button"
                className="px-1.5 h-[22px] text-zinc-500 hover:text-rose-400 hover:bg-[var(--t-hover)]"
                onClick={() => persist(saved.filter((y) => y.id !== x.id))}
                aria-label={`Delete saved search ${x.name}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-y-auto text-[12px]">
        {!query && (
          <EmptyState
            icon={<Search />}
            title="Search across this investigation"
            description="Matches entity names, aliases, attributes, relationship claims, source extracts, preserved page captures, OCR text, and notes."
            actions={
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {EXAMPLE_OPERATORS.map((op) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => appendOperator(op)}
                    className="t-btn font-mono text-[11px]"
                    title={`Filter with ${op}`}
                  >
                    {op}
                  </button>
                ))}
              </div>
            }
          />
        )}
        {isLoading && query && results.length === 0 && <SkeletonRows count={6} label="Searching case records…" />}
        {!isLoading && query && shown.length === 0 && (
          <EmptyState
            icon={<Search />}
            title={`No records match “${query}”`}
            description={
              hasFilters(filters)
                ? 'Active record filters may be hiding matching results.'
                : 'Try a shorter term, an alias, or operators like type:person, tag:vip, or status:candidate.'
            }
            actions={
              hasFilters(filters) ? (
                <button type="button" onClick={() => setFilters(NO_FILTERS)} className="t-btn">
                  Reset filters
                </button>
              ) : undefined
            }
          />
        )}
        {groups.map((g) => (
          <section key={g.label}>
            <div className="h-[24px] flex items-center gap-2 px-4 bg-[var(--t-panel)] border-b border-[var(--t-border)] sticky top-0 z-10">
              <span className="t-label">{g.label}</span>
              <span className="font-mono text-[10px] text-zinc-500 tabular-nums">{g.items.length}</span>
            </div>
            {g.items.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectResult(item)}
                className="px-4 py-[6px] border-b border-[var(--t-border-subtle)] hover:bg-[var(--t-hover)] cursor-pointer"
              >
                <div className="flex items-baseline gap-2 min-w-0">
                  <HighlightedText text={item.title} terms={parsed.terms} className="text-zinc-100 truncate" />
                  <HighlightedText text={item.subtitle} terms={parsed.terms} className="text-[11px] text-zinc-500 truncate" />
                  {item.tags && item.tags.length > 0 && (
                    <span className="flex items-center gap-1 shrink-0 max-[900px]:hidden">
                      {item.tags.slice(0, 3).map((t) => (
                        <span key={t} className="font-mono text-[10px] px-1 rounded border border-[var(--t-border)] text-zinc-400">
                          #<HighlightedText text={t} terms={parsed.terms} />
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="ml-auto font-mono text-[10px] text-zinc-500 shrink-0">{item.id}</span>
                </div>
                {item.snippet && (
                  <div className="text-[11.5px] text-zinc-400 truncate font-mono mt-0.5">
                    <HighlightedText text={item.snippet} terms={parsed.terms} />
                  </div>
                )}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
};
