import type { EntityType, RelationshipStatus } from '@/types';
import type { GraphFocus } from './focusMode';
import type { Point } from './layoutHistory';
import type { GroupBy } from './nodeGroups';

/** How a graph tab was left, so that coming back to it changes nothing. */
export interface GraphViewMemory {
  layoutName: string;
  searchQuery: string;
  hiddenNodeIds: Set<string>;
  entityTypes: Set<EntityType>;
  statuses: Set<RelationshipStatus>;
  asOf: string;
  groupBy: GroupBy;
  collapsedGroupIds: Set<string>;
  focus: GraphFocus | null;
  showNotes: boolean;
  showEdgeLabels: boolean;
  sizeByDegree: boolean;
  clusterLeaves: boolean;
  /** Missing when the graph was left in the middle of a layout: it is arranged again. */
  placement?: {
    positions: Map<string, Point>;
    /** Where collapsed groups were when they were collapsed. */
    groupStarts: Map<string, Point>;
    /** The middle of the view in graph coordinates: survives a resized window. */
    centre: Point;
    zoom: number;
  };
}

/** Until the app closes; nothing here is written to disk. */
const views = new Map<string, GraphViewMemory>();
const keyOf = (caseId: string, tabId: string) => `${caseId}/${tabId}`;

export const recallGraphView = (caseId: string, tabId: string) => views.get(keyOf(caseId, tabId));
export const rememberGraphView = (caseId: string, tabId: string, view: GraphViewMemory) => void views.set(keyOf(caseId, tabId), view);

/** For a case that was deleted or replaced by an older version. */
export function forgetGraphViews(caseId: string) {
  for (const key of views.keys()) if (key.startsWith(`${caseId}/`)) views.delete(key);
}
