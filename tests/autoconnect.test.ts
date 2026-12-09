import { describe, expect, it } from 'vitest';
import { suggestConnections } from '../src/core/autoconnect';

const P = (id: string, x: number, y: number) => ({ id, p: { x, y } });

describe('Auto-Verbinden', () => {
  it('Kette entlang eines Gangs (keine Querverbindungen A–C)', () => {
    const s = suggestConnections([P('A', 0, 0), P('B', 10, 0), P('C', 20, 0)], 100);
    expect(s).toEqual([{ a: 'A', b: 'B' }, { a: 'B', b: 'C' }]);
  });
  it('respektiert die maximale Distanz', () => {
    const s = suggestConnections([P('A', 0, 0), P('B', 10, 0), P('C', 50, 0)], 15);
    expect(s).toEqual([{ a: 'A', b: 'B' }]);
  });
  it('keine Verbindung durch eine Wand', () => {
    const s = suggestConnections([P('A', 0, 0), P('B', 10, 0)], 100, [[[5, -5], [5, 5]]]);
    expect(s).toEqual([]);
  });
  it('bestehende Verbindungen werden nicht erneut vorgeschlagen', () => {
    const s = suggestConnections([P('A', 0, 0), P('B', 10, 0)], 100, [], [{ a: 'B', b: 'A' }]);
    expect(s).toEqual([]);
  });
  it('17 Standorte in einem Raster ergeben einen zusammenhängenden Graphen', () => {
    const pts = Array.from({ length: 17 }, (_, i) => P(`s${i}`, (i % 5) * 10 + (i % 2), Math.floor(i / 5) * 10));
    const s = suggestConnections(pts, 15);
    const adj = new Map<string, string[]>();
    for (const { a, b } of s) {
      adj.set(a, [...(adj.get(a) ?? []), b]);
      adj.set(b, [...(adj.get(b) ?? []), a]);
    }
    const seen = new Set(['s0']);
    const stack = ['s0'];
    while (stack.length) for (const n of adj.get(stack.pop()!) ?? []) if (!seen.has(n)) seen.add(n), stack.push(n);
    expect(seen.size).toBe(17);
  });
});
