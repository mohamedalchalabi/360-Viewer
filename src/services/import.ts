/**
 * Bilder laden: prüfen, Metadaten lesen, im Worker verkleinern, in IndexedDB ablegen,
 * als Standort in den Rundgang einfügen.
 */
import { newId } from '../core/ids';
import type { Location } from '../core/model';
import { compareByCaptureThenName } from '../core/tour';
import type { TourStore } from '../store/store';
import { putFile } from './db';
import { maxPanoramaWidth } from './device';
import { isEquirectangular, readImageMeta } from './image-meta';
import { resizeImage } from './resizer';

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const THUMB_SIZE = { width: 480, height: 240 };

export type ImportStatus = 'wartet' | 'läuft' | 'fertig' | 'fehler';
export interface ImportJob {
  key: number;
  fileName: string;
  status: ImportStatus;
  progress: number;
  warning: string | null;
  error: string | null;
  locationId: string | null;
}

type JobListener = (jobs: ImportJob[]) => void;

export class ImportQueue {
  jobs: ImportJob[] = [];
  private listeners = new Set<JobListener>();
  private key = 1;

  constructor(private readonly store: TourStore) {}

  subscribe(fn: JobListener): () => void {
    this.listeners.add(fn);
    fn(this.jobs);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l(this.jobs);
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => j.status === 'läuft' || j.status === 'wartet' || (j.status === 'fertig' && j.warning));
    this.emit();
  }

  dismiss(key: number) {
    this.jobs = this.jobs.filter((j) => j.key !== key);
    this.emit();
  }

  get busy(): boolean {
    return this.jobs.some((j) => j.status === 'läuft' || j.status === 'wartet');
  }

  /** Dateien hinzufügen. Liefert die IDs der neuen Standorte. */
  async addFiles(files: File[]): Promise<string[]> {
    const tourId = this.store.current.id;
    const accepted: { file: File; job: ImportJob }[] = [];
    for (const file of files) {
      const job: ImportJob = { key: this.key++, fileName: file.name, status: 'wartet', progress: 0, warning: null, error: null, locationId: null };
      if (!ACCEPTED_TYPES.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        job.status = 'fehler';
        job.error = 'Format nicht unterstützt (nur JPG, PNG, WebP).';
      } else {
        accepted.push({ file, job });
      }
      this.jobs.push(job);
    }
    this.emit();

    const maxWidth = maxPanoramaWidth();
    const created: Location[] = [];
    await Promise.all(
      accepted.map(async ({ file, job }) => {
        try {
          const meta = await readImageMeta(file);
          job.status = 'läuft';
          job.progress = 2;
          this.emit();
          const r = await resizeImage({
            blob: file,
            maxWidth,
            thumb: THUMB_SIZE,
            quality: 0.88,
            srcWidth: meta.width,
            srcHeight: meta.height,
            onProgress: (p) => {
              job.progress = Math.max(job.progress, p * 0.95);
              this.emit();
            },
          });
          if (!isEquirectangular(r.srcWidth, r.srcHeight)) {
            job.warning = `Seitenverhältnis ${r.srcWidth}×${r.srcHeight} ist nicht 2:1 – vermutlich kein 360°-Foto. Die Darstellung kann verzerrt sein.`;
          }
          const id = newId('s');
          const image = `images/${id}.jpg`;
          const thumb = `thumbs/${id}.jpg`;
          await putFile(tourId, image, r.image);
          await putFile(tourId, thumb, r.thumb!);
          const title = file.name.replace(/\.[^.]+$/, '');
          created.push({
            id,
            slug: null,
            title,
            image,
            thumb,
            imageWidth: r.width,
            imageHeight: r.height,
            source: { fileName: file.name, width: r.srcWidth, height: r.srcHeight, capturedAt: meta.capturedAt, poseHeading: meta.poseHeading },
            planId: null,
            position: null,
            headingOffset: meta.poseHeading ?? 0,
            startView: null,
            hotspots: [],
            order: 0,
          });
          job.locationId = id;
          job.status = 'fertig';
          job.progress = 100;
        } catch (e) {
          job.status = 'fehler';
          job.error = `Konnte nicht verarbeitet werden: ${e instanceof Error ? e.message : e}`;
        }
        this.emit();
      }),
    );

    if (created.length && this.store.isOpen && this.store.current.id === tourId) {
      this.store.update((t) => {
        t.locations.push(...created);
        t.locations.sort(compareByCaptureThenName);
        t.locations.forEach((l, i) => (l.order = i));
        if (!t.startLocationId) t.startLocationId = t.locations[0].id;
      });
    }
    return created.map((l) => l.id);
  }
}
