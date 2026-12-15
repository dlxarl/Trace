/**
 * Document tabs: preview tabs that the next opened record replaces (as in VS Code),
 * pinned tabs kept on the left, and dirty flags while editing.
 */
import { useCallback, useState } from 'react';
import { Tab, TabType } from '@/types';

export function useTabs(onOpenRecord?: (type: 'entity' | 'relationship', id: string) => void) {
  const [tabs, setTabs] = useState<Tab[]>([
    { id: 'tab-graph', type: 'graph', title: 'Interactive Graph' },
    { id: 'tab-overview', type: 'overview', title: 'Project Overview' },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-graph');

  const openTab = (
    type: TabType,
    targetId?: string,
    title?: string,
    options?: { isPreview?: boolean; isPinned?: boolean }
  ) => {
    const tabId = targetId ? `tab-${type}-${targetId}` : `tab-${type}`;
    const existingIndex = tabs.findIndex((t) => t.id === tabId);

    if (existingIndex >= 0) {
      if (options?.isPinned) {
        setTabs((prev) => {
          const target = prev.find((t) => t.id === tabId);
          if (!target) return prev;
          const updated = { ...target, isPinned: true, isPreview: false };
          const others = prev.filter((t) => t.id !== tabId);
          const pinned = others.filter((t) => t.isPinned);
          const unpinned = others.filter((t) => !t.isPinned);
          return [...pinned, updated, ...unpinned];
        });
      } else if (options?.isPreview === false) {
        setTabs((prev) =>
          prev.map((t) => (t.id === tabId ? { ...t, isPreview: false } : t))
        );
      }
      setActiveTabId(tabId);
    } else {
      const defaultTitle =
        title ||
        (type === 'graph'
          ? 'Interactive Graph'
          : type === 'overview'
          ? 'Project Overview'
          : type === 'search'
          ? 'Full-Text Search'
          : type === 'tools'
          ? 'Tools'
          : type === 'timeline'
          ? 'Timeline'
          : `${type.toUpperCase()} Record`);

      const wantsPreview =
        options?.isPreview ?? (type === 'entity' || type === 'relationship' || type === 'source' || type === 'note');

      // Check if there is an unpinned, clean preview tab that can be replaced (like VS Code!)
      const replaceablePreviewIndex = tabs.findIndex(
        (t) =>
          t.isPreview &&
          !t.isDirty &&
          !t.isPinned &&
          t.type !== 'graph' &&
          t.type !== 'overview' &&
          t.type !== 'search' &&
          t.type !== 'tools' &&
          t.type !== 'timeline'
      );

      const newTab: Tab = {
        id: tabId,
        type,
        targetId,
        title: defaultTitle,
        isPinned: options?.isPinned ?? false,
        isPreview: wantsPreview,
        isDirty: false,
      };

      if (newTab.isPinned) {
        // Pinned tab joins pinned section after existing pinned tabs
        setTabs((prev) => {
          const pinned = prev.filter((t) => t.isPinned);
          const unpinned = prev.filter((t) => !t.isPinned);
          return [...pinned, newTab, ...unpinned];
        });
      } else if (wantsPreview && replaceablePreviewIndex >= 0) {
        setTabs((prev) => {
          const updated = [...prev];
          updated[replaceablePreviewIndex] = newTab;
          return updated;
        });
      } else {
        setTabs((prev) => [...prev, newTab]);
      }
      setActiveTabId(tabId);
    }

    if ((type === 'entity' || type === 'relationship') && targetId) onOpenRecord?.(type, targetId);
  };

  const closeTab = (tabId: string) => {
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);

    if (activeTabId === tabId) {
      setActiveTabId(nextTabs.length ? nextTabs[nextTabs.length - 1].id : '');
    }
  };

  const togglePinTab = (tabId: string) => {
    setTabs((prev) => {
      const target = prev.find((t) => t.id === tabId);
      if (!target) return prev;
      const willPin = !target.isPinned;
      const updated: Tab = {
        ...target,
        isPinned: willPin,
        isPreview: false,
      };
      const others = prev.filter((t) => t.id !== tabId);
      const pinned = others.filter((t) => t.isPinned);
      const unpinned = others.filter((t) => !t.isPinned);

      if (willPin) {
        // Becomes first if no pinned existed, or placed after existing pinned tabs
        return [...pinned, updated, ...unpinned];
      } else {
        // When unpinning, moves to start of unpinned tabs
        return [...pinned, updated, ...unpinned];
      }
    });
  };

  const closeOtherTabs = (tabId: string) => {
    setTabs((prev) => prev.filter((t) => t.id === tabId || t.isPinned));
    setActiveTabId(tabId);
  };

  const closeTabsToRight = (tabId: string) => {
    const idx = tabs.findIndex((t) => t.id === tabId);
    if (idx < 0) return;
    setTabs((prev) => prev.filter((t, i) => i <= idx || t.isPinned));
    setActiveTabId(tabId);
  };

  /** Marks the tabs that have unsaved edits. Such a tab is no longer a preview. */
  const markDirtyTabs = useCallback((isDirty: (tab: Tab) => boolean) => {
    setTabs((prev) =>
      prev.some((t) => !!t.isDirty !== isDirty(t)) ? prev.map((t) => (isDirty(t) ? { ...t, isDirty: true, isPreview: false } : { ...t, isDirty: false })) : prev,
    );
  }, []);

  /** Keeps an open tab's title in step with the record it shows. */
  const renameTab = (tabId: string, title: string) =>
    setTabs((prev) => (prev.some((t) => t.id === tabId && t.title !== title) ? prev.map((t) => (t.id === tabId ? { ...t, title } : t)) : prev));

  return {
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
  };
}
