/**
 * Editor-Bildschirm eines Rundgangs: Kopfzeile, Viewer, Seitenleiste mit Panels.
 * Modus «Bearbeiten» (alles) und «Ansehen» (nur Viewer, Minikarte, Bildleiste).
 */
import { newId } from '../core/ids';
import { yawToBearing } from '../core/geo';
import type { TourDoc, ViewPosition } from '../core/model';
import { getFileLink, saveTour, type FileLink } from '../services/db';
import { fileStatus, saveProjectFile } from '../services/project-file';
import { ImageCache } from '../services/image-cache';
import { ImportQueue } from '../services/import';
import { TourStore } from '../store/store';
import { ViewerShell } from '../viewer/viewer-shell';
import type { EditorCtx, TabId } from './context';
import { button, confirmDialog, debounce, formatBytes, h, icon, iconButton, modal, progressOverlay, safeUrl, toast } from './dom';
import { openExportDialog } from './export-dialog';
import { LocationPanel } from './panel-location';
import { LocationsPanel } from './panel-locations';
import { PlanPanel } from './panel-plan';
import { getFile } from '../services/db';

export interface AppApi {
  showProjects(): void;
  openLocationElsewhere(id: string): void;
}

export type Mode = 'edit' | 'view';

export class Editor implements EditorCtx {
  readonly el: HTMLElement;
  readonly store = new TourStore();
  readonly images: ImageCache;
  readonly shell: ViewerShell;
  readonly queue: ImportQueue;
  private mode: Mode;
  private tab: TabId = 'standorte';
  private tabs = new Map<TabId, { btn: HTMLButtonElement; panel: HTMLElement }>();
  private locationsPanel: LocationsPanel;
  private planPanel: PlanPanel;
  private locationPanel: LocationPanel;
  private side: HTMLElement;
  private saveState: HTMLElement;
  private fileState: HTMLElement;
  private saveBtn: HTMLButtonElement;
  private fileLink: FileLink | undefined;
  private savingFile = false;
  private beforeUnload = (e: BeforeUnloadEvent) => {
    if (this.hasUnsavedFileChanges()) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  private titleInput: HTMLInputElement;
  private banner: HTMLElement;
  private fileInput: HTMLInputElement;
  private pendingHotspot: { moveId: string | null } | null = null;
  private unsub: (() => void)[] = [];
  private saving = debounce((t: TourDoc) => void this.persist(t), 400);
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);

  constructor(private app: AppApi, tour: TourDoc, opts: { mode: Mode; locationId: string | null }) {
    this.mode = opts.mode;
    this.images = new ImageCache({ get: (path) => getFile(tour.id, path) });
    this.queue = new ImportQueue(this.store);
    this.shell = new ViewerShell(this.images, {
      hotspotActions: (loc, hs, close) =>
        this.mode === 'edit'
          ? [
            button('Bearbeiten', () => {
              close();
              void this.editHotspot(loc.id, hs.id);
            }, { variant: 'ghost' }),
            button('Verschieben', () => {
              close();
              this.startHotspotPlacement(hs.id);
            }, { variant: 'ghost' }),
          ]
          : [],
      onLocationChanged: () => this.onLocationChanged(),
      onViewChanged: (v) => this.onViewChanged(v),
      onImageClick: (p) => this.onImageClick(p),
      onArrowDragged: (from, connId, yaw, done) =>
        this.store.update((t) => {
          const c = t.connections.find((x) => x.id === connId);
          if (c) c.yawOverride[from] = Math.round(yaw * 10) / 10;
        }, { coalesce: 'arrow:' + connId + ':' + from + (done ? ':end' : '') }),
      onUnknownLocation: (id) => this.app.openLocationElsewhere(id),
      emptyState: () => this.emptyState(),
    });
    this.shell.setInitialLocation(opts.locationId);

    this.locationsPanel = new LocationsPanel(this);
    this.planPanel = new PlanPanel(this);
    this.locationPanel = new LocationPanel(this);

    // Kopfzeile
    this.titleInput = h('input', { class: 'rg-title-input', 'aria-label': 'Name des Rundgangs', value: tour.title });
    this.titleInput.addEventListener('change', () => {
      const v = this.titleInput.value.trim() || 'Rundgang';
      this.store.update((t) => (t.title = v));
    });
    this.titleInput.addEventListener('keydown', (e) => e.key === 'Enter' && this.titleInput.blur());
    this.saveState = h('span', { class: 'rg-savestate', title: 'Zwischenspeicher im Browser dieses Geräts' }, 'Im Browser gesichert');
    this.fileState = h('span', { class: 'rg-filestate', 'aria-live': 'polite' });
    this.saveBtn = button('Speichern', () => void this.saveFile(false), {
      icon: 'save',
      attrs: { class: 'rg-btn rg-btn-save', title: 'Projekt als .zip-Datei auf diesem PC bzw. im Netzlaufwerk speichern (Strg+S)' },
    });
    this.undoBtn = iconButton('undo', 'Rückgängig (Strg+Z)', () => this.store.undo());
    this.redoBtn = iconButton('redo', 'Wiederholen (Strg+Y)', () => this.store.redo());
    this.fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true });
    this.fileInput.addEventListener('change', () => {
      const files = [...(this.fileInput.files ?? [])];
      this.fileInput.value = '';
      if (files.length) void this.addFiles(files);
    });
    const modeSwitch = h('div', { class: 'rg-modeswitch', role: 'radiogroup', 'aria-label': 'Modus' });
    for (const [m, label, ic] of [['edit', 'Bearbeiten', 'edit'], ['view', 'Ansehen', 'eye']] as const) {
      const b = h('button', { type: 'button', role: 'radio', class: 'rg-seg-btn', 'data-mode': m, 'aria-checked': String(m === this.mode) }, icon(ic), h('span', {}, label));
      b.addEventListener('click', () => this.setMode(m));
      modeSwitch.append(b);
    }
    const header = h('header', { class: 'rg-topbar rg-topbar-editor' },
      h('button', { type: 'button', class: 'rg-btn rg-btn-ghost', title: 'Zur Übersicht aller Rundgänge', onclick: () => this.app.showProjects() }, icon('folder'), h('span', { class: 'rg-hide-sm' }, 'Rundgänge')),
      h('div', { class: 'rg-titlewrap' }, this.titleInput, h('span', { class: 'rg-edit-only rg-states' }, this.fileState, this.saveState)),
      h('div', { class: 'rg-spacer' }),
      h('div', { class: 'rg-edit-only rg-row' },
        this.undoBtn, this.redoBtn,
        button('Bilder hinzufügen', () => this.pickFiles(), { icon: 'plus', attrs: { class: 'rg-btn rg-hide-sm rg-btn-compact', 'aria-label': 'Bilder hinzufügen', title: 'Bilder hinzufügen' } }),
        button('Exportieren', () => void openExportDialog(this.store.current, { saveAs: () => this.saveFile(true) }), {
          icon: 'download',
          variant: 'ghost',
          attrs: { class: 'rg-btn rg-btn-ghost rg-btn-compact', 'aria-label': 'Exportieren', title: 'Exportieren: Viewer-Paket oder «Speichern unter …»' },
        }),
      ),
      this.saveBtn,
      modeSwitch,
      this.fileInput,
    );

    // Seitenleiste mit Tabs
    const tabList = h('div', { class: 'rg-tabs', role: 'tablist', 'aria-label': 'Bearbeiten' });
    const panels = h('div', { class: 'rg-tabpanels' });
    const defs: [TabId, string, HTMLElement][] = [
      ['standorte', 'Standorte', this.locationsPanel.el],
      ['plan', 'Lageplan', this.planPanel.el],
      ['standort', 'Standort', this.locationPanel.el],
    ];
    for (const [id, label, panel] of defs) {
      const btn = h('button', { type: 'button', role: 'tab', id: `rg-tab-${id}`, 'aria-controls': `rg-tabpanel-${id}`, class: 'rg-tab' }, label);
      btn.addEventListener('click', () => this.selectTab(id));
      btn.addEventListener('keydown', (e) => {
        const ids = defs.map((d) => d[0]);
        const i = ids.indexOf(id);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const n = ids[(i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
          this.selectTab(n);
          this.tabs.get(n)?.btn.focus();
        }
      });
      panel.id = `rg-tabpanel-${id}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', `rg-tab-${id}`);
      tabList.append(btn);
      panels.append(panel);
      this.tabs.set(id, { btn, panel });
    }
    const widen = iconButton('layers', 'Seitenleiste breiter/schmaler', () => this.side.classList.toggle('wide'), { class: 'rg-btn rg-btn-icon rg-btn-sm rg-hide-sm' });
    this.side = h('aside', { class: 'rg-side', 'aria-label': 'Bearbeitungsbereich' }, h('div', { class: 'rg-tabbar' }, tabList, widen), panels);

    this.banner = h('div', { class: 'rg-banner', hidden: true, role: 'status' });
    const stageWrap = h('div', { class: 'rg-stagewrap' }, this.shell.el, this.banner);
    this.el = h('div', { class: `rg-app rg-mode-${this.mode}` }, header, h('main', { class: 'rg-main' }, stageWrap, this.side));

    this.unsub.push(this.store.subscribe((t, prev, source, origin) => this.onChange(t, prev, source, origin)));
    window.addEventListener('keydown', this.keyHandler);
    window.addEventListener('beforeunload', this.beforeUnload);
    void getFileLink(tour.id).then((l) => {
      this.fileLink = l;
      this.refreshFileState();
    });
    this.selectTab(tour.locations.length ? 'standorte' : 'standorte');
    this.store.load(tour);
    this.shell.setEditMode(this.mode === 'edit');
  }

  destroy() {
    this.saving.flush();
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('beforeunload', this.beforeUnload);
    this.unsub.forEach((u) => u());
    this.shell.destroy();
    this.planPanel.view.destroy();
    this.images.dispose();
    this.store.close();
  }

  get tourId(): string {
    return this.store.current.id;
  }

  // ---------- EditorCtx ----------
  currentId(): string | null {
    return this.shell.currentId;
  }

  goTo(id: string) {
    this.shell.goTo(id);
  }

  selectTab(t: TabId) {
    this.tab = t;
    for (const [id, { btn, panel }] of this.tabs) {
      btn.setAttribute('aria-selected', String(id === t));
      btn.tabIndex = id === t ? 0 : -1;
      panel.hidden = id !== t;
    }
    if (t === 'plan') requestAnimationFrame(() => this.planPanel.view.render());
  }

  pickFiles() {
    this.fileInput.click();
  }

  placeLocation(id: string) {
    if (this.mode !== 'edit') this.setMode('edit');
    this.selectTab('plan');
    const l = this.store.location(id);
    if (l?.planId) this.planPanel.view.setPlan(l.planId);
    this.planPanel.startPlacing(id);
  }

  async addFiles(files: File[]) {
    if (this.mode !== 'edit') this.setMode('edit');
    this.selectTab('standorte');
    const ids = await this.queue.addFiles(files);
    if (ids.length) {
      toast(`${ids.length} ${ids.length === 1 ? 'Bild' : 'Bilder'} hinzugefügt. Nächster Schritt: im Lageplan platzieren.`, 'ok', 5000);
    }
  }

  startHotspotPlacement(moveId?: string) {
    if (!this.shell.currentId) return;
    this.pendingHotspot = { moveId: moveId ?? null };
    this.banner.replaceChildren(
      h('span', {}, moveId ? 'Klicke ins Bild, wohin der Hotspot verschoben werden soll.' : 'Klicke ins Bild, wo der Info-Hotspot hin soll.'),
      button('Abbrechen', () => this.cancelHotspot(), { variant: 'ghost' }),
    );
    this.banner.hidden = false;
    this.shell.el.classList.add('rg-placing');
  }

  private cancelHotspot() {
    this.pendingHotspot = null;
    this.banner.hidden = true;
    this.shell.el.classList.remove('rg-placing');
  }

  private onImageClick(p: { yaw: number; pitch: number }) {
    const pend = this.pendingHotspot;
    const locId = this.shell.currentId;
    if (!pend || !locId) return;
    this.cancelHotspot();
    const yaw = Math.round(p.yaw * 10) / 10;
    const pitch = Math.round(p.pitch * 10) / 10;
    if (pend.moveId) {
      this.store.update((t) => {
        const hs = t.locations.find((l) => l.id === locId)?.hotspots.find((x) => x.id === pend.moveId);
        if (hs) Object.assign(hs, { yaw, pitch });
      });
      return;
    }
    const id = newId('h');
    this.store.update((t) => t.locations.find((l) => l.id === locId)?.hotspots.push({ id, yaw, pitch, title: 'Neuer Hotspot', text: '', link: null }));
    void this.editHotspot(locId, id, true);
  }

  async editHotspot(locId: string, hsId: string, isNew = false) {
    const hs = this.store.hotspot(locId, hsId);
    if (!hs) return;
    const title = h('input', { class: 'rg-input', id: 'hs-title', value: hs.title, required: true, maxlength: 120 });
    const text = h('textarea', { class: 'rg-input', id: 'hs-text', rows: 5, maxlength: 4000 });
    text.value = hs.text;
    const link = h('input', { class: 'rg-input', id: 'hs-link', type: 'url', value: hs.link ?? '', placeholder: 'https://… (optional)' });
    const body = h('div', { class: 'rg-form' },
      h('label', { for: 'hs-title', class: 'rg-label' }, 'Titel (z. B. Anlagennummer)'), title,
      h('label', { for: 'hs-text', class: 'rg-label' }, 'Text (z. B. Wartungsintervall, Zuständigkeit)'), text,
      h('label', { for: 'hs-link', class: 'rg-label' }, 'Link (z. B. Datenblatt im Intranet)'), link,
      h('p', { class: 'rg-muted rg-small' }, 'Links öffnen sich in einem neuen Tab – nur beim Anklicken.'),
    );
    const r = await modal(isNew ? 'Info-Hotspot erstellen' : 'Info-Hotspot bearbeiten', body, [
      { label: isNew ? 'Verwerfen' : 'Löschen', value: 'delete', variant: 'danger' },
      { label: 'Abbrechen', value: 'cancel', variant: 'ghost' },
      { label: 'Speichern', value: 'save', variant: 'primary' },
    ]);
    if (r === 'save') {
      const url = link.value.trim();
      if (url && !safeUrl(url)) toast('Der Link ist ungültig (nur http, https oder mailto) und wurde nicht gespeichert.', 'warn');
      this.store.update((t) => {
        const x = t.locations.find((l) => l.id === locId)?.hotspots.find((y) => y.id === hsId);
        if (x) {
          x.title = title.value.trim() || 'Info';
          x.text = text.value.trim();
          x.link = url && safeUrl(url) ? url : null;
        }
      });
    } else if (r === 'delete' || (r === null && isNew)) {
      if (!isNew && !(await confirmDialog('Hotspot löschen', `«${hs.title}» löschen?`, 'Löschen', true))) return;
      this.store.update((t) => {
        const l = t.locations.find((x) => x.id === locId);
        if (l) l.hotspots = l.hotspots.filter((y) => y.id !== hsId);
      });
    }
  }

  async deleteLocation(id: string) {
    const l = this.store.location(id);
    if (!l) return;
    if (!(await confirmDialog('Standort löschen', `«${l.title}» mit allen Verbindungen und Hotspots löschen? (Rückgängig mit Strg+Z möglich)`, 'Löschen', true))) return;
    const wasCurrent = this.shell.currentId === id;
    this.store.update((t) => {
      t.locations = t.locations.filter((x) => x.id !== id);
      t.connections = t.connections.filter((c) => c.a !== id && c.b !== id);
      t.locations.sort((a, b) => a.order - b.order).forEach((x, i) => (x.order = i));
      if (t.startLocationId === id) t.startLocationId = t.locations[0]?.id ?? null;
    });
    if (wasCurrent && this.store.current.locations.length) this.goTo(this.store.current.startLocationId ?? this.store.current.locations[0].id);
  }

  // ---------- Modus ----------
  setMode(m: Mode) {
    this.mode = m;
    this.el.className = `rg-app rg-mode-${m}`;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('.rg-modeswitch [data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === m));
    this.shell.setEditMode(m === 'edit');
    this.cancelHotspot();
    requestAnimationFrame(() => this.shell.resize());
    try {
      localStorage.setItem('rundgang.mode', m);
    } catch {
      /* ignorieren */
    }
  }

  // ---------- Änderungen ----------
  private onChange(t: TourDoc, _prev: TourDoc | null, source: string, origin?: string) {
    this.undoBtn.disabled = !this.store.history.canUndo;
    this.redoBtn.disabled = !this.store.history.canRedo;
    if (document.activeElement !== this.titleInput) this.titleInput.value = t.title;
    void this.shell.setTour(t).then(() => this.refreshLive());
    this.locationsPanel.render(t);
    this.planPanel.render(t);
    this.locationPanel.update(t, origin);
    if (source !== 'load') {
      this.saveState.textContent = 'Speichert …';
      this.saving(t);
    }
    this.refreshFileState();
  }

  // ---------- Projektdatei ----------
  hasUnsavedFileChanges(): boolean {
    const t = this.store.current;
    if (!t.locations.length) return false;
    return fileStatus(t, this.fileLink).dirty;
  }

  private refreshFileState() {
    const st = fileStatus(this.store.current, this.fileLink);
    this.fileState.textContent = st.text;
    this.fileState.title = st.text;
    this.fileState.classList.toggle('dirty', st.dirty && this.store.current.locations.length > 0);
    this.saveBtn.classList.toggle('dirty', st.dirty);
    this.saveBtn.title = (this.fileLink?.handle ? `In «${this.fileLink.name}» speichern` : 'Projekt als .zip-Datei auf diesem PC bzw. im Netzlaufwerk speichern') + ' (Strg+S)';
  }

  /** Speichert das Projekt als .zip-Datei (Strg+S). saveAs fragt immer nach Ort und Namen. */
  async saveFile(saveAs: boolean): Promise<void> {
    if (this.savingFile) return;
    this.savingFile = true;
    this.saving.flush();
    const ov = progressOverlay('Projekt wird gespeichert …');
    try {
      const res = await saveProjectFile(this.store.current, saveAs, (d, t, l) => ov.set(d, t, l), () => ov.show());
      if (!res) return;
      this.fileLink = await getFileLink(this.tourId);
      if (res.kind === 'file') toast(`Gespeichert in «${res.name}» (${formatBytes(res.size)}).`, 'ok');
      else {
        toast(
          `«${res.name}» (${formatBytes(res.size)}) wurde in den Download-Ordner gespeichert. ` +
            'Verschiebe die Datei in deinen Projektordner. Später über «Projekt öffnen (.zip)» wieder laden.',
          'ok',
          9000,
        );
      }
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error', 8000);
    } finally {
      ov.remove();
      this.savingFile = false;
      this.refreshFileState();
    }
  }

  private async persist(t: TourDoc) {
    try {
      await saveTour(t);
      this.saveState.textContent = 'Im Browser gesichert';
    } catch (e) {
      this.saveState.textContent = 'Nicht gespeichert!';
      toast(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : e}. Ist der Speicher voll?`, 'error');
    }
  }

  private onLocationChanged() {
    const id = this.shell.currentId;
    const l = this.store.location(id);
    if (l?.planId && l.planId !== this.planPanel.view.planId) this.planPanel.view.setPlan(l.planId);
    this.planPanel.view.setCurrent(id);
    this.locationsPanel.render(this.store.current);
    this.locationPanel.render(this.store.current);
  }

  private onViewChanged(v: ViewPosition) {
    const l = this.shell.currentLocation;
    if (!l) return;
    const tv = this.shell.tv;
    if (!tv) return;
    const vfov = tv.viewer.dataHelper.zoomLevelToFov(v.zoom ?? 50);
    const size = tv.viewer.getSize();
    const hfov = (2 * Math.atan(Math.tan((vfov * Math.PI) / 360) * (size.width / Math.max(1, size.height))) * 180) / Math.PI;
    this.planPanel.view.setLive({ locationId: l.id, bearing: yawToBearing(v.yaw, l.headingOffset), hfov });
  }

  private refreshLive() {
    const v = this.shell.view;
    if (v) this.onViewChanged(v);
  }

  private onKey(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const typing = target.closest('input, textarea, select, [contenteditable="true"]');
    if (document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (this.store.current.locations.length || this.fileLink) void this.saveFile(e.shiftKey);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !typing && this.mode === 'edit') {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (!this.store.undo()) toast('Nichts mehr rückgängig zu machen.', 'info', 1500);
        return;
      }
      if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        this.store.redo();
        return;
      }
    }
    if (e.key === 'Escape' && this.pendingHotspot) {
      this.cancelHotspot();
      return;
    }
    if (!typing && this.mode === 'edit' && this.tab === 'plan' && (this.planPanel.el.contains(target) || target === document.body)) {
      if (this.planPanel.handleKey(e)) e.preventDefault();
    }
  }

  private emptyState(): HTMLElement {
    return h('div', { class: 'rg-dropzone-big' },
      icon('upload', 'rg-icon-xl'),
      h('h2', {}, 'Ziehe deine 360°-Fotos hierher'),
      h('p', {}, 'oder'),
      button('Bilder hinzufügen', () => this.pickFiles(), { icon: 'plus', variant: 'primary' }),
      h('p', { class: 'rg-muted rg-small' }, 'JPG, PNG oder WebP im Format 2:1 (equirektangular). Die Bilder bleiben auf diesem Gerät – es wird nichts hochgeladen.'),
    );
  }
}
