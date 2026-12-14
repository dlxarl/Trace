/** Geometry of the graph minimap: model coordinates <-> minimap pixels. */

export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MinimapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Scale and offset that centre `bounds` in a width × height minimap. */
export function fitToMinimap(bounds: Box, width: number, height: number, padding = 8): MinimapTransform {
  const w = Math.max(bounds.x2 - bounds.x1, 1);
  const h = Math.max(bounds.y2 - bounds.y1, 1);
  // Cap the scale so that one or two nodes do not fill the whole map.
  const scale = Math.min((width - 2 * padding) / w, (height - 2 * padding) / h, 0.5);
  return {
    scale,
    offsetX: width / 2 - scale * (bounds.x1 + (bounds.x2 - bounds.x1) / 2),
    offsetY: height / 2 - scale * (bounds.y1 + (bounds.y2 - bounds.y1) / 2),
  };
}

export const toMinimap = (t: MinimapTransform, x: number, y: number) => ({ x: x * t.scale + t.offsetX, y: y * t.scale + t.offsetY });

export const toModel = (t: MinimapTransform, x: number, y: number) => ({ x: (x - t.offsetX) / t.scale, y: (y - t.offsetY) / t.scale });

/** The visible part of the graph on the minimap, clipped to its edges. */
export function viewportBox(t: MinimapTransform, extent: Box, width: number, height: number) {
  const a = toMinimap(t, extent.x1, extent.y1);
  const b = toMinimap(t, extent.x2, extent.y2);
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  const x = clamp(a.x, width);
  const y = clamp(a.y, height);
  return { x, y, width: clamp(b.x, width) - x, height: clamp(b.y, height) - y };
}
