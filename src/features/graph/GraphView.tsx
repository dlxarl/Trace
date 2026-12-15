import React, { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import cytoscape, { Core, EventObject } from 'cytoscape';
import {
  EntityType,
  ENTITY_TYPES,
  parsePartialDate,
  ProjectData,
  RelationshipStatus,
  RELATIONSHIP_STATUSES,
} from '@/types';
import { buildGraphStyle } from './graphStyle';
import { registerGraphSnapshot } from './graphSnapshot';
import { recallGraphView, rememberGraphView } from './graphMemory';
import { usePreferences } from '@/services/preferences';
import { useGraphGestures } from './useGraphGestures';
import { useTheme } from '@/services/theme';
import {
  Maximize2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Plus,
  Share2,
  Layers,
  Save,
  FileText,
  X,
  Tag,
  ChevronDown,
  ScanSearch,
  Activity,
  MousePointer,
  CircleDot,
  GitFork,
  Crosshair,
  EyeOff,
  Lasso,
  ListTree,
  Redo2,
  Undo2,
  Map as MapIcon,
  Network,
} from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import type { ToolId } from '@/services/tools/catalog';
import { RelationshipDiscoveryModal } from '@/components/modals/RelationshipDiscoveryModal';
import { EntityPalette } from './EntityPalette';
import { TransformConsole } from './TransformConsole';
import {
  computeForceLayout,
  defaultIterations,
  selectVisibleLabels,
  type LabelCandidate,
  type LayoutEdge,
  type LayoutNode,
} from './forceLayout';
import {
  GRAPH_PALETTES,
} from './graphTheme';
import { buildGraphElements } from './graphElements';
import { DroppedEntityPrompt } from './DroppedEntityPrompt';
import { useTransformRunner } from './useTransformRunner';
import { GraphFilterPanel } from './GraphFilterPanel';
import { nodesWithin, type GraphFocus } from './focusMode';
import { collapseGroups, computeIslandLayout, groupEntities, type GroupBy } from './nodeGroups';
import { GraphGroupMenu } from './GraphGroupMenu';
import { GraphIslands } from './GraphIslands';
import { LassoOverlay } from './LassoOverlay';
import { pointInPolygon } from './lasso';
import type { Point } from './layoutHistory';
import { useLayoutHistory } from './useLayoutHistory';
import { GraphFocusBar } from './GraphFocusBar';
import { GraphLegend } from './GraphLegend';
import { GraphMinimap } from './GraphMinimap';
import { useStoredFlag } from '@/hooks/useStoredFlag';
import { GraphLayoutSwitch } from './GraphLayoutSwitch';
import { GraphContextMenu, type GraphContextMenuState } from './GraphContextMenu';
import { ConnectionDragOverlay, type ConnectionDrag } from './ConnectionDragOverlay';
import { EdgeHoverCard, NodeHoverCard, type NodeHover } from './GraphHoverCards';
import type { BatchEntityInput, BatchRelationshipInput } from '@/services/caseActions/batchAdd';

/** Edges drawn by the graph itself: no relationship of the case stands behind them. */
const isSyntheticEdge = (id: string) => /^(edge-coll|rel-note-|group-edge-)/.test(id);

/** From this many nodes on, effects that repaint every element are skipped. */
const LARGE_GRAPH = 1500;

const ToolSep: React.FC = () => <div className="w-px h-4 bg-[var(--t-border)] mx-1 shrink-0" />;

interface GraphViewProps {
  projectData: ProjectData;
  /** Each graph tab comes back the way it was left. */
  tabId: string;
  selectedEntityId?: string;
  selectedRelationshipId?: string;
  onSelectEntity: (entityId: string) => void;
  onSelectRelationship: (relationshipId: string) => void;
  onOpenEntity: (entityId: string) => void;
  onOpenRelationship: (relationshipId: string) => void;
  onOpenNote?: (noteId: string) => void;
  onCreateEntity: () => void;
  onCreateRelationshipFromEntity: (sourceEntityId: string, targetEntityId?: string) => void;
  onDeleteEntity: (entityId: string) => void;
  onDeleteRelationship: (relationshipId: string) => void;
  onDeleteNote?: (noteId: string) => void;
  initialPositions?: Record<string, { x: number; y: number }>;
  onSavePositions?: (positions: Record<string, { x: number; y: number }>) => void;
  onBatchAddRelationships?: (
    newRels: Array<{
      source_entity: string;
      target_entity: string;
      type: string;
      status: RelationshipStatus;
      confidence?: number;
      evidence: string[];
    }>
  ) => void;
  onBatchAddEntitiesAndRelationships?: (
    newEntities: BatchEntityInput[],
    newRels: BatchRelationshipInput[],
    newPositions?: Record<string, { x: number; y: number }>
  ) => Promise<void> | void;
  onCreateEntityAtPosition?: (
    type: EntityType,
    pos: { x: number; y: number },
    name?: string
  ) => Promise<void> | void;
  onConfirmRelationship?: (relationshipId: string) => void;
  onRunToolOnEntities?: (toolId: ToolId, entityIds: string[]) => void;
  /** External request (e.g. from Timeline bar click) to filter the graph "As of" an ISO date. */
  asOfRequest?: { date: string; at: number };
  /** The request was taken over; it must not come back when the graph is opened again. */
  onAsOfRequestHandled?: () => void;
  activeRunningTransformId?: string;
}

type ContextMenuState = GraphContextMenuState;

type HoveredNodeState = NodeHover;

export const GraphView: React.FC<GraphViewProps> = ({
  projectData,
  tabId,
  selectedEntityId,
  selectedRelationshipId,
  onSelectEntity,
  onSelectRelationship,
  onOpenEntity,
  onOpenRelationship,
  onOpenNote,
  onCreateEntity,
  onCreateRelationshipFromEntity,
  onDeleteEntity,
  onDeleteRelationship,
  onDeleteNote,
  initialPositions,
  onSavePositions,
  onBatchAddRelationships,
  onBatchAddEntitiesAndRelationships,
  onCreateEntityAtPosition,
  onConfirmRelationship,
  onRunToolOnEntities,
  asOfRequest,
  onAsOfRequestHandled,
  activeRunningTransformId,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  /** Same instance as cyRef, for children that must re-render when it appears. */
  const [cyInstance, setCyInstance] = useState<Core | null>(null);
  const canvasAreaRef = useRef<HTMLDivElement>(null);
  useGraphGestures(canvasAreaRef, cyInstance);
  const activeLayoutRef = useRef<cytoscape.Layouts | null>(null);
  const { graphLayout, hoverGlow } = usePreferences();
  /** How this tab was left last time. Read once: the component is mounted anew for every case and tab. */
  const [left] = useState(() => recallGraphView(projectData.project.id, tabId));

  // Discovery Modal state
  const [discoveryModalOpen, setDiscoveryModalOpen] = useState<boolean>(false);

  // Maltego UX States
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false);
  const [sizeByDegree, setSizeByDegree] = useState<boolean>(left?.sizeByDegree ?? true);
  const [clusterLeaves, setClusterLeaves] = useState<boolean>(left?.clusterLeaves ?? false);
  const [selectionMenuOpen, setSelectionMenuOpen] = useState<boolean>(false);
  const [lassoActive, setLassoActive] = useState<boolean>(false);
  const [groupMenuOpen, setGroupMenuOpen] = useState<boolean>(false);
  const [groupBy, setGroupBy] = useState<GroupBy>(left?.groupBy ?? 'none');
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(left?.collapsedGroupIds ?? new Set());

  // Dropped entity prompt from Palette
  const [droppedEntityPrompt, setDroppedEntityPrompt] = useState<{
    isOpen: boolean;
    type: EntityType;
    position: { x: number; y: number };
    screenX: number;
    screenY: number;
  } | null>(null);

  // Responsive container width tracking
  const [containerWidth, setContainerWidth] = useState<number>(1000);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });
    observer.observe(el);
    setContainerWidth(el.getBoundingClientRect().width || 1000);
    return () => observer.disconnect();
  }, []);

  // Toolbar density tiers: labels go first, then the layout segment, then secondary toggles.
  const isMedium = containerWidth < 1180;
  const isCompact = containerWidth < 900;
  const isNarrow = containerWidth < 700;

  // Graph Controls State
  const [layoutName, setLayoutName] = useState<string>(left?.layoutName ?? graphLayout);
  const [searchQuery, setSearchQuery] = useState<string>(left?.searchQuery ?? '');
  const [filterPanelOpen, setFilterPanelOpen] = useState<boolean>(false);
  const [focus, setFocus] = useState<GraphFocus | null>(left?.focus ?? null);
  const [legendOpen, toggleLegend] = useStoredFlag('trace.graph.legend', false);
  const [minimapOpen, toggleMinimap] = useStoredFlag('trace.graph.minimap', true);
  const [hiddenNodeIds, setHiddenNodeIds] = useState<Set<string>>(left?.hiddenNodeIds ?? new Set());
  const [showNotesOnGraph, setShowNotesOnGraph] = useState<boolean>(left?.showNotes ?? true);
  const [showEdgeLabels, setShowEdgeLabels] = useState<boolean>(left?.showEdgeLabels ?? false);

  // "As of" date: hides links that were not in effect then (undated links stay).
  const [asOf, setAsOf] = useState<string>(asOfRequest?.date ?? left?.asOf ?? '');
  const asOfValid = !!parsePartialDate(asOf);

  useEffect(() => {
    if (asOfRequest) {
      setAsOf(asOfRequest.date);
      onAsOfRequestHandled?.();
    }
  }, [asOfRequest, onAsOfRequestHandled]);

  // Entity Type and Status Filters
  const [selectedEntityTypes, setSelectedEntityTypes] = useState<Set<EntityType>>(
    left?.entityTypes ?? new Set(ENTITY_TYPES.map((t) => t.type))
  );
  const [selectedStatuses, setSelectedStatuses] = useState<Set<RelationshipStatus>>(
    left?.statuses ?? new Set(RELATIONSHIP_STATUSES.map((s) => s.status))
  );

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    targetType: 'background',
  });

  // Hover State & Toast
  const [hoveredNode, setHoveredNode] = useState<HoveredNodeState | null>(null);
  const { resolved: resolvedTheme } = useTheme();
  const resolvedThemeRef = useRef(resolvedTheme);
  resolvedThemeRef.current = resolvedTheme;
  const hoverGlowRef = useRef(hoverGlow);
  hoverGlowRef.current = hoverGlow;
  const palette = GRAPH_PALETTES[resolvedTheme];
  const [hoveredEdge, setHoveredEdge] = useState<{ id: string; x: number; y: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Dragging Relationship Connection State (Key C / Alt / Option or Node Handle or Connect Mode)
  const [isConnectKeyPressed, setIsConnectKeyPressed] = useState<boolean>(false);
  const isConnectKeyPressedRef = useRef<boolean>(false);
  const [isConnectModeActive, setIsConnectModeActive] = useState<boolean>(false);
  const isConnectModeActiveRef = useRef<boolean>(false);

  const connectionDragRef = useRef<{
    sourceId: string;
    sourceName: string;
    sourceType: EntityType;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    targetId?: string;
    targetName?: string;
  } | null>(null);
  const [connectionDrag, setConnectionDrag] = useState<ConnectionDrag | null>(null);

  const sourceNodeInitialPosRef = useRef<{ x: number; y: number } | null>(null);
  const isInitialFitDoneRef = useRef<boolean>(false);
  const callbacksRef = useRef<{
    onSelectEntity: (id: string) => void;
    onSelectRelationship: (id: string) => void;
    onOpenEntity: (id: string) => void;
    onOpenRelationship: (id: string) => void;
    onOpenNote?: (id: string) => void;
    expandGroup: (id: string) => void;
  }>({
    onSelectEntity,
    onSelectRelationship,
    onOpenEntity,
    onOpenRelationship,
    onOpenNote,
    expandGroup: () => {},
  });

  useEffect(() => {
    callbacksRef.current = {
      onSelectEntity,
      onSelectRelationship,
      onOpenEntity,
      onOpenRelationship,
      onOpenNote,
      expandGroup,
    };
  });

  // Helper to find target node at mouse position with generous snap hitbox
  const getTargetNodeAtPoint = (
    cy: Core,
    container: HTMLDivElement,
    clientX: number,
    clientY: number,
    sourceId: string
  ): { id: string; name: string } | null => {
    const rect = container.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;

    let bestNode: any = null;
    let minDistance = Infinity;

    const nodes = cy.nodes();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.id() === sourceId || n.data('isNote')) continue;

      const bb = n.renderedBoundingBox();
      const centerX = (bb.x1 + bb.x2) / 2;
      const centerY = (bb.y1 + bb.y2) / 2;
      const halfW = (bb.x2 - bb.x1) / 2;
      const halfH = (bb.y2 - bb.y1) / 2;
      const threshold = Math.max(halfW, halfH, 20) + 32;

      const dist = Math.hypot(relX - centerX, relY - centerY);
      if (dist <= threshold && dist < minDistance) {
        minDistance = dist;
        bestNode = n;
      }
    }

    if (bestNode) {
      const ent = projectData.entities.find((e) => e.id === bestNode.id());
      return {
        id: bestNode.id(),
        name: ent ? ent.name : bestNode.id(),
      };
    }
    return null;
  };

  // Start Connection Drag from a source entity node
  const startConnectionDrag = (
    sourceId: string,
    sourceName: string,
    sourceType: EntityType,
    startX: number,
    startY: number,
    initialClientX: number,
    initialClientY: number
  ) => {
    const cy = cyRef.current;
    if (cy) {
      const srcNode = cy.$id(sourceId);
      if (srcNode.length > 0) {
        sourceNodeInitialPosRef.current = { ...srcNode.position() };
        srcNode.addClass('connecting-source');
      }
      cy.autoungrabify(true);
    }

    const dragInfo = {
      sourceId,
      sourceName,
      sourceType,
      startX,
      startY,
      currentX: initialClientX,
      currentY: initialClientY,
      targetId: undefined,
      targetName: undefined,
    };
    connectionDragRef.current = dragInfo;
    setConnectionDrag(dragInfo);
    setHoveredNode(null);

    const onPointerMove = (e: PointerEvent | MouseEvent) => {
      const cur = connectionDragRef.current;
      if (!cur) return;

      const clientX = e.clientX;
      const clientY = e.clientY;
      const activeCy = cyRef.current;
      const container = containerRef.current;

      let targetId: string | undefined = undefined;
      let targetName: string | undefined = undefined;

      if (activeCy && container) {
        const found = getTargetNodeAtPoint(activeCy, container, clientX, clientY, cur.sourceId);
        if (found) {
          targetId = found.id;
          targetName = found.name;
        }

        activeCy.nodes().forEach((n) => {
          if (targetId && n.id() === targetId) {
            n.addClass('connecting-target');
          } else {
            n.removeClass('connecting-target');
          }
        });
      }

      const updated = {
        ...cur,
        currentX: clientX,
        currentY: clientY,
        targetId,
        targetName,
      };
      connectionDragRef.current = updated;
      setConnectionDrag(updated);
    };

    const onPointerUp = (e: PointerEvent | MouseEvent) => {
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('mousemove', onPointerMove, { capture: true });
      window.removeEventListener('mouseup', onPointerUp, { capture: true });

      const cur = connectionDragRef.current;
      connectionDragRef.current = null;
      setConnectionDrag(null);

      const activeCy = cyRef.current;
      const container = containerRef.current;

      let finalTargetId = cur?.targetId;

      if (activeCy && container && cur && !finalTargetId) {
        const found = getTargetNodeAtPoint(activeCy, container, e.clientX, e.clientY, cur.sourceId);
        if (found) {
          finalTargetId = found.id;
        }
      }

      if (activeCy) {
        activeCy.elements().removeClass('connecting-source connecting-target');
        if (cur && sourceNodeInitialPosRef.current) {
          const srcNode = activeCy.$id(cur.sourceId);
          if (srcNode.length > 0) {
            srcNode.position(sourceNodeInitialPosRef.current);
          }
        }
        if (!isConnectKeyPressedRef.current && !isConnectModeActiveRef.current) {
          activeCy.autoungrabify(false);
        }
      }

      sourceNodeInitialPosRef.current = null;

      if (cur && finalTargetId && finalTargetId !== cur.sourceId) {
        onCreateRelationshipFromEntity(cur.sourceId, finalTargetId);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { capture: true });
    window.addEventListener('pointerup', onPointerUp, { capture: true });
    window.addEventListener('mousemove', onPointerMove, { capture: true });
    window.addEventListener('mouseup', onPointerUp, { capture: true });
  };

  useEffect(() => {
    const isTextInput = (target: EventTarget | null) => {
      if (!target || !(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || target.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTextInput(e.target)) return;

      const isC = e.code === 'KeyC' || e.key.toLowerCase() === 'c' || e.key === 'с';
      const isAlt = e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight';

      if ((isC || isAlt) && !e.repeat) {
        setIsConnectKeyPressed(true);
        isConnectKeyPressedRef.current = true;
        cyRef.current?.autoungrabify(true);
      }

      if (e.key === 'Escape') {
        if (connectionDragRef.current) {
          connectionDragRef.current = null;
          setConnectionDrag(null);
          cyRef.current?.elements().removeClass('connecting-source connecting-target');
        }
        if (isConnectModeActiveRef.current) {
          setIsConnectModeActive(false);
          isConnectModeActiveRef.current = false;
        }
        setIsConnectKeyPressed(false);
        isConnectKeyPressedRef.current = false;
        cyRef.current?.autoungrabify(false);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const isC = e.code === 'KeyC' || e.key.toLowerCase() === 'c' || e.key === 'с';
      const isAlt = e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight';

      if (isC || isAlt) {
        setIsConnectKeyPressed(false);
        isConnectKeyPressedRef.current = false;
        if (!connectionDragRef.current && !isConnectModeActiveRef.current) {
          cyRef.current?.autoungrabify(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  const toggleConnectMode = () => {
    setIsConnectModeActive((prev) => {
      const next = !prev;
      isConnectModeActiveRef.current = next;
      cyRef.current?.autoungrabify(next || isConnectKeyPressedRef.current);
      if (next) {
        showToast('Connect Mode active: Drag from any node to connect');
      }
      return next;
    });
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  const transforms = useTransformRunner({
    cyRef,
    projectData,
    initialPositions,
    onBatchAddEntitiesAndRelationships,
    showToast,
  });

  // Global escape and outside click handlers for custom context menu
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        setHoveredNode(null);
      }
    };
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('[data-context-menu]')) {
        setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
      if (target && !target.closest('[data-graph-menu]')) {
        setSelectionMenuOpen(false);
        setFilterPanelOpen(false);
        setGroupMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('pointerdown', handleGlobalClick);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('pointerdown', handleGlobalClick);
    };
  }, []);

  // Build Cytoscape Elements (Entities + Notes + Relationships)
  const baseElements = useMemo(
    () =>
      buildGraphElements(projectData, {
        selectedEntityTypes,
        selectedStatuses,
        asOf,
        asOfValid,
        hiddenNodeIds,
        showNotesOnGraph,
        initialPositions,
        sizeByDegree,
        clusterLeaves,
        palette,
      }),
    [
    projectData.entities,
    projectData.relationships,
    projectData.notes,
    selectedEntityTypes,
    selectedStatuses,
    asOf,
    asOfValid,
    hiddenNodeIds,
    showNotesOnGraph,
    initialPositions,
    sizeByDegree,
    clusterLeaves,
    palette,
  ]);

  const groups = useMemo(() => groupEntities(projectData.entities, groupBy), [projectData.entities, groupBy]);
  const expandedGroups = useMemo(() => groups.filter((g) => !collapsedGroupIds.has(g.id)), [groups, collapsedGroupIds]);
  const elements = useMemo(
    () => collapseGroups(baseElements, groups.filter((g) => collapsedGroupIds.has(g.id))),
    [baseElements, groups, collapsedGroupIds],
  );

  const expandGroup = (id: string) =>
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

  const graphSearchRef = useRef<HTMLInputElement>(null);
  const hiddenFilterCount =
    ENTITY_TYPES.length - selectedEntityTypes.size + (RELATIONSHIP_STATUSES.length - selectedStatuses.size) + (asOfValid ? 1 : 0);
  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    projectData.entities.forEach((e) => m.set(e.type, (m.get(e.type) || 0) + 1));
    return m;
  }, [projectData.entities]);
  const visibleCounts = useMemo(() => {
    let nodes = 0;
    let edges = 0;
    elements.forEach((el) => (el.group === 'nodes' ? nodes++ : edges++));
    return { nodes, edges };
  }, [elements]);

  const usedStatuses = useMemo(
    () => new Set<RelationshipStatus>(projectData.relationships.map((r) => r.status || 'confirmed')),
    [projectData.relationships],
  );
  const focusIds = useMemo(() => (focus ? nodesWithin(elements, focus.id, focus.depth) : null), [elements, focus]);
  const focusName = focus
    ? (projectData.entities.find((e) => e.id === focus.id)?.name ?? projectData.notes?.find((n) => n.id === focus.id)?.title ?? groups.find((g) => g.id === focus.id)?.label ?? focus.id)
    : '';

  // Workspace keyboard shortcuts (ignored while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (!rootRef.current || rootRef.current.offsetParent === null) return; // graph tab not visible
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        graphSearchRef.current?.focus();
      } else if (e.key === 'f' || e.key === 'F') {
        cyRef.current?.fit(undefined, 30);
      } else if (e.key === 'l' || e.key === 'L') {
        runUserLayout(layoutNameRef.current);
      } else if (e.key === 's' || e.key === 'S') {
        setLassoActive((on) => !on);
      } else if (e.key === 'n' || e.key === 'N') {
        callbacksRef.current && onCreateEntity();
      } else if (e.key === 'i' || e.key === 'I') {
        toggleFocusOnSelection();
      } else if (e.key === 'Escape' && focus && !contextMenu.visible && !connectionDrag && !isConnectModeActive && !lassoActive) {
        setFocus(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Initialize Cytoscape
  useEffect(() => {
    if (!containerRef.current) return;

    const cy = cytoscape({
      container: containerRef.current,
      elements: [],
      style: buildGraphStyle(GRAPH_PALETTES[resolvedThemeRef.current], hoverGlowRef.current),
      layout: { name: 'preset' },
      minZoom: 0.05,
      maxZoom: 4,
      textureOnViewport: false,
      hideEdgesOnViewport: false,
      pixelRatio: 'auto',
    });

    cyRef.current = cy;
    setCyInstance(cy);
    isInitialFitDoneRef.current = false;

    // Connection drag from node (Key C / Alt / Option / Connect Mode)
    cy.on('tapstart mousedown', 'node', (evt: EventObject) => {
      const orig = evt.originalEvent as MouseEvent | TouchEvent | undefined;
      const hasAltKey = !!(orig && 'altKey' in orig && orig.altKey);
      const isCKey = isConnectKeyPressedRef.current;
      const isConnectMode = isConnectModeActiveRef.current;

      const shouldConnect = isCKey || hasAltKey || isConnectMode;
      if (!shouldConnect) return;

      const node = evt.target;
      if (node.data('isNote')) return;

      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const rpos = node.renderedPosition();

      let mouseX = rect.left + rpos.x;
      let mouseY = rect.top + rpos.y;
      if (orig && 'clientX' in orig) {
        mouseX = (orig as MouseEvent).clientX;
        mouseY = (orig as MouseEvent).clientY;
      }

      const entity = projectData.entities.find((e) => e.id === node.id());
      startConnectionDrag(
        node.id(),
        entity ? entity.name : node.id(),
        (entity?.type || 'custom') as EntityType,
        rect.left + rpos.x,
        rect.top + rpos.y,
        mouseX,
        mouseY
      );
    });

    cy.on('drag', 'node', (evt: EventObject) => {
      if (connectionDragRef.current) {
        const node = evt.target;
        if (node.id() === connectionDragRef.current.sourceId && sourceNodeInitialPosRef.current) {
          node.position(sourceNodeInitialPosRef.current);
        }
        return;
      }
      const draggedNode = evt.target;

      // Update hover tooltip position if dragging the hovered node
      const container = containerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const rpos = draggedNode.renderedPosition();
        setHoveredNode({
          id: draggedNode.id(),
          x: rect.left + rpos.x,
          y: rect.top + rpos.y,
          isNote: draggedNode.data('isNote'),
        });
      }
    });

    // Hover handlers for nodes. Only the elements that were highlighted are reset:
    // touching every element repaints the whole graph (half a second at 5,000 nodes).
    let hoveredElements = cy.collection();
    const clearHover = () => {
      hoveredElements.removeClass('hovered hovered-connected hovered-neighbor');
      hoveredElements = cy.collection();
    };
    cy.on('mouseover', 'node', (evt: EventObject) => {
      const node = evt.target;
      const nodeId = node.id();
      const isNote = node.data('isNote');

      clearHover();
      hoveredElements = node.closedNeighborhood();

      cy.batch(() => {
        node.addClass('hovered');
        node.connectedEdges().addClass('hovered-connected');
        node.neighborhood('node').addClass('hovered-neighbor label-on');
      });

      const container = containerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const rpos = node.renderedPosition();
        setHoveredNode({
          id: nodeId,
          x: rect.left + rpos.x,
          y: rect.top + rpos.y,
          isNote,
        });
      }
    });

    cy.on('mouseout', 'node', () => {
      clearHover();
      setHoveredNode(null);
      scheduleLabelUpdate();
    });

    // Pointer cursor over anything clickable on the canvas
    cy.on('mouseover', 'node, edge', () => {
      const c = containerRef.current;
      if (c && !c.classList.contains('cursor-crosshair')) c.style.cursor = 'pointer';
    });
    cy.on('mouseout', 'node, edge', () => {
      if (containerRef.current) containerRef.current.style.cursor = '';
    });

    // Hover handlers for edges
    cy.on('mouseover', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      edge.addClass('hovered-connected');
      const container = containerRef.current;
      const oe = evt.originalEvent as MouseEvent | undefined;
      if (container && oe && !isSyntheticEdge(edge.id())) {
        setHoveredEdge({ id: edge.id(), x: oe.clientX, y: oe.clientY });
      }
    });

    cy.on('mouseout', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      edge.removeClass('hovered-connected');
      setHoveredEdge(null);
    });

    cy.on('tapstart', () => setHoveredEdge(null));
    cy.on('pan zoom', () => {
      setHoveredNode(null);
      setHoveredEdge(null);
    });

    // Selection handlers
    cy.on('tap', 'node', (evt: EventObject) => {
      const node = evt.target;
      if (!node.data('isNote') && !node.data('isCollection')) {
        callbacksRef.current.onSelectEntity(node.id());
      }
      setContextMenu((prev) => ({ ...prev, visible: false }));
    });

    cy.on('tap', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      if (!isSyntheticEdge(edge.id())) callbacksRef.current.onSelectRelationship(edge.id());
      setContextMenu((prev) => ({ ...prev, visible: false }));
    });

    cy.on('tap', (evt: EventObject) => {
      if (evt.target === cy) {
        setContextMenu((prev) => ({ ...prev, visible: false }));
      }
    });

    // Double-click to open
    cy.on('dbltap', 'node', (evt: EventObject) => {
      const node = evt.target;
      if (node.data('isNote')) {
        callbacksRef.current.onOpenNote?.(node.id());
      } else if (node.data('isGroup')) {
        callbacksRef.current.expandGroup(node.id());
      } else if (!node.data('isCollection')) {
        callbacksRef.current.onOpenEntity(node.id());
      }
    });

    cy.on('dbltap', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      if (!isSyntheticEdge(edge.id())) callbacksRef.current.onOpenRelationship(edge.id());
    });

    // Custom Context menu handlers
    cy.on('cxttap', 'node', (evt: EventObject) => {
      evt.originalEvent?.preventDefault();
      const node = evt.target;
      if (node.data('isCollection') && !node.data('isGroup')) return; // nothing to offer
      const originalEvt = evt.originalEvent as MouseEvent | undefined;
      const pos = evt.renderedPosition;
      let x = pos.x;
      let y = pos.y;
      if (originalEvt && typeof originalEvt.clientX === 'number') {
        x = originalEvt.clientX;
        y = originalEvt.clientY;
      } else if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        x = rect.left + pos.x;
        y = rect.top + pos.y;
      }

      setContextMenu({
        visible: true,
        x,
        y,
        targetType: 'node',
        targetId: node.id(),
        isNote: node.data('isNote'),
        group: node.data('isGroup') ? { label: node.data('label') } : undefined,
      });
      setHoveredNode(null);
    });

    cy.on('cxttap', 'edge', (evt: EventObject) => {
      evt.originalEvent?.preventDefault();
      const edge = evt.target;
      if (isSyntheticEdge(edge.id())) return;
      const originalEvt = evt.originalEvent as MouseEvent | undefined;
      const pos = evt.renderedPosition;
      let x = pos.x;
      let y = pos.y;
      if (originalEvt && typeof originalEvt.clientX === 'number') {
        x = originalEvt.clientX;
        y = originalEvt.clientY;
      } else if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        x = rect.left + pos.x;
        y = rect.top + pos.y;
      }

      setContextMenu({
        visible: true,
        x,
        y,
        targetType: 'edge',
        targetId: edge.id(),
      });
      setHoveredNode(null);
    });

    cy.on('cxttap', (evt: EventObject) => {
      if (evt.target === cy) {
        evt.originalEvent?.preventDefault();
        const originalEvt = evt.originalEvent as MouseEvent | undefined;
        const pos = evt.renderedPosition;
        let x = pos.x;
        let y = pos.y;
        if (originalEvt && typeof originalEvt.clientX === 'number') {
          x = originalEvt.clientX;
          y = originalEvt.clientY;
        } else if (containerRef.current) {
          const rect = containerRef.current.getBoundingClientRect();
          x = rect.left + pos.x;
          y = rect.top + pos.y;
        }

        setContextMenu({
          visible: true,
          x,
          y,
          targetType: 'background',
        });
        setHoveredNode(null);
      }
    });

    return () => {
      if (activeLayoutRef.current) {
        try {
          activeLayoutRef.current.stop();
        } catch (e) {}
        activeLayoutRef.current = null;
      }
      try {
        cy.stop();
      } catch (e) {}
      try {
        cy.destroy();
      } catch (e) {}
      cyRef.current = null;
      setCyInstance(null);
    };
  }, []);

  // Offer a picture of the graph to the report (always on a white page, labels on).
  // Layout effect: its cleanup runs before Cytoscape is destroyed, so the last picture can be kept.
  const snapshotProjectId = projectData.project.id;
  useLayoutEffect(
    () =>
      registerGraphSnapshot(snapshotProjectId, () => {
        const cy = cyRef.current;
        if (!cy || cy.destroyed() || cy.nodes().length === 0) return undefined;
        const before = (cy.style() as any).json();
        const labelled = cy.nodes().filter((n) => !n.hasClass('label-on'));
        const outOfFocus = cy.$('.out-of-focus'); // reports always show the whole graph
        try {
          outOfFocus.removeClass('out-of-focus');
          cy.style().fromJson(buildGraphStyle(GRAPH_PALETTES.light)).update();
          if (cy.nodes().length <= 150) labelled.addClass('label-on');
          return cy.png({ full: true, scale: 2, bg: '#ffffff', maxWidth: 2400, maxHeight: 2400 });
        } finally {
          labelled.removeClass('label-on');
          outOfFocus.addClass('out-of-focus');
          cy.style().fromJson(before).update();
        }
      }),
    [snapshotProjectId],
  );

  // Light/dark or glow switch: rebuild the stylesheet (edge colours follow via the elements memo).
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    cy.style().fromJson(buildGraphStyle(GRAPH_PALETTES[resolvedTheme], hoverGlow)).update();
    baseStyleRef.current = null; // label-size restyle must start from the new base
    labelFontRef.current = 0;
    scheduleLabelUpdate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedTheme, hoverGlow]);

  // Where filtered-out nodes were, so that showing them again does not move them.
  const lastPositionsRef = useRef<{ projectId: string; byId: Map<string, { x: number; y: number }> }>({
    projectId: projectData.project.id,
    byId: new Map(left?.placement?.positions),
  });

  // Remember how the tab is left. Layout effect for the same reason as the picture above.
  const rememberRef = useRef<() => void>(() => {});
  useEffect(() => {
    rememberRef.current = () => {
      const cy = cyRef.current;
      const view = { layoutName, searchQuery, hiddenNodeIds, entityTypes: selectedEntityTypes, statuses: selectedStatuses, asOf, groupBy, collapsedGroupIds, focus, showNotes: showNotesOnGraph, showEdgeLabels, sizeByDegree, clusterLeaves };
      // Nodes still on their way somewhere: better arranged again than frozen half-way.
      if (!cy || cy.destroyed() || activeLayoutRef.current) return rememberGraphView(projectData.project.id, tabId, view);
      const positions = new Map(lastPositionsRef.current.byId);
      const groupStarts = new Map<string, Point>();
      cy.nodes().forEach((n) => {
        positions.set(n.id(), { ...n.position() });
        const start = n.scratch('_groupStart') as Point | undefined;
        if (start) groupStarts.set(n.id(), start);
      });
      const zoom = cy.zoom();
      const pan = cy.pan();
      const centre = { x: (cy.width() / 2 - pan.x) / zoom, y: (cy.height() / 2 - pan.y) / zoom };
      rememberGraphView(projectData.project.id, tabId, { ...view, placement: cy.nodes().empty() ? undefined : { positions, groupStarts, centre, zoom } });
    };
  });
  useLayoutEffect(() => () => rememberRef.current(), []);

  // Sync elements into Cytoscape incrementally (diff instead of teardown so
  // existing node positions, selection and viewport survive data changes).
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;

    const nextIds = new Set<string>();
    elements.forEach((el) => nextIds.add(el.data.id));
    const added: any[] = [];
    // Ids repeat between cases, so positions are only remembered within one.
    const sameCase = lastPositionsRef.current.projectId === projectData.project.id;
    if (!sameCase) lastPositionsRef.current = { projectId: projectData.project.id, byId: new Map() };
    const lastPositions = lastPositionsRef.current.byId;

    // A collapsed group appears in the middle of its members...
    const groupStart = new Map<string, Point>();
    elements.forEach((el) => {
      if (!el.data.isGroup || cy.getElementById(el.data.id).nonempty()) return;
      const members = (el.data.memberIds as string[]).map((id) => cy.getElementById(id)).filter((n) => n.nonempty());
      if (members.length === 0) return;
      groupStart.set(el.data.id, {
        x: members.reduce((sum, n) => sum + n.position().x, 0) / members.length,
        y: members.reduce((sum, n) => sum + n.position().y, 0) / members.length,
      });
    });

    cy.batch(() => {
      cy.elements().forEach((ele) => {
        if (nextIds.has(ele.id())) return;
        if (sameCase && ele.isNode()) {
          const start = ele.scratch('_groupStart') as Point | undefined;
          if (start) {
            // ...and its members come back around wherever it was moved to.
            const now = ele.position();
            (ele.data('memberIds') as string[]).forEach((id) => {
              const p = lastPositions.get(id);
              if (p) lastPositions.set(id, { x: p.x + now.x - start.x, y: p.y + now.y - start.y });
            });
          } else {
            lastPositions.set(ele.id(), { ...ele.position() });
          }
        }
        ele.remove();
      });
      elements.forEach((el) => {
        const existing = cy.getElementById(el.data.id);
        if (existing.nonempty()) {
          if (
            el.group === 'edges' &&
            (existing.data('source') !== el.data.source || existing.data('target') !== el.data.target)
          ) {
            existing.remove();
            added.push(el);
          } else {
            existing.data(el.data);
          }
        } else {
          const start = groupStart.get(el.data.id);
          const last = start ?? (el.group === 'nodes' ? lastPositions.get(el.data.id) : undefined);
          const collapsedAt = start ?? (el.data.isGroup ? left?.placement?.groupStarts.get(el.data.id) : undefined);
          added.push(last ? { ...el, position: { ...last }, ...(collapsedAt && { scratch: { _groupStart: collapsedAt } }) } : el);
        }
      });
      if (added.length) {
        // nodes before edges
        cy.add(added.filter((e) => e.group === 'nodes'));
        cy.add(added.filter((e) => e.group === 'edges'));
      }
    });

    if (!isInitialFitDoneRef.current && left) {
      if (searchQuery) markSearchMatches(searchQuery);
      if (left.placement && elements.length > 0) {
        const { centre, zoom } = left.placement;
        cy.viewport({ zoom, pan: { x: cy.width() / 2 - centre.x * zoom, y: cy.height() / 2 - centre.y * zoom } });
        isInitialFitDoneRef.current = true;
      }
    }

    const newNodes = added.filter((e) => e.group === 'nodes');
    const unpositioned = newNodes.filter((e) => !e.position);
    if (unpositioned.length > 0) {
      const total = cy.nodes().length;
      // Incremental: pin existing nodes and only settle newcomers, unless the
      // graph is mostly new (initial load) — then lay out everything.
      const incremental = total - unpositioned.length >= Math.max(3, unpositioned.length);
      const unposIds = new Set(unpositioned.map((e) => e.data.id));
      // Only the force layout can leave the nodes that are already in place alone.
      runLayout(incremental ? 'force' : layoutNameRef.current, {
        pinIds: incremental ? cy.nodes().filter((n) => !unposIds.has(n.id())).map((n) => n.id()) : undefined,
        fit: !isInitialFitDoneRef.current || !incremental,
      });
      isInitialFitDoneRef.current = true;
    } else if (!isInitialFitDoneRef.current && elements.length > 0) {
      try {
        cy.fit(undefined, 30);
        isInitialFitDoneRef.current = true;
      } catch (e) {}
    }
    scheduleLabelUpdate();
  }, [elements]);

  // ---- Label level-of-detail -------------------------------------------
  const labelRafRef = useRef<number | null>(null);
  const labelFontRef = useRef<number>(0);
  const baseStyleRef = useRef<any[] | null>(null);
  const edgeLabelsRef = useRef<boolean>(showEdgeLabels);
  useEffect(() => {
    edgeLabelsRef.current = showEdgeLabels;
  });
  const updateLabels = () => {
    labelRafRef.current = null;
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    const zoom = cy.zoom();
    const w = cy.width();
    const h = cy.height();
    const selected = cy.$('node:selected');
    const selNeighborhood = selected.closedNeighborhood();
    const forcedIds = new Set<string>();
    selNeighborhood.nodes().forEach((n) => {
      forcedIds.add(n.id());
    });
    cy.$('node.highlighted').forEach((n) => {
      forcedIds.add(n.id());
    });

    const candidates: LabelCandidate[] = [];
    const large = cy.nodes().length > LARGE_GRAPH;
    const onScreen = new Set<string>();
    cy.nodes().forEach((n) => {
      if (n.hasClass('faded') || n.hasClass('dimmed') || n.hasClass('out-of-focus')) return;
      const label = n.data('label');
      if (!label) return;
      const rp = n.renderedPosition();
      if (large) {
        if (rp.x < -100 || rp.x > w + 100 || rp.y < -40 || rp.y > h + 40) return;
        onScreen.add(n.id());
      }
      const deg = n.data('degree') || 0;
      // Selection neighbourhood / search hits go first, but still respect collisions.
      const boosted = forcedIds.has(n.id());
      candidates.push({
        id: n.id(),
        x: rp.x,
        y: rp.y,
        r: (n.data('nodeSize') || 10) * zoom * 0.5,
        label,
        priority: deg + (n.data('isCollection') ? 2 : 0) + (boosted ? 10000 : 0),
        forced: n.selected() || n.hasClass('hovered'),
      });
    });
    const visible = selectVisibleLabels(candidates, {
      zoom,
      fontPx: 10.5,
      viewW: w,
      viewH: h,
    });

    // Keep label text at a constant, small on-screen size regardless of zoom.
    // Quantise zoom (~19% steps) so restyling happens rarely.
    const zq = Math.pow(2, Math.round(Math.log2(zoom) * 4) / 4);
    const fontBucket = Math.round(Math.min(80, Math.max(4, 10.5 / zq)) * 100) / 100;
    if (fontBucket !== labelFontRef.current) {
      labelFontRef.current = fontBucket;
      if (!baseStyleRef.current) baseStyleRef.current = (cy.style() as any).json();
      (cy.style() as any)
        .fromJson([
          ...(baseStyleRef.current || []),
          { selector: 'node', style: { 'font-size': fontBucket, 'text-margin-y': Math.max(1.5, 3 / zq), 'text-max-width': `${Math.round(170 * (fontBucket / 10.5))}px`, 'text-background-padding': `${Math.max(1.5, 2 / zq)}px` } },
          // Glyphs only once a node is big enough on screen to read them.
          { selector: 'node[icon]', style: { 'background-image-opacity': zq >= 1.19 ? 0.85 : 0 } },
          { selector: 'node[icon][degree >= 6]', style: { 'background-image-opacity': zq >= 0.84 ? 0.85 : 0 } },
          { selector: 'node[icon].hovered, node[icon]:selected', style: { 'background-image-opacity': 0.9 } },
          { selector: 'edge', style: { 'font-size': fontBucket * 0.85, 'width': Math.max(0.8, 0.7 / zq) } },
          { selector: 'edge.emph, edge.hovered-connected', style: { 'width': Math.max(1.3, 1.2 / zq) } },
          { selector: 'edge:selected', style: { 'width': Math.max(1.8, 1.6 / zq) } },
        ])
        .update();
    }

    const showEdgeLabelsZoomed = edgeLabelsRef.current && zoom >= 1.3;
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        const on = visible.has(n.id());
        if (on !== n.hasClass('label-on')) n.toggleClass('label-on', on);
      });
      // Edges: emphasise selection neighbourhood; labels only where useful.
      const selEdges = selected.connectedEdges();
      cy.edges().forEach((e) => {
        const isSel = selEdges.contains(e);
        const emph = isSel || (zoom >= 1.6 && !e.hasClass('dimmed') && (!large || onScreen.has(e.source().id()) || onScreen.has(e.target().id())));
        if (emph !== e.hasClass('emph')) e.toggleClass('emph', emph);
        const lbl = (isSel && selected.length === 1 && zoom >= 0.6) || (showEdgeLabelsZoomed && !e.hasClass('dimmed') && !e.hasClass('faded') && visible.has(e.source().id()) && visible.has(e.target().id()));
        if (lbl !== e.hasClass('edge-label-on')) e.toggleClass('edge-label-on', lbl);
      });
    });
  };
  const scheduleLabelUpdate = () => {
    if (labelRafRef.current != null) return;
    labelRafRef.current = requestAnimationFrame(updateLabels);
  };

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    // throttle viewport-driven updates (labels recompute after pan/zoom settles a frame)
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onViewport = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(scheduleLabelUpdate, cy.nodes().length > 600 ? 90 : 16);
    };
    const onFree = () => scheduleLabelUpdate();
    // Never blow small graphs up to giant circles when fitting.
    const MAX_FIT_ZOOM = 1.8;
    const origFit = cy.fit.bind(cy);
    (cy as any).fit = (eles?: any, padding?: number) => {
      origFit(eles, padding);
      if (cy.zoom() > MAX_FIT_ZOOM) {
        const bb = (eles && eles.length ? eles : cy.elements()).boundingBox();
        cy.zoom(MAX_FIT_ZOOM);
        cy.pan({
          x: cy.width() / 2 - MAX_FIT_ZOOM * (bb.x1 + bb.w / 2),
          y: cy.height() / 2 - MAX_FIT_ZOOM * (bb.y1 + bb.h / 2),
        });
      }
      return cy;
    };
    cy.on('viewport', onViewport);
    cy.on('free position', 'node', onFree);
    cy.on('select unselect', onFree);
    return () => {
      if (timer) clearTimeout(timer);
      if (labelRafRef.current != null) cancelAnimationFrame(labelRafRef.current);
      labelRafRef.current = null;
      cy.off('viewport', onViewport);
      cy.off('free position', 'node', onFree);
      cy.off('select unselect', onFree);
    };
  }, []);

  useEffect(() => {
    scheduleLabelUpdate();
  }, [showEdgeLabels]);

  // Sync active selection from props + neighbourhood emphasis
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;

    cy.batch(() => {
      cy.$(':selected').unselect();
      cy.$('.dimmed').removeClass('dimmed');
      // Dimming repaints every element; on a large graph the highlighted links have to do.
      const dim = cy.nodes().length <= LARGE_GRAPH;
      if (selectedEntityId) {
        const node = cy.getElementById(selectedEntityId);
        if (node.nonempty()) {
          node.select();
          // The focused node's surroundings are already singled out; dimming would hide steps 2 and 3.
          if (dim && focus?.id !== selectedEntityId) {
            const hood = node.closedNeighborhood();
            cy.elements().difference(hood).addClass('dimmed');
          }
        }
      } else if (selectedRelationshipId) {
        const edge = cy.getElementById(selectedRelationshipId);
        if (edge.nonempty()) {
          edge.select();
          if (dim) {
            const hood = edge.union(edge.connectedNodes());
            cy.elements().difference(hood).addClass('dimmed');
          }
        }
      }
    });
    scheduleLabelUpdate();
  }, [selectedEntityId, selectedRelationshipId, elements, focus?.id]);

  // Focus mode: hide everything outside the chosen surroundings. Positions are kept.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    if (focusIds?.size === 0) {
      setFocus(null); // the node was deleted, filtered out or collapsed
      return;
    }
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        n.toggleClass('out-of-focus', !!focusIds && !focusIds.has(n.id()));
      });
      cy.edges().forEach((e) => {
        e.toggleClass('out-of-focus', !!focusIds && !(focusIds.has(e.source().id()) && focusIds.has(e.target().id())));
      });
    });
    scheduleLabelUpdate();
  }, [focusIds]);

  // Entering, widening or leaving focus moves the view; data changes while focused do not.
  const shownFocusRef = useRef<GraphFocus | null>(left?.placement ? (left.focus ?? null) : null);
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed() || focus === shownFocusRef.current) return;
    shownFocusRef.current = focus;
    cy.fit(undefined, focus ? 60 : 30);
  }, [focus]);

  const layoutNameRef = useRef<string>(layoutName);
  useEffect(() => {
    layoutNameRef.current = layoutName;
  });

  /** Run the selected layout. `force` uses the in-house ForceAtlas2 engine. */
  const runLayout = (name: string, opts: { pinIds?: string[]; fit?: boolean } = {}) => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;

    if (activeLayoutRef.current) {
      try {
        activeLayoutRef.current.stop();
      } catch (e) {}
      activeLayoutRef.current = null;
    }

    const fit = opts.fit !== false;
    const nodeCount = cy.nodes().length;
    const animate = nodeCount <= 400;

    if (name === 'force' || name === 'cose') {
      const islands = !opts.pinIds && expandedGroups.length > 0;
      const pin = new Set(opts.pinIds || []);
      const lnodes: LayoutNode[] = cy.nodes().map((n) => {
        const p = n.position();
        const isPinned = pin.has(n.id());
        return {
          id: n.id(),
          // When re-running from scratch, still start from current positions
          // so the result stays recognisable (stable layouts).
          x: isPinned || pin.size === 0 ? p.x : undefined,
          y: isPinned || pin.size === 0 ? p.y : undefined,
          size: (n.data('nodeSize') || 10) / 2,
          fixed: isPinned,
        };
      });
      // Fresh layout from scratch when the graph has never been placed (all at origin)
      if (pin.size === 0) {
        const allOrigin = lnodes.every((n) => Math.abs(n.x || 0) < 1e-6 && Math.abs(n.y || 0) < 1e-6);
        if (allOrigin) lnodes.forEach((n) => { n.x = undefined; n.y = undefined; });
      }
      const ledges: LayoutEdge[] = cy.edges().map((e) => ({
        source: e.source().id(),
        target: e.target().id(),
        weight: e.data('verified') === false ? 0.6 : 1,
      }));
      const positions = islands
        ? computeIslandLayout(lnodes, ledges, expandedGroups)
        : computeForceLayout(lnodes, ledges, {
            iterations: pin.size > 0 ? Math.min(150, defaultIterations(nodeCount)) : undefined,
          });
      const layout = cy.layout({
        name: 'preset',
        positions: (node: any) => positions[node.id()],
        animate,
        animationDuration: 380,
        animationEasing: 'ease-out-cubic',
        fit: false,
      } as any);
      activeLayoutRef.current = layout;
      layout.on('layoutstop', () => {
        if (activeLayoutRef.current === layout) activeLayoutRef.current = null;
        if (fit) cy.fit(undefined, 30);
        scheduleLabelUpdate();
      });
      layout.run();
      return;
    }

    let layoutOptions: any = { name, animate, animationDuration: 380, fit, padding: 30 };
    if (name === 'concentric') {
      layoutOptions = {
        ...layoutOptions,
        minNodeSpacing: 14,
        avoidOverlap: true,
        equidistant: false,
        concentric: (node: any) => node.degree(),
        levelWidth: () => 2,
      };
    } else if (name === 'breadthfirst') {
      layoutOptions = { ...layoutOptions, directed: true, spacingFactor: 0.9, avoidOverlap: true };
    } else if (name === 'grid') {
      layoutOptions = { ...layoutOptions, spacingFactor: 0.7, avoidOverlap: true };
    }

    try {
      const layout = cy.layout(layoutOptions);
      activeLayoutRef.current = layout;
      layout.on('layoutstop', () => {
        if (activeLayoutRef.current === layout) activeLayoutRef.current = null;
        scheduleLabelUpdate();
      });
      layout.run();
    } catch (e) {
      console.warn('Layout execution error:', e);
    }
  };

  const stopLayout = () => {
    const running = activeLayoutRef.current;
    if (!running) return false;
    activeLayoutRef.current = null;
    running.stop();
    return true;
  };
  const arrangedForRef = useRef<GroupBy>(left?.groupBy ?? 'none');
  const history = useLayoutHistory(cyInstance, {
    caseId: projectData.project.id,
    stopLayout,
    groupBy,
    onRestoreGroupBy: (by) => {
      arrangedForRef.current = by; // the positions come back too: no new layout
      setGroupBy(by);
      setCollapsedGroupIds(new Set());
    },
  });

  /** A layout the user asked for: can be undone, unlike the placing of new nodes. */
  const runUserLayout = (name: string) => {
    history.record();
    runLayout(name);
  };

  // Choosing a grouping arranges the groups side by side.
  useEffect(() => {
    const before = arrangedForRef.current;
    if (before === groupBy) return;
    arrangedForRef.current = groupBy;
    if (groupBy === 'none') return;
    if (groups.length === 0) {
      showToast(groupBy === 'tag' ? 'No tag is shared by two or more entities' : 'No type has two or more entities');
      return;
    }
    setLayoutName('force');
    history.record(before);
    runLayout('force');
  }, [groupBy, groups]);

  const handleLasso = (outline: Point[], add: boolean) => {
    const cy = cyRef.current;
    setLassoActive(false);
    if (!cy || cy.destroyed()) return;
    const inside = cy.nodes().filter((n) => !n.hasClass('out-of-focus') && pointInPolygon(n.renderedPosition(), outline));
    cy.batch(() => {
      if (!add) cy.$(':selected').unselect();
      cy.$('.dimmed').removeClass('dimmed');
      inside.select();
    });
    const total = cy.$('node:selected').length;
    showToast(total ? `${total} selected: drag to move them together` : 'No nodes inside the outline');
  };

  const hideSelected = () => {
    const ids: string[] = [];
    cyRef.current?.$('node:selected').forEach((n) => {
      if (n.data('isGroup')) ids.push(...n.data('memberIds'));
      else if (!n.data('isCollection')) ids.push(n.id());
    });
    if (ids.length === 0) {
      showToast('Select nodes first');
      return;
    }
    setHiddenNodeIds((prev) => new Set([...prev, ...ids]));
    showToast(`Hidden ${ids.length}: right-click the canvas to bring them back`);
  };

  // Maltego Selection Helpers
  const selectNeighbors = (nodeId: string, direction: 'all' | 'in' | 'out' = 'all') => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    const node = cy.getElementById(nodeId);
    if (!node || node.empty()) return;

    cy.elements().unselect();
    node.select();

    if (direction === 'all') {
      node.neighborhood().select();
    } else if (direction === 'in') {
      node.incomers().select();
    } else if (direction === 'out') {
      node.outgoers().select();
    }
    showToast(`Selected neighbors (${direction})`);
  };

  const selectByType = (entityType: string) => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    cy.elements().unselect();
    const matched = cy.nodes(`[type = "${entityType}"]`).not('.out-of-focus');
    matched.select();
    showToast(`Selected ${matched.length} ${entityType} node(s)`);
  };

  const invertSelection = () => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    const unselectedNodes = cy.nodes(':unselected').not('.out-of-focus');
    cy.nodes(':selected').unselect();
    unselectedNodes.select();
    showToast(`Inverted selection: ${unselectedNodes.length} nodes selected`);
  };

  const findShortestPathBetweenSelected = () => {
    const cy = cyRef.current;
    if (!cy || cy.destroyed()) return;
    const selected = cy.nodes(':selected');
    if (selected.length < 2) {
      showToast('Select at least 2 nodes to find shortest path (Cmd/Ctrl + Click)');
      return;
    }
    const aStar = cy.elements().aStar({
      root: selected[0],
      goal: selected[1],
      directed: false,
    });
    if (aStar.found) {
      cy.elements().unselect();
      aStar.path.select();
      showToast(`Shortest path found: ${aStar.distance} hops`);
    } else {
      showToast('No path exists between selected nodes');
    }
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData('application/trace-entity-type') as EntityType;
    if (type && containerRef.current && cyRef.current) {
      e.preventDefault();
      const containerRect = containerRef.current.getBoundingClientRect();
      const cy = cyRef.current;
      const pan = cy.pan();
      const zoom = cy.zoom();
      const canvasX = Math.round((e.clientX - containerRect.left - pan.x) / zoom);
      const canvasY = Math.round((e.clientY - containerRect.top - pan.y) / zoom);

      setDroppedEntityPrompt({
        isOpen: true,
        type,
        position: { x: canvasX, y: canvasY },
        screenX: e.clientX,
        screenY: e.clientY,
      });
    }
  };

  const handlePaletteSelectType = (type: EntityType) => {
    const cy = cyRef.current;
    const containerRect = containerRef.current?.getBoundingClientRect();
    const pan = cy ? cy.pan() : { x: 0, y: 0 };
    const zoom = cy ? cy.zoom() : 1;
    const width = containerRect?.width || 800;
    const height = containerRect?.height || 600;
    const canvasX = Math.round((width / 2 - pan.x) / zoom);
    const canvasY = Math.round((height / 2 - pan.y) / zoom);
    setDroppedEntityPrompt({
      isOpen: true,
      type,
      position: { x: canvasX, y: canvasY },
      screenX: width / 2,
      screenY: height / 2,
    });
  };

  const focusOn = (id: string) => setFocus((prev) => ({ id, depth: prev?.depth ?? 1 }));

  const toggleFocusOnSelection = () => {
    if (focus) {
      setFocus(null);
      return;
    }
    const selected = cyRef.current?.$('node:selected');
    if (selected && selected.nonempty()) focusOn(selected[0].id());
    else showToast('Select an entity to focus on');
  };

  /** Highlights what the search finds. Returns the matches, or nothing when there are none. */
  const markSearchMatches = (query: string) => {
    const cy = cyRef.current;
    if (!cy) return undefined;
    if (!query.trim()) {
      cy.$('.highlighted, .faded').removeClass('highlighted faded');
      scheduleLabelUpdate();
      return undefined;
    }

    const lower = query.toLowerCase();
    const matched = cy.nodes().filter((node) => {
      if (node.hasClass('out-of-focus')) return false;
      const label = node.data('label') || '';
      const aliases = node.data('aliases') || '';
      return label.toLowerCase().includes(lower) || aliases.toLowerCase().includes(lower);
    });

    if (matched.empty()) return undefined;
    cy.$('.highlighted, .faded').removeClass('highlighted faded');
    if (cy.nodes().length <= LARGE_GRAPH) cy.elements().difference(matched).addClass('faded');
    matched.addClass('highlighted');
    return matched;
  };

  // Search in Graph
  const handleGraphSearch = (query: string) => {
    setSearchQuery(query);
    const matched = markSearchMatches(query);
    if (matched) cyRef.current?.animate({ fit: { eles: matched, padding: 80 }, duration: 350 });
  };

  // Save layout positions
  const handleSavePositions = () => {
    const cy = cyRef.current;
    if (!cy || !onSavePositions) return;

    const positions: Record<string, { x: number; y: number }> = {
      ...(initialPositions || {}),
    };
    cy.nodes().forEach((node) => {
      if (node.data('isGroup')) return;
      const pos = node.position();
      positions[node.id()] = { x: Math.round(pos.x), y: Math.round(pos.y) };
    });

    onSavePositions(positions);
  };

  // Toggle filter
  const toggleEntityType = (type: EntityType) => {
    setSelectedEntityTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        if (next.size > 1) next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  };

  const toggleStatus = (status: RelationshipStatus) => {
    setSelectedStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(status)) {
        if (next.size > 1) next.delete(status);
      } else {
        next.add(status);
      }
      return next;
    });
  };

  return (
    <div ref={rootRef} className="relative w-full h-full flex flex-col select-none overflow-hidden" style={{ background: palette.bg }}>
      {/* Graph toolbar (docked) */}
      <div className="h-[32px] shrink-0 flex items-center gap-0.5 px-1.5 border-b border-[var(--t-border)] bg-[var(--t-panel)] z-20 relative min-w-0">
        <div className="relative flex items-center">
          <Search className="w-3 h-3 text-zinc-600 absolute left-2 pointer-events-none" />
          <input
            ref={graphSearchRef}
            type="text"
            placeholder="Find in graph"
            value={searchQuery}
            onChange={(e) => handleGraphSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                handleGraphSearch('');
                (e.target as HTMLInputElement).blur();
              }
            }}
            className={`t-input !pl-6 !pr-6 ${isNarrow ? '!w-32' : isCompact ? '!w-44' : isMedium ? '!w-56' : '!w-72'}`}
          />
          <span className="t-kbd absolute right-1.5 pointer-events-none">/</span>
        </div>

        <ToolSep />

        <GraphLayoutSwitch
          value={layoutName}
          compact={isCompact}
          onChange={(name) => {
            setLayoutName(name);
            runUserLayout(name);
          }}
        />
        <div className="w-px h-4 bg-[var(--t-border)] mx-1 shrink-0" aria-hidden />
        <button type="button" onClick={() => runUserLayout(layoutName)} className="t-icon-btn" title="Re-run layout  (L)">
          <RotateCcw />
        </button>
        {!isNarrow && (
          <>
            <button type="button" onClick={history.undo} disabled={!history.canUndo} className="t-icon-btn disabled:opacity-35 disabled:pointer-events-none" title="Undo move or layout  (⌘Z / Ctrl+Z)" aria-label="Undo move or layout">
              <Undo2 />
            </button>
            <button type="button" onClick={history.redo} disabled={!history.canRedo} className="t-icon-btn disabled:opacity-35 disabled:pointer-events-none" title="Redo  (⇧⌘Z / Ctrl+Shift+Z)" aria-label="Redo move or layout">
              <Redo2 />
            </button>
          </>
        )}
        <button type="button" onClick={() => cyRef.current?.fit(undefined, 30)} className="t-icon-btn" title="Fit to view  (F)">
          <Maximize2 />
        </button>

        <ToolSep />

        <div className="w-px h-4 bg-[var(--t-border)] mx-1 shrink-0" aria-hidden />
        <button type="button" onClick={() => setShowEdgeLabels(!showEdgeLabels)} className="t-icon-btn" data-active={showEdgeLabels} title="Relationship labels when zoomed in">
          <Tag />
        </button>
        <button type="button" onClick={() => setShowNotesOnGraph(!showNotesOnGraph)} className="t-icon-btn" data-active={showNotesOnGraph} title="Show notes and their [[mentions]]">
          <FileText />
        </button>
        {!isNarrow && (
        <button type="button" onClick={() => setSizeByDegree(!sizeByDegree)} className="t-icon-btn" data-active={sizeByDegree} title="Size nodes by number of connections">
          <Activity />
        </button>
        )}
        <div className="w-px h-4 bg-[var(--t-border)] mx-1 shrink-0" aria-hidden />
        <button
          type="button"
          onClick={toggleConnectMode}
          className="t-icon-btn"
          data-active={isConnectModeActive || isConnectKeyPressed}
          title="Connect mode: drag from one node to another  (hold C or ⌥)"
        >
          <GitFork />
        </button>
        <button type="button" onClick={toggleFocusOnSelection} className="t-icon-btn" data-active={!!focus} title="Focus mode: only the selected entity and its surroundings  (I)">
          <Crosshair />
        </button>

        <ToolSep />

        <GraphGroupMenu
          open={groupMenuOpen}
          onToggleOpen={() => setGroupMenuOpen((o) => !o)}
          showLabel={!isMedium}
          groupBy={groupBy}
          onGroupBy={(by) => {
            setGroupBy(by);
            setCollapsedGroupIds(new Set());
          }}
          groupCount={groups.length}
          collapsedCount={groups.length - expandedGroups.length}
          onCollapseAll={() => {
            setCollapsedGroupIds(new Set(groups.map((g) => g.id)));
            setTimeout(() => cyRef.current?.fit(undefined, 60));
          }}
          onExpandAll={() => {
            setCollapsedGroupIds(new Set());
            setTimeout(() => cyRef.current?.fit(undefined, 30));
          }}
          clusterLeaves={clusterLeaves}
          onToggleClusterLeaves={() => setClusterLeaves(!clusterLeaves)}
        />

        <div className="relative" data-graph-menu>
          <button
            type="button"
            onClick={() => setSelectionMenuOpen(!selectionMenuOpen)}
            className="t-btn !bg-transparent !border-transparent hover:!bg-[var(--t-hover)] !px-1.5"
            data-active={selectionMenuOpen}
            title="Selection tools"
          >
            <MousePointer className="w-3.5 h-3.5" />
            {!isMedium && <span>Select</span>}
            <ChevronDown className="w-3 h-3 text-zinc-500" />
          </button>
          {selectionMenuOpen && (
            <div className="t-menu absolute top-full mt-1 left-0 z-40 w-52">
              <button type="button" className="t-menu-item" onClick={() => { setLassoActive(true); setSelectionMenuOpen(false); }}>
                <Lasso />
                <span className="flex-1">Lasso</span>
                <span className="t-kbd !border-0 opacity-70">S</span>
              </button>
              <button
                type="button"
                className="t-menu-item"
                onClick={() => {
                  const sel = cyRef.current?.$(':selected');
                  if (sel && sel.nonempty()) {
                    sel.neighborhood().select();
                    showToast('Selected neighbours');
                  } else {
                    showToast('Select a node first');
                  }
                  setSelectionMenuOpen(false);
                }}
              >
                <Share2 />
                <span className="flex-1">Select neighbours</span>
              </button>
              <button type="button" className="t-menu-item" onClick={() => { invertSelection(); setSelectionMenuOpen(false); }}>
                <RotateCcw />
                <span className="flex-1">Invert selection</span>
              </button>
              <button type="button" className="t-menu-item" onClick={() => { findShortestPathBetweenSelected(); setSelectionMenuOpen(false); }}>
                <CircleDot />
                <span className="flex-1">Shortest path between 2</span>
              </button>
              <button type="button" className="t-menu-item" onClick={() => { hideSelected(); setSelectionMenuOpen(false); }}>
                <EyeOff />
                <span className="flex-1">Hide selected</span>
              </button>
              <div className="t-menu-sep" />
              <button
                type="button"
                className="t-menu-item"
                onClick={() => {
                  cyRef.current?.elements().unselect();
                  setSelectionMenuOpen(false);
                }}
              >
                <X />
                <span className="flex-1">Deselect all</span>
                <span className="t-kbd !border-0 opacity-70">Esc</span>
              </button>
            </div>
          )}
        </div>

        <div className="relative" data-graph-menu>
          <button
            type="button"
            onClick={() => setFilterPanelOpen(!filterPanelOpen)}
            className="t-btn !bg-transparent !border-transparent hover:!bg-[var(--t-hover)] !px-1.5"
            title="Filter entity types and relationship statuses"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {!isMedium && <span>Filter</span>}
            {hiddenFilterCount > 0 && (
              <span className="font-mono text-[10px] text-[var(--t-accent-strong)] tabular-nums">{hiddenFilterCount}</span>
            )}
            <ChevronDown className="w-3 h-3 text-zinc-500" />
          </button>
          {filterPanelOpen && (
            <GraphFilterPanel
              selectedEntityTypes={selectedEntityTypes}
              typeCounts={typeCounts}
              onToggleType={toggleEntityType}
              onShowAllTypes={() => setSelectedEntityTypes(new Set(ENTITY_TYPES.map((t) => t.type)))}
              selectedStatuses={selectedStatuses}
              onToggleStatus={toggleStatus}
              asOf={asOf}
              asOfValid={asOfValid}
              onAsOfChange={setAsOf}
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => setDiscoveryModalOpen(true)}
          className="t-btn !bg-transparent !border-transparent hover:!bg-[var(--t-hover)] !px-1.5"
          title="Discover candidate relationships from shared attributes (surnames, phones, domains…)"
        >
          <ScanSearch className="w-3.5 h-3.5" />
          {!isMedium && <span>Discover</span>}
        </button>

        <div className="flex-1" />

        {!isMedium && (
          <span className="font-mono text-[10.5px] text-zinc-600 tabular-nums px-2 whitespace-nowrap" title="Visible nodes / edges">
            {visibleCounts.nodes} n · {visibleCounts.edges} e
          </span>
        )}
        {!isNarrow && (
          <>
            <button type="button" onClick={toggleLegend} className="t-icon-btn" data-active={legendOpen} aria-pressed={legendOpen} title="Legend">
              <ListTree />
            </button>
            <button type="button" onClick={toggleMinimap} className="t-icon-btn" data-active={minimapOpen} aria-pressed={minimapOpen} title="Minimap">
              <MapIcon />
            </button>
          </>
        )}
        {onSavePositions && (
          <button
            type="button"
            onClick={() => {
              handleSavePositions();
              showToast('Node positions saved');
            }}
            className="t-icon-btn"
            title="Save node positions"
          >
            <Save />
          </button>
        )}
        <button type="button" onClick={() => setIsPaletteOpen(!isPaletteOpen)} className="t-icon-btn" data-active={isPaletteOpen} title="Entity palette (drag types onto the canvas)">
          <Layers />
        </button>
        <button type="button" onClick={onCreateEntity} className="t-btn t-btn-primary ml-1" title="New entity  (N)">
          <Plus className="w-3 h-3" />
          {!isCompact && <span>Entity</span>}
        </button>
      </div>

      {/* Canvas area (palette docks inside it) */}
      <div ref={canvasAreaRef} className="relative flex-1 min-h-0">
        {/* On the canvas: in the toolbar a narrow window would cut off the button that clears it. */}
        {asOfValid && (
          <span
            className="absolute top-2 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1 h-[22px] pl-2 pr-1 rounded-full border border-[var(--t-accent)] bg-[var(--t-active)] text-[11px] text-zinc-100 font-mono whitespace-nowrap shrink-0"
            title="Showing relationships active as of this date"
          >
            <button type="button" onClick={() => setFilterPanelOpen(true)} className="hover:underline whitespace-nowrap">
              As of {asOf}
            </button>
            <button
              type="button"
              onClick={() => setAsOf('')}
              aria-label="Clear As of date filter"
              className="px-1 text-zinc-400 hover:text-zinc-100"
            >
              ×
            </button>
          </span>
        )}
      {/* Behind the canvas, which is transparent; its labels float above */}
      {cyInstance && expandedGroups.length > 0 && (
        <GraphIslands
          cy={cyInstance}
          groups={expandedGroups}
          onlyIds={focusIds}
          onCollapse={(id) => setCollapsedGroupIds((prev) => new Set([...prev, id]))}
        />
      )}
      <div
        ref={containerRef}
        data-graph-surface="canvas"
        onMouseLeave={() => setHoveredEdge(null)}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={handleCanvasDrop}
        className={`relative z-[1] w-full h-full ${(isConnectKeyPressed || isConnectModeActive) ? 'cursor-crosshair' : ''}`}
      />

      {lassoActive && <LassoOverlay onSelect={handleLasso} onCancel={() => setLassoActive(false)} />}
      {projectData.entities.length === 0 && (!showNotesOnGraph || (projectData.notes?.length ?? 0) === 0) && (
        <EmptyState
          overlay
          icon={<Network />}
          title="No entities in this case yet"
          description="Create an entity, drag a type from the palette onto the canvas, or import tool output to begin mapping connections."
          actions={
            <>
              <button type="button" onClick={onCreateEntity} className="t-btn t-btn-primary">
                <Plus className="w-3 h-3" />
                <span>New entity</span>
              </button>
              {!isPaletteOpen && (
                <button type="button" onClick={() => setIsPaletteOpen(true)} className="t-btn">
                  <Layers className="w-3 h-3" />
                  <span>Open palette</span>
                </button>
              )}
            </>
          }
        />
      )}
      {projectData.entities.length > 0 && visibleCounts.nodes === 0 && (
        <EmptyState
          overlay
          icon={<SlidersHorizontal />}
          title="All entities are hidden by filters"
          description="Broaden your search or reset active type filters, focus mode, and hidden nodes to bring the graph back into view."
          actions={
            <button
              type="button"
              onClick={() => {
                handleGraphSearch('');
                setAsOf('');
                setFocus(null);
                setHiddenNodeIds(new Set());
                setSelectedEntityTypes(new Set(ENTITY_TYPES.map((t) => t.type)));
                setSelectedStatuses(new Set(RELATIONSHIP_STATUSES.map((s) => s.status)));
              }}
              className="t-btn t-btn-primary"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Show all entities</span>
            </button>
          }
        />
      )}
      {focus && focusIds && (
        <GraphFocusBar
          name={focusName}
          depth={focus.depth}
          shown={focusIds.size}
          total={visibleCounts.nodes}
          onDepthChange={(depth) => setFocus({ id: focus.id, depth })}
          onExit={() => setFocus(null)}
        />
      )}
      {legendOpen && !isNarrow && (
        <GraphLegend
          palette={palette}
          typeCounts={typeCounts}
          selectedEntityTypes={selectedEntityTypes}
          onToggleType={toggleEntityType}
          statuses={usedStatuses}
          showNotes={showNotesOnGraph && !!projectData.notes?.length}
          showCollections={clusterLeaves || collapsedGroupIds.size > 0}
          onClose={toggleLegend}
          className={isPaletteOpen ? 'left-[196px]' : 'left-2'}
        />
      )}
      {minimapOpen && !isNarrow && cyInstance && visibleCounts.nodes > 0 && (
        <GraphMinimap cy={cyInstance} palette={palette} onlyIds={focusIds} />
      )}

      {/* Maltego Entity Palette */}
      <EntityPalette
        isOpen={isPaletteOpen}
        onToggle={() => setIsPaletteOpen(!isPaletteOpen)}
        onSelectTypeToAdd={handlePaletteSelectType}
      />
      </div>

      {/* Maltego Transform Output Console */}
      <TransformConsole
        logs={transforms.logs}
        activeTransformName={transforms.active?.name}
        activeEntityName={transforms.active?.entityName}
        isRunning={transforms.isRunning}
        onClearLogs={transforms.clearLogs}
      />

      {/* Dropped Entity Name Modal / Prompt */}
      {droppedEntityPrompt?.isOpen && (
        <DroppedEntityPrompt
          key={`${droppedEntityPrompt.type}:${droppedEntityPrompt.position.x}:${droppedEntityPrompt.position.y}`}
          type={droppedEntityPrompt.type}
          position={droppedEntityPrompt.position}
          onCreate={async (type, position, name) => {
            if (onCreateEntityAtPosition) await onCreateEntityAtPosition(type, position, name);
          }}
          onClose={() => setDroppedEntityPrompt(null)}
        />
      )}

      {/* SVG Overlay for Interactive Relationship Dragging */}
      {connectionDrag && <ConnectionDragOverlay drag={connectionDrag} />}

      {/* Hover tooltip: compact facts about the entity under the cursor */}
      {hoveredNode && !contextMenu.visible && <NodeHoverCard hover={hoveredNode} projectData={projectData} />}

      {/* Edge hover: evidence trail of the relationship (issue #2) */}
      {hoveredEdge && !hoveredNode && !contextMenu.visible && <EdgeHoverCard hover={hoveredEdge} projectData={projectData} />}

      {/* Transient feedback, bottom centre (the legend and minimap use the corners) */}
      {toastMessage && (
        <div className="absolute bottom-[34px] left-1/2 -translate-x-1/2 z-30 px-2 h-[22px] flex items-center bg-[var(--t-raised)] border border-[var(--t-border)] rounded-[3px] text-[11.5px] text-zinc-300 pointer-events-none">
          {toastMessage}
        </div>
      )}

      {/* Custom Context Menu */}
      {contextMenu.visible && (
        <GraphContextMenu
          menu={contextMenu}
          projectData={projectData}
          layoutName={layoutName}
          hiddenCount={hiddenNodeIds.size}
          isFocused={!!focus}
          onClose={() => setContextMenu((prev) => ({ ...prev, visible: false }))}
          showToast={showToast}
          onCreateEntity={onCreateEntity}
          onFit={() => cyRef.current?.fit(undefined, 40)}
          onRunLayout={() => runUserLayout(layoutName)}
          onSavePositions={onSavePositions ? handleSavePositions : undefined}
          onUnhideAll={() => setHiddenNodeIds(new Set())}
          onClearFocus={() => setFocus(null)}
          onOpenEntity={onOpenEntity}
          onOpenNote={onOpenNote}
          onDeleteEntity={onDeleteEntity}
          onDeleteNote={onDeleteNote}
          onCreateRelationshipFromEntity={onCreateRelationshipFromEntity}
          onRunTransform={transforms.run}
          onFocusNeighborhood={focusOn}
          onExpandGroup={expandGroup}
          onSelectNeighbors={selectNeighbors}
          onSelectByType={selectByType}
          onHideNode={(id) => setHiddenNodeIds((prev) => new Set([...prev, id]))}
          selectedEntityIds={
            cyRef.current
              ? cyRef.current
                  .$('node:selected')
                  .toArray()
                  .filter((n) => !n.data('isNote') && !n.data('isGroup'))
                  .map((n) => n.id())
              : []
          }
          onRunTool={onRunToolOnEntities}
          onOpenRelationship={onOpenRelationship}
          onConfirmRelationship={onConfirmRelationship}
          onDeleteRelationship={onDeleteRelationship}
        />
      )}

      {/* Relationship Discovery Modal */}
      <RelationshipDiscoveryModal
        isOpen={discoveryModalOpen}
        onClose={() => setDiscoveryModalOpen(false)}
        entities={projectData.entities}
        relationships={projectData.relationships}
        onAddRelationships={(newRels) => {
          onBatchAddRelationships?.(newRels);
        }}
      />
    </div>
  );
};
