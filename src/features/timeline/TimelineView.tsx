import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, Camera, ExternalLink, FileText, Network, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { parsePartialDate, RELATIONSHIP_STATUSES, type ProjectData, type RelationshipStatus } from '@/types';
import { Select } from '@/components/common/Select';
import { EmptyState } from '@/components/common/EmptyState';
import { listenForGestures } from '@/utils/wheelGestures';
import { asOfDateForPeriod, buildTimeline, buildTimelineTicks, timelineTags, type PeriodItem } from './buildTimeline';

interface Props {
  projectData: ProjectData;
  onOpenRelationship: (id: string) => void;
  onOpenSource: (id: string) => void;
  /** Opens the Graph view filtered "As of" the clicked bar's date and selects the relationship. */
  onOpenGraphAsOf?: (date: string, relationshipId: string) => void;
}

const statusColor = (s: string) => `var(--t-status-${s})`;
const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

/** Chronology of the case: relationship periods as bars on one zoomable axis, source dates as markers. */
export const TimelineView: React.FC<Props> = ({
  projectData,
  onOpenRelationship,
  onOpenSource,
  onOpenGraphAsOf,
}) => {
  const [entityId, setEntityId] = useState('');
  const [status, setStatus] = useState<RelationshipStatus | ''>('');
  const [tag, setTag] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [includeSources, setIncludeSources] = useState(true);
  const [zoom, setZoom] = useState(1);

  const tags = useMemo(() => timelineTags(projectData), [projectData]);

  const fromValid = !fromDate.trim() || Boolean(parsePartialDate(fromDate));
  const toValid = !toDate.trim() || Boolean(parsePartialDate(toDate));

  const tl = useMemo(
    () =>
      buildTimeline(projectData, {
        entityId: entityId || null,
        status: status || null,
        tag: tag || null,
        fromDate: fromValid && fromDate.trim() ? fromDate.trim() : null,
        toDate: toValid && toDate.trim() ? toDate.trim() : null,
        includeSources,
      }),
    [projectData, entityId, status, tag, fromDate, toDate, fromValid, toValid, includeSources],
  );

  const span = Math.max(1, tl.max - tl.min);
  const pctNum = (t: number) => Math.max(0, Math.min(100, ((t - tl.min) / span) * 100));
  const pct = (t: number) => `${pctNum(t)}%`;

  const ticks = useMemo(() => buildTimelineTicks(tl.min, tl.max, Math.round(8 * zoom)), [tl.min, tl.max, zoom]);

  const hasFilters = Boolean(entityId || status || tag || fromDate.trim() || toDate.trim());
  const resetFilters = () => {
    setEntityId('');
    setStatus('');
    setTag('');
    setFromDate('');
    setToDate('');
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const axisRef = useRef<HTMLDivElement>(null);
  /** The point of the axis (0–1) that has to stay at this window x after the next zoom. */
  const holdRef = useRef<{ ratio: number; x: number } | null>(null);

  const zoomTo = (next: number, clientX?: number) => {
    const axis = axisRef.current?.getBoundingClientRect();
    const view = scrollRef.current?.getBoundingClientRect();
    if (axis && view) {
      // Without a cursor, hold the middle of the visible part.
      const x = clientX ?? (Math.max(axis.left, view.left + 300) + view.right) / 2;
      holdRef.current = { ratio: Math.max(0, Math.min(1, (x - axis.left) / axis.width)), x };
    }
    setZoom(Math.max(1, Math.min(MAX_ZOOM, next)));
  };
  const stepZoom = (dir: 1 | -1) =>
    zoomTo(dir > 0 ? (ZOOM_STEPS.find((z) => z > zoom + 0.01) ?? MAX_ZOOM) : ([...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.01) ?? 1));

  useLayoutEffect(() => {
    const hold = holdRef.current;
    holdRef.current = null;
    const axis = axisRef.current?.getBoundingClientRect();
    if (hold && axis && scrollRef.current) scrollRef.current.scrollLeft += axis.left + hold.ratio * axis.width - hold.x;
  }, [zoom]);

  const isEmpty = tl.items.length === 0;
  const zoomByRef = useRef<(factor: number, clientX: number) => void>(() => {});
  useEffect(() => {
    zoomByRef.current = (factor, clientX) => zoomTo(zoom * factor, clientX);
  });
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let factor = 1;
    let raf = 0;
    const stop = listenForGestures(el, {
      mode: () => 'pan',
      // Plain scrolling stays with the browser.
      accepts: (_e, move) => move?.kind !== 'pan',
      onMove: (move, clientX) => {
        if (move.kind !== 'zoom') return;
        factor *= move.factor;
        raf ||= requestAnimationFrame(() => {
          raf = 0;
          zoomByRef.current(factor, clientX);
          factor = 1;
        });
      },
    });
    return () => {
      stop();
      cancelAnimationFrame(raf);
    };
  }, [isEmpty]);

  const handleBarClick = (e: React.MouseEvent<HTMLButtonElement>, it: PeriodItem) => {
    e.stopPropagation();
    if (!onOpenGraphAsOf) {
      onOpenRelationship(it.id);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = rect.width > 8 ? (e.clientX - rect.left) / rect.width : undefined;
    const asOfDate = asOfDateForPeriod(it, ratio, tl);
    onOpenGraphAsOf(asOfDate, it.id);
  };

  const periodCount = tl.items.filter((i) => i.kind === 'period').length;

  return (
    <div className="h-full flex flex-col bg-[var(--t-bg)] text-[12px]">
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b border-[var(--t-border)] bg-[var(--t-panel)]">
        <span className="t-label mr-1">Timeline</span>
        <span className="text-[11px] text-zinc-400 truncate">
          {periodCount} period{periodCount === 1 ? '' : 's'} · {tl.undated} undated link{tl.undated === 1 ? '' : 's'}
        </span>

        <div className="flex-1 min-w-[8px]" />

        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value as RelationshipStatus | '')}
          className="t-input !h-[24px] !w-auto"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {RELATIONSHIP_STATUSES.map((st) => (
            <option key={st.status} value={st.status}>
              {st.label}
            </option>
          ))}
        </Select>

        <Select
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          className="t-input !h-[24px] !w-auto"
          aria-label="Filter by tag"
          disabled={tags.length === 0}
        >
          <option value="">{tags.length ? 'All tags' : 'No tags'}</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </Select>

        <Select
          value={entityId}
          onChange={(e) => setEntityId(e.target.value)}
          className="t-input !h-[24px] !w-[160px]"
          aria-label="Filter by entity"
        >
          <option value="">All entities</option>
          {[...projectData.entities]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </Select>

        <div className="flex items-center gap-1" role="group" aria-label="Date range">
          <input
            type="text"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            placeholder="From YYYY-MM"
            aria-label="From date"
            spellCheck={false}
            className={`t-input !h-[24px] !w-[106px] font-mono text-[11px] ${!fromValid ? '!border-rose-500/70' : ''}`}
            title="Start of visible window (YYYY, YYYY-MM or YYYY-MM-DD)"
          />
          <span className="text-zinc-500">–</span>
          <input
            type="text"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            placeholder="To YYYY-MM"
            aria-label="To date"
            spellCheck={false}
            className={`t-input !h-[24px] !w-[106px] font-mono text-[11px] ${!toValid ? '!border-rose-500/70' : ''}`}
            title="End of visible window (YYYY, YYYY-MM or YYYY-MM-DD)"
          />
        </div>

        <label className="flex items-center gap-1.5 text-zinc-400 px-1 cursor-pointer">
          <input
            type="checkbox"
            className="accent-[var(--t-accent)]"
            checked={includeSources}
            onChange={(e) => setIncludeSources(e.target.checked)}
          />
          Sources
        </label>

        {hasFilters && (
          <button type="button" onClick={resetFilters} className="text-zinc-400 hover:text-zinc-100 px-1">
            Reset
          </button>
        )}

        <div className="flex items-center border border-[var(--t-border)] rounded-[3px] h-[24px] overflow-hidden" role="group" aria-label="Timeline zoom">
          <button
            type="button"
            className="px-1.5 h-full text-zinc-400 hover:text-zinc-100 hover:bg-[var(--t-hover)] disabled:opacity-40"
            disabled={zoom <= 1}
            onClick={() => stepZoom(-1)}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 font-mono text-[10.5px] text-zinc-300 tabular-nums select-none min-w-[38px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="px-1.5 h-full text-zinc-400 hover:text-zinc-100 hover:bg-[var(--t-hover)] disabled:opacity-40"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => stepZoom(1)}
            aria-label="Zoom in"
            title="Zoom in (or pinch, or Cmd/Ctrl + scroll)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {zoom > 1 && (
            <button
              type="button"
              className="px-1.5 h-full border-l border-[var(--t-border)] text-zinc-400 hover:text-zinc-100 hover:bg-[var(--t-hover)]"
              onClick={() => zoomTo(1)}
              aria-label="Reset zoom"
              title="Fit full range"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {isEmpty ? (
        <EmptyState
          icon={<CalendarRange />}
          title={hasFilters ? 'No dated records match these filters' : 'No dated periods or sources yet'}
          description={
            hasFilters
              ? 'Broaden or reset the status, tag, entity or date-range filter.'
              : 'Open a relationship and fill in Time period (for example 2019-03 to 2022-06), or set an access/capture date on a source.'
          }
          actions={
            hasFilters ? (
              <button type="button" onClick={resetFilters} className="t-btn">
                Reset filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex-1 min-h-0 overflow-auto" ref={scrollRef}>
          <div style={{ minWidth: `calc(300px + ${Math.round(zoom * 540)}px)`, width: zoom > 1 ? `calc(300px + (100% - 300px) * ${zoom})` : '100%' }}>
            {/* Sticky time axis */}
            <div className="sticky top-0 z-20 bg-[var(--t-bg)] border-b border-[var(--t-border-subtle)] flex">
              <div className="sticky left-0 z-30 w-[300px] shrink-0 bg-[var(--t-bg)] border-r border-[var(--t-border-subtle)] px-3 flex items-center text-[10.5px] text-zinc-500">
                Click a bar to open Graph “As of”
              </div>
              <div ref={axisRef} className="relative flex-1 h-[24px] mx-4">
                {ticks.map((tick) => (
                  <span
                    key={`${tick.ms}-${tick.label}`}
                    className={`absolute top-1 text-[10.5px] font-mono text-zinc-500 whitespace-nowrap ${pctNum(tick.ms) < 1 ? '' : pctNum(tick.ms) > 99 ? '-translate-x-full' : '-translate-x-1/2'}`}
                    style={{ left: pct(tick.ms) }}
                  >
                    {tick.label}
                  </span>
                ))}
              </div>
            </div>

            {tl.items.map((it) => {
              const leftPct = it.kind === 'period' ? pctNum(Math.max(tl.min, it.from)) : pctNum(it.at);
              const rightPct = it.kind === 'period' ? pctNum(Math.min(tl.max, it.to ?? tl.max)) : leftPct;
              return (
                <div
                  key={`${it.kind}-${it.id}`}
                  className="group flex items-center h-[30px] border-b border-[var(--t-border-subtle)] hover:bg-[var(--t-hover)]"
                >
                  <div
                    onClick={() => (it.kind === 'period' ? onOpenRelationship(it.id) : onOpenSource(it.id))}
                    className="sticky left-0 z-10 w-[300px] h-full shrink-0 px-3 flex items-center gap-2 min-w-0 bg-[var(--t-bg)] group-hover:bg-[var(--t-hover)] border-r border-[var(--t-border-subtle)] cursor-pointer"
                    title={
                      it.kind === 'period'
                        ? `Edit relationship: ${it.label} (${it.type})\n${it.fromText} → ${it.toText}`
                        : `Open source: ${it.label}\n${it.atText}`
                    }
                  >
                    {it.kind === 'period' ? (
                      <>
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: statusColor(it.status) }} />
                        <span className="truncate text-zinc-200 flex-1">{it.label}</span>
                        <span className="font-mono text-[10.5px] text-zinc-500 shrink-0 truncate max-w-[84px]">{it.type}</span>
                        <ExternalLink className="w-3 h-3 text-zinc-500 opacity-0 group-hover:opacity-100 shrink-0" />
                      </>
                    ) : (
                      <>
                        {it.preserved ? (
                          <Camera className="w-3 h-3 text-zinc-500 shrink-0" />
                        ) : (
                          <FileText className="w-3 h-3 text-zinc-500 shrink-0" />
                        )}
                        <span className="truncate text-zinc-400 flex-1">{it.label}</span>
                      </>
                    )}
                  </div>

                  <div className="relative flex-1 h-full mx-4">
                    {it.kind === 'period' ? (
                      <button
                        type="button"
                        onClick={(e) => handleBarClick(e, it)}
                        aria-label={`Open Graph as of ${it.asOfIso} for ${it.label}`}
                        title={`${it.label} (${it.type})\n${it.fromText} → ${it.toText}\nClick bar to open Graph “As of”`}
                        className="absolute top-1/2 -translate-y-1/2 h-[10px] rounded-full cursor-pointer transition-transform hover:scale-y-125 focus-visible:ring-2 focus-visible:ring-[var(--t-accent-strong)]"
                        style={{
                          left: `${leftPct}%`,
                          width: `max(10px, ${Math.max(0, rightPct - leftPct)}%)`,
                          background: statusColor(it.status),
                          opacity: it.status === 'rejected' ? 0.4 : 0.88,
                          borderRight: it.to === null ? '2px dashed var(--t-bg)' : undefined,
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenSource(it.id)}
                        aria-label={`Open source ${it.label} (${it.atText})`}
                        title={`${it.label}\n${it.atText}`}
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[8px] h-[8px] rotate-45 bg-zinc-500 hover:bg-zinc-300 cursor-pointer"
                        style={{ left: `${leftPct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="sticky left-0 px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
            {RELATIONSHIP_STATUSES.map((s) => (
              <span key={s.status} className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ background: statusColor(s.status) }} />
                {s.label}
              </span>
            ))}
            <span>◆ source date · dashed end = ongoing</span>
            {onOpenGraphAsOf && (
              <span className="inline-flex items-center gap-1 text-zinc-400">
                <Network className="w-3 h-3" />
                Click any period bar to view the Graph “As of” that date
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
