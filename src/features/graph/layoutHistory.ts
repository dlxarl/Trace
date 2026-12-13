/** Undo/redo of the graph layout. Pure: no React, no Cytoscape instance. */

export type Point = { x: number; y: number };
export type PositionMap = Map<string, Point>;

const LIMIT = 30;

export class LayoutHistory<T> {
  private past: T[] = [];
  private future: T[] = [];

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }

  /** Remember how things were before a change. */
  record(before: T) {
    this.past.push(before);
    if (this.past.length > LIMIT) this.past.shift();
    this.future = [];
  }

  /** The state to go back to; `current` becomes the redo step. */
  undo(current: T): T | null {
    const target = this.past.pop();
    if (!target) return null;
    this.future.push(current);
    return target;
  }

  redo(current: T): T | null {
    const target = this.future.pop();
    if (!target) return null;
    this.past.push(current);
    return target;
  }

  clear() {
    this.past = [];
    this.future = [];
  }
}
