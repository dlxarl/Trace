import React, { useEffect, useRef, useState } from 'react';
import type { Point } from './layoutHistory';

interface LassoOverlayProps {
  /** Outline in canvas pixels. `add` = Shift was held: keep the current selection. */
  onSelect: (outline: Point[], add: boolean) => void;
  onCancel: () => void;
}

/** Covers the canvas while the lasso is on: draw around nodes, release to select them. */
export const LassoOverlay: React.FC<LassoOverlayProps> = ({ onSelect, onCancel }) => {
  const [points, setPoints] = useState<Point[]>([]);
  const drawing = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const at = (e: React.PointerEvent): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  return (
    <div
      data-graph-surface="canvas"
      className="absolute inset-0 z-[3] cursor-crosshair"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        if (e.button !== 0) return onCancel();
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = true;
        setPoints([at(e)]);
      }}
      onPointerMove={(e) => {
        if (!drawing.current) return;
        const p = at(e);
        setPoints((prev) => {
          const last = prev[prev.length - 1];
          return last && Math.hypot(p.x - last.x, p.y - last.y) < 3 ? prev : [...prev, p];
        });
      }}
      onPointerUp={(e) => {
        if (!drawing.current) return;
        drawing.current = false;
        if (points.length < 3) onCancel();
        else onSelect(points, e.shiftKey);
      }}
      onPointerCancel={onCancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="w-full h-full pointer-events-none" aria-hidden>
        <polygon
          points={points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="var(--t-accent)"
          fillOpacity="0.12"
          stroke="var(--t-accent-strong)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
      </svg>
    </div>
  );
};
