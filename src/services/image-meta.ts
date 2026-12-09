/**
 * Liest Bildgrösse, GPano-XMP (PoseHeading, Aufnahmezeit) und EXIF-Aufnahmezeit
 * aus dem Dateianfang, ohne das Bild zu dekodieren.
 */

export interface ImageMeta {
  width: number | null;
  height: number | null;
  poseHeading: number | null;
  capturedAt: string | null;
  /** GPano:ProjectionType, falls vorhanden */
  projection: string | null;
}

export const META_READ_BYTES = 1024 * 1024;

export async function readImageMeta(file: Blob): Promise<ImageMeta> {
  const buf = await file.slice(0, META_READ_BYTES).arrayBuffer();
  return parseImageMeta(new Uint8Array(buf));
}

export function parseImageMeta(bytes: Uint8Array): ImageMeta {
  const size = readDimensions(bytes);
  const xmp = parseXmp(latin1(bytes));
  const exifDate = isJpeg(bytes) ? readExifDate(bytes) : null;
  return {
    width: size?.width ?? null,
    height: size?.height ?? null,
    poseHeading: xmp.poseHeading,
    capturedAt: xmp.capturedAt ?? exifDate,
    projection: xmp.projection,
  };
}

function latin1(bytes: Uint8Array): string {
  // schnell genug für 1 MB; TextDecoder('latin1') ist überall verfügbar
  return new TextDecoder('latin1').decode(bytes);
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isWebp = (b: Uint8Array) =>
  b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

export function readDimensions(b: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (isPng(b) && b.length >= 24) return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (isWebp(b) && b.length >= 30) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (chunk === 'VP8 ') return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = dv.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (isJpeg(b)) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = dv.getUint16(i + 2);
      // SOF0..SOF15 ohne DHT (C4), JPG (C8), DAC (CC)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
      }
      if (marker === 0xda) return null; // Bilddaten beginnen, kein SOF gefunden
      i += 2 + len;
    }
  }
  return null;
}

export function parseXmp(text: string): { poseHeading: number | null; capturedAt: string | null; projection: string | null } {
  const start = text.indexOf('<x:xmpmeta');
  const xmp = start >= 0 ? text.slice(start, text.indexOf('</x:xmpmeta>', start) + 12 || undefined) : '';
  const get = (name: string): string | null => {
    if (!xmp) return null;
    const attr = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`).exec(xmp);
    if (attr) return attr[1].trim();
    const el = new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`).exec(xmp);
    return el ? el[1].trim() : null;
  };
  const heading = get('GPano:PoseHeadingDegrees');
  const h = heading !== null && heading !== '' ? Number(heading) : NaN;
  const date = get('GPano:FirstPhotoDate') ?? get('exif:DateTimeOriginal') ?? get('xmp:CreateDate') ?? get('photoshop:DateCreated');
  return {
    poseHeading: isFinite(h) ? ((h % 360) + 360) % 360 : null,
    capturedAt: date ? normalizeDate(date) : null,
    projection: get('GPano:ProjectionType'),
  };
}

/** "2026:11:30 14:03:11" oder ISO → ISO-String (lokale Zeit, falls keine Zone angegeben). */
export function normalizeDate(s: string): string | null {
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?/.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d, hh = '00', mi = '00', ss = '00', tz] = m;
  if (y === '0000') return null;
  const iso = `${y}-${mo}-${d}T${hh}:${mi}:${ss}${tz ? (tz === 'Z' ? 'Z' : tz.length === 5 ? tz.slice(0, 3) + ':' + tz.slice(3) : tz) : ''}`;
  const t = Date.parse(iso);
  return isNaN(t) ? null : new Date(t).toISOString();
}

/** EXIF DateTimeOriginal (0x9003) bzw. DateTime (0x0132) aus dem APP1-Segment. */
export function readExifDate(b: Uint8Array): string | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    const len = dv.getUint16(i + 2);
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      try {
        return parseTiffDate(dv, i + 10);
      } catch {
        return null;
      }
    }
    if (marker === 0xda) break;
    i += 2 + len;
  }
  return null;
}

function parseTiffDate(dv: DataView, tiff: number): string | null {
  const le = dv.getUint16(tiff) === 0x4949;
  const u16 = (o: number) => dv.getUint16(tiff + o, le);
  const u32 = (o: number) => dv.getUint32(tiff + o, le);
  const readAscii = (o: number, n: number) => {
    let s = '';
    for (let k = 0; k < n - 1; k++) s += String.fromCharCode(dv.getUint8(tiff + o + k));
    return s;
  };
  const scan = (ifd: number): Record<number, number | string> => {
    const out: Record<number, number | string> = {};
    const n = u16(ifd);
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      if (type === 2) out[tag] = readAscii(count > 4 ? u32(e + 8) : e + 8, count);
      else if (type === 4) out[tag] = u32(e + 8);
    }
    return out;
  };
  const ifd0 = scan(u32(4));
  let date: string | null = null;
  if (typeof ifd0[0x8769] === 'number') {
    const exif = scan(ifd0[0x8769] as number);
    if (typeof exif[0x9003] === 'string') date = exif[0x9003] as string;
  }
  if (!date && typeof ifd0[0x0132] === 'string') date = ifd0[0x0132] as string;
  return date ? normalizeDate(date) : null;
}

/** Ist das Seitenverhältnis (nahezu) 2:1? */
export function isEquirectangular(width: number, height: number, tolerance = 0.01): boolean {
  if (!(width > 0 && height > 0)) return false;
  return Math.abs(width / height - 2) <= 2 * tolerance;
}
