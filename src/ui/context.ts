import type { ImageCache } from '../services/image-cache';
import type { ImportQueue } from '../services/import';
import type { TourStore } from '../store/store';
import type { ViewerShell } from '../viewer/viewer-shell';

export type TabId = 'standorte' | 'plan' | 'standort';

/** Gemeinsamer Zugriff der Editor-Panels. */
export interface EditorCtx {
  store: TourStore;
  images: ImageCache;
  shell: ViewerShell;
  queue: ImportQueue;
  currentId(): string | null;
  goTo(id: string): void;
  selectTab(t: TabId): void;
  pickFiles(): void;
  startHotspotPlacement(moveId?: string): void;
  editHotspot(locId: string, hsId: string): Promise<void>;
  deleteLocation(id: string): Promise<void>;
  /** Plan-Panel: Platzier-Werkzeug für einen Standort aktivieren */
  placeLocation(id: string): void;
}
