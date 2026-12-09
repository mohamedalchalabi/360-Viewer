/**
 * Grundriss aus PDF: Seite 1 lokal mit pdf.js in ein PNG umwandeln.
 * pdf.js wird erst bei Bedarf geladen; der Worker ist eingebettet (kein Netz nötig).
 */
export async function pdfFirstPageToPng(file: Blob, maxSize = 4096): Promise<{ blob: Blob; width: number; height: number }> {
  const pdfjs = await import('pdfjs-dist');
  const g = globalThis as { pdfjsWorker?: unknown };
  if (location.protocol === 'file:') {
    // Unter file:// laufen Module-Worker aus Blob-URLs nicht → pdf.js im Hauptthread
    // (pdf.js nimmt dann den bereitgestellten WorkerMessageHandler).
    g.pdfjsWorker ??= await import('pdfjs-dist/build/pdf.worker.min.mjs');
  } else if (!pdfjs.GlobalWorkerOptions.workerPort) {
    const workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?raw')).default;
    const url = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(url, { type: 'module' });
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(maxSize / base.width, maxSize / base.height, 4);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp } as never).promise;
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG-Erzeugung fehlgeschlagen'))), 'image/png'));
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    await task.destroy();
  }
}

/** Grundriss-Bild (PNG/JPG/WebP) einlesen und ggf. verkleinern. */
export async function planImage(file: Blob, maxSize = 4096): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const f = Math.min(1, maxSize / Math.max(bmp.width, bmp.height));
  if (f === 1 && (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp')) {
    const r = { blob: file, width: bmp.width, height: bmp.height };
    bmp.close();
    return r;
  }
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f);
  c.height = Math.round(bmp.height * f);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht verarbeitet werden'))), 'image/png'));
  return { blob, width: c.width, height: c.height };
}
