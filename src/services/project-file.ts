/**
 * Projektdatei (.zip) auf dem PC bzw. einem Netzlaufwerk.
 *
 * In Chrome/Edge wird die File System Access API genutzt: Beim ersten «Speichern» wählt man
 * Ort und Namen, danach überschreibt «Speichern» (Strg+S) dieselbe Datei ohne Nachfrage.
 * In anderen Browsern wird die .zip heruntergeladen (Ordner «Downloads»).
 * Auch hier verlässt nichts das Gerät – die Datei wird lokal geschrieben.
 */
import type { TourDoc } from '../core/model';
import { getFileLink, setFileLink, type FileLink } from './db';
import { downloadBlob, exportTourZip, safeFileName, type Progress } from './zip';

interface PickerType {
  description: string;
  accept: Record<string, string[]>;
}
type SavePicker = (o: { suggestedName?: string; types?: PickerType[]; id?: string; startIn?: FileSystemHandle | string }) => Promise<FileSystemFileHandle>;
type OpenPicker = (o: { types?: PickerType[]; id?: string; multiple?: boolean; excludeAcceptAllOption?: boolean }) => Promise<FileSystemFileHandle[]>;
type PermHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'readwrite' | 'read' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'readwrite' | 'read' }) => Promise<PermissionState>;
  createWritable?: () => Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }>;
};

const ZIP_TYPE: PickerType = { description: 'Rundgang-Projekt (.zip)', accept: { 'application/zip': ['.zip'] } };
const PICKER_ID = 'rundgang-projekt';

const w = window as unknown as { showSaveFilePicker?: SavePicker; showOpenFilePicker?: OpenPicker };

/** true, wenn der Browser direkt in eine gewählte Datei schreiben kann (Chrome, Edge). */
export function canWriteFiles(): boolean {
  return typeof w.showSaveFilePicker === 'function';
}

export function canOpenWithHandle(): boolean {
  return typeof w.showOpenFilePicker === 'function';
}

export type SaveResult = { kind: 'file' | 'download'; name: string; size: number } | null;

async function ensureWritable(handle: PermHandle): Promise<boolean> {
  try {
    const opts = { mode: 'readwrite' as const };
    if ((await handle.queryPermission?.(opts)) === 'granted') return true;
    return (await handle.requestPermission?.(opts)) === 'granted';
  } catch {
    return false;
  }
}

/**
 * Speichert den Rundgang als Projektdatei.
 * @param saveAs immer nach Ort/Name fragen («Speichern unter …»)
 * @returns null, wenn der Benutzer abgebrochen hat
 */
export async function saveProjectFile(tour: TourDoc, saveAs: boolean, onProgress?: Progress, beforeWrite?: () => void): Promise<SaveResult> {
  const link = await getFileLink(tour.id);
  let handle: PermHandle | undefined = !saveAs ? (link?.handle as PermHandle | undefined) : undefined;
  if (handle && !(await ensureWritable(handle))) handle = undefined;

  if (!handle && canWriteFiles()) {
    try {
      handle = (await w.showSaveFilePicker!({
        suggestedName: link?.name ?? `${safeFileName(tour.title)}.zip`,
        types: [ZIP_TYPE],
        id: PICKER_ID,
        ...(link?.handle ? { startIn: link.handle } : {}),
      })) as PermHandle;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return null;
      throw e;
    }
  }

  beforeWrite?.();
  const snapshot = tour;
  const blob = await exportTourZip(snapshot, onProgress);

  if (handle?.createWritable) {
    const out = await handle.createWritable();
    await out.write(blob);
    await out.close(); // erst jetzt wird die alte Datei ersetzt → kein halbes Zip bei Abbruch
    await remember(snapshot, { name: handle.name, handle });
    return { kind: 'file', name: handle.name, size: blob.size };
  }

  const name = `${safeFileName(tour.title)}.zip`;
  downloadBlob(blob, name);
  await remember(snapshot, { name });
  return { kind: 'download', name, size: blob.size };
}

async function remember(tour: TourDoc, l: Pick<FileLink, 'name' | 'handle'>): Promise<void> {
  await setFileLink(tour.id, { ...l, savedAt: new Date().toISOString(), tourUpdatedAt: tour.updatedAt });
}

/** Verknüpft einen geöffneten Rundgang mit der Datei, aus der er stammt. */
export async function linkOpenedFile(tour: TourDoc, name: string, handle?: FileSystemFileHandle): Promise<void> {
  await remember(tour, { name, handle });
}

/**
 * Lässt eine Projektdatei auswählen. In Chrome/Edge mit Handle, damit «Speichern»
 * später wieder in dieselbe Datei schreibt.
 */
export async function pickProjectFile(): Promise<{ file: File; handle?: FileSystemFileHandle } | null> {
  if (canOpenWithHandle()) {
    try {
      const [handle] = await w.showOpenFilePicker!({ types: [ZIP_TYPE], id: PICKER_ID, multiple: false });
      return { file: await handle.getFile(), handle };
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return null;
      // z. B. in eingebetteten Frames nicht erlaubt → klassische Auswahl
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      resolve(f ? { file: f } : null);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Status der Projektdatei für die Anzeige. */
export function fileStatus(tour: TourDoc, link: FileLink | undefined): { dirty: boolean; text: string } {
  if (!link) return { dirty: true, text: 'Noch nicht als Datei gespeichert' };
  const dirty = link.tourUpdatedAt !== tour.updatedAt;
  const when = new Date(link.savedAt).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' });
  return dirty
    ? { dirty, text: `Ungesicherte Änderungen (Datei «${link.name}»)` }
    : { dirty, text: `Gespeichert in «${link.name}», ${when}` };
}
