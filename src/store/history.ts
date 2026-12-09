/** Undo/Redo-Stapel auf Basis von Snapshots (das TourDoc ist klein, Bilder sind nicht enthalten). */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastKey: string | null = null;
  private lastTime = 0;

  constructor(private readonly limit = 100, private readonly coalesceMs = 800) {}

  /**
   * Vor einer Änderung den bisherigen Zustand merken.
   * Aufeinanderfolgende Änderungen mit gleichem key (z. B. Schieberegler) werden zusammengefasst.
   */
  record(before: T, key?: string): void {
    const now = Date.now();
    if (key && key === this.lastKey && now - this.lastTime < this.coalesceMs) {
      this.lastTime = now;
      this.future = [];
      return;
    }
    this.past.push(before);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.lastKey = key ?? null;
    this.lastTime = now;
  }

  undo(current: T): T | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(current);
    this.lastKey = null;
    return prev;
  }

  redo(current: T): T | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(current);
    this.lastKey = null;
    return next;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.lastKey = null;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
}
