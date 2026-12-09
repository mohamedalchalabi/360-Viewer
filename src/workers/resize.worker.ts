/// <reference lib="webworker" />
/**
 * Verkleinert Panoramen im Hintergrund (createImageBitmap + OffscreenCanvas).
 * Eingabe: Originaldatei. Ausgabe: Viewer-Version (JPEG) und optional Vorschaubild (480×240).
 */
export type ResizeRequest = {
  id: number;
  blob: Blob;
  maxWidth: number;
  thumb?: { width: number; height: number };
  quality: number;
  /** bekannte Originalgrösse (aus Dateikopf), spart eine volle Dekodierung */
  srcWidth?: number | null;
  srcHeight?: number | null;
};

export type ResizeResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'done'; image: Blob; width: number; height: number; srcWidth: number; srcHeight: number; thumb?: Blob }
  | { id: number; type: 'error'; message: string };

const post = (m: ResizeResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = async (ev: MessageEvent<ResizeRequest>) => {
  const req = ev.data;
  try {
    post({ id: req.id, type: 'progress', progress: 5 });
    let bitmap: ImageBitmap;
    let srcW = req.srcWidth ?? 0;
    let srcH = req.srcHeight ?? 0;
    if (srcW > 0 && srcH > 0) {
      const w = Math.min(req.maxWidth, srcW);
      const h = Math.round((w * srcH) / srcW);
      // Dekodieren + Verkleinern in einem Schritt (spart viel Speicher bei 15520 px)
      try {
        bitmap = await createImageBitmap(req.blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
      } catch {
        bitmap = await createImageBitmap(req.blob);
      }
    } else {
      bitmap = await createImageBitmap(req.blob);
      srcW = bitmap.width;
      srcH = bitmap.height;
    }
    post({ id: req.id, type: 'progress', progress: 45 });

    const outW = Math.min(req.maxWidth, srcW);
    const outH = Math.round((outW * srcH) / srcW);
    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, outW, outH);
    bitmap.close();
    const image = await canvas.convertToBlob({ type: 'image/jpeg', quality: req.quality });
    post({ id: req.id, type: 'progress', progress: 80 });

    let thumb: Blob | undefined;
    if (req.thumb) {
      // stufenweise verkleinern, damit das Vorschaubild scharf bleibt
      let src: OffscreenCanvas = canvas;
      while (src.width / 2 > req.thumb.width * 1.5) {
        const half = new OffscreenCanvas(Math.round(src.width / 2), Math.round(src.height / 2));
        const hctx = half.getContext('2d')!;
        hctx.imageSmoothingQuality = 'high';
        hctx.drawImage(src, 0, 0, half.width, half.height);
        src = half;
      }
      const t = new OffscreenCanvas(req.thumb.width, req.thumb.height);
      const tctx = t.getContext('2d')!;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(src, 0, 0, t.width, t.height);
      thumb = await t.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    }
    post({ id: req.id, type: 'done', image, width: outW, height: outH, srcWidth: srcW, srcHeight: srcH, thumb });
  } catch (e) {
    post({ id: req.id, type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
