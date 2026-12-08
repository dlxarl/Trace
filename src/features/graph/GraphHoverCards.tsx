import React, { useMemo } from 'react';
import { EVIDENCE_CLASSES, evidenceClassOf, ProjectData } from '@/types';
import { getEntityTypeColor, getEntityTypeLabel } from '@/components/common/EntityIcon';

export interface NodeHover {
  id: string;
  x: number;
  y: number;
  isNote?: boolean;
}

export interface EdgeHover {
  id: string;
  x: number;
  y: number;
}

/** Compact facts about the entity or note under the cursor. */
export const NodeHoverCard: React.FC<{ hover: NodeHover; projectData: ProjectData }> = ({ hover, projectData }) => {
  const hoveredEntity = useMemo(() => {
    if (hover.isNote) return null;
    return projectData.entities.find((e) => e.id === hover.id) || null;
  }, [hover.id, hover.isNote, projectData.entities]);

  const hoveredNote = useMemo(() => {
    if (!hover.isNote) return null;
    return (projectData.notes || []).find((n) => n.id === hover.id) || null;
  }, [hover.id, hover.isNote, projectData.notes]);

  const hoveredEntityRelations = useMemo(() => {
    if (!hoveredEntity) return [];
    return projectData.relationships.filter(
      (r) =>
        (r.source_entity || (r as any).source) === hoveredEntity.id ||
        (r.target_entity || (r as any).target) === hoveredEntity.id
    );
  }, [hoveredEntity, projectData.relationships]);

  const hoveredEntityNotesPreview = useMemo(() => {
    if (!hoveredEntity || !hoveredEntity.markdownBody) return null;
    const cleaned = hoveredEntity.markdownBody
      .replace(/^---[\s\S]*?---\s*/, '')
      .replace(/^[#*>\-\s]+/gm, '')
      .trim();
    if (!cleaned) return null;
    return cleaned.slice(0, 110) + (cleaned.length > 110 ? '...' : '');
  }, [hoveredEntity]);

  const width = 260;
  const padding = 12;
  let left = hover.x + 16;
  let top = hover.y + 12;
  if (typeof window !== 'undefined') {
    if (left + width > window.innerWidth - padding) left = hover.x - width - 16;
    if (left < padding) left = padding;
    if (top + 200 > window.innerHeight - padding) top = Math.max(padding, hover.y - 200);
  }

  if (hover.isNote && hoveredNote) {
    return (
      <div className="t-menu fixed z-40 pointer-events-none !py-2 !px-2.5 space-y-1" style={{ left, top, width }}>
        <div className="t-label">Note</div>
        <div className="text-[12.5px] font-semibold text-zinc-50 leading-snug">{hoveredNote.title}</div>
        <div className="text-[11.5px] text-zinc-400 line-clamp-3">{hoveredNote.markdownBody.slice(0, 180)}</div>
      </div>
    );
  }

  if (hoveredEntity) {
    const typeColor = getEntityTypeColor(hoveredEntity.type);
    return (
      <div className="t-menu fixed z-40 pointer-events-none !py-2 text-[12px]" style={{ left, top, width }}>
        <div className="px-2.5 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span className="t-swatch" style={{ background: typeColor }} />
            <span className="t-label" style={{ color: typeColor }}>{getEntityTypeLabel(hoveredEntity.type)}</span>
            <span className="ml-auto font-mono text-[10.5px] text-zinc-500 tabular-nums">
              {hoveredEntityRelations.length} links
            </span>
          </div>
          <div className="text-[12.5px] font-semibold text-zinc-50 leading-snug break-words">{hoveredEntity.name}</div>
          {hoveredEntity.aliases?.length > 0 && (
            <div className="text-[11px] text-zinc-500 truncate">aka {hoveredEntity.aliases.join(' · ')}</div>
          )}
        </div>
        {hoveredEntityRelations.length > 0 && (
          <div className="mt-1.5 pt-1.5 border-t border-[var(--t-border)] px-2.5 space-y-[3px]">
            {hoveredEntityRelations.slice(0, 4).map((rel) => {
              const s = rel.source_entity || (rel as any).source;
              const t = rel.target_entity || (rel as any).target;
              const isSource = s === hoveredEntity.id;
              const otherId = isSource ? t : s;
              const other = projectData.entities.find((e) => e.id === otherId);
              return (
                <div key={rel.id} className="flex items-center gap-1.5 text-[11px] min-w-0">
                  <span className="font-mono text-zinc-600 w-2.5 shrink-0">{isSource ? '→' : '←'}</span>
                  <span className="font-mono text-zinc-500 shrink-0 max-w-[90px] truncate">{rel.type}</span>
                  <span className="text-zinc-300 truncate">{other ? other.name : otherId}</span>
                </div>
              );
            })}
            {hoveredEntityRelations.length > 4 && (
              <div className="text-[10.5px] text-zinc-600 pl-4">+{hoveredEntityRelations.length - 4} more</div>
            )}
          </div>
        )}
        {hoveredEntityNotesPreview && (
          <div className="mt-1.5 pt-1.5 border-t border-[var(--t-border)] px-2.5 text-[11px] text-zinc-400 line-clamp-2">
            {hoveredEntityNotesPreview}
          </div>
        )}
      </div>
    );
  }
  return null;
};

/** Evidence trail of the relationship under the cursor. */
export const EdgeHoverCard: React.FC<{ hover: EdgeHover; projectData: ProjectData }> = ({ hover, projectData }) => {
  const rel = projectData.relationships.find((r) => r.id === hover.id);
  if (!rel) return null;
  const width = 280;
  let left = hover.x + 14;
  let top = hover.y + 12;
  if (left + width > window.innerWidth - 12) left = hover.x - width - 14;
  if (top + 180 > window.innerHeight - 12) top = Math.max(12, hover.y - 180);
  const cls = EVIDENCE_CLASSES.find((c) => c.cls === evidenceClassOf(rel.status));
  const srcName = projectData.entities.find((e) => e.id === rel.source_entity)?.name || rel.source_entity;
  const tgtName = projectData.entities.find((e) => e.id === rel.target_entity)?.name || rel.target_entity;
  const evidence = (rel.evidence || []).map((id) => ({ id, src: projectData.sources.find((s) => s.id === id) }));
  return (
    <div className="t-menu fixed z-40 pointer-events-none !py-2 text-[12px]" style={{ left, top, width }}>
      <div className="px-2.5 space-y-0.5">
        <div className="flex items-center gap-1.5">
          <span className="t-label">{rel.type}</span>
          <span className="ml-auto text-[10.5px] text-zinc-400">{cls?.label}</span>
        </div>
        <div className="text-[11.5px] text-zinc-200 truncate">{srcName} {rel.directed !== false ? '→' : '—'} {tgtName}</div>
      </div>
      <div className="mt-1.5 pt-1.5 border-t border-[var(--t-border)] px-2.5 space-y-[3px]">
        {evidence.length === 0 && <div className="text-[11px] text-amber-400/90">No evidence sources attached</div>}
        {evidence.slice(0, 4).map(({ id, src }) => (
          <div key={id} className="text-[11px] min-w-0">
            <div className="text-zinc-300 truncate">{src ? src.title : id}</div>
            {src && (
              <div className="font-mono text-[10px] text-zinc-500 truncate">
                {src.accessed_at ? String(src.accessed_at).slice(0, 10) : ''}{src.url ? ` · ${src.url}` : ''}
              </div>
            )}
          </div>
        ))}
        {evidence.length > 4 && <div className="text-[10.5px] text-zinc-600">+{evidence.length - 4} more</div>}
      </div>
    </div>
  );
};
