/**
 * Export/Import als .zip (tour.json + images/ + thumbs/ + plans/) und Viewer-Paket.
 * Alles passiert im Browser; die Daten werden gestreamt, damit auch 50+ Bilder gehen.
 */
import { Unzip, UnzipInflate, UnzipPassThrough, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { TourDoc } from '../core/model';
import { migrateTour, referencedFiles } from '../core/tour';
import { getFile, putFile, saveTour } from './db';
import { newId } from '../core/ids';

export type Progress = (done: number, total: number, label: string) => void;

interface ZipEntry {
  path: string;
  data: () => Promise<Uint8Array>;
  compress: boolean;
}

async function buildZip(entries: ZipEntry[], onProgress?: Progress): Promise<Blob> {
  const chunks: Uint8Array[] = [];
  let error: Error | null = null;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const zip = new Zip((err, chunk, final) => {
    if (err) error = err;
    else chunks.push(chunk);
    if (final) resolveDone();
  });
  let i = 0;
  for (const e of entries) {
    onProgress?.(i++, entries.length, e.path);
    const bytes = await e.data();
    const f = e.compress ? new ZipDeflate(e.path, { level: 6 }) : new ZipPassThrough(e.path);
    zip.add(f);
    f.push(bytes, true);
    if (error) throw error;
  }
  zip.end();
  await done;
  if (error) throw error;
  onProgress?.(entries.length, entries.length, 'fertig');
  return new Blob(chunks as BlobPart[], { type: 'application/zip' });
}

const enc = new TextEncoder();

function tourEntries(tour: TourDoc): ZipEntry[] {
  const files = referencedFiles(tour);
  return files.map((path) => ({
    path,
    compress: false, // JPEG/PNG sind schon komprimiert
    data: async () => {
      const b = await getFile(tour.id, path);
      if (!b) throw new Error(`Datei fehlt in der Datenbank: ${path}`);
      return new Uint8Array(await b.arrayBuffer());
    },
  }));
}

/** Projekt-Export: tour.json + alle Bilder. */
export async function exportTourZip(tour: TourDoc, onProgress?: Progress): Promise<Blob> {
  const json = JSON.stringify(tour, null, 2);
  return buildZip([{ path: 'tour.json', compress: true, data: async () => enc.encode(json) }, ...tourEntries(tour)], onProgress);
}

/** Viewer-Paket: index.html (nur Ansehen) + tour.json + Bilder. */
export async function exportViewerZip(tour: TourDoc, template: string, onProgress?: Progress): Promise<Blob> {
  const files = viewerPackageFiles(tour, template);
  return buildZip(
    [
      { path: 'index.html', compress: true, data: async () => enc.encode(files.html) },
      { path: 'tour.json', compress: true, data: async () => enc.encode(files.json) },
      ...tourEntries(tour),
    ],
    onProgress,
  );
}

export function viewerPackageFiles(tour: TourDoc, template: string): { html: string; json: string } {
  const json = JSON.stringify(tour, null, 2);
  // Daten zusätzlich einbetten: Seite startet ohne zusätzlichen Request; «</» wird maskiert
  const inline = JSON.stringify(tour).replace(/</g, '\\u003c');
  const marker = '<script type="application/json" id="rg-tour-data">null</script>';
  if (!template.includes(marker)) throw new Error('Viewer-Vorlage ist ungültig (Platzhalter fehlt).');
  const title = tour.title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'));
  const html = template
    .replace(marker, `<script type="application/json" id="rg-tour-data">${inline}</script>`)
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  return { html, json };
}

/** Viewer-Paket direkt in einen Ordner schreiben (Chrome/Edge: File System Access API). */
export async function writeViewerFolder(tour: TourDoc, template: string, dir: FileSystemDirectoryHandle, onProgress?: Progress): Promise<void> {
  const files = viewerPackageFiles(tour, template);
  const write = async (path: string, data: Blob | string) => {
    const parts = path.split('/');
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  };
  const paths = referencedFiles(tour);
  const total = paths.length + 2;
  onProgress?.(0, total, 'index.html');
  await write('index.html', files.html);
  await write('tour.json', files.json);
  let i = 2;
  for (const p of paths) {
    onProgress?.(i++, total, p);
    const b = await getFile(tour.id, p);
    if (b) await write(p, b);
  }
  onProgress?.(total, total, 'fertig');
}

/** Liest eine Projekt-.zip ein (gestreamt). */
export async function readTourZip(file: Blob, onProgress?: Progress): Promise<{ tour: TourDoc; files: Map<string, Blob> }> {
  const files = new Map<string, Blob>();
  const pending: Promise<void>[] = [];
  const unzip = new Unzip((f) => {
    const name = f.name.replace(/^\.?\//, '');
    // Ordner und versteckte Dateien ignorieren; nur erwartete Pfade
    if (name.endsWith('/') || name.split('/').some((s) => s.startsWith('.') || s === '..') || name.startsWith('__MACOSX')) return;
    const parts: Uint8Array[] = [];
    pending.push(
      new Promise<void>((resolve, reject) => {
        f.ondata = (err, chunk, final) => {
          if (err) return reject(err);
          parts.push(chunk);
          if (final) {
            files.set(name, new Blob(parts as BlobPart[], { type: mimeFor(name) }));
            resolve();
          }
        };
        f.start();
      }),
    );
  });
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  const reader = file.stream().getReader();
  let read = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      unzip.push(new Uint8Array(0), true);
      break;
    }
    read += value.length;
    onProgress?.(read, file.size, 'Entpacken');
    unzip.push(value);
  }
  await Promise.all(pending);

  // tour.json darf auch in einem Unterordner liegen (z. B. wenn die .zip neu gepackt wurde)
  let prefix = '';
  let jsonBlob = files.get('tour.json');
  if (!jsonBlob) {
    const key = [...files.keys()].find((k) => k.endsWith('/tour.json'));
    if (key) {
      prefix = key.slice(0, -'tour.json'.length);
      jsonBlob = files.get(key);
    }
  }
  if (!jsonBlob) throw new Error('In der .zip-Datei fehlt «tour.json».');
  let raw: unknown;
  try {
    raw = JSON.parse(await jsonBlob.text());
  } catch {
    throw new Error('«tour.json» ist kein gültiges JSON.');
  }
  const tour = migrateTour(raw);
  const out = new Map<string, Blob>();
  for (const [k, v] of files) if (k.startsWith(prefix)) out.set(k.slice(prefix.length), v);
  const missing = referencedFiles(tour).filter((p) => !out.has(p));
  if (missing.length) throw new Error(`Es fehlen ${missing.length} Bilddateien in der .zip (z. B. ${missing[0]}).`);
  return { tour, files: out };
}

/** Importierten Rundgang in IndexedDB schreiben. asCopy = neue Projekt-ID. */
export async function storeImportedTour(tour: TourDoc, files: Map<string, Blob>, asCopy: boolean, onProgress?: Progress): Promise<TourDoc> {
  const t: TourDoc = asCopy ? { ...tour, id: newId('t'), title: `${tour.title} (Kopie)` } : tour;
  const paths = referencedFiles(t);
  let i = 0;
  for (const p of paths) {
    onProgress?.(i++, paths.length, p);
    await putFile(t.id, p, files.get(p)!);
  }
  await saveTour(t);
  return t;
}

function mimeFor(name: string): string {
  if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.webp$/i.test(name)) return 'image/webp';
  if (/\.json$/i.test(name)) return 'application/json';
  return 'application/octet-stream';
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function safeFileName(s: string): string {
  return (s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'rundgang').slice(0, 80);
}
