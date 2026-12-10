/**
 * Zentraler Zustand eines geöffneten Rundgangs.
 * Änderungen laufen über update(); jede Änderung erzeugt einen neuen TourDoc (immutable),
 * landet im Undo-Stapel und wird (entprellt) in IndexedDB gespeichert.
 */
import type { Connection, Hotspot, Location, Plan, TourDoc } from '../core/model';
import { History } from './history';

export type ChangeListener = (tour: TourDoc, prev: TourDoc | null, source: ChangeSource, origin?: string) => void;
export type ChangeSource = 'edit' | 'undo' | 'redo' | 'load';

export interface UpdateOptions {
  /** fasst schnelle Folgeänderungen (Schieberegler, Drag) zu einem Undo-Schritt zusammen */
  coalesce?: string;
  /** nicht in den Undo-Stapel (z. B. technische Felder) */
  skipHistory?: boolean;
  /** Herkunft (z. B. Panel-Name), damit ein Panel seine eigene Änderung nicht neu zeichnet */
  origin?: string;
}

export class TourStore {
  private tour: TourDoc | null = null;
  private listeners = new Set<ChangeListener>();
  readonly history = new History<TourDoc>(100);

  /** true, sobald ein Rundgang geladen ist */
  get loaded(): boolean {
    return !!this.tour;
  }

  get current(): TourDoc {
    if (!this.tour) throw new Error('Kein Rundgang geöffnet');
    return this.tour;
  }

  get isOpen(): boolean {
    return this.tour !== null;
  }

  load(tour: TourDoc): void {
    const prev = this.tour;
    this.tour = tour;
    this.history.clear();
    this.emit(prev, 'load');
  }

  close(): void {
    this.tour = null;
    this.history.clear();
  }

  subscribe(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Änderung anwenden. fn erhält eine tiefe Kopie und darf sie direkt verändern. */
  update(fn: (draft: TourDoc) => void, opts: UpdateOptions = {}): void {
    const prev = this.current;
    const draft = structuredClone(prev);
    fn(draft);
    draft.updatedAt = new Date().toISOString();
    if (!opts.skipHistory) this.history.record(prev, opts.coalesce);
    this.tour = draft;
    this.emit(prev, 'edit', opts.origin);
  }

  undo(): boolean {
    const prev = this.current;
    const t = this.history.undo(prev);
    if (!t) return false;
    this.tour = t;
    this.emit(prev, 'undo');
    return true;
  }

  redo(): boolean {
    const prev = this.current;
    const t = this.history.redo(prev);
    if (!t) return false;
    this.tour = t;
    this.emit(prev, 'redo');
    return true;
  }

  private emit(prev: TourDoc | null, source: ChangeSource, origin?: string): void {
    for (const l of this.listeners) l(this.tour!, prev, source, origin);
  }

  // ---- bequeme Abfragen ----
  location(id: string | null | undefined): Location | undefined {
    return id ? this.tour?.locations.find((l) => l.id === id) : undefined;
  }
  plan(id: string | null | undefined): Plan | undefined {
    return id ? this.tour?.plans.find((p) => p.id === id) : undefined;
  }
  connection(id: string): Connection | undefined {
    return this.tour?.connections.find((c) => c.id === id);
  }
  hotspot(locId: string, hsId: string): Hotspot | undefined {
    return this.location(locId)?.hotspots.find((h) => h.id === hsId);
  }
}

export function findLoc(t: TourDoc, id: string): Location {
  const l = t.locations.find((x) => x.id === id);
  if (!l) throw new Error(`Standort ${id} nicht gefunden`);
  return l;
}
