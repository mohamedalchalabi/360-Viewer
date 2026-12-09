/**
 * Einstieg der App (Bearbeiten + Ansehen). Verwaltet Projektliste, Editor, Drag & Drop und Deep-Links.
 */
import './styles/app.css';
import type { TourDoc } from './core/model';
import { createTour } from './core/tour';
import { collectGarbage, deleteTour, findTourByLocation, getTour, requestPersistence, saveTour } from './services/db';
import { readTourZip, storeImportedTour } from './services/zip';
import { confirmDialog, h, modal, promptDialog, toast } from './ui/dom';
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
      h('div', { class: 'rg-drop-card' }, h('h2', {}, 'Ziehe deine 360°-Fotos hierher'), h('p', {}, 'Loslassen zum Hinzufügen · .zip-Datei = Rundgang importieren')));
    document.body.append(this.dropOverlay);
    this.bindDrop();
    window.addEventListener('beforeunload', () => this.editor?.destroy());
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
      importZip: () => this.pickZip(),
      pickImagesForNew: () => this.pickImages(async (files) => this.newTourWithImages(files)),
      rename: async (t) => {
        const name = await promptDialog('Rundgang umbenennen', 'Neuer Name', t.title);
        if (name?.trim()) {
          await saveTour({ ...t, title: name.trim(), updatedAt: new Date().toISOString() });
          await this.list?.render();
        }
      },
      remove: async (t) => {
        if (await confirmDialog('Rundgang löschen', `«${t.title}» mit allen ${t.locations.length} Bildern endgültig aus diesem Browser löschen? Dies kann nicht rückgängig gemacht werden. Tipp: vorher exportieren.`, 'Endgültig löschen', true)) {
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

  private pickZip() {
    const input = h('input', { type: 'file', accept: '.zip,application/zip' });
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (f) void this.importZip(f);
    });
    input.click();
  }

  async importZip(file: File) {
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
        const r = await modal('Rundgang existiert bereits', h('p', {}, `«${existing.title}» ist in diesem Browser bereits vorhanden (zuletzt geändert ${new Date(existing.updatedAt).toLocaleString('de-CH')}). Ersetzen oder als Kopie importieren?`), [
          { label: 'Abbrechen', value: 'cancel', variant: 'ghost' },
          { label: 'Als Kopie', value: 'copy' },
          { label: 'Ersetzen', value: 'replace', variant: 'danger' },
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
      toast(`«${stored.title}» importiert (${stored.locations.length} Standorte).`, 'ok');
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
      const images = files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f.name) || f.type.startsWith('image/'));
      if (zip) void this.importZip(zip);
      else if (images.length) {
        if (this.editor) void this.editor.addFiles(images);
        else void this.newTourWithImages(images);
      } else toast('Nur Bilder (JPG, PNG, WebP) oder eine Rundgang-.zip können hier abgelegt werden.', 'warn');
    });
  }
}

void new App().start();
