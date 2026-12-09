import { describe, expect, it } from 'vitest';
import {
  angleDiff, arrowScaleForDistance, arrowsFor, bearing, bearingToYaw, distanceMeters, metersPerUnit,
  nearestArrow, normDeg, segmentsIntersect, signedDeg, transferYaw, yawToBearing,
} from '../src/core/geo';
import type { Connection, Location, Plan } from '../src/core/model';

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('Winkel normieren', () => {
  it('normDeg', () => {
    expect(normDeg(0)).toBe(0);
    expect(normDeg(360)).toBe(0);
    expect(normDeg(-90)).toBe(270);
    expect(normDeg(725)).toBe(5);
    expect(normDeg(-0)).toBe(0);
  });
  it('signedDeg / angleDiff', () => {
    expect(signedDeg(270)).toBe(-90);
    expect(signedDeg(180)).toBe(180);
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(10, 350)).toBe(-20);
  });
});

describe('Peilung im Plan (0° = oben, im Uhrzeigersinn, y nach unten)', () => {
  const o = { x: 100, y: 100 };
  it('Hauptrichtungen', () => {
    close(bearing(o, { x: 100, y: 0 }), 0); // oben = Nord
    close(bearing(o, { x: 200, y: 100 }), 90); // rechts = Ost
    close(bearing(o, { x: 100, y: 200 }), 180); // unten = Süd
    close(bearing(o, { x: 0, y: 100 }), 270); // links = West
    close(bearing(o, { x: 200, y: 0 }), 45);
  });
  it('Gegenrichtung unterscheidet sich um 180°', () => {
    const a = { x: 12, y: 40 };
    const b = { x: 87, y: -3 };
    close(normDeg(bearing(b, a) - bearing(a, b)), 180);
  });
  it('gleicher Punkt → 0', () => expect(bearing(o, o)).toBe(0));
});

describe('Heading-Offset', () => {
  it('Pfeil-Yaw = Peilung − Heading-Offset', () => {
    expect(bearingToYaw(90, 0)).toBe(90);
    expect(bearingToYaw(90, 90)).toBe(0); // Bildmitte zeigt nach Osten → Ziel im Osten liegt in der Bildmitte
    expect(bearingToYaw(10, 30)).toBe(340);
  });
  it('yawToBearing ist die Umkehrung', () => {
    for (const h of [0, 17.5, 123, 359]) {
      for (const y of [0, 45, 181, 300]) close(bearingToYaw(yawToBearing(y, h), h), normDeg(y));
    }
  });
});

describe('Blickrichtung beim Übergang', () => {
  it('Wer nach Osten schaut, schaut im Zielbild weiter nach Osten', () => {
    const hA = 30; // Bildmitte A zeigt auf 30°
    const hB = 200; // Bildmitte B zeigt auf 200°
    const yawA = bearingToYaw(90, hA); // in A nach Osten schauen
    const yawB = transferYaw(yawA, hA, hB);
    close(yawToBearing(yawB, hB), 90);
  });
  it('A → B → A ergibt wieder die ursprüngliche Blickrichtung', () => {
    for (const [hA, hB, yaw] of [[0, 0, 12], [30, 200, 77], [359, 1, 180], [123.4, 287.9, 333.3]]) {
      const yB = transferYaw(yaw, hA, hB);
      const back = transferYaw(yB, hB, hA);
      close(back, normDeg(yaw));
    }
  });
});

describe('Massstab und Distanz', () => {
  it('Meter pro Plan-Einheit', () => {
    close(metersPerUnit({ a: [0, 0], b: [200, 0], meters: 10 })!, 0.05);
    expect(metersPerUnit(null)).toBeNull();
    expect(metersPerUnit({ a: [0, 0], b: [0, 0], meters: 10 })).toBeNull();
  });
  it('Distanz in m', () => {
    close(distanceMeters({ x: 0, y: 0 }, { x: 30, y: 40 }, { a: [0, 0], b: [100, 0], meters: 10 })!, 5);
  });
  it('Pfeil-Skalierung: nah grösser, fern kleiner und weiter weg', () => {
    const near = arrowScaleForDistance(1);
    const far = arrowScaleForDistance(30);
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.depth).toBeLessThan(far.depth);
    expect(arrowScaleForDistance(null)).toEqual({ scale: 1, depth: 1 });
  });
});

describe('Strecken-Schnitt (Wände)', () => {
  it('Kreuzung', () => expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true));
  it('parallel', () => expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 1 }, { x: 10, y: 1 })).toBe(false));
  it('knapp daneben', () => expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 5, y: -1 }, { x: 5, y: 1 })).toBe(false));
});

function loc(id: string, x: number, y: number, h = 0, planId = 'p'): Location {
  return {
    id, slug: null, title: id, image: '', thumb: '', imageWidth: 2, imageHeight: 1,
    source: { fileName: id, width: 2, height: 1, capturedAt: null, poseHeading: null },
    planId, position: { x, y }, headingOffset: h, startView: null, hotspots: [], order: 0,
  };
}

describe('Pfeile aus Verbindungen', () => {
  const plan: Plan = { id: 'p', title: 'P', image: null, width: 100, height: 100, scale: { a: [0, 0], b: [10, 0], meters: 1 }, walls: [] };
  const A = loc('A', 0, 0, 0);
  const B = loc('B', 10, 0, 90);
  const conns: Connection[] = [{ id: 'c', a: 'A', b: 'B', yawOverride: {}, auto: false }];

  it('eine Verbindung erzeugt Pfeile in beide Richtungen', () => {
    const fromA = arrowsFor(A, [A, B], conns, [plan]);
    const fromB = arrowsFor(B, [A, B], conns, [plan]);
    expect(fromA).toHaveLength(1);
    expect(fromB).toHaveLength(1);
    expect(fromA[0].targetId).toBe('B');
    expect(fromB[0].targetId).toBe('A');
    close(fromA[0].yaw, 90); // B liegt östlich, A-Bildmitte zeigt nach Norden
    close(fromB[0].yaw, 180); // A liegt westlich (270°), B-Bildmitte zeigt nach Osten (90°)
    close(fromA[0].meters!, 1);
  });
  it('Korrektur (yaw-Override) gilt nur in eine Richtung', () => {
    const c2: Connection[] = [{ ...conns[0], yawOverride: { A: 100 } }];
    expect(arrowsFor(A, [A, B], c2, [plan])[0]).toMatchObject({ yaw: 100, overridden: true });
    expect(arrowsFor(B, [A, B], c2, [plan])[0].overridden).toBe(false);
  });
  it('Standort auf anderem Plan: Richtung nicht berechenbar', () => {
    const C = loc('C', 5, 5, 0, 'other');
    const arrows = arrowsFor(A, [A, C], [{ id: 'x', a: 'A', b: 'C', yawOverride: {}, auto: false }], [plan]);
    expect(arrows[0].computedYaw).toBeNull();
  });
  it('Taste ↑: nächster Pfeil zur Blickrichtung', () => {
    const arrows = [{ yaw: 10 }, { yaw: 100 }, { yaw: 200 }];
    expect(nearestArrow(arrows, 350)).toEqual({ yaw: 10 });
    expect(nearestArrow(arrows, 150)).toEqual({ yaw: 100 });
    expect(nearestArrow([{ yaw: 180 }], 0)).toBeNull();
  });
});
