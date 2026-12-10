/** Startbildschirm: Liste aller Rundgänge in diesem Browser. */
import type { TourDoc } from '../core/model';
import { getFile, getFileLink, listTours, storageEstimate } from '../services/db';
import { canWriteFiles, fileStatus } from '../services/project-file';
import { button, formatBytes, h, icon, iconButton } from './dom';

export interface ProjectListActions {
  open(id: string): void;
  create(): void;
  importZip(): void;
  pickImagesForNew(): void;
  rename(t: TourDoc): void;
  remove(t: TourDoc): void;
  saveFile(t: TourDoc): void;
  exportTour(t: TourDoc): void;
}

export class ProjectList {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private urls: string[] = [];
  private storage: HTMLElement;

  constructor(private actions: ProjectListActions) {
    this.list = h('div', { class: 'rg-projects' });
    this.storage = h('p', { class: 'rg-muted rg-small' });
    this.el = h('div', { class: 'rg-app rg-screen-projects' },
      h('header', { class: 'rg-topbar' }, h('h1', { class: 'rg-title' }, icon('compass'), ' 360°-Rundgänge'), h('div', { class: 'rg-spacer' }),
        button('Projekt öffnen (.zip)', () => actions.importZip(), { icon: 'open', variant: 'ghost', attrs: { class: 'rg-btn rg-btn-ghost rg-btn-open', title: 'Gespeicherte Projektdatei (.zip) vom PC oder Netzlaufwerk öffnen' } }),
        button('Neuer Rundgang', () => actions.create(), { icon: 'plus', variant: 'primary' })),
      h('main', { class: 'rg-projects-main' },
        h('p', { class: 'rg-lead' },
          'Es wird nichts hochgeladen. Mit «Speichern» (Strg+S) legst du ein Projekt als .zip-Datei auf diesem PC oder im Netzlaufwerk ab; ',
          'mit «Projekt öffnen (.zip)» lädst du es später wieder – auch auf einem anderen PC. ',
          'Zusätzlich wird der Arbeitsstand laufend im Browser zwischengespeichert.'),
        canWriteFiles()
          ? null
          : h('p', { class: 'rg-muted rg-small' }, 'Hinweis: Dieser Browser kann Dateien nicht direkt überschreiben. «Speichern» legt die .zip im Download-Ordner ab. Mit Microsoft Edge oder Google Chrome wird direkt in die gewählte Datei gespeichert.'),
        this.list,
        this.storage,
      ),
    );
  }

  async render() {
    try {
      await this.renderInner();
    } catch (e) {
      this.list.replaceChildren(
        h('div', { class: 'rg-dropzone-big rg-error-box', role: 'alert' },
          h('h2', {}, 'Der Speicher des Browsers ist nicht verfügbar'),
          h('p', {}, `Fehler: ${e instanceof Error ? e.message : String(e)}`),
          h('p', {}, 'Mögliche Ursachen: privates Fenster (InPrivate/Inkognito), Speicher-Einstellungen des Browsers oder ein anderer Tab mit dem Rundgang-Tool. ' +
            'Bitte andere Tabs schliessen und die Seite neu laden. Mit Microsoft Edge oder Google Chrome im normalen Fenster öffnen.'),
          h('button', { type: 'button', class: 'rg-btn rg-btn-primary', onclick: () => location.reload() }, 'Seite neu laden'),
        ),
      );
    }
  }

  private async renderInner() {
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    const tours = await listTours();
    if (!tours.length) {
      this.list.replaceChildren(
        h('div', { class: 'rg-dropzone-big' },
          icon('upload', 'rg-icon-xl'),
          h('h2', {}, 'Ziehe deine 360°-Fotos hierher'),
          h('p', {}, 'Es wird automatisch ein neuer Rundgang angelegt. Ein gespeichertes Projekt (.zip) kannst du ebenfalls hierher ziehen.'),
          h('div', { class: 'rg-row rg-center' },
            button('Bilder auswählen', () => this.actions.pickImagesForNew(), { icon: 'plus', variant: 'primary' }),
            button('Projekt öffnen (.zip)', () => this.actions.importZip(), { icon: 'open' })),
          h('p', { class: 'rg-muted rg-small' }, 'JPG, PNG oder WebP im Format 2:1 (equirektangular).'),
        ),
      );
    } else {
      const cards = await Promise.all(tours.map((t) => this.card(t)));
      this.list.replaceChildren(h('ul', { class: 'rg-cards' }, ...cards));
    }
    const est = await storageEstimate();
    this.storage.textContent = est ? `Speicher belegt: ${formatBytes(est.usage)} von ca. ${formatBytes(est.quota)}.` : '';
  }

  private async card(t: TourDoc): Promise<HTMLElement> {
    const start = t.locations.find((l) => l.id === t.startLocationId) ?? t.locations[0];
    let img: HTMLElement = h('div', { class: 'rg-card-noimg' }, icon('image'));
    if (start) {
      const blob = await getFile(t.id, start.thumb);
      if (blob) {
        const u = URL.createObjectURL(blob);
        this.urls.push(u);
        img = h('img', { src: u, alt: '', width: 480, height: 240 });
      }
    }
    const placed = t.locations.filter((l) => l.position).length;
    const link = await getFileLink(t.id);
    const st = fileStatus(t, link);
    const open = h('button', { type: 'button', class: 'rg-card-open', 'aria-label': `«${t.title}» öffnen` }, img);
    open.addEventListener('click', () => this.actions.open(t.id));
    return h('li', { class: 'rg-card' },
      open,
      h('div', { class: 'rg-card-body' },
        h('h2', { class: 'rg-card-title' }, h('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), this.actions.open(t.id)) }, t.title)),
        h('p', { class: 'rg-muted rg-small' },
          `${t.locations.length} Standorte · ${placed} im Plan · ${t.connections.length} Verbindungen`, h('br'),
          `geändert ${new Date(t.updatedAt).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' })}`),
        h('p', { class: `rg-small rg-card-file${st.dirty && t.locations.length ? ' dirty' : ''}` }, icon(st.dirty ? 'info' : 'save'), h('span', {}, st.text)),
        h('div', { class: 'rg-row' },
          button('Öffnen', () => this.actions.open(t.id), { variant: 'primary' }),
          iconButton('edit', `«${t.title}» umbenennen`, () => this.actions.rename(t)),
          iconButton('save', link?.handle ? `«${t.title}» in «${link.name}» speichern` : `«${t.title}» als Projektdatei (.zip) speichern`, () => this.actions.saveFile(t)),
          iconButton('download', `«${t.title}» exportieren (Viewer-Paket, Speichern unter …)`, () => this.actions.exportTour(t)),
          iconButton('trash', `«${t.title}» aus dem Browser entfernen`, () => this.actions.remove(t)),
        ),
      ),
    );
  }

  destroy() {
    for (const u of this.urls) URL.revokeObjectURL(u);
  }
}
