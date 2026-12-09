/**
 * Geometrie für Navigation im Stil von Street View.
 *
 * Konventionen (alle Winkel in Grad):
 *  - Plan-Peilung β: 0° = oben im Plan («Plan-Nord»), im Uhrzeigersinn. y-Achse des Plans zeigt nach unten.
 *  - Bild-Yaw ψ:     0° = Bildmitte, positiv = nach rechts (wie Photo Sphere Viewer).
 *  - Heading-Offset h eines Bildes: Plan-Peilung, in die die Bildmitte zeigt.  ⇒  β = ψ + h
 */
import type { Connection, Location, Plan, PlanScale, Vec2, Wall } from './model';

export const DEG = Math.PI / 180;

/** Winkel auf [0, 360) normieren. */
export function normDeg(a: number): number {
  const r = a % 360;
  const n = r < 0 ? r + 360 : r;
  return n === 360 || Object.is(n, -0) ? 0 : n;
}

/** Winkel auf (-180, 180] normieren. */
export function signedDeg(a: number): number {
  const n = normDeg(a);
  return n > 180 ? n - 360 : n;
}

/** Kürzeste Winkeldifferenz b − a in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  return signedDeg(b - a);
}

/** Plan-Peilung von A nach B (0° = oben, im Uhrzeigersinn). */
export function bearing(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return 0;
  return normDeg(Math.atan2(dx, -dy) / DEG);
}

/** Plan-Peilung → Bild-Yaw für ein Bild mit Heading-Offset h. */
export function bearingToYaw(bearingDeg: number, headingOffset: number): number {
  return normDeg(bearingDeg - headingOffset);
}

/** Bild-Yaw → Plan-Peilung. */
export function yawToBearing(yawDeg: number, headingOffset: number): number {
  return normDeg(yawDeg + headingOffset);
}

/**
 * Blickrichtung beim Wechsel A → B erhalten:
 * gleiche Plan-Peilung, umgerechnet in das Bild-Yaw von B.
 */
export function transferYaw(yawA: number, headingA: number, headingB: number): number {
  return normDeg(yawA + headingA - headingB);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Meter pro Plan-Einheit, oder null ohne Massstab. */
export function metersPerUnit(scale: PlanScale | null | undefined): number | null {
  if (!scale || !(scale.meters > 0)) return null;
  const d = Math.hypot(scale.b[0] - scale.a[0], scale.b[1] - scale.a[1]);
  return d > 0 ? scale.meters / d : null;
}

/** Distanz in Metern (falls Massstab vorhanden), sonst null. */
export function distanceMeters(a: Vec2, b: Vec2, scale: PlanScale | null | undefined): number | null {
  const mpu = metersPerUnit(scale);
  return mpu === null ? null : distance(a, b) * mpu;
}

/**
 * Pfeilgrösse und -abstand nach Distanz: nahe Ziele etwas grösser und näher,
 * ferne etwas kleiner und weiter weg. Ohne Massstab neutral.
 */
export function arrowScaleForDistance(meters: number | null): { scale: number; depth: number } {
  if (meters === null || !isFinite(meters)) return { scale: 1, depth: 1 };
  const t = clamp((meters - 2) / 18, 0, 1); // 2 m → 0, 20 m → 1
  return { scale: round3(1.15 - 0.35 * t), depth: round3(0.9 + 0.6 * t) };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Schneiden sich die Strecken p1–p2 und p3–p4 (echte Kreuzung, Endpunkte zählen mit)? */
export function segmentsIntersect(p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): boolean {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (d1 === 0 && onSegment(p3, p4, p1)) return true;
  if (d2 === 0 && onSegment(p3, p4, p2)) return true;
  if (d3 === 0 && onSegment(p1, p2, p3)) return true;
  if (d4 === 0 && onSegment(p1, p2, p4)) return true;
  return false;
}

function cross(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a: Vec2, b: Vec2, p: Vec2): boolean {
  return Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
}

export function wallToSegment(w: Wall): [Vec2, Vec2] {
  return [{ x: w[0][0], y: w[0][1] }, { x: w[1][0], y: w[1][1] }];
}

export function crossesAnyWall(a: Vec2, b: Vec2, walls: Wall[]): boolean {
  return walls.some((w) => {
    const [p, q] = wallToSegment(w);
    return segmentsIntersect(a, b, p, q);
  });
}

/** Ein ausgehender Pfeil eines Standorts. */
export interface ArrowInfo {
  connectionId: string;
  targetId: string;
  /** Bild-Yaw des Pfeils (Grad) */
  yaw: number;
  /** berechnete Richtung aus dem Plan (ohne Korrektur), null wenn nicht berechenbar */
  computedYaw: number | null;
  overridden: boolean;
  meters: number | null;
}

/**
 * Alle Pfeile eines Standorts. Verbindungen sind immer bidirektional:
 * eine Verbindung {a, b} erzeugt einen Pfeil in a (→ b) und einen in b (→ a).
 */
export function arrowsFor(
  loc: Location,
  locations: Map<string, Location> | Location[],
  connections: Connection[],
  plans: Plan[],
): ArrowInfo[] {
  const byId = locations instanceof Map ? locations : new Map(locations.map((l) => [l.id, l]));
  const plan = plans.find((p) => p.id === loc.planId) ?? null;
  const out: ArrowInfo[] = [];
  for (const c of connections) {
    const targetId = c.a === loc.id ? c.b : c.b === loc.id ? c.a : null;
    if (!targetId || targetId === loc.id) continue;
    const target = byId.get(targetId);
    if (!target) continue;
    const samePlan = loc.planId !== null && loc.planId === target.planId && loc.position && target.position;
    const computedYaw = samePlan ? bearingToYaw(bearing(loc.position!, target.position!), loc.headingOffset) : null;
    const override = c.yawOverride?.[loc.id];
    const overridden = typeof override === 'number' && isFinite(override);
    const yaw = overridden ? normDeg(override) : computedYaw ?? 0;
    const meters = samePlan ? distanceMeters(loc.position!, target.position!, plan?.scale) : null;
    out.push({ connectionId: c.id, targetId, yaw, computedYaw, overridden, meters });
  }
  return out;
}

/**
 * Taste ↑ / W: Pfeil, der am nächsten zur aktuellen Blickrichtung liegt
 * (innerhalb von maxAngle Grad), sonst null.
 */
export function nearestArrow<T extends { yaw: number }>(arrows: T[], viewYaw: number, maxAngle = 90): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const a of arrows) {
    const d = Math.abs(angleDiff(viewYaw, a.yaw));
    if (d < bestD && d <= maxAngle) {
      best = a;
      bestD = d;
    }
  }
  return best;
}
