/** Kleiner Pool von Resize-Workern mit Warteschlange und Fortschritt. */
import type { ResizeRequest, ResizeResponse } from '../workers/resize.worker';
import ResizeWorker from '../workers/resize.worker?worker&inline';

type Done = Extract<ResizeResponse, { type: 'done' }>;
type Job = Omit<ResizeRequest, 'id'> & { onProgress?: (p: number) => void };

let nextId = 1;
const workers: Worker[] = [];
const idle: Worker[] = [];
const queue: { job: Job; id: number; resolve: (d: Done) => void; reject: (e: Error) => void }[] = [];
const pending = new Map<number, { job: Job; resolve: (d: Done) => void; reject: (e: Error) => void; worker: Worker }>();

function poolSize(): number {
  const cores = navigator.hardwareConcurrency || 2;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  // grosse Panoramen brauchen viel Speicher → höchstens 2 parallel, auf schwachen Geräten 1
  return mem <= 4 || cores <= 2 ? 1 : 2;
}

function ensureWorkers() {
  if (workers.length) return;
  for (let i = 0; i < poolSize(); i++) {
    const w = new ResizeWorker();
    w.onmessage = (ev: MessageEvent<ResizeResponse>) => {
      const m = ev.data;
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') p.job.onProgress?.(m.progress);
      else {
        pending.delete(m.id);
        idle.push(w);
        if (m.type === 'done') p.resolve(m);
        else p.reject(new Error(m.message));
        pump();
      }
    };
    w.onerror = (ev) => {
      for (const [id, p] of pending) {
        if (p.worker === w) {
          pending.delete(id);
          p.reject(new Error(ev.message || 'Bild konnte nicht verarbeitet werden (zu wenig Speicher?)'));
        }
      }
      idle.push(w);
      pump();
    };
    workers.push(w);
    idle.push(w);
  }
}

function pump() {
  while (idle.length && queue.length) {
    const w = idle.shift()!;
    const { job, id, resolve, reject } = queue.shift()!;
    pending.set(id, { job, resolve, reject, worker: w });
    const { onProgress: _ignored, ...req } = job;
    w.postMessage({ ...req, id } satisfies ResizeRequest);
  }
}

export function resizeImage(job: Job): Promise<Done> {
  ensureWorkers();
  return new Promise((resolve, reject) => {
    queue.push({ job, id: nextId++, resolve, reject });
    pump();
  });
}
