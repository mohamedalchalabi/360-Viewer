/** Export-Dialog: Projekt-.zip, Viewer-Paket als .zip oder direkt in einen Ordner. */
import viewerTemplate from 'virtual:viewer-template';
import type { TourDoc } from '../core/model';
import { saveProjectFile } from '../services/project-file';
import { downloadBlob, exportViewerZip, safeFileName, writeViewerFolder } from '../services/zip';
import { formatBytes, h, modal, progressOverlay, toast } from './dom';

type DirPicker = (opts?: { mode?: 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;

export async function openExportDialog(tour: TourDoc, opts: { saveAs?: () => Promise<void> } = {}): Promise<void> {
  const canFolder = typeof (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker === 'function';
  const hasTemplate = !!viewerTemplate;
  const body = h('div', { class: 'rg-export' },
    h('div', { class: 'rg-export-opt' },
      h('h3', {}, 'Projektdatei (.zip)'),
      h('p', {}, 'Alles zum Weiterbearbeiten: tour.json, verkleinerte Bilder und Vorschaubilder. Lokal oder im Netzlaufwerk ablegen und später – auch auf einem anderen PC – über «Projekt öffnen (.zip)» laden.'),
    ),
    h('div', { class: 'rg-export-opt' },
      h('h3', {}, 'Viewer-Paket (nur Ansehen)'),
      h('p', {}, 'index.html + Bilder für einen internen Webserver oder SharePoint. Funktioniert ohne Internet, alle Bibliotheken sind enthalten.'),
      hasTemplate ? null : h('p', { class: 'rg-warn' }, 'In dieser Entwicklungsversion fehlt die Viewer-Vorlage («npm run build» ausführen).'),
    ),
  );
  const actions = [
    { label: 'Abbrechen', value: 'cancel', variant: 'ghost' as const },
    { label: 'Projekt speichern unter …', value: 'project', variant: 'primary' as const },
  ];
  if (hasTemplate) {
    actions.push({ label: 'Viewer-Paket (.zip)', value: 'viewer', variant: 'primary' as const });
    if (canFolder) actions.push({ label: 'Viewer-Paket in Ordner …', value: 'folder', variant: 'ghost' as const });
  }
  const choice = await modal('Exportieren', body, actions);
  if (!choice) return;

  if (choice === 'project') {
    if (opts.saveAs) return opts.saveAs();
    const ov = progressOverlay('Projekt wird gespeichert …');
    try {
      const r = await saveProjectFile(tour, true, (d, t, l) => ov.set(d, t, l), () => ov.show());
      if (r) toast(`Gespeichert: «${r.name}» (${formatBytes(r.size)}).`, 'ok');
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      ov.remove();
    }
    return;
  }

  const ov = progressOverlay('Export läuft …');
  ov.show();
  const box = ov.el;
  const onProgress = (d: number, t: number, l: string) => ov.set(d, t, l);
  const name = safeFileName(tour.title);
  try {
    if (choice === 'viewer') {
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
