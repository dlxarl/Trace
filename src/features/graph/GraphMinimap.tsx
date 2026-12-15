import React, { useEffect, useRef } from 'react';
import type { Core } from 'cytoscape';
import type { GraphPalette } from './graphTheme';
import { fitToMinimap, toMinimap, toModel, viewportBox, type MinimapTransform } from './minimapGeometry';

const WIDTH = 168;
const HEIGHT = 112;

interface GraphMinimapProps {
  cy: Core;
  palette: GraphPalette;
  /** Focus mode: draw only these nodes. */
  onlyIds: Set<string> | null;
}

/**
 * Overview of the whole graph with the visible part framed. Click or drag to move there;
 * scrolling and pinching act on the graph (useGraphGestures).
 * Nodes and links are drawn to a cached bitmap; panning only redraws the frame.
 */
export const GraphMinimap: React.FC<GraphMinimapProps> = ({ cy, palette, onlyIds }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transformRef = useRef<MinimapTransform | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || cy.destroyed()) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    const cache = document.createElement('canvas');
    cache.width = canvas.width;
    cache.height = canvas.height;
    const cacheCtx = cache.getContext('2d')!;

    const drawGraph = () => {
      cacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cacheCtx.clearRect(0, 0, WIDTH, HEIGHT);
      transformRef.current = null;
      const nodes = cy.nodes().filter((n) => !onlyIds || onlyIds.has(n.id()));
      if (nodes.empty()) return;

      const bounds = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
      nodes.forEach((n) => {
        const p = n.position();
        bounds.x1 = Math.min(bounds.x1, p.x);
        bounds.y1 = Math.min(bounds.y1, p.y);
        bounds.x2 = Math.max(bounds.x2, p.x);
        bounds.y2 = Math.max(bounds.y2, p.y);
      });
      const t = fitToMinimap(bounds, WIDTH, HEIGHT);
      transformRef.current = t;

      cacheCtx.strokeStyle = palette.noteEdge;
      cacheCtx.globalAlpha = 0.35;
      cacheCtx.lineWidth = 0.5;
      cacheCtx.beginPath();
      cy.edges().forEach((e) => {
        if (onlyIds && !(onlyIds.has(e.source().id()) && onlyIds.has(e.target().id()))) return;
        const a = e.source().position();
        const b = e.target().position();
        const from = toMinimap(t, a.x, a.y);
        const to = toMinimap(t, b.x, b.y);
        cacheCtx.moveTo(from.x, from.y);
        cacheCtx.lineTo(to.x, to.y);
      });
      cacheCtx.stroke();

      cacheCtx.globalAlpha = 1;
      nodes.forEach((n) => {
        const p = n.position();
        const at = toMinimap(t, p.x, p.y);
        cacheCtx.fillStyle = n.data('color');
        cacheCtx.beginPath();
        cacheCtx.arc(at.x, at.y, Math.max(1.2, ((n.data('nodeSize') || 10) / 2) * t.scale), 0, Math.PI * 2);
        cacheCtx.fill();
      });
    };

    const drawFrame = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(cache, 0, 0);
      const t = transformRef.current;
      if (!t) return;
      const box = viewportBox(t, cy.extent(), WIDTH, HEIGHT);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = palette.select;
      ctx.globalAlpha = 0.07;
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = palette.select;
      ctx.lineWidth = 1;
      ctx.strokeRect(box.x + 0.5, box.y + 0.5, Math.max(0, box.width - 1), Math.max(0, box.height - 1));
      ctx.globalAlpha = 1;
    };

    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onViewport = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!cy.destroyed()) drawFrame();
      });
    };
    // Dragging and layout animations fire one event per node: redraw at most ~12–25 times a second.
    const onGraph = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (cy.destroyed()) return;
        drawGraph();
        drawFrame();
      }, cy.nodes().length > 600 ? 80 : 40);
    };

    drawGraph();
    drawFrame();
    cy.on('viewport resize', onViewport);
    cy.on('position add remove data', onGraph);
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
      if (cy.destroyed()) return;
      cy.off('viewport resize', onViewport);
      cy.off('position add remove data', onGraph);
    };
  }, [cy, palette, onlyIds]);

  const moveTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const t = transformRef.current;
    if (!t || cy.destroyed()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const p = toModel(t, e.clientX - rect.left, e.clientY - rect.top);
    const zoom = cy.zoom();
    cy.stop();
    cy.pan({ x: cy.width() / 2 - p.x * zoom, y: cy.height() / 2 - p.y * zoom });
  };

  return (
    <div data-graph-surface="overview" className="absolute bottom-2 right-2 z-[9] border border-[var(--t-border)] rounded-[4px] overflow-hidden" style={{ background: palette.bg }}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Graph overview"
        title="Click or drag to move around the graph"
        style={{ width: WIDTH, height: HEIGHT, display: 'block', touchAction: 'none' }}
        className="cursor-pointer"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(e);
        }}
      />
    </div>
  );
};
