/**
 * Small per-device preferences (localStorage), shared through a tiny store so
 * every component sees a change at once. Not part of any case.
 */
import { useSyncExternalStore } from 'react';
import { SCROLL_MODES, type ScrollMode } from '@/utils/wheelGestures';

export interface Preferences {
  /** Save edits automatically a moment after you stop typing. */
  autosave: boolean;
  /** Layout for cases whose nodes have not been arranged yet. */
  graphLayout: GraphLayoutName;
  /** Soft circle around the node under the cursor. */
  hoverGlow: boolean;
  /** What scrolling does on the graph: 'auto' moves with a trackpad and zooms with a mouse wheel. */
  graphScroll: ScrollMode;
}

const GRAPH_LAYOUT_NAMES = ['force', 'breadthfirst', 'concentric', 'grid'] as const;
export type GraphLayoutName = (typeof GRAPH_LAYOUT_NAMES)[number];

export const DEFAULT_PREFERENCES: Preferences = {
  autosave: true,
  graphLayout: 'force',
  hoverGlow: true,
  graphScroll: 'auto',
};

export const PREFS_KEY = 'trace_prefs';

export function parsePreferences(raw: unknown): Preferences {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  return {
    autosave: bool(o.autosave, DEFAULT_PREFERENCES.autosave),
    graphLayout: GRAPH_LAYOUT_NAMES.find((n) => n === o.graphLayout) ?? DEFAULT_PREFERENCES.graphLayout,
    hoverGlow: bool(o.hoverGlow, DEFAULT_PREFERENCES.hoverGlow),
    graphScroll: SCROLL_MODES.find((m) => m === o.graphScroll) ?? DEFAULT_PREFERENCES.graphScroll,
  };
}

/** Graph settings used to have keys of their own (up to 0.4.0-alpha.1). */
function olderSettings() {
  const layout = localStorage.getItem('trace_settings_layout');
  return { graphLayout: layout === 'cose' ? 'force' : layout, hoverGlow: localStorage.getItem('trace_settings_aura') !== 'false' };
}

function read(): Preferences {
  try {
    return parsePreferences({ ...olderSettings(), ...JSON.parse(localStorage.getItem(PREFS_KEY) || 'null') });
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

let current: Preferences = read();
const listeners = new Set<() => void>();

export const getPreferences = () => current;

export function setPreferences(patch: Partial<Preferences>) {
  current = parsePreferences({ ...current, ...patch });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(current));
  } catch {
    /* storage unavailable: lasts for this session */
  }
  listeners.forEach((l) => l());
}

export function usePreferences(): Preferences {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => current,
  );
}
