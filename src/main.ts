/**
 * Einstieg der App (Bearbeiten + Ansehen). Verwaltet Projektliste, Editor, Drag & Drop und Deep-Links.
 */
import './styles/app.css';
import type { TourDoc } from './core/model';
import { createTour } from './core/tour';
import { collectGarbage, dbEvents, deleteTour, findTourByLocation, getFileLink, getTour, requestPersistence, saveTour } from './services/db';
import { fileStatus, linkOpenedFile, pickProjectFile, saveProjectFile } from './services/project-file';
import { readTourZip, storeImportedTour } from './services/zip';
import { confirmDialog, formatBytes, h, modal, progressOverlay, promptDialog, toast } from './ui/dom';
import { Editor, type Mode } from './ui/editor';
import { openExportDialog } from './ui/export-dialog';
import { ProjectList } from './ui/project-list';

class App {
  private root = document.getElementById('app')!;
  private editor: Editor | null = null;
  private list: ProjectList | null = null;
  private dropOverlay: HTMLElement;

  constructor() {
    this.dropOverlay = h('div', { class: 'rg-drop-overlay', hidden: true, 'aria-hidden': 'true' },
      h('div', { class: 'rg-drop-card' }, h('h2', {}, 'Ziehe deine 360°-Fotos hierher'), h('p', {}, 'Loslassen zum Hinzufügen · Projektdatei (.zip) = Projekt öffnen')));
    document.body.append(this.dropOverlay);
    this.bindDrop();
    // pagehide statt beforeunload: sonst wird die Warnung «ungesicherte Änderungen» entfernt, bevor sie greift
    window.addEventListener('pagehide', () => this.editor?.destroy());
    this.bindDbEvents();
  }

  /** Hinweis, wenn ein anderer Tab mit dem Rundgang-Tool die Datenbank blockiert. */
  private bindDbEvents() {
    let banner: HTMLElement | null = null;
    const show = (title: string, text: string, reload: boolean) => {
      banner?.remove();
      banner = h('div', { class: 'rg-progress-overlay rg-db-blocked', role: 'alertdialog', 'aria-live': 'assertive' },
        h('div', { class: 'rg-progress-card' },
          h('h2', {}, title),
          h('p', {}, text),
          reload ? h('button', { type: 'button', class: 'rg-btn rg-btn-primary', onclick: () => location.reload() }, 'Seite neu laden') : null,
        ));
      document.body.append(banner);
    };
    dbEvents.onBlocked = () =>
      show(
        'Bitte andere Tabs schliessen',
        'Das Rundgang-Tool ist noch in einem anderen Tab oder Fenster geöffnet (vermutlich eine ältere Version). ' +
          'Bitte diesen Tab bzw. dieses Fenster schliessen – danach geht es hier automatisch weiter. Deine Daten bleiben erhalten.',
        false,
      );
    dbEvents.onReady = () => {
      banner?.remove();
      banner = null;
    };
    dbEvents.onVersionChange = () => {
      this.editor?.destroy();
      this.editor = null;
      show(
        'Neuere Version geöffnet',
        'In einem anderen Tab wurde eine neuere Version des Rundgang-Tools geöffnet. Bitte diesen Tab schliessen und dort weiterarbeiten – oder diese Seite neu laden.',
        true,
      );
    };
  }

  async start() {
    void requestPersistence();
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash) {
      const found = await findTourByLocation(hash);
      if (found) return this.openTour(found.tour.id, found.locationId);
      toast('Der Standort aus dem Link wurde in diesem Browser nicht gefunden.', 'warn');
    }
    await this.showProjects();
  }

  private get mode(): Mode {
    try {
      return localStorage.getItem('rundgang.mode') === 'view' ? 'view' : 'edit';
    } catch {
      return 'edit';
    }
  }

  async showProjects() {
    this.editor?.destroy();
    this.editor = null;
    if (location.hash) history.pushState(null, '', location.pathname + location.search);
    this.list?.destroy();
    this.list = new ProjectList({
      open: (id) => void this.openTour(id),
      create: () => void this.createTour(),
      importZip: () => void this.pickZip(),
      pickImagesForNew: () => this.pickImages(async (files) => this.newTourWithImages(files)),
      rename: async (t) => {
        const name = await promptDialog('Rundgang umbenennen', 'Neuer Name', t.title);
        if (name?.trim()) {
          await saveTour({ ...t, title: name.trim(), updatedAt: new Date().toISOString() });
          await this.list?.render();
        }
      },
      saveFile: async (t) => {
        const ov = progressOverlay('Projekt wird gespeichert …');
        try {
          const r = await saveProjectFile(t, false, (d, n, l) => ov.set(d, n, l), () => ov.show());
          if (r) toast(`Gespeichert: «${r.name}» (${formatBytes(r.size)}).`, 'ok');
        } catch (e) {
          toast(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error');
        } finally {
          ov.remove();
          await this.list?.render();
        }
      },
      remove: async (t) => {
        const st = fileStatus(t, await getFileLink(t.id));
        const hint = st.dirty
          ? 'Achtung: Der aktuelle Stand ist nicht als Projektdatei gespeichert – vorher «Speichern» wählen, sonst ist er verloren.'
          : 'Die gespeicherte Projektdatei (.zip) auf dem PC bleibt erhalten und kann wieder geöffnet werden.';
        if (await confirmDialog('Rundgang aus dem Browser entfernen', `«${t.title}» mit allen ${t.locations.length} Bildern aus diesem Browser löschen? ${hint}`, 'Entfernen', true)) {
          await deleteTour(t.id);
          await this.list?.render();
          toast('Rundgang gelöscht.', 'ok');
        }
      },
      exportTour: (t) => void openExportDialog(t),
    });
    this.root.replaceChildren(this.list.el);
    document.title = '360°-Rundgänge';
    await this.list.render();
  }

  async openTour(id: string, locationId: string | null = null) {
    const t = await getTour(id);
    if (!t) {
      toast('Rundgang nicht gefunden.', 'error');
      return this.showProjects();
    }
    void collectGarbage(t);
    this.list?.destroy();
    this.list = null;
    this.editor?.destroy();
    this.editor = new Editor(
      { showProjects: () => void this.showProjects(), openLocationElsewhere: (lid) => void this.openElsewhere(lid) },
      t,
      { mode: this.mode, locationId },
    );
    this.root.replaceChildren(this.editor.el);
    document.title = `${t.title} – 360°-Rundgang`;
  }

  private async openElsewhere(locId: string) {
    const found = await findTourByLocation(locId);
    if (found && found.tour.id !== this.editor?.tourId) await this.openTour(found.tour.id, found.locationId);
  }

  private async createTour(title?: string): Promise<TourDoc | null> {
    const name = title ?? (await promptDialog('Neuer Rundgang', 'Name des Rundgangs (z. B. «Technikzentrale UG Haus B»)', 'Neuer Rundgang'));
    if (!name?.trim()) return null;
    const t = createTour(name.trim());
    await saveTour(t);
    await this.openTour(t.id);
    return t;
  }

  private async newTourWithImages(files: File[]) {
    const date = new Date().toLocaleDateString('de-CH');
    const t = await this.createTour(`Rundgang vom ${date}`);
    if (t && this.editor) await this.editor.addFiles(files);
  }

  private pickImages(cb: (files: File[]) => void) {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true });
    input.addEventListener('change', () => cb([...(input.files ?? [])]));
    input.click();
  }

  private async pickZip() {
    const r = await pickProjectFile();
    if (r) await this.importZip(r.file, r.handle);
  }

  /** Öffnet eine Projektdatei (.zip). Mit Handle schreibt «Speichern» später wieder in dieselbe Datei. */
  async importZip(file: File, handle?: FileSystemFileHandle) {
    const progress = h('progress', { max: 100, value: 0, 'aria-label': 'Importfortschritt' });
    const label = h('p', { class: 'rg-small rg-muted' }, file.name);
    const box = h('div', { class: 'rg-progress-overlay', role: 'status' }, h('div', { class: 'rg-progress-card' }, h('h2', {}, 'Import läuft …'), progress, label));
    document.body.append(box);
    try {
      const { tour, files } = await readTourZip(file, (d, t) => (progress.value = t ? Math.round((d / t) * 80) : 0));
      let asCopy = false;
      const existing = await getTour(tour.id);
      if (existing) {
        box.hidden = true;
        const same = existing.updatedAt === tour.updatedAt;
        const st = fileStatus(existing, await getFileLink(existing.id));
        const msg = same
          ? `«${existing.title}» ist in diesem Browser bereits im selben Stand vorhanden.`
          : `«${existing.title}» ist in diesem Browser bereits vorhanden (Browser: geändert ${new Date(existing.updatedAt).toLocaleString('de-CH')}, Datei: ${new Date(tour.updatedAt).toLocaleString('de-CH')}).` +
            (st.dirty ? ' Achtung: Der Stand im Browser enthält ungesicherte Änderungen.' : '');
        const r = await modal('Rundgang ist schon vorhanden', h('p', {}, msg, ' Durch den Stand aus der Datei ersetzen oder als Kopie öffnen?'), [
          { label: 'Abbrechen', value: 'cancel', variant: 'ghost' },
          { label: 'Als Kopie öffnen', value: 'copy' },
          { label: 'Durch Datei ersetzen', value: 'replace', variant: same ? 'primary' : 'danger' },
        ]);
        box.hidden = false;
        if (!r) return;
        asCopy = r === 'copy';
        if (!asCopy) {
          if (this.editor?.tourId === tour.id) await this.showProjects();
          await deleteTour(tour.id);
        }
      }
      const stored = await storeImportedTour(tour, files, asCopy, (d, t) => (progress.value = 80 + Math.round((d / Math.max(1, t)) * 20)));
      // Original (nicht Kopie) mit der Datei verknüpfen → «Speichern» aktualisiert sie
      if (!asCopy) await linkOpenedFile(stored, file.name, handle);
      toast(`«${stored.title}» geöffnet (${stored.locations.length} Standorte).`, 'ok');
      await this.openTour(stored.id);
    } catch (e) {
      toast(`Import fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      box.remove();
    }
  }

  private bindDrop() {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    document.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      this.dropOverlay.hidden = false;
    });
    document.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) this.dropOverlay.hidden = true;
    });
    document.addEventListener('dragover', (e) => {
      if (hasFiles(e)) {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'copy';
      }
    });
    document.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      this.dropOverlay.hidden = true;
      const files = [...(e.dataTransfer?.files ?? [])];
      const zip = files.find((f) => /\.zip$/i.test(f.name));
      // Chrome/Edge: Handle der abgelegten .zip holen, damit «Speichern» in dieselbe Datei schreibt
      const zipItem = zip ? [...(e.dataTransfer?.items ?? [])].find((it) => it.kind === 'file' && it.getAsFile()?.name === zip.name) : undefined;
      const handleP = (zipItem as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> })?.getAsFileSystemHandle?.();
      if (zip) {
        void (async () => {
          const hd = await handleP?.catch(() => null);
          await this.importZip(zip, hd?.kind === 'file' ? (hd as FileSystemFileHandle) : undefined);
        })();
        return;
      }
      const images = files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f.name) || f.type.startsWith('image/'));
      if (images.length) {
        if (this.editor) void this.editor.addFiles(images);
        else void this.newTourWithImages(images);
      } else toast('Nur Bilder (JPG, PNG, WebP) oder eine Rundgang-.zip können hier abgelegt werden.', 'warn');
    });
  }
}

void new App().start();
