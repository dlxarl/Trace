import React, { useState } from 'react';
import { ChevronLeft, Link2, Loader2, Play, Plus, Wrench } from 'lucide-react';
import type { Entity, ProjectData, Relationship } from '@/types';
import type { ToolId } from '@/services/tools/catalog';
import { runnableFor } from './runnable';

const MENU_WIDTH = 260;

interface InspectorMenuProps {
  title: string;
  /** What the button shows. */
  trigger: React.ReactNode;
  className?: string;
  disabled?: boolean;
  children: (close: () => void) => React.ReactNode;
}

/** Button that opens a small menu, placed on the window so the scroll area never clips it. */
export const InspectorMenu: React.FC<InspectorMenuProps> = ({ title, trigger, className = 't-btn', disabled, children }) => {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = () => setPos(null);
  return (
    <>
      <button
        type="button"
        className={className}
        title={title}
        aria-haspopup="menu"
        aria-expanded={pos !== null}
        disabled={disabled}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const left = Math.max(8, Math.min(r.left, window.innerWidth - MENU_WIDTH - 8));
          setPos(pos ? null : { top: Math.min(r.bottom + 4, window.innerHeight - 160), left });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && pos) {
            e.stopPropagation();
            close();
          }
        }}
      >
        {trigger}
      </button>
      {pos && (
        <>
          <div className="fixed inset-0 z-[79]" onMouseDown={close} />
          <div
            className="t-menu fixed z-[80] max-h-[280px] overflow-y-auto"
            style={{ top: pos.top, left: pos.left, width: MENU_WIDTH, maxHeight: `min(280px, calc(100vh - ${pos.top + 8}px))` }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              close();
            }}
          >
            {children(close)}
          </div>
        </>
      )}
    </>
  );
};

interface CiteSourceItemsProps {
  projectData: ProjectData;
  /** Evidence belongs to a relationship; with several, one is picked first. */
  relationships: Relationship[];
  /** The entity the relationships are listed for. */
  entityId?: string;
  /** sourceId null = create a new source. */
  onCite: (relationshipId: string, sourceId: string | null) => void;
  /** Offered when there is no relationship to cite on. */
  onLink?: () => void;
  close: () => void;
}

/** Menu content: pick a relationship (when there is a choice), then a new or an existing source. */
export const CiteSourceItems: React.FC<CiteSourceItemsProps> = ({ projectData, relationships, entityId, onCite, onLink, close }) => {
  const [relId, setRelId] = useState<string | null>(relationships.length === 1 ? relationships[0].id : null);
  const rel = relationships.find((r) => r.id === relId);

  if (relationships.length === 0) {
    return (
      <button
        type="button"
        className="t-menu-item"
        onClick={() => {
          close();
          onLink?.();
        }}
      >
        <Link2 />
        <span>No relationships yet — link this entity…</span>
      </button>
    );
  }

  if (!rel) {
    return (
      <>
        <div className="px-2.5 py-1 t-label">Cite a source on…</div>
        {relationships.map((r) => {
          const outgoing = r.source_entity === entityId;
          const otherId = outgoing ? r.target_entity : r.source_entity;
          return (
            <button key={r.id} type="button" className="t-menu-item" onClick={() => setRelId(r.id)}>
              <span className="font-mono text-zinc-600 w-3 shrink-0">{outgoing ? '→' : '←'}</span>
              <span className="truncate flex-1">{projectData.entities.find((e) => e.id === otherId)?.name || otherId}</span>
              <span className="font-mono text-[10px] text-zinc-500 shrink-0 max-w-[80px] truncate">{r.type}</span>
            </button>
          );
        })}
      </>
    );
  }

  const cite = (sourceId: string | null) => {
    close();
    onCite(rel.id, sourceId);
  };
  const uncited = projectData.sources.filter((s) => !rel.evidence.includes(s.id));
  return (
    <>
      {relationships.length > 1 && (
        <button type="button" className="t-menu-item" onClick={() => setRelId(null)}>
          <ChevronLeft />
          <span className="truncate flex-1">Other relationship</span>
          <span className="font-mono text-[10px] text-zinc-500 shrink-0 max-w-[100px] truncate">{rel.type}</span>
        </button>
      )}
      <button type="button" className="t-menu-item" onClick={() => cite(null)}>
        <Plus />
        <span>New source…</span>
      </button>
      {uncited.length > 0 && <div className="t-menu-sep" />}
      {uncited.length > 0 && <div className="px-2.5 py-1 t-label">Cite existing</div>}
      {uncited.map((s) => (
        <button key={s.id} type="button" className="t-menu-item" onClick={() => cite(s.id)}>
          <span className="truncate flex-1">{s.title}</span>
          <span className="font-mono text-[10px] text-zinc-500 shrink-0">{s.source_type}</span>
        </button>
      ))}
    </>
  );
};

interface RunToolItemsProps {
  entity: Entity;
  runningTransformId?: string;
  onRunTransform?: (entity: Entity, transformId: string) => void;
  onOpenTool?: (entityId: string, toolId: ToolId) => void;
  close: () => void;
}

export const RunToolItems: React.FC<RunToolItemsProps> = ({ entity, runningTransformId, onRunTransform, onOpenTool, close }) => {
  const { transforms, tools } = runnableFor(entity);
  return (
    <>
      {onRunTransform && transforms.length > 0 && <div className="px-2.5 py-1 t-label">Run now</div>}
      {onRunTransform &&
        transforms.map((t) => (
          <button
            key={t.id}
            type="button"
            className="t-menu-item"
            title={t.description}
            disabled={runningTransformId === t.id}
            onClick={() => {
              close();
              onRunTransform(entity, t.id);
            }}
          >
            {runningTransformId === t.id ? <Loader2 className="animate-spin" /> : <Play />}
            <span className="truncate flex-1">{t.name}</span>
          </button>
        ))}
      {onOpenTool && tools.length > 0 && <div className="px-2.5 py-1 t-label">Open in Tools</div>}
      {onOpenTool &&
        tools.map((t) => (
          <button
            key={t.id}
            type="button"
            className="t-menu-item"
            title={t.tagline}
            onClick={() => {
              close();
              onOpenTool(entity.id, t.id);
            }}
          >
            <Wrench />
            <span className="truncate flex-1">{t.name}</span>
            <span className="font-mono text-[10px] text-zinc-500 shrink-0">{t.durationHint}</span>
          </button>
        ))}
    </>
  );
};
