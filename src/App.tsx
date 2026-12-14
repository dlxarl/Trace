import React, { useEffect, useState, useCallback, useRef } from 'react';
import { fileManagerName } from '@/utils/fileManager';
import {
  Entity,
  EntityType,
  Note,
  ProjectData,
  ProjectRemoveMode,
  ProjectSummary,
  Relationship,
  RelationshipStatus,
  Project,
  Source,
  Tab,
  Workspace,
} from '@/types';
import { getStorageService } from '@/services/storage';
import { usePlatform } from '@/hooks/usePlatform';
import { usePanelWidths } from '@/hooks/usePanelWidths';
import { useWhatsNew } from '@/hooks/useWhatsNew';
import { useQuickSources } from '@/hooks/useQuickSources';
import { useTabs } from '@/hooks/useTabs';
import { useCaseImport } from '@/hooks/useCaseImport';
import { planBatchAdd, type BatchEntityInput, type BatchRelationshipInput } from '@/services/caseActions/batchAdd';
import { LeftSidebar } from '@/components/layout/LeftSidebar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { TabBar } from '@/components/layout/TabBar';
import { InvestigationSwitcher } from '@/components/layout/InvestigationSwitcher';
import { CaseLoadingPanel, CaseProblemPanel, LoadingDetails } from '@/components/layout/CaseLoading';
import { useCaseLoading, type LoadRun } from '@/hooks/useCaseLoading';
import { CaseReadError } from '@/services/storage/caseReadError';
import { StartupScreen } from '@/components/layout/StartupScreen';
import { WorkspaceStart } from '@/components/layout/WorkspaceStart';
import { StatusBar } from '@/components/layout/StatusBar';
import { GraphView } from '@/features/graph/GraphView';
import { EntityEditor } from '@/features/entities/EntityEditor';
import { RelationshipEditor } from '@/features/relationships/RelationshipEditor';
import { SourceEditor } from '@/features/sources/SourceEditor';
import { NoteEditor } from '@/features/notes/NoteEditor';
import { ProjectOverview } from '@/features/projects/ProjectOverview';
import { SearchView } from '@/features/search/SearchView';
import { NewEntityModal } from '@/components/modals/NewEntityModal';
import { NewRelationshipModal } from '@/components/modals/NewRelationshipModal';
import { NewProjectModal } from '@/components/modals/NewProjectModal';
import { DeleteConfirmModal } from '@/components/modals/DeleteConfirmModal';
import { CommandPaletteModal } from '@/components/modals/CommandPaletteModal';
import { ShortcutsModal } from '@/components/modals/ShortcutsModal';
import { SettingsModal } from '@/components/modals/SettingsModal';
import { markBatchAdded } from '@/services/tools/toolStore';
import { ImportDataModal } from '@/components/modals/ImportDataModal';
import { WhatsNewModal } from '@/components/modals/WhatsNewModal';
import { ReportModal } from '@/components/modals/ReportModal';
import { EmptyState } from '@/components/common/EmptyState';
import { MergeEntitiesModal } from '@/components/modals/MergeEntitiesModal';
import { buildTemplateRecords, getTemplate } from '@/services/templates/caseTemplates';
import { buildPaletteCommands } from '@/components/modals/paletteCommands';
import { markSaved } from '@/services/saveStatus';
import { drafts, draftKey } from '@/services/drafts';
import { describeSaveError } from '@/services/saveErrors';
import { useSaveOnLeave } from '@/hooks/useSaveOnLeave';
import { useNotice } from '@/hooks/useNotice';
import { DesktopAppBanner, DesktopAppDialog } from '@/components/common/DesktopApp';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { forgetGraphViews } from '@/features/graph/graphMemory';
import { usePreferences, setPreferences } from '@/services/preferences';
import { setThemeMode } from '@/services/theme';
import { WelcomeTour, tourSeen } from '@/components/modals/WelcomeTour';
import { PassphraseModal } from '@/components/modals/PassphraseModal';
import { ExportGraphModal } from '@/components/modals/ExportGraphModal';
import { ExtractTextModal } from '@/components/modals/ExtractTextModal';
import { HistoryModal } from '@/components/modals/HistoryModal';
import { applyMerge, planMerge } from '@/services/merge/mergeEntities';
import { ToolsView, type ToolLaunchRequest } from '@/features/tools/ToolsView';
import { Scratchpad, SCRATCH_ID } from '@/components/common/Scratchpad';
import { extractIndicators } from '@/services/extract/extractIndicators';
import { RecordsView } from '@/features/records/RecordsView';
import { TimelineView } from '@/features/timeline/TimelineView';
import {
  type ImportedCase,
} from '@/services/import/caseBundle';
import type { ImportBatch } from '@/services/import/types';
import type { ImportRecords } from '@/services/import/plan';
import { createSampleProject } from '@/services/storage/sampleData';
import { getTransformById } from '@/services/transforms/registry';
import {
  SidebarClose,
  SidebarOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search as SearchIcon,
  ScanText,
  FileInput,
  StickyNote,
} from 'lucide-react';
import saveAs from 'file-saver';

/** Shown when an action would replace or move the case files while edits are still unsaved. */
const UNSAVED_EDITS = 'Some changes are not saved yet. Save them first.';

export function App() {
  const storage = getStorageService();

  // App State
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(undefined);
  const activeProjectIdRef = useRef<string | undefined>(activeProjectId);
  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);
  const [projectData, setProjectData] = useState<ProjectData | null>(null);
  const [graphPositions, setGraphPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [initialLoading, setInitialLoading] = useState<boolean>(true);
  const [loadingProgress, setLoadingProgress] = useState<number>(15);
  const loading = useCaseLoading(storage);
  const { begin: beginLoading, fail: failLoading, setCaseId: setLoadingCase, refreshCloud } = loading;

  // Layout Panels State
  const [leftSidebarOpen, setLeftSidebarOpen] = useState<boolean>(true);
  const [rightSidebarOpen, setRightSidebarOpen] = useState<boolean>(true);

  const { platform, isElectron, isMac, isWin, isFullScreen } = usePlatform();

  const { leftWidth: effectiveLeftWidth, rightWidth: effectiveRightWidth, handleLeftResize, handleRightResize } = usePanelWidths();

  // Tabs State
  const {
    tabs,
    setTabs,
    activeTabId,
    setActiveTabId,
    openTab,
    closeTab,
    togglePinTab,
    closeOtherTabs,
    closeTabsToRight,
    markDirtyTabs,
    renameTab,
  } = useTabs((type, id) => (type === 'entity' ? selectEntity(id) : selectRelationship(id)));

  // Selection State
  const [selectedEntityId, setSelectedEntityId] = useState<string | undefined>(undefined);
  const [selectedRelationshipId, setSelectedRelationshipId] = useState<string | undefined>(undefined);
  // Picking an object always brings the inspector back, even if it was hidden.
  const selectEntity = (id: string) => {
    setSelectedEntityId(id);
    setSelectedRelationshipId(undefined);
    setRightSidebarOpen(true);
  };
  const selectRelationship = (id: string) => {
    setSelectedRelationshipId(id);
    setSelectedEntityId(undefined);
    setRightSidebarOpen(true);
  };

  // Modals State
  const [entityModalOpen, setEntityModalOpen] = useState<boolean>(false);
  const [entityModalDefaultType, setEntityModalDefaultType] = useState<EntityType | undefined>(undefined);
  const [relModalOpen, setRelModalOpen] = useState<boolean>(false);
  const [importDataOpen, setImportDataOpen] = useState<boolean>(false);
  const [importBatch, setImportBatch] = useState<ImportBatch | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [extractOpen, setExtractOpen] = useState(false);
  const [exportGraphOpen, setExportGraphOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [vaultDialog, setVaultDialog] = useState<{ mode: 'lock' | 'unlock'; id: string; name: string } | null>(null);
  const prefs = usePreferences();
  const { ask, noticeDialog } = useNotice();
  /** Tool or sub-panel (e.g. AI proposals) to show in the Tools tab. */
  const [toolRequest, setToolRequest] = useState<ToolLaunchRequest | undefined>(undefined);
  /** Temporal "As of" jump requested from Timeline bar click. */
  const [graphAsOfRequest, setGraphAsOfRequest] = useState<{ date: string; at: number } | undefined>(undefined);
  const clearGraphAsOfRequest = useCallback(() => setGraphAsOfRequest(undefined), []);
  const [mergeEntityId, setMergeEntityId] = useState<string | null>(null);
  const [mergePreselect, setMergePreselect] = useState<string[]>([]);

  const { whatsNew, dismissWhatsNew } = useWhatsNew(!initialLoading);
  const [relModalDefaultSource, setRelModalDefaultSource] = useState<string | undefined>(undefined);
  const [relModalDefaultTarget, setRelModalDefaultTarget] = useState<string | undefined>(undefined);

  // Global Quick Sources (independent of project)
  const {
    quickSources,
    mergeQuickSources,
    handleAddQuickSource,
    handleRemoveQuickSource,
    handleTogglePinSource,
    isSourceQuickPinned,
    handleUpdateQuickSource,
  } = useQuickSources({ workspace, storage, projectData, activeProjectId, showToast: (m) => showToast(m) });

  const handleAttachSourceToEntity = async (
    entityId: string,
    sourceTitle: string,
    url: string,
    content: string
  ) => {
    if (!activeProjectId || !projectData) return;
    const targetEntity = projectData.entities.find((e) => e.id === entityId);
    if (!targetEntity) return;

    const newSourceId = `src-${Date.now().toString(36)}`;
    const newSource: Source = {
      id: newSourceId,
      type: 'source',
      title: sourceTitle,
      url: url,
      source_type: 'other',
      accessed_at: new Date().toISOString(),
      markdownBody: content,
    };
    await storage.saveSource(activeProjectId, newSource);

    const currentSources = Array.isArray(targetEntity.attributes?.sources)
      ? [...targetEntity.attributes.sources]
      : [];
    if (!currentSources.includes(newSourceId)) {
      currentSources.push(newSourceId);
    }
    const updatedEntity: Entity = {
      ...targetEntity,
      attributes: {
        ...targetEntity.attributes,
        sources: currentSources,
        last_api_source: newSourceId,
      },
      updated_at: new Date().toISOString(),
    };
    await storage.saveEntity(activeProjectId, updatedEntity);

    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        sources: [newSource, ...prev.sources.filter((s) => s.id !== newSourceId)],
        entities: prev.entities.map((e) => (e.id === entityId ? updatedEntity : e)),
      };
    });
    showToast(`Linked API source to "${targetEntity.name}"`);
  };

  const handleAddEntityAttribute = async (entityId: string, key: string, value: any) => {
    if (!activeProjectId || !projectData) return;
    const targetEntity = projectData.entities.find((e) => e.id === entityId);
    if (!targetEntity) return;

    const updatedEntity: Entity = {
      ...targetEntity,
      attributes: {
        ...targetEntity.attributes,
        [key]: value,
      },
      updated_at: new Date().toISOString(),
    };
    await storage.saveEntity(activeProjectId, updatedEntity);
    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        entities: prev.entities.map((e) => (e.id === entityId ? updatedEntity : e)),
      };
    });
    showToast(`Saved attribute "${key}" on "${targetEntity.name}"`);
  };

  const handleCreateNoteOnEntity = async (entityId: string, title: string, content: string) => {
    if (!activeProjectId || !projectData) return;
    const targetEntity = projectData.entities.find((e) => e.id === entityId);
    const newNoteId = `note-${Date.now().toString(36)}`;
    const newNote: Note = {
      id: newNoteId,
      type: 'note',
      title: title,
      tags: targetEntity ? [targetEntity.name, 'api_result'] : ['api_result'],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      markdownBody: content,
    };
    await storage.saveNote(activeProjectId, newNote);
    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        notes: [newNote, ...prev.notes.filter((n) => n.id !== newNoteId)],
      };
    });
    showToast(`Created note for "${targetEntity?.name || entityId}"`);
  };

  const handleBatchAddRelationships = async (
    newRels: Array<{
      source_entity: string;
      target_entity: string;
      type: string;
      status: RelationshipStatus;
      confidence?: number;
      evidence: string[];
    }>
  ) => {
    if (!activeProjectId || !projectData) return;
    const created: Relationship[] = [];

    for (let i = 0; i < newRels.length; i++) {
      const item = newRels[i];
      const relId = `rel-${Date.now().toString(36)}-${i}`;
      const rel: Relationship = {
        id: relId,
        type: item.type,
        source_entity: item.source_entity,
        target_entity: item.target_entity,
        directed: true,
        status: item.status, // 'unverified'
        confidence: item.confidence ?? null,
        evidence: item.evidence,
        created_at: new Date().toISOString(),
        markdownBody: `### Inferred Relationship\n\n- **Evidence:** ${item.evidence.join(', ')}\n- **Status:** ${item.status}\n`,
      };
      await storage.saveRelationship(activeProjectId, rel);
      created.push(rel);
    }

    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        relationships: [...prev.relationships, ...created],
      };
    });
    showToast(`Added ${created.length} unverified relationship${created.length === 1 ? '' : 's'}`);
  };

  const handleConfirmRelationship = async (relId: string) => {
    if (!activeProjectId || !projectData) return;
    const rel = projectData.relationships.find((r) => r.id === relId);
    if (!rel) return;
    const updated: Relationship = {
      ...rel,
      status: 'confirmed',
    };
    await storage.saveRelationship(activeProjectId, updated);
    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        relationships: prev.relationships.map((r) => (r.id === relId ? updated : r)),
      };
    });
    showToast(`Confirmed relationship: ${rel.type}`);
  };

  // Maltego Transform State & Execution
  const [activeRunningTransformId, setActiveRunningTransformId] = useState<string | undefined>(undefined);

  const handleBatchAddEntitiesAndRelationships = async (
    newEntities: BatchEntityInput[],
    newRels: BatchRelationshipInput[],
    newPositions?: Record<string, { x: number; y: number }>
  ) => {
    if (!activeProjectId || !projectData) return;

    const plan = planBatchAdd(projectData, newEntities, newRels, newPositions);
    for (const entity of plan.entities) await storage.saveEntity(activeProjectId, entity);
    for (const rel of plan.relationships) await storage.saveRelationship(activeProjectId, rel);
    const savedEntities = plan.entities;
    const savedRels = plan.relationships;

    // Persist layout positions
    const updatedPositions: Record<string, { x: number; y: number }> = { ...(graphPositions || {}), ...plan.positions };
    if (Object.keys(updatedPositions).length > 0) {
      await storage.saveGraphLayout(activeProjectId, { positions: updatedPositions });
      setGraphPositions(updatedPositions);
    }

    // Update in-memory state
    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        entities: [...prev.entities, ...savedEntities],
        relationships: [...prev.relationships, ...savedRels],
      };
    });

    if (savedEntities.length > 0 || savedRels.length > 0) {
      showToast(
        `Added ${savedEntities.length} new ${savedEntities.length === 1 ? 'entity' : 'entities'} and ${savedRels.length} relationship${savedRels.length === 1 ? '' : 's'}`
      );
    }
  };

  const handleCreateEntityAtPosition = async (
    type: EntityType,
    pos: { x: number; y: number },
    name?: string
  ) => {
    if (!activeProjectId) return;
    const defaultName = name && name.trim().length > 0 ? name.trim() : `New ${type}`;
    const entityId = `ent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const now = new Date().toISOString();
    const entity: Entity = {
      id: entityId,
      name: defaultName,
      type: type,
      aliases: [],
      tags: [type],
      attributes: {},
      created_at: now,
      updated_at: now,
      markdownBody: `### ${defaultName}\n\nCreated manually on ${new Date().toLocaleString()}\n`,
    };

    await storage.saveEntity(activeProjectId, entity);
    const updatedPositions = {
      ...graphPositions,
      [entityId]: pos,
    };
    await storage.saveGraphLayout(activeProjectId, { positions: updatedPositions });
    setGraphPositions(updatedPositions);

    setProjectData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        entities: [...prev.entities, entity],
      };
    });

    selectEntity(entityId);
    showToast(`Created ${type} "${defaultName}"`);
  };

  const handleRunTransformFromSidebar = async (entity: Entity, transformId: string) => {
    if (!activeProjectId || !projectData) return;
    const transform = getTransformById(transformId);
    if (!transform) {
      showToast(`Transform "${transformId}" not found`);
      return;
    }

    setActiveRunningTransformId(transformId);
    showToast(`Executing "${transform.name}" on ${entity.name}...`);

    try {
      const logs: string[] = [];
      const result = await transform.run(entity, {
        allEntities: projectData.entities,
        signal: new AbortController().signal,
        log: (msg) => logs.push(msg),
      });

      const parentPos = graphPositions[entity.id] || { x: 400, y: 300 };
      const newPositions: Record<string, { x: number; y: number }> = {};

      const newEntities = result.newEntities.map((ent, idx) => {
        const total = result.newEntities.length || 1;
        const angle = (idx / total) * 2 * Math.PI + 0.2;
        const radius = 140 + (idx % 2) * 50;
        const pos = {
          x: Math.round(parentPos.x + Math.cos(angle) * radius),
          y: Math.round(parentPos.y + Math.sin(angle) * radius),
        };
        const entId = `ent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        newPositions[entId] = pos;
        return {
          id: entId,
          name: ent.name,
          type: ent.type,
          attributes: ent.attributes,
          tags: ent.tags,
          position: pos,
        };
      });

      const newRels = result.newRelationships.map((r) => ({
        source_entity: entity.id,
        target_entity: r.targetEntityName,
        type: r.type,
        status: r.status || 'confirmed',
        confidence: r.confidence ?? 1.0,
        evidence: r.evidence || [`Discovered via ${transform.name}`],
      }));

      await handleBatchAddEntitiesAndRelationships(newEntities, newRels, newPositions);
      showToast(`Completed ${transform.name}: found ${result.newEntities.length} entities`);
    } catch (err: any) {
      console.error(`Transform ${transformId} failed:`, err);
      showToast(`Error running ${transform.name}: ${err?.message || 'Failed'}`);
    } finally {
      setActiveRunningTransformId(undefined);
    }
  };

  const [projectModalOpen, setProjectModalOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);

  // Delete modal state
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    title: string;
    itemName: string;
    filePaths: string[];
    warningMessage?: string;
    diskChoice?: boolean;
    onConfirm: (mode?: ProjectRemoveMode) => void;
  }>({
    isOpen: false,
    title: '',
    itemName: '',
    filePaths: [],
    warningMessage: undefined,
    onConfirm: () => {},
  });

  // Notification Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Open Project / Workspace in Finder or Explorer
  const handleOpenInExplorer = async (projectId?: string) => {
    const targetId = projectId || activeProjectId;
    try {
      const opened = await storage.openInExplorer(targetId);
      if (opened) {
        showToast(storage.isDesktop() ? `Opening ${fileManagerName(platform)}…` : 'Downloaded project archive (.zip)');
      }
    } catch (e) {
      console.error('Failed to open folder:', e);
      showToast('Could not open folder on disk');
    }
  };


  /** Reads a case and its graph layout. All or nothing: rejects when any file cannot be read. */
  const readWholeCase = useCallback(
    async (run: LoadRun, id: string) => {
      const data = await run.guard(storage.getProject(id));
      if (!data) return null;
      const layout = await run.guard(storage.getGraphLayout(id)).catch((err) => {
        throw err instanceof CaseReadError ? err : new CaseReadError('incomplete', ['graph-layout.json']);
      });
      return { data, positions: layout.positions || {} };
    },
    [storage],
  );

  // Load Workspace and Projects
  const loadWorkspaceData = useCallback(async () => {
    const run = beginLoading();
    let wantedId: string | undefined;
    refreshCloud();
    try {
      setIsLoading(true);
      setLoadingProgress(20);
      const ws = await run.guard(storage.getWorkspace());
      setWorkspace(ws);
      if (ws.quickSources && ws.quickSources.length > 0) mergeQuickSources(ws.quickSources);
      setLoadingProgress(40);

      // Yield thread briefly to keep UI and progress bar completely smooth
      await new Promise((resolve) => setTimeout(resolve, 60));

      let projs = await run.guard(storage.listProjects());
      const sample = createSampleProject();
      setLoadingProgress(60);

      // Ensure the Getting Started tutorial project exists for everyone
      const existingActiveId = ws.activeProjectId;
      if (!projs.some((p) => p.id === sample.project.id)) {
        try {
          await storage.createProject(sample.project.name, (sample.project as any).description || '', sample.project.id);
          await storage.saveProject(sample.project);
          await Promise.all([
            ...sample.entities.map((ent) => storage.saveEntity(sample.project.id, ent)),
            ...sample.relationships.map((rel) => storage.saveRelationship(sample.project.id, rel)),
            ...sample.sources.map((src) => storage.saveSource(sample.project.id, src)),
            ...sample.notes.map((note) => storage.saveNote(sample.project.id, note)),
          ]);
          // Restore user's previous active project if they had one
          if (existingActiveId && existingActiveId !== sample.project.id) {
            const updatedWs = await storage.getWorkspace();
            updatedWs.activeProjectId = existingActiveId;
            await storage.saveWorkspace(updatedWs);
            ws.activeProjectId = existingActiveId;
          }
        } catch (e) {
          console.warn('Seeding getting-started error:', e);
        }
        projs = await run.guard(storage.listProjects());
      }

      setProjects(projs);
      setLoadingProgress(75);
      await new Promise((resolve) => setTimeout(resolve, 60));

      let targetProjectId = ws.activeProjectId || sample.project.id;
      if (targetProjectId) {
        const read = (id: string) => {
          wantedId = id;
          setLoadingCase(id);
          return readWholeCase(run, id);
        };
        let opened = projs.find((p) => p.id === targetProjectId)?.locked ? null : await read(targetProjectId);
        if (!opened) {
          const firstOpen = projs.find((p) => !p.locked);
          if (firstOpen) {
            opened = await read(firstOpen.id);
            targetProjectId = firstOpen.id;
          }
        }
        if (!run.isCurrent()) return;
        setActiveProjectId(targetProjectId);
        setProjectData(opened?.data ?? null);
        setGraphPositions(opened?.positions ?? {});
        setLoadingProgress(90);
      }
      setLoadingProgress(100);
      await new Promise((resolve) => setTimeout(resolve, 100));
    } catch (err) {
      if (!run.isCurrent()) return; // another load took over
      if (!(err instanceof CaseReadError)) console.error('Failed to load workspace:', err);
      // Nothing half-read stays on screen, where it could be edited and saved.
      setProjectData(null);
      setActiveProjectId(undefined);
      failLoading(err, wantedId);
    } finally {
      if (run.isCurrent()) {
        run.end();
        setIsLoading(false);
        setTimeout(() => {
          setInitialLoading(false);
        }, 250);
      }
    }
  }, [storage, beginLoading, failLoading, setLoadingCase, refreshCloud, readWholeCase]);

  // Change working folder
  const handleChangeWorkingFolder = async () => {
    if (!storage.selectDirectory) return;
    try {
      // Edits belong to the old folder: the same case id may exist in the new one.
      if ((await drafts.flush()) > 0) {
        showToast(UNSAVED_EDITS);
        return;
      }
      const selected = await storage.selectDirectory();
      if (!selected) return;
      const folderName = selected.split('/').filter(Boolean).pop() || selected;
      showToast(`Switched working folder to ${folderName}`);
      // The old folder's case must not be edited while the new folder loads: it would be saved there.
      setProjectData(null);
      setActiveProjectId(undefined);
      setTabs([
        {
          id: 'graph',
          type: 'graph',
          title: 'Interactive Graph',
          isPinned: true,
          isPreview: false,
        },
      ]);
      setActiveTabId('graph');
      await loadWorkspaceData();
    } catch (err) {
      console.error('Failed to change working folder:', err);
      showToast('Failed to switch working folder');
    }
  };

  useEffect(() => {
    loadWorkspaceData();

    // Listen to external/storage changes
    const unsubscribe = storage.onStorageChange((event) => {
      const currentId = activeProjectIdRef.current;
      if (currentId) {
        storage
          .getProject(currentId)
          .then((data) => {
            if (data && activeProjectIdRef.current === currentId) setProjectData(data);
          })
          .catch((err) => console.warn('Could not reload the case:', err));
      }
      storage.listProjects().then(setProjects, (err) => console.warn('Could not list cases:', err));
    });

    return () => {
      unsubscribe();
    };
  }, [loadWorkspaceData, storage]);

  // First run: a short tour, once the case has loaded.
  useEffect(() => {
    if (initialLoading || !projectData || tourSeen()) return;
    const t = setTimeout(() => setTourOpen(true), 600);
    return () => clearTimeout(t);
  }, [initialLoading, projectData]);

  // Global Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl + K: Command palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
      // Cmd/Ctrl + [: Toggle Left Sidebar
      if ((e.metaKey || e.ctrlKey) && e.key === '[') {
        e.preventDefault();
        setLeftSidebarOpen((prev) => !prev);
      }
      // Cmd/Ctrl + ]: Toggle Right Sidebar
      if ((e.metaKey || e.ctrlKey) && e.key === ']') {
        e.preventDefault();
        setRightSidebarOpen((prev) => !prev);
      }
      // Cmd/Ctrl + G: Jump to Graph
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        openTab('graph', undefined, 'Interactive Graph');
      }
      // Cmd/Ctrl + O: Jump to Overview
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openTab('overview', undefined, 'Project Overview');
      }
      // Cmd/Ctrl + F: Search Tab
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openTab('search', undefined, 'Full-Text Search');
      }
      // Cmd/Ctrl + ,: Open Settings
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsModalOpen((prev) => !prev);
      }
      // ? or Cmd/Ctrl + /: Open Shortcuts
      if (
        (e.key === '?' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.isContentEditable))) ||
        ((e.metaKey || e.ctrlKey) && e.key === '/')
      ) {
        e.preventDefault();
        setShortcutsModalOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Switch Active Project
  const handleSelectProject = async (projectId: string) => {
    if (projectId === activeProjectId && projectData) {
      loading.dismiss();
      return;
    }
    const target = projects.find((p) => p.id === projectId);
    if (target?.locked) {
      setVaultDialog({ mode: 'unlock', id: target.id, name: target.name });
      return;
    }
    const run = loading.begin(projectId);
    setIsLoading(true);
    let opened: Awaited<ReturnType<typeof readWholeCase>>;
    try {
      opened = await readWholeCase(run, projectId);
      if (!opened) throw new CaseReadError('incomplete', ['project.md']);
    } catch (err) {
      if (!run.isCurrent()) return;
      run.end();
      setIsLoading(false);
      loading.fail(err, projectId);
      return;
    }
    if (!run.isCurrent()) return;
    run.end();
    // The open case changes only now: until here every edit still belongs to the previous one.
    const { data, positions } = opened;
    setActiveProjectId(projectId);
    setProjectData(data);
    setGraphPositions(positions);
    if (workspace) {
      storage.saveWorkspace({ ...workspace, activeProjectId: projectId }).catch((err) => console.warn('Could not remember the open case:', err));
    }

    // Reset tabs to default for new project
    setTabs([
      { id: 'tab-graph', type: 'graph', title: 'Interactive Graph' },
      { id: 'tab-overview', type: 'overview', title: 'Project Overview' },
    ]);
    setActiveTabId('tab-graph');
    setSelectedEntityId(undefined);
    setSelectedRelationshipId(undefined);
    setIsLoading(false);
    showToast(`Switched to project: ${data.project.name}`);
  };

  /** Opens a record of the current case in a tab, titled after the record. */
  const openEntityTab = (id: string) => {
    const e = projectData?.entities.find((ent) => ent.id === id);
    openTab('entity', id, e ? e.name : id);
  };
  const openRelationshipTab = (id: string) => {
    const r = projectData?.relationships.find((rel) => rel.id === id);
    openTab('relationship', id, r ? `Rel: ${r.type}` : id);
  };
  const openSourceTab = (id: string) => {
    const src = projectData?.sources.find((x) => x.id === id);
    openTab('source', id, src ? src.title : id);
  };
  const openNoteTab = (id: string) => {
    const n = projectData?.notes.find((nt) => nt.id === id);
    openTab('note', id, n ? n.title : id);
  };

  // Saving from editors ------------------------------------------------------
  // An editor may save after its case was left, so everything here goes by the case the
  // record was opened in, never by the case that is open now.
  const loadedCaseId = projectData?.project.id;
  const dirtyTabs = useCallback(() => {
    markDirtyTabs((t) => !!loadedCaseId && drafts.has(draftKey(loadedCaseId, t.type, t.targetId ?? loadedCaseId)));
  }, [loadedCaseId, markDirtyTabs]);
  useEffect(() => {
    dirtyTabs();
    return drafts.subscribe(dirtyTabs);
  }, [dirtyTabs, activeTabId]);

  useSaveOnLeave(storage.isDesktop());

  // Changes made outside editors (graph, menus, dialogs): never fail without a word.
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof CaseReadError || e.reason?.name === 'AbortError') return;
      setToastMessage(`That did not work, the change may not be saved. ${describeSaveError(e.reason)}`);
      setTimeout(() => setToastMessage(null), 8000);
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);

  // Turned on again: save what waited.
  useEffect(() => {
    if (prefs.autosave) void drafts.flush();
  }, [prefs.autosave]);

  /** After a write: shows the case as stored. `patch` is used when it cannot be read back. */
  const afterSave = async (caseId: string, auto: boolean, tab: { id: string; title: string } | null, toast: string, patch: (data: ProjectData) => ProjectData) => {
    const stored = await storage.getProject(caseId).catch(() => null);
    if (activeProjectIdRef.current === caseId && tab) renameTab(tab.id, tab.title);
    setProjectData((prev) => (prev?.project.id === caseId ? (stored ?? patch(prev)) : prev));
    markSaved();
    if (!auto) showToast(toast);
  };
  const replaceIn = <T extends { id: string }>(list: T[], record: T) => (list.some((x) => x.id === record.id) ? list.map((x) => (x.id === record.id ? record : x)) : [...list, record]);
  /** The newest stored version of a record; null when it was deleted. */
  const loadFrom = async <T extends { id: string }>(caseId: string, pick: (data: ProjectData) => T[], id: string): Promise<T | null> => {
    const data = await storage.getProject(caseId);
    if (!data) throw new Error('The case of this record cannot be opened.');
    return pick(data).find((x) => x.id === id) ?? null;
  };
  // The version a restore replaces must include the last edits.
  useEffect(() => {
    if (historyOpen) void drafts.flush();
  }, [historyOpen]);
  /** Desktop: a version to go back to. False when it could not be saved and the user chose not to go on. */
  const saveVersionFirst = async (caseId: string, label: string, goOn: string, reason?: 'import'): Promise<boolean> => {
    const history = window.electronAPI?.history;
    if (!history) return true;
    await drafts.flush(); // the version should have the latest edits
    try {
      await history.snapshot(caseId, label, reason);
      return true;
    } catch (err) {
      return ask({
        title: 'No version was saved',
        message: `Trace saves a version of the case before this step, but could not do it now. ${describeSaveError(err)}\n\nIf you go on, History will not have the current state.`,
        confirmLabel: goOn,
      });
    }
  };
  const forgetDrafts = (caseId: string, kind: string, ids: string[]) => {
    const keys = new Set(ids.map((id) => draftKey(caseId, kind, id)));
    return drafts.discard((k) => keys.has(k));
  };

  const handleSaveProject = async (caseId: string, project: Project, { auto }: { auto: boolean }) => {
    await storage.saveProject(project);
    await afterSave(caseId, auto, null, 'Case brief saved', (d) => ({ ...d, project }));
    setProjects((prev) => prev.map((p) => (p.id === caseId ? { ...p, name: project.name } : p)));
  };

  // Entity Actions
  const handleSaveEntity = async (caseId: string, entity: Entity, { auto }: { auto: boolean }) => {
    await storage.saveEntity(caseId, entity);
    await afterSave(caseId, auto, { id: `tab-entity-${entity.id}`, title: entity.name }, `Entity "${entity.name}" saved`, (d) => ({ ...d, entities: replaceIn(d.entities, entity) }));
  };

  const handleDeleteEntity = (entityId: string) => {
    if (!activeProjectId || !projectData) return;
    const entity = projectData.entities.find((e) => e.id === entityId);
    const name = entity ? entity.name : entityId;

    const connectedRels = projectData.relationships.filter(
      (r) => r.source_entity === entityId || r.target_entity === entityId
    );

    setDeleteModalState({
      isOpen: true,
      title: 'Delete Entity',
      itemName: name,
      filePaths: [
        `projects/${activeProjectId}/entities/${entityId}.md`,
        ...connectedRels.map((r) => `projects/${activeProjectId}/relationships/${r.id}.md`),
      ],
      warningMessage:
        connectedRels.length > 0
          ? `Deleting this entity will also remove ${connectedRels.length} connected relationship record(s).`
          : undefined,
      onConfirm: async () => {
        if (!(await saveVersionFirst(activeProjectId, `Before deleting “${name}”`, 'Delete anyway'))) return;
        await forgetDrafts(activeProjectId, 'entity', [entityId]);
        await forgetDrafts(activeProjectId, 'relationship', connectedRels.map((r) => r.id));
        await storage.deleteEntity(activeProjectId, entityId);
        const updated = await storage.getProject(activeProjectId);
        setProjectData(updated);
        closeTab(`tab-entity-${entityId}`);
        if (selectedEntityId === entityId) setSelectedEntityId(undefined);
        showToast(`Entity "${name}" deleted`);
      },
    });
  };

  /** Deleting several entities at once (Records view). One confirmation, one safety snapshot. */
  const handleDeleteEntities = (ids: string[]) => {
    if (!activeProjectId || !projectData) return;
    if (ids.length === 1) return handleDeleteEntity(ids[0]);
    const set = new Set(ids);
    const rels = projectData.relationships.filter((r) => set.has(r.source_entity) || set.has(r.target_entity));
    setDeleteModalState({
      isOpen: true,
      title: 'Delete Entities',
      itemName: `${ids.length} entities`,
      filePaths: [...ids.slice(0, 8).map((id) => `projects/${activeProjectId}/entities/${id}.md`), ...(ids.length > 8 ? [`… and ${ids.length - 8} more entities`] : []), ...(rels.length ? [`${rels.length} connected relationship record(s)`] : [])],
      warningMessage: rels.length > 0 ? `This also removes ${rels.length} connected relationship record(s).` : undefined,
      onConfirm: async () => {
        if (!(await saveVersionFirst(activeProjectId, `Before deleting ${ids.length} entities`, 'Delete anyway'))) return;
        await forgetDrafts(activeProjectId, 'entity', ids);
        await forgetDrafts(activeProjectId, 'relationship', rels.map((r) => r.id));
        for (const id of ids) {
          await storage.deleteEntity(activeProjectId, id);
          closeTab(`tab-entity-${id}`);
        }
        setProjectData(await storage.getProject(activeProjectId));
        if (selectedEntityId && set.has(selectedEntityId)) setSelectedEntityId(undefined);
        showToast(`${ids.length} entities deleted`);
      },
    });
  };

  const handleSaveEntities = async (entities: Entity[]) => {
    if (!activeProjectId) return;
    for (const e of entities) await storage.saveEntity(activeProjectId, e);
    setProjectData(await storage.getProject(activeProjectId));
    markSaved();
    showToast(`${entities.length} entit${entities.length === 1 ? 'y' : 'ies'} updated`);
  };

  // Relationship Actions
  const handleSaveRelationship = async (caseId: string, rel: Relationship, { auto }: { auto: boolean }) => {
    await storage.saveRelationship(caseId, rel);
    await afterSave(caseId, auto, { id: `tab-relationship-${rel.id}`, title: `Rel: ${rel.type}` }, `Relationship "${rel.type}" saved`, (d) => ({ ...d, relationships: replaceIn(d.relationships, rel) }));
  };

  /**
   * Saves a change made in the inspector. The case in memory is updated first, so
   * a second edit made right away builds on this one.
   */
  const handleInspectorSaveEntity = async (entity: Entity) => {
    if (!activeProjectId) return;
    const updated = { ...entity, updated_at: new Date().toISOString() };
    setProjectData((prev) => (prev ? { ...prev, entities: prev.entities.map((e) => (e.id === updated.id ? updated : e)) } : prev));
    await saveFromInspector(activeProjectId, () => storage.saveEntity(activeProjectId, updated));
  };

  const handleInspectorSaveRelationship = async (rel: Relationship) => {
    if (!activeProjectId) return;
    setProjectData((prev) => (prev ? { ...prev, relationships: prev.relationships.map((r) => (r.id === rel.id ? rel : r)) } : prev));
    await saveFromInspector(activeProjectId, () => storage.saveRelationship(activeProjectId, rel));
  };

  const saveFromInspector = async (projectId: string, save: () => Promise<unknown>) => {
    try {
      await save();
      markSaved();
    } catch (err) {
      console.error('Inspector save failed:', err);
      showToast(`Could not save the change. ${describeSaveError(err)}`);
      // Show what is really stored.
      setProjectData(await storage.getProject(projectId));
    }
  };

  // Inspector shortcuts ------------------------------------------------------
  /** New note that mentions the entity, so it shows up under the entity's Notes. */
  const handleAddNoteForEntity = async (entityId: string) => {
    if (!activeProjectId || !projectData) return;
    const entity = projectData.entities.find((e) => e.id === entityId);
    if (!entity) return;
    const now = new Date().toISOString();
    const note: Note = {
      id: `note-${Date.now().toString(36)}`,
      type: 'note',
      title: `Note: ${entity.name}`,
      tags: [],
      created_at: now,
      updated_at: now,
      markdownBody: `# Note: ${entity.name}\n\nAbout [[${entity.name}]]\n\n`,
    };
    await storage.saveNote(activeProjectId, note);
    setProjectData(await storage.getProject(activeProjectId));
    openTab('note', note.id, note.title);
  };

  /** Cites a source on a relationship: an existing one, or a brand-new source (opened for editing). */
  const handleAddEvidence = async (relId: string, sourceId: string | null) => {
    if (!activeProjectId || !projectData) return;
    const rel = projectData.relationships.find((r) => r.id === relId);
    if (!rel) return;
    let id = sourceId;
    let created: Source | null = null;
    if (!id) {
      created = {
        id: `src-${Date.now().toString(36)}`,
        type: 'source',
        title: 'New Evidence Source',
        accessed_at: new Date().toISOString(),
        source_type: 'webpage',
        markdownBody: '# New Source\n\n## Extract\n\nRecord excerpt...\n\n## Notes\n\nNotes...',
      };
      await storage.saveSource(activeProjectId, created);
      id = created.id;
    }
    if (!(rel.evidence || []).includes(id)) {
      await storage.saveRelationship(activeProjectId, { ...rel, evidence: [...(rel.evidence || []), id] });
    }
    setProjectData(await storage.getProject(activeProjectId));
    if (created) openTab('source', created.id, created.title);
    else showToast('Source cited');
  };

  const handleDeleteRelationship = (relId: string) => {
    if (!activeProjectId || !projectData) return;
    const rel = projectData.relationships.find((r) => r.id === relId);
    const name = rel ? `Relationship: ${rel.type}` : relId;

    setDeleteModalState({
      isOpen: true,
      title: 'Delete Relationship',
      itemName: name,
      filePaths: [`projects/${activeProjectId}/relationships/${relId}.md`],
      onConfirm: async () => {
        if (!(await saveVersionFirst(activeProjectId, `Before deleting “${name}”`, 'Delete anyway'))) return;
        await forgetDrafts(activeProjectId, 'relationship', [relId]);
        await storage.deleteRelationship(activeProjectId, relId);
        const updated = await storage.getProject(activeProjectId);
        setProjectData(updated);
        closeTab(`tab-relationship-${relId}`);
        if (selectedRelationshipId === relId) setSelectedRelationshipId(undefined);
        showToast(`Relationship deleted`);
      },
    });
  };

  // Source Actions
  const handleSaveSource = async (caseId: string, source: Source, { auto }: { auto: boolean }) => {
    await storage.saveSource(caseId, source);
    await afterSave(caseId, auto, { id: `tab-source-${source.id}`, title: source.title }, `Source "${source.title}" saved`, (d) => ({ ...d, sources: replaceIn(d.sources, source) }));
  };

  const handleDeleteSource = (sourceId: string) => {
    if (!activeProjectId || !projectData) return;
    const src = projectData.sources.find((s) => s.id === sourceId);
    const name = src ? src.title : sourceId;

    setDeleteModalState({
      isOpen: true,
      title: 'Delete Source',
      itemName: name,
      filePaths: [`projects/${activeProjectId}/sources/${sourceId}.md`],
      warningMessage:
        'Any relationship records citing this source will have their evidence references updated.',
      onConfirm: async () => {
        if (!(await saveVersionFirst(activeProjectId, `Before deleting “${name}”`, 'Delete anyway'))) return;
        await forgetDrafts(activeProjectId, 'source', [sourceId]);
        await storage.deleteSource(activeProjectId, sourceId);
        const updated = await storage.getProject(activeProjectId);
        setProjectData(updated);
        closeTab(`tab-source-${sourceId}`);
        showToast(`Source "${name}" deleted`);
      },
    });
  };

  // Note Actions
  const handleSaveNote = async (caseId: string, note: Note, { auto }: { auto: boolean }) => {
    await storage.saveNote(caseId, note);
    await afterSave(caseId, auto, { id: `tab-note-${note.id}`, title: note.title }, `Note "${note.title}" saved`, (d) => ({ ...d, notes: replaceIn(d.notes, note) }));
  };

  const handleDeleteNote = (noteId: string) => {
    if (!activeProjectId || !projectData) return;
    const note = projectData.notes.find((n) => n.id === noteId);
    const name = note ? note.title : noteId;

    setDeleteModalState({
      isOpen: true,
      title: 'Delete Note',
      itemName: name,
      filePaths: [`projects/${activeProjectId}/notes/${noteId}.md`],
      onConfirm: async () => {
        if (!(await saveVersionFirst(activeProjectId, `Before deleting “${name}”`, 'Delete anyway'))) return;
        await forgetDrafts(activeProjectId, 'note', [noteId]);
        await storage.deleteNote(activeProjectId, noteId);
        const updated = await storage.getProject(activeProjectId);
        setProjectData(updated);
        closeTab(`tab-note-${noteId}`);
        showToast(`Note "${name}" deleted`);
      },
    });
  };

  // Project Actions
  const handleCreateProject = async (name: string, description: string, template?: { id: string; subject: string }) => {
    const proj = await storage.createProject(name, description);
    if (template && template.id !== 'blank') {
      const { entity, note } = buildTemplateRecords(getTemplate(template.id), template.subject);
      if (entity) await storage.saveEntity(proj.id, entity);
      if (note) await storage.saveNote(proj.id, note);
    }
    await loadWorkspaceData();
    openTab('overview', undefined, 'Project Overview');
    showToast(`Created project: ${proj.name}`);
  };

  const handleDeleteProject = (projectId: string) => {
    const proj = projects.find((p) => p.id === projectId);
    const name = proj ? proj.name : projectId;

    setDeleteModalState({
      isOpen: true,
      title: 'Delete Investigation Project',
      itemName: name,
      filePaths: [
        `projects/${projectId}/project.md`,
        `projects/${projectId}/graph-layout.json`,
        `projects/${projectId}/entities/ (*.md)`,
        `projects/${projectId}/relationships/ (*.md)`,
        `projects/${projectId}/sources/ (*.md)`,
        `projects/${projectId}/notes/ (*.md)`,
        `SQLite Index records for ${projectId}`,
      ],
      // Desktop: the user picks what happens to the files. Web: browser storage is simply cleared.
      diskChoice: storage.isDesktop(),
      warningMessage: storage.isDesktop() ? undefined : 'This permanently deletes the investigation from browser storage.',
      onConfirm: async (mode) => {
        await drafts.discard((k) => k.startsWith(`${projectId}/`));
        forgetGraphViews(projectId);
        await storage.deleteProject(projectId, mode);
        await loadWorkspaceData();
        showToast(
          mode === 'trash' ? `Moved "${name}" to the Trash` : mode === 'keep' ? `Removed "${name}" from TRACE (files kept in the "removed" folder)` : `Deleted project: ${name}`,
        );
      },
    });
  };

  // Save layout positions
  const handleSavePositions = async (positions: Record<string, { x: number; y: number }>) => {
    if (!activeProjectId) return;
    await storage.saveGraphLayout(activeProjectId, { positions });
    setGraphPositions(positions);
    showToast('Graph node layout positions saved');
  };

  // Rebuild Index
  const handleRebuildIndex = async () => {
    if (!activeProjectId) return;
    await storage.rebuildIndex(activeProjectId);
    showToast('SQLite full-text index rebuilt from Markdown records');
  };

  // Export ZIP
  const handleExportZip = async () => {
    if (!activeProjectId || !projectData) return;
    try {
      await drafts.flush();
      const blob = await storage.exportProjectZip(activeProjectId);
      saveAs(blob, `${projectData.project.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-export.zip`);
      showToast('Project exported as canonical Markdown ZIP');
    } catch (err) {
      console.error('Export failed:', err);
      showToast('Export failed');
    }
  };

  const createSource = () => {
    if (!activeProjectId) return;
    const now = new Date().toISOString();
    const newSource: Source = {
      id: `src-${Date.now().toString(36)}`,
      type: 'source',
      title: 'New Evidence Source',
      accessed_at: now,
      source_type: 'webpage',
      markdownBody: '# New Source\n\n## Extract\n\nRecord excerpt...\n\n## Notes\n\nNotes...',
    };
    storage.saveSource(activeProjectId, newSource).then(async () => {
      const updated = await storage.getProject(activeProjectId);
      setProjectData(updated);
      openTab('source', newSource.id, newSource.title);
    });
  };

  const createNote = () => {
    if (!activeProjectId) return;
    const now = new Date().toISOString();
    const newNote: Note = {
      id: `note-${Date.now().toString(36)}`,
      type: 'note',
      title: 'Investigation Note',
      tags: [],
      created_at: now,
      updated_at: now,
      markdownBody: '# Investigation Note\n\nRecord observations...',
    };
    storage.saveNote(activeProjectId, newNote).then(async () => {
      const updated = await storage.getProject(activeProjectId);
      setProjectData(updated);
      openTab('note', newNote.id, newNote.title);
    });
  };

  // Persist approved import / AI proposal records. Only creates new records;
  // existing entities are referenced, never rewritten.
  const persistImportRecords = async (projectId: string, records: ImportRecords) => {
    await storage.saveSource(projectId, records.source);
    for (const src of records.attachedSources ?? []) await storage.saveSource(projectId, src);
    for (const ent of records.entities) await storage.saveEntity(projectId, ent);
    for (const rel of records.relationships) await storage.saveRelationship(projectId, rel);
    for (const note of records.notes ?? []) await storage.saveNote(projectId, note);
  };

  // Import external tool output (reviewed in ImportDataModal).
  const handleCommitImport = async (records: ImportRecords) => {
    if (!activeProjectId) return;
    if (!(await saveVersionFirst(activeProjectId, `Before importing ${importBatch?.tool || 'tool output'}`, 'Import anyway', 'import'))) throw new Error('Nothing was added: no version of the case could be saved first.');
    await persistImportRecords(activeProjectId, records);
    if (importBatch) markBatchAdded(importBatch);
    const updated = await storage.getProject(activeProjectId);
    setProjectData(updated);
    await loadWorkspaceData();
    const parts = [
      `${records.entities.length} entities`,
      `${records.relationships.length} relationships`,
      records.notes?.length ? `${records.notes.length} notes` : '',
      records.attachedSources?.length ? `${records.attachedSources.length} sources` : '',
    ].filter(Boolean);
    showToast(`Imported ${parts.join(', ')}`);
  };

  // Apply approved AI proposals from Tools -> AI proposals: creates a History
  // snapshot first, writes new Candidate records tagged "mcp", and dequeues applied items.
  const handleApplyAiProposals = async (records: ImportRecords, appliedProposalIds: string[]) => {
    if (!activeProjectId) return;
    if (!(await saveVersionFirst(activeProjectId, 'Before applying AI proposals', 'Apply anyway', 'import'))) throw new Error('Nothing was added: no version of the case could be saved first.');
    await persistImportRecords(activeProjectId, records);
    if (appliedProposalIds.length > 0) {
      await window.electronAPI?.mcp?.removeProposals(activeProjectId, appliedProposalIds).catch(() => 0);
    }
    const updated = await storage.getProject(activeProjectId);
    setProjectData(updated);
    await loadWorkspaceData();
    markSaved();
    const countLabel = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : '');
    const parts = [
      countLabel(records.entities.length, 'entity', 'entities'),
      countLabel(records.relationships.length, 'link', 'links'),
      countLabel(records.notes?.length ?? 0, 'note', 'notes'),
      countLabel(records.attachedSources?.length ?? 0, 'source', 'sources'),
    ].filter(Boolean);
    showToast(`Applied AI proposals (${parts.join(', ') || 'linked to existing'}) — previous version saved in History`);
  };

  // Import an investigation from a .zip, a folder, or a project.md. Always
  // creates a NEW case: an existing id is never overwritten.
  const finishCaseImport = async (r: ImportedCase) => {
    await loadWorkspaceData();
    setActiveProjectId(r.id);
    openTab('overview', undefined, 'Project Overview');
    const n = r.counts;
    const base = `Imported "${r.name}" · ${n.entities} entities, ${n.relationships} links${r.evidenceRestored ? `, ${r.evidenceRestored} evidence file(s)` : ''}`;
    showToast(
      r.renamed ? `${base} — saved as a copy, a case with this id already exists` : r.skipped.length ? `${base} · ${r.skipped.length} unrelated file(s) ignored` : base,
    );
  };

  const { importInvestigation: handleImportInvestigation, hiddenInputs: importInputs } = useCaseImport({
    storage,
    isElectron,
    onImported: finishCaseImport,
    showToast,
    onError: (message) => void ask({ title: 'Import failed', message }),
  });

  // macOS shows one dialog for everything; other platforms and the browser offer archive and folder separately.
  const importOneDialog = isElectron && isMac;

  const activeTab: Tab | undefined = tabs.find((t) => t.id === activeTabId) || tabs[0];

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-obsidian-bg text-obsidian-text font-sans relative">
      {initialLoading && (
        <StartupScreen
          progress={loading.files?.total ? 60 + (loading.files.done / loading.files.total) * 30 : loadingProgress}
          showBuildId={isElectron}
        >
          {loading.slow && <LoadingDetails cloudService={loading.cloudService} files={loading.files} onCancel={loading.cancel} />}
        </StartupScreen>
      )}

      {/* Hidden file inputs for importing a case (browser build) */}
      {importInputs}

      {/* Title bar: window chrome, investigation context, document tabs */}
      <header
        className="h-[30px] bg-[var(--t-panel)] border-b border-[var(--t-border)] flex items-stretch select-none shrink-0 relative z-[60]"
        style={{ WebkitAppRegion: 'drag' as any }}
      >
        {isElectron && isMac && !isFullScreen && <div className="w-[76px] shrink-0 pointer-events-none" />}

        <div className="flex items-center px-1 shrink-0" style={{ WebkitAppRegion: 'no-drag' as any }}>
          <button
            type="button"
            onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
            className="t-icon-btn"
            data-active={leftSidebarOpen}
            title={`${leftSidebarOpen ? 'Hide' : 'Show'} explorer  (⌘[)`}
          >
            {leftSidebarOpen ? <SidebarClose /> : <SidebarOpen />}
          </button>
        </div>

        <InvestigationSwitcher
          projects={projects}
          activeProjectId={activeProjectId}
          importOneDialog={importOneDialog}
          isDesktop={storage.isDesktop()}
          onSelectProject={handleSelectProject}
          onNewProject={() => setProjectModalOpen(true)}
          onImport={handleImportInvestigation}
          onChangeWorkingFolder={storage.isDesktop() ? handleChangeWorkingFolder : undefined}
          onReveal={() => handleOpenInExplorer(activeProjectId)}
        />

        {/* Document tabs */}
        <div className="flex-1 min-w-0 flex items-stretch">
          <TabBar
            tabs={tabs}
            activeTabId={activeTabId}
            onSelectTab={setActiveTabId}
            onCloseTab={closeTab}
            onNewTab={() => openTab('graph', undefined, 'Interactive Graph', { isPinned: true })}
            onTogglePinTab={togglePinTab}
            onCloseOtherTabs={closeOtherTabs}
            onCloseTabsToRight={closeTabsToRight}
            onReorderTabs={setTabs}
          />
        </div>

        <div className="flex items-center gap-0.5 px-1 shrink-0" style={{ WebkitAppRegion: 'no-drag' as any }}>
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="h-[22px] flex items-center gap-2 pl-2 pr-1 mr-1 text-[11.5px] text-zinc-500 bg-[var(--t-bg)] border border-[var(--t-border)] rounded-[3px] hover:text-zinc-300 hover:border-zinc-700 w-64 max-[1100px]:w-44"
            title="Command palette"
          >
            <SearchIcon className="w-3 h-3 shrink-0" />
            <span className="flex-1 text-left truncate">Go to anything…</span>
            <span className="font-mono text-[10px] text-[var(--t-dim)]">⌘K</span>
          </button>
          {projectData && (
            <button
              type="button"
              onClick={() => setRightSidebarOpen(!rightSidebarOpen)}
              className="t-icon-btn"
              data-active={rightSidebarOpen}
              title={`${rightSidebarOpen ? 'Hide' : 'Show'} inspector  (⌘])`}
            >
              {rightSidebarOpen ? <PanelRightClose /> : <PanelRightOpen />}
            </button>
          )}
        </div>

        {isElectron && isWin && !isFullScreen && <div className="w-[138px] shrink-0 pointer-events-none" />}
      </header>

      {projectData && activeTab && <DesktopAppBanner />}

      {/* Main Body Below Top Header */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Left Sidebar */}
        {leftSidebarOpen && workspace && (
          <LeftSidebar
            isOpen={leftSidebarOpen}
            onToggle={() => setLeftSidebarOpen(!leftSidebarOpen)}
            workspace={workspace}
            projects={projects}
            activeProjectId={activeProjectId}
            projectData={projectData}
            onSelectProject={handleSelectProject}
            onCreateProjectModal={() => setProjectModalOpen(true)}
            onDeleteProject={handleDeleteProject}
            activeTabType={activeTab?.type}
            activeTargetId={activeTab?.targetId}
            onOpenTab={openTab}
            onCreateEntityModal={(defaultType) => {
              setEntityModalDefaultType(defaultType);
              setEntityModalOpen(true);
            }}
            onCreateRelationshipModal={(sourceId) => {
              setRelModalDefaultSource(sourceId);
              setRelModalDefaultTarget(undefined);
              setRelModalOpen(true);
            }}
            quickSources={quickSources}
            onAddQuickSource={handleAddQuickSource}
            onRemoveQuickSource={handleRemoveQuickSource}
            onTogglePinQuickSource={handleTogglePinSource}
            isSourceQuickPinned={isSourceQuickPinned}
            entities={projectData?.entities || []}
            onAttachSourceToEntity={handleAttachSourceToEntity}
            onAddEntityAttribute={handleAddEntityAttribute}
            onCreateNoteOnEntity={handleCreateNoteOnEntity}
            onUpdateQuickSource={handleUpdateQuickSource}
            onCreateSourceModal={createSource}
            onCreateNoteModal={createNote}
            onExportZip={handleExportZip}
            onImportZip={() => handleImportInvestigation(isElectron && isMac ? 'any' : 'zip')}
            onImportData={() => setImportDataOpen(true)}
            onRebuildIndex={handleRebuildIndex}
            onDeleteEntity={handleDeleteEntity}
            onDeleteRelationship={handleDeleteRelationship}
            onDeleteSource={handleDeleteSource}
            onDeleteNote={handleDeleteNote}
            isDesktop={storage.isDesktop()}
            onOpenInExplorer={handleOpenInExplorer}
            onOpenSettings={() => setSettingsModalOpen(true)}
            onOpenShortcuts={() => setShortcutsModalOpen(true)}
            width={effectiveLeftWidth}
            onResize={handleLeftResize}
            onResetWidth={() => handleLeftResize(292)}
          />
        )}

        {/* Center Main Workspace */}
        <main className="flex-1 flex flex-col h-full overflow-hidden bg-[var(--t-bg)] min-w-[420px]">
          {/* Tab Content Canvas */}
        <div className="flex-1 overflow-hidden relative">
          {isLoading && (
            <div className="absolute inset-x-0 top-0 z-20 h-px bg-[var(--t-accent)] animate-pulse">
              <span className="sr-only">Loading investigation…</span>
            </div>
          )}

          {isLoading && loading.slow && !initialLoading && (
            <CaseLoadingPanel
              caseName={projects.find((p) => p.id === loading.caseId)?.name}
              cloudService={loading.cloudService}
              files={loading.files}
              onCancel={loading.cancel}
            />
          )}

          {!isLoading && loading.problem && (
            <CaseProblemPanel
              problem={loading.problem}
              caseName={loading.problem.caseId && (projects.find((p) => p.id === loading.problem?.caseId)?.name ?? loading.problem.caseId)}
              cloudService={loading.cloudService}
              others={projects.filter((p) => !p.locked && p.id !== loading.problem?.caseId)}
              openCaseName={projectData?.project.name}
              onRetry={() => (loading.problem?.caseId ? handleSelectProject(loading.problem.caseId) : loadWorkspaceData())}
              onOpen={handleSelectProject}
              onBack={loading.dismiss}
            />
          )}

          {!isLoading && !projectData && !loading.problem && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--t-bg)]">
              <EmptyState
                title="No active investigation loaded"
                description="Create a new investigation or reset the local workspace state to reload."
                actions={
                  <>
                    <button type="button" onClick={() => setProjectModalOpen(true)} className="t-btn t-btn-primary">
                      New investigation
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        localStorage.clear();
                        window.location.reload();
                      }}
                      className="t-btn"
                    >
                      Reset workspace
                    </button>
                  </>
                }
              />
            </div>
          )}

          {projectData && !activeTab && (
            <WorkspaceStart
              isDesktop={isElectron}
              importOneDialog={importOneDialog}
              onOpenGraph={() => openTab('graph', undefined, 'Interactive Graph')}
              onOpenOverview={() => openTab('overview', undefined, 'Project Overview')}
              onOpenSearch={() => openTab('search', undefined, 'Full-Text Search')}
              onOpenPalette={() => setCommandPaletteOpen(true)}
              onNewEntity={() => setEntityModalOpen(true)}
              onNewRelationship={() => setRelModalOpen(true)}
              onNewProject={() => setProjectModalOpen(true)}
              onImport={handleImportInvestigation}
            />
          )}

          {projectData && activeTab && (
            <div key={`${projectData.project.id}:${activeTab.id}:${activeTab.type}`} className="h-full w-full t-view-enter">
              <ErrorBoundary what="This view">
              {activeTab.type === 'graph' && (
                <GraphView
                  projectData={projectData}
                  tabId={activeTab.id}
                  selectedEntityId={selectedEntityId}
                  selectedRelationshipId={selectedRelationshipId}
                  onSelectEntity={(id) => {
                    selectEntity(id);
                  }}
                  onSelectRelationship={(id) => {
                    selectRelationship(id);
                  }}
                  onOpenEntity={openEntityTab}
                  onOpenRelationship={openRelationshipTab}
                  onOpenNote={openNoteTab}
                  onCreateEntity={() => setEntityModalOpen(true)}
                  onCreateRelationshipFromEntity={(sourceId, targetId) => {
                    setRelModalDefaultSource(sourceId);
                    setRelModalDefaultTarget(targetId);
                    setRelModalOpen(true);
                  }}
                  onDeleteEntity={handleDeleteEntity}
                  onDeleteRelationship={handleDeleteRelationship}
                  onDeleteNote={handleDeleteNote}
                  initialPositions={graphPositions}
                  onSavePositions={handleSavePositions}
                  onBatchAddRelationships={handleBatchAddRelationships}
                  onConfirmRelationship={handleConfirmRelationship}
                  onBatchAddEntitiesAndRelationships={handleBatchAddEntitiesAndRelationships}
                  onCreateEntityAtPosition={handleCreateEntityAtPosition}
                  onRunToolOnEntities={(toolId, entityIds) => {
                    if (entityIds[0]) selectEntity(entityIds[0]);
                    setToolRequest({ toolId, entityIds, at: Date.now() });
                    openTab('tools', undefined, 'Tools');
                  }}
                  asOfRequest={graphAsOfRequest}
                  onAsOfRequestHandled={clearGraphAsOfRequest}
                  activeRunningTransformId={activeRunningTransformId}
                />
              )}

              {activeTab.type === 'overview' && (
                <ProjectOverview
                  projectData={projectData}
                  key={projectData.project.id}
                  onSaveProject={(p, opts) => handleSaveProject(projectData.project.id, p, opts)}
                  onLoadProject={async () => (await storage.getProject(projectData.project.id))?.project ?? null}
                  onOpenGraph={() => openTab('graph', undefined, 'Interactive Graph')}
                  onCreateEntity={() => setEntityModalOpen(true)}
                  onCreateRelationship={() => setRelModalOpen(true)}
                  onExportZip={handleExportZip}
                  onRebuildIndex={handleRebuildIndex}
                  onImportData={() => setImportDataOpen(true)}
                  onExportReport={() => setReportOpen(true)}
                  onOpenHistory={storage.isDesktop() ? () => setHistoryOpen(true) : undefined}
                  onExtractText={() => setExtractOpen(true)}
                  onExportGraph={() => setExportGraphOpen(true)}
                  onLockCase={storage.isDesktop() && projectData ? () => setVaultDialog({ mode: 'lock', id: projectData.project.id, name: projectData.project.name }) : undefined}
                  onOpenEntity={openEntityTab}
                  onOpenInExplorer={() => handleOpenInExplorer()}
                />
              )}

              {activeTab.type === 'entity' && activeTab.targetId && (
                (() => {
                  const entity = projectData.entities.find((e) => e.id === activeTab.targetId);
                  if (!entity) {
                    return (
                      <EmptyState
                        title="Entity not found"
                        description="This entity has been deleted or moved in another version of the case."
                        actions={
                          <button type="button" onClick={() => closeTab(activeTab.id)} className="t-btn">
                            Close tab
                          </button>
                        }
                      />
                    );
                  }
                  return (
                    <EntityEditor
                      key={draftKey(projectData.project.id, 'entity', entity.id)}
                      entity={entity}
                      projectData={projectData}
                      onSave={(record, opts) => handleSaveEntity(projectData.project.id, record, opts)}
                      onLoad={() => loadFrom(projectData.project.id, (d) => d.entities, entity.id)}
                      onDelete={handleDeleteEntity}
                      onOpenEntity={openEntityTab}
                      onOpenRelationship={openRelationshipTab}
                      onCreateRelationship={(sourceId) => {
                        setRelModalDefaultSource(sourceId);
                        setRelModalOpen(true);
                      }}
                      onShowInGraph={(id) => {
                        selectEntity(id);
                        openTab('graph', undefined, 'Interactive Graph');
                      }}
                      onMerge={(id) => setMergeEntityId(id)}
                    />
                  );
                })()
              )}

              {activeTab.type === 'relationship' && activeTab.targetId && (
                (() => {
                  const rel = projectData.relationships.find((r) => r.id === activeTab.targetId);
                  if (!rel) {
                    return (
                      <EmptyState
                        title="Relationship not found"
                        description="This relationship has been deleted or merged."
                        actions={
                          <button type="button" onClick={() => closeTab(activeTab.id)} className="t-btn">
                            Close tab
                          </button>
                        }
                      />
                    );
                  }
                  return (
                    <RelationshipEditor
                      key={draftKey(projectData.project.id, 'relationship', rel.id)}
                      relationship={rel}
                      projectData={projectData}
                      onSave={(record, opts) => handleSaveRelationship(projectData.project.id, record, opts)}
                      onLoad={() => loadFrom(projectData.project.id, (d) => d.relationships, rel.id)}
                      onDelete={handleDeleteRelationship}
                      onOpenEntity={openEntityTab}
                      onOpenSource={openSourceTab}
                      onShowInGraph={(id) => {
                        selectRelationship(id);
                        openTab('graph', undefined, 'Interactive Graph');
                      }}
                    />
                  );
                })()
              )}

              {activeTab.type === 'source' && activeTab.targetId && (
                (() => {
                  const src = projectData.sources.find((s) => s.id === activeTab.targetId);
                  if (!src) {
                    return (
                      <EmptyState
                        title="Source not found"
                        description="This source record has been deleted from the case."
                        actions={
                          <button type="button" onClick={() => closeTab(activeTab.id)} className="t-btn">
                            Close tab
                          </button>
                        }
                      />
                    );
                  }
                  return (
                    <SourceEditor
                      key={draftKey(projectData.project.id, 'source', src.id)}
                      source={src}
                      projectId={activeProjectId}
                      projectData={projectData}
                      onSave={(record, opts) => handleSaveSource(projectData.project.id, record, opts)}
                      onLoad={() => loadFrom(projectData.project.id, (d) => d.sources, src.id)}
                      onDelete={handleDeleteSource}
                      onOpenRelationship={openRelationshipTab}
                      onOpenEntity={openEntityTab}
                      isQuickPinned={isSourceQuickPinned(src.id)}
                      onToggleQuickPin={() => handleTogglePinSource(src.id)}
                    />
                  );
                })()
              )}

              {activeTab.type === 'note' && activeTab.targetId && (
                (() => {
                  const note = projectData.notes.find((n) => n.id === activeTab.targetId);
                  if (!note) {
                    return (
                      <EmptyState
                        title="Note not found"
                        description="This note has been deleted from the case."
                        actions={
                          <button type="button" onClick={() => closeTab(activeTab.id)} className="t-btn">
                            Close tab
                          </button>
                        }
                      />
                    );
                  }
                  return (
                    <NoteEditor
                      key={draftKey(projectData.project.id, 'note', note.id)}
                      note={note}
                      projectData={projectData}
                      onSave={(record, opts) => handleSaveNote(projectData.project.id, record, opts)}
                      onLoad={() => loadFrom(projectData.project.id, (d) => d.notes, note.id)}
                      onDelete={handleDeleteNote}
                      onOpenEntity={openEntityTab}
                    />
                  );
                })()
              )}

              {activeTab.type === 'records' && projectData && (
                <RecordsView
                  projectData={projectData}
                  onOpenEntity={(id, name) => openTab('entity', id, name)}
                  onCreateEntity={() => setEntityModalOpen(true)}
                  onSaveEntities={handleSaveEntities}
                  onDeleteEntities={handleDeleteEntities}
                  onMerge={(id, others) => {
                    setMergePreselect(others);
                    setMergeEntityId(id);
                  }}
                  onRunTool={(toolId, entityIds) => {
                    if (entityIds[0]) selectEntity(entityIds[0]);
                    setToolRequest({ toolId, entityIds, at: Date.now() });
                    openTab('tools', undefined, 'Tools');
                  }}
                />
              )}

              {activeTab.type === 'timeline' && projectData && (
                <TimelineView
                  projectData={projectData}
                  onOpenRelationship={openRelationshipTab}
                  onOpenSource={openSourceTab}
                  onOpenGraphAsOf={(date, relationshipId) => {
                    selectRelationship(relationshipId);
                    setGraphAsOfRequest({ date, at: Date.now() });
                    openTab('graph', undefined, 'Interactive Graph');
                    showToast(`Showing Graph as of ${date}`);
                  }}
                />
              )}

              {activeTab.type === 'tools' && (
                <ToolsView
                  projectData={projectData}
                  selectedEntityId={selectedEntityId}
                  request={toolRequest}
                  caseName={(id) => projects.find((p) => p.id === id)?.name ?? id}
                  onReviewBatch={(batch) => {
                    setImportBatch(batch);
                    setImportDataOpen(true);
                  }}
                  onApplyProposals={handleApplyAiProposals}
                />
              )}

              {activeTab.type === 'search' && activeProjectId && (
                <SearchView
                  projectId={activeProjectId}
                  onSearch={(q) => storage.search(activeProjectId, q)}
                  onSelectResult={(res) => {
                    if (res.type === 'entity') {
                      openTab('entity', res.id, res.title);
                    } else if (res.type === 'relationship') {
                      openTab('relationship', res.id, res.title);
                    } else if (res.type === 'source') {
                      openTab('source', res.id, res.title);
                    } else if (res.type === 'note') {
                      openTab('note', res.id, res.title);
                    } else if (res.type === 'project') {
                      openTab('overview', undefined, 'Project Overview');
                    }
                  }}
                />
              )}
              </ErrorBoundary>
            </div>
          )}
        </div>
      </main>

      {/* Right Sidebar Context Inspector */}
      {projectData && (
        <RightSidebar
          quickActions={[
            { label: 'New entity…', icon: <Plus className="w-3.5 h-3.5" />, run: () => setEntityModalOpen(true) },
            { label: 'Find entities in pasted text…', icon: <ScanText className="w-3.5 h-3.5" />, run: () => setExtractOpen(true), hint: 'Emails, domains, phones, handles from an article or chat' },
            { label: 'Import tool output…', icon: <FileInput className="w-3.5 h-3.5" />, run: () => setImportDataOpen(true) },
            { label: 'New note', icon: <StickyNote className="w-3.5 h-3.5" />, run: createNote },
          ]}
          isOpen={rightSidebarOpen}
          projectData={projectData}
          selectedEntityId={selectedEntityId}
          selectedRelationshipId={selectedRelationshipId}
          onOpenEntity={openEntityTab}
          onOpenRelationship={openRelationshipTab}
          onOpenSource={openSourceTab}
          onCreateRelationship={(sourceId) => {
            setRelModalDefaultSource(sourceId);
            setRelModalOpen(true);
          }}
          onOpenNote={openNoteTab}
          onAddNoteForEntity={handleAddNoteForEntity}
          onAddEvidence={handleAddEvidence}
          onRunTransform={handleRunTransformFromSidebar}
          onSaveEntity={handleInspectorSaveEntity}
          onSaveRelationship={handleInspectorSaveRelationship}
          onMergeEntity={(id) => setMergeEntityId(id)}
          onOpenTool={(entityId, toolId) => {
            selectEntity(entityId);
            setToolRequest({ toolId, entityIds: [entityId], at: Date.now() });
            openTab('tools', undefined, 'Tools');
          }}
          activeRunningTransformId={activeRunningTransformId}
          width={effectiveRightWidth}
          onResize={handleRightResize}
          onResetWidth={() => handleRightResize(300)}
        />
      )}
      </div>

      {projectData && activeProjectId && (
        <Scratchpad
          // The loaded case, not the one being opened: text is always saved where it was typed.
          projectId={projectData.project.id}
          notes={projectData.notes}
          onSave={async (text) => {
            const caseId = projectData.project.id;
            const now = new Date().toISOString();
            const existing = projectData.notes.find((n) => n.id === SCRATCH_ID);
            const note: Note = existing
              ? { ...existing, markdownBody: text, updated_at: now }
              : { id: SCRATCH_ID, type: 'note', title: 'Scratchpad', tags: ['scratchpad'], created_at: now, updated_at: now, markdownBody: text };
            await storage.saveNote(caseId, note);
            // Keep the loaded case in step without a full reload (the editor is mid-typing).
            setProjectData((prev) => (prev?.project.id === caseId ? { ...prev, notes: [...prev.notes.filter((n) => n.id !== SCRATCH_ID), note] } : prev));
            markSaved();
          }}
          onExtract={(text) => {
            const batch = extractIndicators(text, { fileName: 'scratchpad' });
            if (batch.entities.length === 0) {
              showToast('No emails, links, domains, phones or handles found in the scratchpad');
              return;
            }
            setImportBatch(batch);
            setImportDataOpen(true);
          }}
          onOpenAsNote={() => openTab('note', SCRATCH_ID, 'Scratchpad')}
          onOpenWikilink={(target) => {
            const entity = projectData.entities.find((e) => e.id === target || e.name.toLowerCase() === target.toLowerCase());
            if (entity) openEntityTab(entity.id);
            else showToast(`No entity called “${target}” in this case`);
          }}
        />
      )}

      <StatusBar
        projectData={projectData}
        selectedEntityId={selectedEntityId}
        selectedRelationshipId={selectedRelationshipId}
        isDesktop={storage.isDesktop()}
        cloudService={loading.cloudService}
        isLoading={isLoading}
        message={toastMessage}
      />

      {/* Modals */}
      <NewEntityModal
        isOpen={entityModalOpen}
        onClose={() => setEntityModalOpen(false)}
        onCreate={async (newEntity) => {
          if (!activeProjectId) return;
          await handleSaveEntity(activeProjectId, newEntity, { auto: false });
          openTab('entity', newEntity.id, newEntity.name);
        }}
        defaultType={entityModalDefaultType}
      />

      {projectData && (
        <NewRelationshipModal
          isOpen={relModalOpen}
          onClose={() => {
            setRelModalOpen(false);
            setRelModalDefaultSource(undefined);
            setRelModalDefaultTarget(undefined);
          }}
          onCreate={async (newRel) => {
            if (!activeProjectId) return;
            await handleSaveRelationship(activeProjectId, newRel, { auto: false });
            openTab('relationship', newRel.id, `Rel: ${newRel.type}`);
          }}
          projectData={projectData}
          defaultSourceId={relModalDefaultSource}
          defaultTargetId={relModalDefaultTarget}
        />
      )}

      <NewProjectModal
        isOpen={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        onCreate={handleCreateProject}
      />

      <DeleteConfirmModal
        isOpen={deleteModalState.isOpen}
        onClose={() => setDeleteModalState((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={deleteModalState.onConfirm}
        title={deleteModalState.title}
        itemName={deleteModalState.itemName}
        filePathsToDelete={deleteModalState.filePaths}
        warningMessage={deleteModalState.warningMessage}
        diskChoice={deleteModalState.diskChoice}
        versioned={storage.isDesktop()}
      />

      {noticeDialog}
      <DesktopAppDialog />

      <CommandPaletteModal
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        projectData={projectData}
        onOpenTab={openTab}
        commands={buildPaletteCommands({
          hasProject: !!projectData,
          isDesktop: isElectron,
          mod: isMac ? '⌘' : 'Ctrl+',
          hasSelectedEntity: !!selectedEntityId && !!projectData?.entities.some((e) => e.id === selectedEntityId),
          autosave: prefs.autosave,
          projects: projects.map((p) => ({ id: p.id, name: p.name, active: p.id === activeProjectId })),
          go: (t) => openTab(t, undefined, { graph: 'Interactive Graph', overview: 'Project Overview', search: 'Full-Text Search', timeline: 'Timeline', records: 'Records', tools: 'Tools' }[t]),
          aiProposals: () => {
            setToolRequest({ view: 'proposals', at: Date.now() });
            openTab('tools', undefined, 'Tools');
          },
          newEntity: () => setEntityModalOpen(true),
          newRelationship: () => setRelModalOpen(true),
          newSource: createSource,
          newNote: createNote,
          newProject: () => setProjectModalOpen(true),
          importCase: () => handleImportInvestigation(importOneDialog ? 'any' : 'zip'),
          mergeSelected: () => selectedEntityId && setMergeEntityId(selectedEntityId),
          importData: () => setImportDataOpen(true),
          extractText: () => setExtractOpen(true),
          exportGraph: () => setExportGraphOpen(true),
          report: () => setReportOpen(true),
          exportZip: handleExportZip,
          history: () => setHistoryOpen(true),
          lockCase: () => projectData && activeProjectId && setVaultDialog({ mode: 'lock', id: activeProjectId, name: projectData.project.name }),
          rebuildIndex: handleRebuildIndex,
          revealFolder: () => handleOpenInExplorer(activeProjectId),
          settings: () => setSettingsModalOpen(true),
          shortcuts: () => setShortcutsModalOpen(true),
          tour: () => setTourOpen(true),
          toggleLeft: () => setLeftSidebarOpen((v) => !v),
          toggleRight: () => setRightSidebarOpen((v) => !v),
          setTheme: setThemeMode,
          toggleAutosave: () => setPreferences({ autosave: !prefs.autosave }),
          switchProject: handleSelectProject,
        })}
      />

      <ShortcutsModal
        isOpen={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />

      <MergeEntitiesModal
        isOpen={mergeEntityId !== null}
        onClose={() => {
          setMergeEntityId(null);
          setMergePreselect([]);
        }}
        preselect={mergePreselect}
        projectData={projectData}
        entityId={mergeEntityId}
        onConfirm={async (keepId, mergeIds) => {
          if (!activeProjectId || !projectData) return;
          if ((await drafts.flush()) > 0) throw new Error(UNSAVED_EDITS);
          const plan = planMerge((await storage.getProject(activeProjectId)) ?? projectData, keepId, mergeIds);
          // A merge rewrites many files; keep a way back.
          if (!(await saveVersionFirst(activeProjectId, `Before merging into “${plan.keep.name}”`, 'Merge anyway'))) throw new Error('Not merged: no version of the case could be saved first.');
          await applyMerge(storage, activeProjectId, plan);
          plan.merged.forEach((m) => closeTab(`tab-entity-${m.id}`));
          setProjectData(await storage.getProject(activeProjectId));
          selectEntity(keepId);
          showToast(`Merged ${plan.merged.length + 1} entities into “${plan.keep.name}”`);
        }}
      />

      <HistoryModal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        projectId={activeProjectId}
        projectName={projectData?.project.name}
        onRestored={async (message, openProjectId) => {
          await loadWorkspaceData();
          const id = openProjectId ?? activeProjectId;
          if (id) {
            forgetGraphViews(id); // it may have other nodes in other places now
            const data = await storage.getProject(id);
            setProjectData(data);
            const layout = await storage.getGraphLayout(id);
            setGraphPositions(layout.positions || {});
            if (openProjectId) setActiveProjectId(openProjectId);
            // Open editors may show records that no longer exist.
            setTabs([
              { id: 'tab-graph', type: 'graph', title: 'Interactive Graph' },
              { id: 'tab-overview', type: 'overview', title: 'Project Overview' },
            ]);
            setActiveTabId('tab-overview');
          }
          showToast(message);
        }}
      />

      <WelcomeTour isOpen={tourOpen} onClose={() => setTourOpen(false)} />

      <PassphraseModal
        isOpen={vaultDialog !== null}
        mode={vaultDialog?.mode ?? 'unlock'}
        caseName={vaultDialog?.name ?? ''}
        onClose={() => setVaultDialog(null)}
        onSubmit={async (pass) => {
          if (!vaultDialog) return null;
          const { mode, id, name } = vaultDialog;
          try {
            if (mode === 'lock') {
              // A late save would write plain text next to the encrypted case.
              if ((await drafts.flush()) > 0) return UNSAVED_EDITS;
              await storage.lockProject?.(id, pass);
              setVaultDialog(null);
              // Leave the locked case: open another one, or none.
              setProjectData(null);
              setActiveProjectId(undefined);
              setTabs([]);
              await loadWorkspaceData();
              showToast(`“${name}” is encrypted and locked`);
            } else {
              const r = await storage.unlockProject?.(id, pass);
              if (r?.wrong) return 'Wrong passphrase.';
              setVaultDialog(null);
              await loadWorkspaceData();
              setProjectData(await storage.getProject(id));
              setActiveProjectId(id);
              if (workspace) await storage.saveWorkspace({ ...workspace, activeProjectId: id });
              setTabs([
                { id: 'tab-graph', type: 'graph', title: 'Interactive Graph' },
                { id: 'tab-overview', type: 'overview', title: 'Project Overview' },
              ]);
              setActiveTabId('tab-overview');
              showToast(`“${name}” unlocked`);
            }
            return null;
          } catch (e: any) {
            return e?.message || 'Something went wrong';
          }
        }}
      />

      <ExportGraphModal isOpen={exportGraphOpen} onClose={() => setExportGraphOpen(false)} projectData={projectData} onDone={showToast} />

      <ExtractTextModal
        isOpen={extractOpen}
        onClose={() => setExtractOpen(false)}
        onExtracted={(batch) => {
          setImportBatch(batch);
          setImportDataOpen(true);
        }}
      />

      <ReportModal isOpen={reportOpen} onClose={() => setReportOpen(false)} projectData={projectData} onDone={showToast} />

      <WhatsNewModal release={whatsNew} onClose={dismissWhatsNew} />

      <ImportDataModal
        isOpen={importDataOpen}
        onClose={() => {
          setImportDataOpen(false);
          setImportBatch(null);
        }}
        projectData={projectData}
        initialBatch={importBatch}
        onCommit={handleCommitImport}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        workspace={workspace}
        activeProjectId={activeProjectId}
        isDesktop={storage.isDesktop()}
        onSelectDirectory={handleChangeWorkingFolder}
        onOpenInExplorer={handleOpenInExplorer}
        onExportZip={handleExportZip}
        onRebuildIndex={handleRebuildIndex}
        onOpenShortcuts={() => setShortcutsModalOpen(true)}
        onOpenHistory={() => {
          setSettingsModalOpen(false);
          setHistoryOpen(true);
        }}
        projectsVersion={projects}
        loadStorageUsage={() => storage.getStorageUsage()}
        onDeleteProject={handleDeleteProject}
      />

    </div>
  );
}

export default App;
