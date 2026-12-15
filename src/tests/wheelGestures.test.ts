import { describe, expect, it } from 'vitest';
import { applyMove, createWheelReader, type ScrollMode, type ViewMove, type WheelLike } from '../utils/wheelGestures';

const ev = (e: Partial<WheelLike>): WheelLike => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, timeStamp: 0, ...e });
/** Reads events 16 ms apart, as one gesture. */
const run = (events: Partial<WheelLike>[], mode: ScrollMode = 'auto') => {
  const reader = createWheelReader();
  return events.map((e, i) => reader.read(ev({ timeStamp: 1000 + i * 16, ...e }), mode));
};
const kinds = (moves: ViewMove[]) => moves.map((m) => m.kind);

/** The shapes browsers give to each device (pixels, and 120 per notch in wheelDelta). */
const pad = (deltaY: number, deltaX = 0) => ({ deltaY, deltaX, wheelDeltaY: -3 * deltaY, wheelDeltaX: -3 * deltaX });
const winMouse = { deltaY: 100, wheelDeltaY: -120 };
const macMouse = { deltaY: 4.000244140625, wheelDeltaY: -12 };
const firefoxMouse = { deltaY: 3, deltaMode: 1 };
const pinch = (deltaY: number) => ({ deltaY, ctrlKey: true, wheelDeltaY: deltaY > 0 ? -120 : 120 });

describe('trackpad and mouse', () => {
  it('moves with two fingers in the direction of the scroll', () => {
    expect(run([pad(1), pad(12, 3)])).toEqual([
      { kind: 'pan', dx: 0, dy: -1 },
      { kind: 'pan', dx: -3, dy: -12 },
    ]);
  });
  it('keeps to the trackpad through a fast flick and its glide', () => {
    expect(kinds(run([pad(2), pad(40), pad(120), pad(80), pad(1)]))).toEqual(Array(5).fill('pan'));
  });
  it('zooms with every kind of mouse wheel, about evenly', () => {
    for (const mouse of [winMouse, macMouse, firefoxMouse, { ...winMouse, deltaY: 66.67 }]) {
      const [move] = run([mouse]);
      expect(move.kind).toBe('zoom');
      const factor = (move as { factor: number }).factor;
      expect(factor).toBeLessThan(0.95);
      expect(factor).toBeGreaterThan(0.7);
    }
    expect((run([{ deltaY: -100, wheelDeltaY: 120 }])[0] as { factor: number }).factor).toBeGreaterThan(1);
  });
  it('tells the devices apart again after a pause', () => {
    const moves = run([{ ...pad(5), timeStamp: 0 }, { ...winMouse, timeStamp: 900 }, { ...pad(5), timeStamp: 2000 }]);
    expect(kinds(moves)).toEqual(['pan', 'zoom', 'pan']);
  });
  it('zooms with a pinch, matching the fingers, and with Cmd or Ctrl + scroll', () => {
    const [a] = run([pinch(-10)]);
    expect(a).toEqual({ kind: 'zoom', factor: Math.exp(0.1) });
    expect(kinds(run([{ ...pad(8), metaKey: true }, { ...winMouse, ctrlKey: true, timeStamp: 5000 }]))).toEqual(['zoom', 'zoom']);
    const [big] = run([{ ...winMouse, ctrlKey: true }]);
    expect((big as { factor: number }).factor).toBeGreaterThan(0.7);
  });
  it('moves sideways with Shift + wheel, however the browser reports it', () => {
    const expected = [{ kind: 'pan', dx: -100, dy: 0 }];
    expect(run([{ ...winMouse, shiftKey: true }])).toEqual(expected);
    expect(run([{ deltaX: 100, wheelDeltaX: -120, shiftKey: true }])).toEqual(expected);
  });
  it('follows the setting', () => {
    expect(kinds(run([winMouse], 'pan'))).toEqual(['pan']);
    expect(kinds(run([pad(5)], 'zoom'))).toEqual(['zoom']);
    expect(kinds(run([pinch(5)], 'pan'))).toEqual(['zoom']);
  });
  it('recognises a pinch on the page, but not Ctrl + mouse wheel', () => {
    expect(createWheelReader().isPinch(ev(pinch(3.4)))).toBe(true);
    expect(createWheelReader().isPinch(ev({ ...winMouse, ctrlKey: true }))).toBe(false);
    expect(createWheelReader().isPinch(ev(pad(3)))).toBe(false);
  });
});

describe('the view after a move', () => {
  const limits = { min: 0.05, max: 4 };
  const view = { zoom: 1, pan: { x: 10, y: 20 } };
  const at = { x: 200, y: 100 };
  const under = (v: typeof view) => ({ x: (at.x - v.pan.x) / v.zoom, y: (at.y - v.pan.y) / v.zoom });
  it('holds the point under the cursor, also at the limits', () => {
    for (const factor of [1.3, 0.5, 100, 0.0001]) {
      const next = applyMove(view, { kind: 'zoom', factor }, at, limits);
      expect(next.zoom).toBeGreaterThanOrEqual(limits.min);
      expect(next.zoom).toBeLessThanOrEqual(limits.max);
      expect(under(next).x).toBeCloseTo(under(view).x);
      expect(under(next).y).toBeCloseTo(under(view).y);
    }
  });
  it('moves without changing the zoom', () => {
    expect(applyMove(view, { kind: 'pan', dx: -5, dy: 7 }, at, limits)).toEqual({ zoom: 1, pan: { x: 5, y: 27 } });
  });
});
