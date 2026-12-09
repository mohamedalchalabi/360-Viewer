import { describe, expect, it } from 'vitest';
import { isEquirectangular, normalizeDate, parseImageMeta, parseXmp, readDimensions } from '../src/services/image-meta';

/** Minimales JPEG: SOI, APP1(EXIF mit DateTimeOriginal), APP1(XMP), SOF0, SOS */
function buildJpeg(opts: { w: number; h: number; exifDate?: string; xmp?: string }): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  const seg = (marker: number, payload: number[]) => {
    const len = payload.length + 2;
    parts.push(0xff, marker, len >> 8, len & 0xff, ...payload);
  };
  if (opts.exifDate) {
    // TIFF little endian: IFD0 mit 1 Eintrag (ExifIFD-Pointer) → ExifIFD mit DateTimeOriginal
    const date = [...opts.exifDate].map((c) => c.charCodeAt(0)).concat(0); // 20 Bytes
    const tiff: number[] = [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0];
    // IFD0 @8: 1 Eintrag
    tiff.push(1, 0, 0x69, 0x87, 4, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0);
    // ExifIFD @26: 1 Eintrag, ASCII, count 20, offset 44
    tiff.push(1, 0, 0x03, 0x90, 2, 0, date.length, 0, 0, 0, 44, 0, 0, 0, 0, 0, 0, 0);
    tiff.push(...date);
    seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
  }
  if (opts.xmp) {
    const head = [...'http://ns.adobe.com/xap/1.0/\0'].map((c) => c.charCodeAt(0));
    seg(0xe1, [...head, ...[...opts.xmp].map((c) => c.charCodeAt(0))]);
  }
  seg(0xc0, [8, opts.h >> 8, opts.h & 0xff, opts.w >> 8, opts.w & 0xff, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  seg(0xda, [0]);
  return new Uint8Array(parts);
}

const XMP_ATTR = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description GPano:ProjectionType="equirectangular" GPano:PoseHeadingDegrees="87.5" GPano:FirstPhotoDate="2026-11-30T14:03:11Z"/></rdf:RDF></x:xmpmeta>`;
const XMP_EL = `<x:xmpmeta><rdf:Description><GPano:PoseHeadingDegrees>-10</GPano:PoseHeadingDegrees></rdf:Description></x:xmpmeta>`;

describe('Bild-Metadaten', () => {
  it('JPEG: Grösse, GPano-Heading und Aufnahmezeit', () => {
    const m = parseImageMeta(buildJpeg({ w: 15520, h: 7760, xmp: XMP_ATTR }));
    expect(m).toEqual({ width: 15520, height: 7760, poseHeading: 87.5, capturedAt: '2026-11-30T14:03:11.000Z', projection: 'equirectangular' });
  });
  it('XMP als Element, negativer Wert wird normiert', () => {
    expect(parseXmp(XMP_EL).poseHeading).toBe(350);
  });
  it('EXIF DateTimeOriginal ohne XMP', () => {
    const m = parseImageMeta(buildJpeg({ w: 4000, h: 2000, exifDate: '2026:12:01 08:15:00' }));
    expect(m.width).toBe(4000);
    expect(m.capturedAt).toBe(new Date('2026-12-01T08:15:00').toISOString());
    expect(m.poseHeading).toBeNull();
  });
  it('PNG-Grösse', () => {
    const b = new Uint8Array(24);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(b.buffer).setUint32(16, 8192);
    new DataView(b.buffer).setUint32(20, 4096);
    expect(readDimensions(b)).toEqual({ width: 8192, height: 4096 });
  });
  it('Datumsformate', () => {
    expect(normalizeDate('0000:00:00 00:00:00')).toBeNull();
    expect(normalizeDate('2026-11-30T14:03:11+01:00')).toBe('2026-11-30T13:03:11.000Z');
  });
  it('2:1-Prüfung', () => {
    expect(isEquirectangular(15520, 7760)).toBe(true);
    expect(isEquirectangular(6000, 3008)).toBe(true);
    expect(isEquirectangular(4000, 3000)).toBe(false);
  });
});
