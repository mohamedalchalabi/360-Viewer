/** Einfache Anordnungshilfen für den Lageplan (ohne DOM, getestet). */
import type { Vec2 } from './model';

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Punkte in Schlangenlinie (links→rechts, dann rechts→links …) mit Rand im Plan. */
export function serpentine(n: number, w: number, hgt: number): Vec2[] {
  if (n <= 0) return [];
  const cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt((n * w) / hgt))));
  const rows = Math.ceil(n / cols);
  const mx = w * 0.1;
  const my = hgt * 0.12;
  const dx = cols > 1 ? (w - 2 * mx) / (cols - 1) : 0;
  const dy = rows > 1 ? (hgt - 2 * my) / (rows - 1) : 0;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c0 = i % cols;
    const c = r % 2 === 0 ? c0 : cols - 1 - c0;
    out.push({ x: round1(cols > 1 ? mx + c * dx : w / 2), y: round1(rows > 1 ? my + r * dy : hgt / 2) });
  }
  return out;
}
