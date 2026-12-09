/**
 * Datenmodell eines Rundgangs (entspricht tour.json, siehe docs/tour.schema.json).
 * Alle Winkel in Grad. Plan-Koordinaten in «Plan-Einheiten» (= Pixel des Grundrisses).
 */

export const TOUR_FORMAT = 'rundgang-tour';
export const TOUR_VERSION = 1;

export type Vec2 = { x: number; y: number };

export interface ViewPosition {
  /** Bild-Yaw in Grad (0 = Bildmitte, positiv = nach rechts) */
  yaw: number;
  /** Neigung in Grad (positiv = nach oben) */
  pitch: number;
  /** Zoom 0–100 (Photo Sphere Viewer) */
  zoom?: number;
}

export interface PlanScale {
  a: [number, number];
  b: [number, number];
  meters: number;
}

export type Wall = [[number, number], [number, number]];

export interface Plan {
  id: string;
  title: string;
  /** Pfad im Projekt (z. B. "plans/p_ug.png") oder null für leere Fläche */
  image: string | null;
  width: number;
  height: number;
  scale: PlanScale | null;
  walls: Wall[];
}

export interface Hotspot {
  id: string;
  yaw: number;
  pitch: number;
  title: string;
  text: string;
  link: string | null;
}

export interface SourceInfo {
  fileName: string;
  width: number;
  height: number;
  capturedAt: string | null;
  poseHeading: number | null;
}

export interface Location {
  id: string;
  slug: string | null;
  title: string;
  image: string;
  thumb: string;
  /** Breite/Höhe der gespeicherten Viewer-Version */
  imageWidth: number;
  imageHeight: number;
  source: SourceInfo;
  planId: string | null;
  position: Vec2 | null;
  /** Plan-Peilung (Grad), in die die Bildmitte (Yaw 0) zeigt */
  headingOffset: number;
  startView: ViewPosition | null;
  hotspots: Hotspot[];
  order: number;
}

export interface Connection {
  id: string;
  a: string;
  b: string;
  /** Korrektur der Pfeilrichtung: Bild-Yaw (Grad) pro Ausgangs-Standort */
  yawOverride: Record<string, number>;
  /** durch «Auto-Verbinden» erzeugt */
  auto: boolean;
}

export interface TourSettings {
  autoConnectMaxMeters: number;
  /** Fallback ohne Massstab: max. Distanz in % der Plan-Diagonale */
  autoConnectMaxPercent: number;
  transitionMs: number;
  autorotate: boolean;
}

export interface TourDoc {
  format: typeof TOUR_FORMAT;
  version: number;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  startLocationId: string | null;
  plans: Plan[];
  locations: Location[];
  connections: Connection[];
  settings: TourSettings;
}

export const DEFAULT_SETTINGS: TourSettings = {
  autoConnectMaxMeters: 8,
  autoConnectMaxPercent: 25,
  transitionMs: 500,
  autorotate: false,
};

export const DEFAULT_PLAN_SIZE = { width: 2000, height: 1400 };
