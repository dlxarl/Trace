import { useEffect, type RefObject } from 'react';
import type { Core } from 'cytoscape';
import { getPreferences } from '@/services/preferences';
import { applyMove, listenForGestures, type View } from '@/utils/wheelGestures';

/** Marks the parts of the graph view that scroll and pinch like the canvas itself. */
export const GRAPH_SURFACE = 'data-graph-surface';

/** Cytoscape draws from cached images while it knows that the view is moving; its own wheel handler says so this way. */
type MovingRenderer = { data?: { wheelZooming?: boolean }; redrawHint?: (group: string, on: boolean) => void; redraw?: () => void };

/**
 * Replaces Cytoscape's own wheel handling, which can only zoom: the listener on the
 * parent element takes the events before they reach the canvas.
 */
export function useGraphGestures(parentRef: RefObject<HTMLElement | null>, cy: Core | null): void {
  useEffect(() => {
    const el = parentRef.current;
    if (!el || !cy) return;
    const renderer = (cy as unknown as { renderer(): MovingRenderer | null }).renderer();
    let next: View | null = null;
    let overOverview = false;
    let raf = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;

    const stopMoving = () => {
      if (cy.destroyed() || !renderer?.data) return;
      renderer.data.wheelZooming = false;
      renderer.redrawHint?.('eles', true);
      renderer.redraw?.();
    };

    const stopListening = listenForGestures(el, {
      mode: () => getPreferences().graphScroll,
      accepts: (e) => {
        const surface = e.target instanceof Element ? e.target.closest(`[${GRAPH_SURFACE}]`) : null;
        overOverview = surface?.getAttribute(GRAPH_SURFACE) === 'overview';
        return surface !== null;
      },
      onMove: (move, clientX, clientY) => {
        if (cy.destroyed()) return;
        const surface = cy.container()!.getBoundingClientRect();
        // Over the overview map there is no node under the cursor to hold on to.
        const at = overOverview ? { x: cy.width() / 2, y: cy.height() / 2 } : { x: clientX - surface.left, y: clientY - surface.top };
        if (!next) cy.stop();
        next = applyMove(next ?? { zoom: cy.zoom(), pan: { ...cy.pan() } }, move, at, { min: cy.minZoom(), max: cy.maxZoom() });

        if (renderer?.data) renderer.data.wheelZooming = true;
        clearTimeout(settle);
        settle = setTimeout(stopMoving, 150);
        // A trackpad sends several events per frame: draw once.
        raf ||= requestAnimationFrame(() => {
          raf = 0;
          if (next && !cy.destroyed()) cy.viewport(next);
          next = null;
        });
      },
    });
    return () => {
      stopListening();
      cancelAnimationFrame(raf);
      clearTimeout(settle);
      stopMoving();
    };
  }, [parentRef, cy]);
}
