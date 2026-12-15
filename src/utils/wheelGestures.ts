/**
 * Trackpad and mouse wheel on zoomable views. Browsers report a two-finger scroll, a
 * pinch and a mouse wheel as the same "wheel" event; this tells them apart:
 * two fingers move the view, a pinch or Cmd/Ctrl + scroll zooms at the cursor, a mouse
 * wheel zooms, and Shift + wheel moves sideways.
 */

export const SCROLL_MODES = ['auto', 'pan', 'zoom'] as const;
export type ScrollMode = (typeof SCROLL_MODES)[number];

export type ViewMove = { kind: 'pan'; dx: number; dy: number } | { kind: 'zoom'; factor: number };

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  /** 0 pixels, 1 lines, 2 pages */
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  timeStamp: number;
  wheelDeltaX?: number;
  wheelDeltaY?: number;
}

/** Events closer than this belong to one gesture, the glide after it included. */
const GESTURE_GAP_MS = 200;
/** What one slow notch of a mouse wheel reports on macOS. */
const MAC_NOTCH = 4.000244140625;
const PX_PER_LINE = 33;
const PX_PER_PAGE = 400;

function looksLikeMouse(e: WheelLike): boolean {
  if (e.deltaMode !== 0) return true;
  // Scrolling sideways without Shift takes two fingers.
  if (e.deltaX !== 0 && e.deltaY !== 0) return false;
  if (e.deltaX !== 0 && !e.shiftKey) return false;
  const delta = Math.abs(e.deltaY || e.deltaX);
  const notches = delta / MAC_NOTCH;
  if (!Number.isInteger(delta) && Math.abs(notches - Math.round(notches)) < 1e-3) return true;
  // A pinch also carries a wheelDelta of 120, so only its size tells.
  if (e.ctrlKey) return delta >= 50;
  const ticks = Math.abs((e.deltaY ? e.wheelDeltaY : e.wheelDeltaX) ?? 0);
  if (ticks === 0) return delta >= 50;
  // Trackpads report exactly three times the pixels; a mouse reports 120 per notch.
  return ticks % 120 === 0 && ticks !== delta * 3;
}

export interface WheelReader {
  read(e: WheelLike, mode: ScrollMode): ViewMove;
  /** True for a trackpad pinch, as opposed to Ctrl + mouse wheel. */
  isPinch(e: WheelLike): boolean;
}

/** Decides mouse or trackpad when a gesture starts, and keeps to it until the gesture ends. */
export function createWheelReader(): WheelReader {
  let mouse = false;
  let lastTime = -Infinity;
  let lastCtrl = false;

  const device = (e: WheelLike) => {
    if (e.timeStamp - lastTime > GESTURE_GAP_MS || e.ctrlKey !== lastCtrl) mouse = looksLikeMouse(e);
    lastTime = e.timeStamp;
    lastCtrl = e.ctrlKey;
    return mouse;
  };

  return {
    isPinch: (e) => e.ctrlKey && !device(e),
    read(e, mode) {
      const isMouse = device(e);
      const unit = e.deltaMode === 1 ? PX_PER_LINE : e.deltaMode === 2 ? PX_PER_PAGE : 1;
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;
      const command = e.ctrlKey || e.metaKey;

      if (!command) {
        // Some browsers turn Shift + wheel into a sideways scroll themselves.
        if (e.shiftKey && dx === 0) [dx, dy] = [dy, 0];
        const zooms = mode === 'zoom' || (mode === 'auto' && isMouse);
        if (e.shiftKey || !zooms) return { kind: 'pan', dx: -dx || 0, dy: -dy || 0 };
      }

      const d = dy || dx;
      if (d === 0) return { kind: 'pan', dx: 0, dy: 0 };
      if (isMouse) {
        // A notch is 4 to 120 px depending on the system: even them out.
        const px = Math.min(120, Math.max(30, Math.abs(d)));
        return { kind: 'zoom', factor: Math.exp(-Math.sign(d) * px * 0.0022) };
      }
      // For a pinch, the browser sends 100 × the change in scale.
      const speed = e.ctrlKey ? 0.01 : 0.005;
      return { kind: 'zoom', factor: Math.exp(-Math.min(60, Math.max(-60, d)) * speed) };
    },
  };
}

export interface View {
  zoom: number;
  pan: { x: number; y: number };
}

/** The view after a move. Zooming keeps the point under `at` (view pixels) in place. */
export function applyMove(view: View, move: ViewMove, at: { x: number; y: number }, limits: { min: number; max: number }): View {
  if (move.kind === 'pan') return { zoom: view.zoom, pan: { x: view.pan.x + move.dx, y: view.pan.y + move.dy } };
  const zoom = Math.min(limits.max, Math.max(limits.min, view.zoom * move.factor));
  const k = zoom / view.zoom;
  return { zoom, pan: { x: at.x - (at.x - view.pan.x) * k, y: at.y - (at.y - view.pan.y) * k } };
}

/** Safari reports a pinch with events of its own. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

interface ListenOptions {
  mode: () => ScrollMode;
  /** Return false to leave the event to the browser or to whatever is under the cursor. */
  accepts?: (e: Event, move: ViewMove | null) => boolean;
  onMove: (move: ViewMove, clientX: number, clientY: number) => void;
}

/** Sends the gestures over `el` to `onMove`; returns a function that stops listening. */
export function listenForGestures(el: HTMLElement, { mode, accepts = () => true, onMove }: ListenOptions): () => void {
  const reader = createWheelReader();
  const take = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const onWheel = (e: WheelEvent) => {
    const move = reader.read(e, mode());
    if (!accepts(e, move)) return;
    take(e);
    // With a button held something is being dragged, and it must stay under the cursor.
    if (e.buttons === 0) onMove(move, e.clientX, e.clientY);
  };

  let touches = 0;
  let scale = 1;
  const onTouch = (e: TouchEvent) => {
    touches = e.touches.length;
  };
  const onGesture = (event: Event) => {
    const e = event as GestureEvent;
    // Fingers on the screen itself are handled by the view.
    if (touches > 0 || !accepts(e, null)) return;
    take(e);
    if (e.type === 'gesturechange' && e.scale > 0) onMove({ kind: 'zoom', factor: e.scale / scale }, e.clientX, e.clientY);
    scale = e.type === 'gesturechange' && e.scale > 0 ? e.scale : 1;
  };

  const options = { capture: true, passive: false };
  const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
  const touch = ['touchstart', 'touchend', 'touchcancel'] as const;
  el.addEventListener('wheel', onWheel, options);
  gestures.forEach((g) => el.addEventListener(g, onGesture, options));
  touch.forEach((t) => el.addEventListener(t, onTouch, { capture: true, passive: true }));
  return () => {
    el.removeEventListener('wheel', onWheel, options);
    gestures.forEach((g) => el.removeEventListener(g, onGesture, options));
    touch.forEach((t) => el.removeEventListener(t, onTouch, { capture: true }));
  };
}

/** A pinch outside the zoomable views must not enlarge the whole window. Ctrl + wheel still does, as in any page. */
export function blockPagePinch(): void {
  const reader = createWheelReader();
  window.addEventListener('wheel', (e) => reader.isPinch(e) && e.preventDefault(), { passive: false });
  let touches = 0;
  const onTouch = (e: TouchEvent) => {
    touches = e.touches.length;
  };
  (['touchstart', 'touchend', 'touchcancel'] as const).forEach((t) => window.addEventListener(t, onTouch, { passive: true }));
  window.addEventListener('gesturestart', (e) => touches === 0 && e.preventDefault(), { passive: false });
}
