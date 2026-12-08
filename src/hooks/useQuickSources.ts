/**
 * Quick Access sources: bookmarks kept across cases, in localStorage and in the
 * workspace file.
 */
import { useCallback, useState } from 'react';
import { ProjectData, QuickSource, Workspace } from '@/types';
import type { IStorageService } from '@/services/storage/IStorageService';

export function useQuickSources(opts: {
  workspace: Workspace | null;
  storage: IStorageService;
  projectData: ProjectData | null;
  activeProjectId?: string;
  showToast: (message: string) => void;
}) {
  const { workspace, storage, projectData, activeProjectId, showToast } = opts;
  const [quickSources, setQuickSources] = useState<QuickSource[]>(() => {
    try {
      const saved = localStorage.getItem('trace_quick_sources');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const saveQuickSources = useCallback(
    (newQuickSources: QuickSource[]) => {
      setQuickSources(newQuickSources);
      try {
        localStorage.setItem('trace_quick_sources', JSON.stringify(newQuickSources));
      } catch (err) {
        console.error('Failed to save quick sources to localStorage', err);
      }
      if (workspace) {
        storage.saveWorkspace({ ...workspace, quickSources: newQuickSources }).catch(() => {});
      }
    },
    [workspace, storage]
  );

  const handleAddQuickSource = (qs: Omit<QuickSource, 'id' | 'created_at'>) => {
    const newEntry: QuickSource = {
      ...qs,
      id: `qs-${Date.now().toString(36)}`,
      created_at: new Date().toISOString(),
    };
    const updated = [newEntry, ...quickSources.filter((s) => s.url !== newEntry.url || !s.url)];
    saveQuickSources(updated);
    showToast(`Added "${newEntry.title}" to Quick Access`);
  };

  const handleRemoveQuickSource = (id: string) => {
    const updated = quickSources.filter((s) => s.id !== id);
    saveQuickSources(updated);
    showToast('Removed from Quick Access');
  };

  const handleTogglePinSource = (sourceId: string) => {
    if (!projectData) return;
    const existingIndex = quickSources.findIndex((qs) => qs.id === sourceId || qs.id === `qs-${sourceId}`);
    if (existingIndex >= 0) {
      const updated = quickSources.filter((_, idx) => idx !== existingIndex);
      saveQuickSources(updated);
      showToast('Removed from Quick Access');
    } else {
      const src = projectData.sources.find((s) => s.id === sourceId);
      if (!src) return;
      const newEntry: QuickSource = {
        id: `qs-${src.id}`,
        title: src.title,
        url: src.url,
        source_type: src.source_type,
        projectId: activeProjectId,
        created_at: new Date().toISOString(),
      };
      saveQuickSources([newEntry, ...quickSources]);
      showToast(`Pinned "${src.title}" to Quick Access`);
    }
  };

  const isSourceQuickPinned = (sourceId: string) => {
    return quickSources.some((qs) => qs.id === sourceId || qs.id === `qs-${sourceId}`);
  };

  const handleUpdateQuickSource = (updatedQs: QuickSource) => {
    const updated = quickSources.map((qs) => (qs.id === updatedQs.id ? updatedQs : qs));
    saveQuickSources(updated);
  };

  /** Adds the workspace's saved quick sources that are not known yet. */
  const mergeQuickSources = useCallback((fromWorkspace: QuickSource[]) => {
    setQuickSources((prev) => {
      const ids = new Set(prev.map((p) => p.id));
      return [...prev, ...fromWorkspace.filter((s) => !ids.has(s.id))];
    });
  }, []);

  return {
    quickSources,
    mergeQuickSources,
    handleAddQuickSource,
    handleRemoveQuickSource,
    handleTogglePinSource,
    isSourceQuickPinned,
    handleUpdateQuickSource,
  };
}
