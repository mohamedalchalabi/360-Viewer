import { describe, expect, it } from 'vitest';
import { serpentine } from '../src/core/layout';

describe('serpentine', () => {
  it('liefert n Punkte innerhalb des Plans', () => {
    const pts = serpentine(17, 1000, 700);
    expect(pts).toHaveLength(17);
    for (const p of pts) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1000);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(700);
    }
  });
  it('Nachbarn in der Reihenfolge liegen nahe beieinander (Schlangenlinie)', () => {
    const pts = serpentine(12, 1000, 700);
    const d = (i: number) => Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    const steps = pts.slice(0, -1).map((_, i) => d(i));
    const maxStep = Math.max(...steps);
    // kein Sprung zurück an den Zeilenanfang
    expect(maxStep).toBeLessThan(700);
    expect(new Set(pts.map((p) => `${p.x},${p.y}`)).size).toBe(12);
  });
  it('Sonderfälle', () => {
    expect(serpentine(0, 100, 100)).toEqual([]);
    expect(serpentine(1, 100, 80)).toEqual([{ x: 50, y: 40 }]);
  });
});
