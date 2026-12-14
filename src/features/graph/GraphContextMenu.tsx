/**
 * Right-click menu of the graph: canvas background, entity node, note node or relationship edge.
 */
import React, { useMemo } from 'react';
import {
  Boxes,
  CheckCheck,
  Copy,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Hash,
  Layers,
  Maximize2,
  Plus,
  RotateCcw,
  Save,
  ScanSearch,
  Share2,
  Trash2,
  Zap,
} from 'lucide-react';
import { Entity, ProjectData } from '@/types';
import { EntityIcon, getEntityTypeColor } from '@/components/common/EntityIcon';
import { getTransformsForEntity } from '@/services/transforms/registry';
import { TransformDefinition } from '@/services/transforms/types';
import { TOOL_CATALOG, type ToolId } from '@/services/tools/catalog';

export interface GraphContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  targetType: 'background' | 'node' | 'edge';
  targetId?: string;
  isNote?: boolean;
  /** Set when the node stands for a collapsed group. */
  group?: { label: string };
}

interface GraphContextMenuProps {
  menu: GraphContextMenuState;
  projectData: ProjectData;
  layoutName: string;
  hiddenCount: number;
  isFocused: boolean;
  onClose: () => void;
  showToast: (message: string) => void;
  // Canvas
  onCreateEntity: () => void;
  onFit: () => void;
  onRunLayout: () => void;
  onSavePositions?: () => void;
  onUnhideAll: () => void;
  onClearFocus: () => void;
  // Nodes
  onOpenEntity: (id: string) => void;
  onOpenNote?: (id: string) => void;
  onDeleteEntity: (id: string) => void;
  onDeleteNote?: (id: string) => void;
  onCreateRelationshipFromEntity: (sourceEntityId: string) => void;
  onRunTransform: (entity: Entity, transform: TransformDefinition) => void;
  onFocusNeighborhood: (id: string) => void;
  onExpandGroup: (id: string) => void;
  onSelectNeighbors: (id: string, direction: 'all' | 'in' | 'out') => void;
  onSelectByType: (type: string) => void;
  onHideNode: (id: string) => void;
  /** Currently selected entity ids on the canvas (for batch tool execution). */
  selectedEntityIds?: string[];
  onRunTool?: (toolId: ToolId, entityIds: string[]) => void;
  // Edges
  onOpenRelationship: (id: string) => void;
  onConfirmRelationship?: (id: string) => void;
  onDeleteRelationship: (id: string) => void;
}

export const GraphContextMenu: React.FC<GraphContextMenuProps> = ({
  menu,
  projectData,
  layoutName,
  hiddenCount,
  isFocused,
  onClose,
  showToast,
  onCreateEntity,
  onFit,
  onRunLayout,
  onSavePositions,
  onUnhideAll,
  onClearFocus,
  onOpenEntity,
  onOpenNote,
  onDeleteEntity,
  onDeleteNote,
  onCreateRelationshipFromEntity,
  onRunTransform,
  onFocusNeighborhood,
  onExpandGroup,
  onSelectNeighbors,
  onSelectByType,
  onHideNode,
  selectedEntityIds = [],
  onRunTool,
  onOpenRelationship,
  onConfirmRelationship,
  onDeleteRelationship,
}) => {
  const selectedNodeEntity = useMemo(() => {
    if (menu.targetType !== 'node' || !menu.targetId || menu.isNote) return null;
    return projectData.entities.find((e) => e.id === menu.targetId) || null;
  }, [menu.targetType, menu.targetId, menu.isNote, projectData.entities]);

  const selectedNodeNote = useMemo(() => {
    if (menu.targetType !== 'node' || !menu.targetId || !menu.isNote) return null;
    return (projectData.notes || []).find((n) => n.id === menu.targetId) || null;
  }, [menu.targetType, menu.targetId, menu.isNote, projectData.notes]);

  const selectedEdge = useMemo(() => {
    if (menu.targetType !== 'edge' || !menu.targetId) return null;
    return projectData.relationships.find((r) => r.id === menu.targetId) || null;
  }, [menu.targetType, menu.targetId, projectData.relationships]);

  const edgeSourceEntity = useMemo(() => {
    if (!selectedEdge) return null;
    const s = selectedEdge.source_entity || (selectedEdge as any).source;
    return projectData.entities.find((e) => e.id === s);
  }, [selectedEdge, projectData.entities]);

  const edgeTargetEntity = useMemo(() => {
    if (!selectedEdge) return null;
    const t = selectedEdge.target_entity || (selectedEdge as any).target;
    return projectData.entities.find((e) => e.id === t);
  }, [selectedEdge, projectData.entities]);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast(`Copied ${label} to clipboard`);
    onClose();
  };
  const width = 240;
  const padding = 12;
  let left = menu.x;
  let top = menu.y;

  // Accurate height estimate based on menu target type
  const estimatedHeight =
    menu.targetType === 'node'
      ? menu.isNote
        ? 210
        : 270
      : menu.targetType === 'edge'
      ? 190
      : 175;

  if (typeof window !== 'undefined') {
    if (left + width > window.innerWidth - padding) {
      left = window.innerWidth - width - padding;
    }
    if (left < padding) left = padding;

    // If menu extends past bottom, flip it to open upwards from the cursor
    if (top + estimatedHeight > window.innerHeight - padding) {
      top = Math.max(padding, menu.y - estimatedHeight);
    }
    if (top < padding) top = padding;
  }

  return (
    <div
      data-context-menu
      className="t-menu fixed z-[80] w-60 select-none"
      style={{ top: `${top}px`, left: `${left}px` }}
    >
      {/* Background Canvas Menu */}
      {menu.targetType === 'background' && (
        <>
          <div className="px-2.5 pt-1 pb-1.5 border-b border-[var(--t-border)] mb-[3px]">
            <div className="flex items-center space-x-1.5 text-white font-semibold text-xs">
              <Layers className="w-3.5 h-3.5 text-obsidian-accent" />
              <span>Investigation Canvas</span>
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">
              {projectData.entities.length} entities • {projectData.relationships.length} relationships
            </div>
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onCreateEntity();
                onClose();
              }}
              className="t-menu-item"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add New Entity</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onFit();
                onClose();
              }}
              className="t-menu-item"
            >
              <Maximize2 className="w-3.5 h-3.5 text-zinc-400" />
              <span>Fit Graph to Screen</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onRunLayout();
                onClose();
              }}
              className="t-menu-item"
            >
              <div className="flex items-center space-x-2">
                <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                <span>Re-run Layout</span>
              </div>
              <span className="text-[10px] text-zinc-500 font-mono capitalize">{layoutName}</span>
            </button>

            {onSavePositions && (
              <button
                type="button"
                onClick={() => {
                  onSavePositions();
                  onClose();
                  showToast('Graph layout positions saved');
                }}
                className="t-menu-item"
              >
                <Save className="w-3.5 h-3.5 opacity-70" />
                <span>Save Node Positions</span>
              </button>
            )}

            {hiddenCount > 0 && (
              <>
                <div className="t-menu-sep" />
                <button
                  type="button"
                  onClick={() => {
                    onUnhideAll();
                    onClose();
                    showToast(`Restored ${hiddenCount} hidden nodes`);
                  }}
                  className="t-menu-item"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Unhide All ({hiddenCount})</span>
                </button>
              </>
            )}

            {isFocused && (
              <button
                type="button"
                onClick={() => {
                  onClearFocus();
                  onClose();
                }}
                className="t-menu-item"
              >
                <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                <span>Show Whole Graph</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* Note Node Menu */}
      {menu.targetType === 'node' && menu.isNote && selectedNodeNote && (
        <>
          <div className="px-2.5 pt-1 pb-1.5 border-b border-[var(--t-border)] mb-[3px]">
            <div className="flex items-center space-x-2">
              <div className="w-6 h-6 rounded bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                <FileText className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-white text-xs truncate">
                  {selectedNodeNote.title}
                </div>
                <div className="text-[10px] text-zinc-400 font-mono truncate">{selectedNodeNote.id}</div>
              </div>
            </div>
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onOpenNote?.(selectedNodeNote.id);
                onClose();
              }}
              className="t-menu-item"
            >
              <div className="flex items-center space-x-2">
                <ExternalLink className="w-3.5 h-3.5 text-obsidian-accent" />
                <span>Open Note</span>
              </div>
              <span className="text-[10px] text-zinc-500 font-mono">Double Click</span>
            </button>

            <button
              type="button"
              onClick={() => copyToClipboard(selectedNodeNote.title, 'title')}
              className="t-menu-item"
            >
              <Copy className="w-3.5 h-3.5 text-zinc-400" />
              <span>Copy Note Title</span>
            </button>

            <div className="t-menu-sep" />

            {onDeleteNote && (
              <button
                type="button"
                onClick={() => {
                  onDeleteNote(selectedNodeNote.id);
                  onClose();
                }}
                className="t-menu-item !text-rose-400 hover:!bg-rose-500/70 hover:!text-on-accent"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Note</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* Entity Node Menu */}
      {menu.targetType === 'node' && !menu.isNote && selectedNodeEntity && (() => {
        const typeColor = getEntityTypeColor(selectedNodeEntity.type);
        return (
          <>
            <div className="px-2.5 pt-1 pb-1.5 border-b border-[var(--t-border)] mb-[3px]">
              <div className="flex items-center space-x-2">
                <div
                  className="w-6 h-6 rounded flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: `${typeColor}25`,
                    border: `1px solid ${typeColor}60`,
                    color: typeColor,
                  }}
                >
                  <EntityIcon type={selectedNodeEntity.type} className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-white text-xs truncate">
                    {selectedNodeEntity.name}
                  </div>
                  <div className="flex items-center space-x-1.5 text-[10px] text-zinc-400">
                    <span
                      className="font-medium text-[9px] uppercase tracking-wider"
                      style={{ color: typeColor }}
                    >
                      {selectedNodeEntity.type}
                    </span>
                    <span className="text-zinc-600">•</span>
                    <span className="font-mono text-zinc-500 truncate">{selectedNodeEntity.id}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-0.5">
              {/* Maltego Transforms Runner Section */}
              {(() => {
                const nodeTransforms = getTransformsForEntity(selectedNodeEntity.type);
                if (nodeTransforms.length === 0) return null;

                return (
                  <div className="mb-1.5 pb-1.5 border-b border-[var(--t-border)]">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center justify-between">
                      <span className="flex items-center space-x-1">
                        <Zap className="w-3 h-3 fill-amber-400/20" />
                        <span>Maltego Transforms</span>
                      </span>
                      <span className="text-[9px] text-zinc-500 font-mono font-normal">
                        {nodeTransforms.length} available
                      </span>
                    </div>

                    <div className="space-y-0.5 max-h-48 overflow-y-auto custom-scrollbar">
                      {nodeTransforms.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            onRunTransform(selectedNodeEntity, t);
                            onClose();
                          }}
                          className="w-full px-2 py-1 flex items-center justify-between text-left hover:bg-amber-500/15 text-zinc-200 hover:text-on-accent rounded-md transition-colors group"
                        >
                          <div className="flex items-center space-x-1.5 min-w-0">
                            {t.isMachine ? (
                              <ScanSearch className="w-3 h-3 text-purple-400 shrink-0" />
                            ) : (
                              <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                            )}
                            <span className="text-[11px] truncate group-hover:text-amber-300 font-medium">
                              {t.name}
                            </span>
                          </div>
                          {t.isMachine && (
                            <span className="text-[8px] font-bold uppercase tracking-wider text-purple-400 bg-purple-500/20 px-1 py-0.2 rounded shrink-0">
                              Machine
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* External OSINT Tools (single node or multi-selected batch) */}
              {onRunTool &&
                (() => {
                  const targetIds =
                    selectedEntityIds.length > 1 && selectedEntityIds.includes(selectedNodeEntity.id)
                      ? selectedEntityIds
                      : [selectedNodeEntity.id];
                  const targetEntities = projectData.entities.filter((e) => targetIds.includes(e.id));
                  const matchingTools = TOOL_CATALOG.filter((t) => t.input.kind !== 'file')
                    .map((t) => ({
                      spec: t,
                      ids: targetEntities.filter((e) => t.input.entityTypes.includes(e.type)).map((e) => e.id),
                    }))
                    .filter((x) => x.ids.length > 0);
                  if (matchingTools.length === 0) return null;

                  return (
                    <div className="mb-1.5 pb-1.5 border-b border-[var(--t-border)]">
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                        <span>{targetIds.length > 1 ? `Run tool (${targetIds.length} selected)` : 'OSINT Tools'}</span>
                        <span className="text-[9px] text-zinc-500 font-mono font-normal">{matchingTools.length}</span>
                      </div>
                      <div className="space-y-0.5 max-h-36 overflow-y-auto">
                        {matchingTools.map(({ spec, ids }) => (
                          <button
                            key={spec.id}
                            type="button"
                            onClick={() => {
                              onRunTool(spec.id, ids);
                              onClose();
                            }}
                            className="t-menu-item justify-between"
                          >
                            <span className="truncate">{spec.name}</span>
                            <span className="text-[10px] font-mono text-zinc-500">{ids.length > 1 ? `${ids.length} entities` : spec.category}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

              <button
                type="button"
                onClick={() => {
                  onOpenEntity(selectedNodeEntity.id);
                  onClose();
                }}
                className="t-menu-item"
              >
                <div className="flex items-center space-x-2">
                  <ExternalLink className="w-3.5 h-3.5 text-obsidian-accent" />
                  <span>Open Entity Markdown</span>
                </div>
                <span className="text-[10px] text-zinc-500 font-mono">Double Click</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onCreateRelationshipFromEntity(selectedNodeEntity.id);
                  onClose();
                }}
                className="t-menu-item"
              >
                <Share2 className="w-3.5 h-3.5 opacity-70" />
                <span>Connect with Relationship</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onFocusNeighborhood(selectedNodeEntity.id);
                  onClose();
                }}
                className="t-menu-item"
              >
                <Crosshair className="w-3.5 h-3.5 opacity-70" />
                <span>Focus on This Entity</span>
              </button>

              {/* Maltego Graph Selection Tools */}
              <div className="space-y-0.5 py-1 border-t border-[var(--t-border)] my-1">
                <div className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
                  Investigation Selection
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectNeighbors(selectedNodeEntity.id, 'all');
                    onClose();
                  }}
                  className="t-menu-item"
                >
                  <Share2 className="w-3.5 h-3.5 opacity-70" />
                  <span>Select All Neighbors</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectByType(selectedNodeEntity.type);
                    onClose();
                  }}
                  className="t-menu-item"
                >
                  <Boxes className="w-3.5 h-3.5 opacity-70" />
                  <span>Select All {selectedNodeEntity.type} Nodes</span>
                </button>
              </div>

              <div className="t-menu-sep" />

              <button
                type="button"
                onClick={() => copyToClipboard(selectedNodeEntity.name, 'name')}
                className="t-menu-item"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
                <span>Copy Entity Name</span>
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(selectedNodeEntity.id, 'ID')}
                className="t-menu-item"
              >
                <Hash className="w-3.5 h-3.5 text-zinc-400" />
                <span>Copy Entity ID</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onHideNode(selectedNodeEntity.id);
                  onClose();
                  showToast(`Hidden "${selectedNodeEntity.name}" from graph`);
                }}
                className="t-menu-item"
              >
                <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                <span>Hide from Canvas</span>
              </button>

              <div className="t-menu-sep" />

              <button
                type="button"
                onClick={() => {
                  onDeleteEntity(selectedNodeEntity.id);
                  onClose();
                }}
                className="t-menu-item !text-rose-400 hover:!bg-rose-500/70 hover:!text-on-accent"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Entity</span>
              </button>
            </div>
          </>
        );
      })()}

      {/* Collapsed group */}
      {menu.targetType === 'node' && menu.group && menu.targetId && (
        <>
          <div className="px-2.5 pt-1 pb-1.5 border-b border-[var(--t-border)] mb-[3px] text-xs font-semibold text-white truncate">{menu.group.label}</div>
          <button
            type="button"
            onClick={() => {
              onExpandGroup(menu.targetId!);
              onClose();
            }}
            className="t-menu-item"
          >
            <Maximize2 />
            <span className="flex-1">Expand Group</span>
            <span className="text-[10px] text-zinc-500 font-mono">Double Click</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusNeighborhood(menu.targetId!);
              onClose();
            }}
            className="t-menu-item"
          >
            <Crosshair />
            <span>Focus on This Group</span>
          </button>
        </>
      )}

      {/* Edge Menu */}
      {menu.targetType === 'edge' && selectedEdge && (
        <>
          <div className="px-2.5 pt-1 pb-1.5 border-b border-[var(--t-border)] mb-[3px]">
            <div className="text-[10px] uppercase font-mono text-purple-400 font-semibold mb-0.5">
              {selectedEdge.type}
            </div>
            <div className="text-xs text-white font-medium truncate flex items-center space-x-1">
              <span className="truncate">
                {edgeSourceEntity
                  ? edgeSourceEntity.name
                  : selectedEdge.source_entity || (selectedEdge as any).source}
              </span>
              <span className="text-zinc-500 shrink-0">→</span>
              <span className="truncate">
                {edgeTargetEntity
                  ? edgeTargetEntity.name
                  : selectedEdge.target_entity || (selectedEdge as any).target}
              </span>
            </div>
            <div className="mt-1 flex items-center space-x-2 text-[10px] text-zinc-400">
              <span>Status:</span>
              <span className="font-mono text-zinc-300 capitalize">{selectedEdge.status}</span>
            </div>
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onOpenRelationship(selectedEdge.id);
                onClose();
              }}
              className="t-menu-item"
            >
              <div className="flex items-center space-x-2">
                <ExternalLink className="w-3.5 h-3.5 text-obsidian-accent" />
                <span>Open Relationship</span>
              </div>
              <span className="text-[10px] text-zinc-500 font-mono">Double Click</span>
            </button>

            {/* Confirm Unverified Relationship */}
            {onConfirmRelationship && (selectedEdge.status === 'unverified' || selectedEdge.status === 'candidate') && (
              <button
                type="button"
                onClick={() => {
                  onConfirmRelationship(selectedEdge.id);
                  onClose();
                  showToast(`Confirmed relationship: ${selectedEdge.type}`);
                }}
                className="w-full px-2.5 py-1.5 flex items-center space-x-2 text-emerald-400 hover:text-emerald-200 hover:bg-emerald-950/60 rounded-lg text-left transition-colors font-medium"
              >
                <CheckCheck className="w-3.5 h-3.5 opacity-70" />
                <span>Confirm Relationship</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const src = edgeSourceEntity
                  ? edgeSourceEntity.name
                  : selectedEdge.source_entity || (selectedEdge as any).source;
                const tgt = edgeTargetEntity
                  ? edgeTargetEntity.name
                  : selectedEdge.target_entity || (selectedEdge as any).target;
                copyToClipboard(`${src} —[${selectedEdge.type}]→ ${tgt}`, 'relationship info');
              }}
              className="t-menu-item"
            >
              <Copy className="w-3.5 h-3.5 text-zinc-400" />
              <span>Copy Relationship Text</span>
            </button>

            <div className="t-menu-sep" />

            <button
              type="button"
              onClick={() => {
                onDeleteRelationship(selectedEdge.id);
                onClose();
              }}
              className="t-menu-item !text-rose-400 hover:!bg-rose-500/70 hover:!text-on-accent"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Relationship</span>
            </button>
          </div>
        </>
      )}
    </div>
  );

};
