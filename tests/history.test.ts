import { describe, expect, it } from 'vitest';
import { History } from '../src/store/history';

describe('Undo/Redo', () => {
  it('rückgängig und wiederherstellen', () => {
    const h = new History<number>();
    h.record(1);
    h.record(2);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.undo(1)).toBeNull();
    expect(h.redo(1)).toBe(2);
    expect(h.redo(2)).toBe(3);
    expect(h.canRedo).toBe(false);
  });
  it('fasst Schieberegler-Änderungen zusammen', () => {
    const h = new History<number>();
    h.record(0, 'slider');
    h.record(1, 'slider');
    h.record(2, 'slider');
    expect(h.undo(3)).toBe(0);
    expect(h.canUndo).toBe(false);
  });
  it('neue Änderung verwirft Redo', () => {
    const h = new History<number>();
    h.record(0);
    h.undo(1);
    h.record(0);
    expect(h.canRedo).toBe(false);
  });
});
