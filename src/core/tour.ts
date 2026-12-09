/** Reine Hilfsfunktionen zum Erzeugen/Prüfen/Sortieren eines TourDoc. */
import { newId } from './ids';
import { DEFAULT_PLAN_SIZE, DEFAULT_SETTINGS, TOUR_FORMAT, TOUR_VERSION, type Location, type Plan, type TourDoc } from './model';
import { pairKey } from './autoconnect';

export function createTour(title = 'Neuer Rundgang'): TourDoc {
  const now = new Date().toISOString();
  return {
    format: TOUR_FORMAT,
    version: TOUR_VERSION,
    id: newId('t'),
    title,
    createdAt: now,
    updatedAt: now,
    startLocationId: null,
    plans: [createPlan('Erdgeschoss')],
    locations: [],
    connections: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function createPlan(title: string): Plan {
  return { id: newId('p'), title, image: null, ...DEFAULT_PLAN_SIZE, scale: null, walls: [] };
}

/** Sortierung: Aufnahmezeit, danach Dateiname (natürlich, «IMG_2» < «IMG_10»). */
export function compareByCaptureThenName(a: Location, b: Location): number {
  const ta = a.source.capturedAt ? Date.parse(a.source.capturedAt) : NaN;
  const tb = b.source.capturedAt ? Date.parse(b.source.capturedAt) : NaN;
  const ha = !isNaN(ta);
  const hb = !isNaN(tb);
  if (ha && hb && ta !== tb) return ta - tb;
  if (ha !== hb) return ha ? -1 : 1;
  return a.source.fileName.localeCompare(b.source.fileName, 'de-CH', { numeric: true, sensitivity: 'base' });
}

export function sortedLocations(tour: TourDoc): Location[] {
  return [...tour.locations].sort((a, b) => a.order - b.order);
}

export function hasConnection(tour: TourDoc, a: string, b: string): boolean {
  const k = pairKey(a, b);
  return tour.connections.some((c) => pairKey(c.a, c.b) === k);
}

/** Alle in tour.json referenzierten Dateien (für Export und Aufräumen). */
export function referencedFiles(tour: TourDoc): string[] {
  const files = new Set<string>();
  for (const l of tour.locations) {
    files.add(l.image);
    files.add(l.thumb);
  }
  for (const p of tour.plans) if (p.image) files.add(p.image);
  return [...files];
}

/**
 * Daten aus älteren oder fremden Versionen auf den aktuellen Stand bringen
 * und offensichtliche Fehler korrigieren. Wirft bei unbrauchbaren Daten.
 */
export function migrateTour(raw: unknown): TourDoc {
  if (!raw || typeof raw !== 'object') throw new Error('tour.json ist leer oder ungültig.');
  const t = raw as Partial<TourDoc> & Record<string, unknown>;
  if (t.format !== TOUR_FORMAT) throw new Error('Diese Datei ist kein Rundgang (Feld «format» fehlt).');
  if (typeof t.version !== 'number') throw new Error('tour.json hat kein Versionsfeld.');
  if (t.version > TOUR_VERSION) {
    throw new Error(`Dieser Rundgang stammt aus einer neueren Programmversion (v${t.version}). Bitte Programm aktualisieren.`);
  }
  const tour: TourDoc = {
    ...createTour(),
    ...(t as TourDoc),
    settings: { ...DEFAULT_SETTINGS, ...(t.settings ?? {}) },
  };
  tour.plans = (tour.plans ?? []).map((p) => Object.assign({ walls: [], scale: null, image: null }, p));
  if (!tour.plans.length) tour.plans = [createPlan('Erdgeschoss')];
  const ids = new Set<string>();
  tour.locations = (tour.locations ?? []).map((l, i) => {
    ids.add(l.id);
    return Object.assign({ hotspots: [], startView: null, slug: null, planId: null, position: null, headingOffset: 0, order: i }, l);
  });
  const seen = new Set<string>();
  tour.connections = (tour.connections ?? [])
    .filter((c) => ids.has(c.a) && ids.has(c.b) && c.a !== c.b)
    .filter((c) => {
      const k = pairKey(c.a, c.b);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((c) => Object.assign({ yawOverride: {}, auto: false }, c));
  if (tour.startLocationId && !ids.has(tour.startLocationId)) tour.startLocationId = null;
  tour.version = TOUR_VERSION;
  return tour;
}
