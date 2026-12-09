/** Export-Dialog: Projekt-.zip, Viewer-Paket als .zip oder direkt in einen Ordner. */
import viewerTemplate from 'virtual:viewer-template';
import type { TourDoc } from '../core/model';
import { downloadBlob, exportTourZip, exportViewerZip, safeFileName, writeViewerFolder } from '../services/zip';
import { formatBytes, h, modal, toast } from './dom';

type DirPicker = (opts?: { mode?: 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;

export async function openExportDialog(tour: TourDoc): Promise<void> {
  const canFolder = typeof (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker === 'function';
  const hasTemplate = !!viewerTemplate;
  const body = h('div', { class: 'rg-export' },
    h('div', { class: 'rg-export-opt' },
      h('h3', {}, 'Projekt sichern (.zip)'),
      h('p', {}, 'Alles zum Weiterbearbeiten: tour.json, verkleinerte Bilder und Vorschaubilder. Auf einem anderen PC über «Rundgang importieren» öffnen.'),
    ),
    h('div', { class: 'rg-export-opt' },
      h('h3', {}, 'Viewer-Paket (nur Ansehen)'),
      h('p', {}, 'index.html + Bilder für einen internen Webserver oder SharePoint. Funktioniert ohne Internet, alle Bibliotheken sind enthalten.'),
      hasTemplate ? null : h('p', { class: 'rg-warn' }, 'In dieser Entwicklungsversion fehlt die Viewer-Vorlage («npm run build» ausführen).'),
    ),
  );
  const actions = [
    { label: 'Abbrechen', value: 'cancel', variant: 'ghost' as const },
    { label: 'Projekt (.zip)', value: 'project', variant: 'primary' as const },
  ];
  if (hasTemplate) {
    actions.push({ label: 'Viewer-Paket (.zip)', value: 'viewer', variant: 'primary' as const });
    if (canFolder) actions.push({ label: 'Viewer-Paket in Ordner …', value: 'folder', variant: 'ghost' as const });
  }
  const choice = await modal('Exportieren', body, actions);
  if (!choice) return;

  const progress = h('progress', { max: 100, value: 0, 'aria-label': 'Exportfortschritt' });
  const label = h('p', { class: 'rg-small rg-muted' }, 'Wird vorbereitet …');
  const box = h('div', { class: 'rg-progress-overlay', role: 'status' }, h('div', { class: 'rg-progress-card' }, h('h2', {}, 'Export läuft …'), progress, label));
  document.body.append(box);
  const onProgress = (d: number, t: number, l: string) => {
    progress.value = t ? Math.round((d / t) * 100) : 0;
    label.textContent = l;
  };
  const name = safeFileName(tour.title);
  try {
    if (choice === 'project') {
      const blob = await exportTourZip(tour, onProgress);
      downloadBlob(blob, `${name}.zip`);
      toast(`Projekt exportiert (${formatBytes(blob.size)}).`, 'ok');
    } else if (choice === 'viewer') {
      const blob = await exportViewerZip(tour, viewerTemplate, onProgress);
      downloadBlob(blob, `${name} – Viewer.zip`);
      toast(`Viewer-Paket exportiert (${formatBytes(blob.size)}). Entpacken und auf den Webserver legen.`, 'ok', 7000);
    } else if (choice === 'folder') {
      box.hidden = true;
      const dir = await (window as unknown as { showDirectoryPicker: DirPicker }).showDirectoryPicker({ mode: 'readwrite', id: 'rundgang-viewer' });
      box.hidden = false;
      await writeViewerFolder(tour, viewerTemplate, dir, onProgress);
      toast('Viewer-Paket in den Ordner geschrieben.', 'ok');
    }
  } catch (e) {
    if ((e as DOMException)?.name !== 'AbortError') toast(`Export fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error');
  } finally {
    box.remove();
  }
}
