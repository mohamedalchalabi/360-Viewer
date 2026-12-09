/**
 * «Auto-Verbinden»: schlägt Verbindungen zwischen nahe gelegenen Standorten vor.
 *
 * Regeln:
 *  1. Nur Standorte auf demselben Plan.
 *  2. Distanz ≤ maxDistance (in Plan-Einheiten).
 *  3. Relative-Neighborhood-Regel: A–B wird NICHT vorgeschlagen, wenn ein dritter Standort C
 *     näher an A und an B liegt als A und B zueinander (max(d(A,C), d(B,C)) < d(A,B)).
 *     Ergebnis: Ketten entlang von Gängen statt Querverbindungen durch Räume.
 *  4. Keine Verbindung, die eine im Plan gezeichnete Wand schneidet.
 *  5. Bereits bestehende Verbindungen werden nicht doppelt vorgeschlagen.
 */
import { crossesAnyWall, distance, metersPerUnit } from './geo';
import type { Connection, Location, Plan, TourSettings, Vec2 } from './model';

export interface ConnectionSuggestion {
  a: string;
  b: string;
}

export function maxDistanceUnits(plan: Plan, settings: TourSettings): number {
  const mpu = metersPerUnit(plan.scale);
  if (mpu) return settings.autoConnectMaxMeters / mpu;
  return (Math.hypot(plan.width, plan.height) * settings.autoConnectMaxPercent) / 100;
}

export function suggestConnections(
  points: { id: string; p: Vec2 }[],
  maxDistance: number,
  walls: Plan['walls'] = [],
  existing: Pick<Connection, 'a' | 'b'>[] = [],
): ConnectionSuggestion[] {
  const has = new Set(existing.map((c) => pairKey(c.a, c.b)));
  const out: ConnectionSuggestion[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const A = points[i];
      const B = points[j];
      const dab = distance(A.p, B.p);
      if (dab > maxDistance || dab === 0) continue;
      if (has.has(pairKey(A.id, B.id))) continue;
      if (crossesAnyWall(A.p, B.p, walls)) continue;
      let blocked = false;
      for (let k = 0; k < n && !blocked; k++) {
        if (k === i || k === j) continue;
        const C = points[k];
        if (Math.max(distance(A.p, C.p), distance(B.p, C.p)) < dab) {
          // C liegt «dazwischen» – aber nur, wenn A–C und C–B nicht durch eine Wand blockiert sind
          if (!crossesAnyWall(A.p, C.p, walls) && !crossesAnyWall(C.p, B.p, walls)) blocked = true;
        }
      }
      if (!blocked) out.push({ a: A.id, b: B.id });
    }
  }
  return out;
}

export function suggestForPlan(
  plan: Plan,
  locations: Location[],
  connections: Connection[],
  settings: TourSettings,
): ConnectionSuggestion[] {
  const pts = locations
    .filter((l) => l.planId === plan.id && l.position)
    .map((l) => ({ id: l.id, p: l.position! }));
  return suggestConnections(pts, maxDistanceUnits(plan, settings), plan.walls, connections);
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}
