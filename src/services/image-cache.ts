/**
 * Bildzugriff mit begrenztem Speicher:
 *  - Panoramen: nur aktuelles Bild + direkte Nachbarn als dekodiertes Bild im Speicher (LRU).
 *  - Object-URLs werden sofort nach dem Dekodieren wieder freigegeben.
 *  - Vorschaubilder/Pläne: Object-URLs bleiben bis zum Schliessen des Rundgangs bestehen, dann revoke.
 */
import { maxPanoramaWidth } from './device';
import { resizeImage } from './resizer';

export interface FileSource {
  get(path: string): Promise<Blob | undefined>;
  /** direkte URL, falls die Quelle URLs liefern kann (Viewer-Paket) */
  url?(path: string): string;
}

export interface LoadedPanorama {
  blob: Blob;
  img: HTMLImageElement;
}

export class ImageCache {
  private decoded = new Map<string, Promise<LoadedPanorama>>();
  private byBlob = new WeakMap<Blob, Promise<HTMLImageElement>>();
  private order: string[] = [];
  private urls = new Map<string, string>();

  constructor(private source: FileSource, private maxDecoded = 3) {}

  /** Panorama (Blob + dekodiertes Bild). Grosse Bilder werden bei Bedarf für dieses Gerät verkleinert. */
  panorama(path: string): Promise<LoadedPanorama> {
    let p = this.decoded.get(path);
    if (!p) {
      p = this.loadPanorama(path);
      this.decoded.set(path, p);
      p.catch(() => this.decoded.delete(path));
    }
    this.touch(path);
    return p;
  }

  /** Bereits dekodiertes Bild zu einem Blob aus panorama(), falls noch im Cache. */
  decodedFor(blob: Blob): Promise<HTMLImageElement> | undefined {
    return this.byBlob.get(blob);
  }

  /** Bild im Voraus laden und dekodieren (z. B. beim Hover über einen Pfeil). Fehler werden ignoriert. */
  preload(path: string): void {
    this.panorama(path).catch(() => undefined);
  }

  /** Behält die angegebenen Pfade, alles andere wird freigegeben. */
  keepOnly(paths: string[]): void {
    const keep = new Set(paths);
    for (const k of [...this.decoded.keys()]) {
      if (!keep.has(k)) {
        this.decoded.delete(k);
        this.order = this.order.filter((o) => o !== k);
      }
    }
  }

  private touch(path: string) {
    this.order = this.order.filter((o) => o !== path);
    this.order.push(path);
    while (this.order.length > this.maxDecoded) {
      const old = this.order.shift()!;
      this.decoded.delete(old);
    }
  }

  private async loadPanorama(path: string): Promise<LoadedPanorama> {
    let blob = await this.source.get(path);
    if (!blob) throw new Error(`Bild fehlt: ${path}`);
    let img = await decodeBlob(blob);
    const limit = maxPanoramaWidth();
    if (img.naturalWidth > limit) {
      // z. B. auf dem Desktop erstellter Rundgang wird auf einem Tablet geöffnet
      const r = await resizeImage({ blob, maxWidth: limit, quality: 0.88, srcWidth: img.naturalWidth, srcHeight: img.naturalHeight });
      blob = r.image;
      img = await decodeBlob(blob);
    }
    this.byBlob.set(blob, Promise.resolve(img));
    return { blob, img };
  }

  /** Dauerhafte Object-URL (Vorschaubild, Plan). */
  async objectUrl(path: string): Promise<string | null> {
    const existing = this.urls.get(path);
    if (existing) return existing;
    if (this.source.url) {
      const u = this.source.url(path);
      this.urls.set(path, u);
      return u;
    }
    const blob = await this.source.get(path);
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    this.urls.set(path, u);
    return u;
  }

  /** Synchroner Zugriff auf eine bereits erstellte URL. */
  cachedUrl(path: string): string | undefined {
    return this.urls.get(path);
  }

  forgetUrl(path: string): void {
    const u = this.urls.get(path);
    if (u?.startsWith('blob:')) URL.revokeObjectURL(u);
    this.urls.delete(path);
  }

  dispose(): void {
    for (const u of this.urls.values()) if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    this.urls.clear();
    this.decoded.clear();
    this.order = [];
  }
}

async function decodeBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('Bild konnte nicht dekodiert werden');
  } finally {
    URL.revokeObjectURL(url);
  }
}
