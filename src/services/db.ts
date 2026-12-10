/**
 * Lokale Speicherung in IndexedDB. Nichts verlässt das Gerät.
 *  - "tours": TourDoc je Rundgang (Schlüssel = tour.id)
 *  - "files": Bilder als Blob (Schlüssel = "<tourId>/<pfad>")
 *  - "links": Verknüpfung eines Rundgangs mit seiner Projektdatei (.zip) auf dem PC
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { TourDoc } from '../core/model';
import { referencedFiles } from '../core/tour';

/** Wo und wann ein Rundgang zuletzt als Projektdatei gespeichert bzw. geöffnet wurde. */
export interface FileLink {
  /** Dateiname, z. B. «Technikzentrale UG.zip» */
  name: string;
  /** Datei-Handle (nur Chrome/Edge) – erlaubt «Speichern» ohne erneute Dateiauswahl */
  handle?: FileSystemFileHandle;
  /** Zeitpunkt des Speicherns */
  savedAt: string;
  /** tour.updatedAt, das in der Datei steht → ungesicherte Änderungen erkennen */
  tourUpdatedAt: string;
}

interface RundgangDB extends DBSchema {
  tours: { key: string; value: TourDoc };
  files: { key: string; value: Blob };
  links: { key: string; value: FileLink };
}

let dbPromise: Promise<IDBPDatabase<RundgangDB>> | null = null;

/**
 * Rückmeldungen an die Oberfläche, wenn ein anderer Tab die Datenbank blockiert.
 * Unter file:// teilen sich ALLE lokal geöffneten HTML-Dateien denselben Speicher – eine ältere
 * rundgang.html in einem anderen Tab verhindert dann die Aktualisierung der Datenbank.
 */
export const dbEvents = {
  /** Diese Seite wartet, weil ein anderer Tab (ältere Version) die Datenbank offen hält. */
  onBlocked: () => {},
  /** Die Datenbank ist jetzt bereit (nach onBlocked). */
  onReady: () => {},
  /** Ein anderer Tab (neuere Version) möchte die Datenbank aktualisieren; wir haben sie geschlossen. */
  onVersionChange: () => {},
};

export function db(): Promise<IDBPDatabase<RundgangDB>> {
  if (!dbPromise) {
    dbPromise = openDB<RundgangDB>('rundgang', 2, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('tours');
          d.createObjectStore('files');
        }
        if (oldVersion < 2) d.createObjectStore('links');
      },
      blocked() {
        dbEvents.onBlocked();
      },
      blocking() {
        // Neuere Version in einem anderen Tab: Verbindung freigeben, damit sie nicht hängen bleibt
        void dbPromise?.then((d) => d.close());
        dbPromise = null;
        dbEvents.onVersionChange();
      },
      terminated() {
        dbPromise = null;
      },
    });
    const p = dbPromise;
    p.then(
      () => dbEvents.onReady(),
      () => {
        if (dbPromise === p) dbPromise = null;
      },
    );
  }
  return dbPromise;
}

/** Bittet den Browser, die Daten nicht bei Speicherknappheit zu löschen. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}

export async function listTours(): Promise<TourDoc[]> {
  const all = await (await db()).getAll('tours');
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getTour(id: string): Promise<TourDoc | undefined> {
  return (await db()).get('tours', id);
}

export async function saveTour(t: TourDoc): Promise<void> {
  await (await db()).put('tours', t, t.id);
}

export async function putFile(tourId: string, path: string, blob: Blob): Promise<void> {
  await (await db()).put('files', blob, `${tourId}/${path}`);
}

export async function getFile(tourId: string, path: string): Promise<Blob | undefined> {
  return (await db()).get('files', `${tourId}/${path}`);
}

export async function deleteTour(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['tours', 'files', 'links'], 'readwrite');
  await tx.objectStore('tours').delete(id);
  await tx.objectStore('links').delete(id);
  const range = IDBKeyRange.bound(`${id}/`, `${id}/￿`);
  let cursor = await tx.objectStore('files').openCursor(range);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

/** Alle Dateipfade eines Rundgangs in der Datenbank. */
export async function listFilePaths(tourId: string): Promise<string[]> {
  const keys = await (await db()).getAllKeys('files', IDBKeyRange.bound(`${tourId}/`, `${tourId}/￿`));
  return keys.map((k) => k.slice(tourId.length + 1));
}

/**
 * Entfernt Dateien, die nicht mehr referenziert sind (z. B. nach dem Löschen eines Standorts).
 * Wird nur beim Öffnen eines Rundgangs ausgeführt, damit Rückgängig-Machen im laufenden Betrieb funktioniert.
 */
export async function collectGarbage(t: TourDoc): Promise<number> {
  const keep = new Set(referencedFiles(t));
  const paths = await listFilePaths(t.id);
  const d = await db();
  let n = 0;
  for (const p of paths) {
    if (!keep.has(p)) {
      await d.delete('files', `${t.id}/${p}`);
      n++;
    }
  }
  return n;
}

/** Findet den Rundgang, der einen Standort mit dieser ID oder diesem Slug enthält (für Deep-Links). */
export async function findTourByLocation(idOrSlug: string): Promise<{ tour: TourDoc; locationId: string } | null> {
  for (const t of await listTours()) {
    const l = t.locations.find((x) => x.id === idOrSlug || x.slug === idOrSlug);
    if (l) return { tour: t, locationId: l.id };
  }
  return null;
}

export async function getFileLink(tourId: string): Promise<FileLink | undefined> {
  return (await db()).get('links', tourId);
}

export async function setFileLink(tourId: string, link: FileLink): Promise<void> {
  const d = await db();
  try {
    await d.put('links', link, tourId);
  } catch {
    // Handle nicht speicherbar (z. B. ältere Browser) → nur Name und Zeitpunkt merken
    const { handle: _h, ...rest } = link;
    await d.put('links', rest, tourId);
  }
}

export async function deleteFileLink(tourId: string): Promise<void> {
  await (await db()).delete('links', tourId);
}
