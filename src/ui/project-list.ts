/** Startbildschirm: Liste aller Rundgänge in diesem Browser. */
import type { TourDoc } from '../core/model';
import { getFile, listTours, storageEstimate } from '../services/db';
import { button, formatBytes, h, icon, iconButton } from './dom';

export interface ProjectListActions {
  open(id: string): void;
  create(): void;
  importZip(): void;
  pickImagesForNew(): void;
  rename(t: TourDoc): void;
  remove(t: TourDoc): void;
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
        button('Rundgang importieren (.zip)', () => actions.importZip(), { icon: 'upload', variant: 'ghost' }),
        button('Neuer Rundgang', () => actions.create(), { icon: 'plus', variant: 'primary' })),
      h('main', { class: 'rg-projects-main' },
        h('p', { class: 'rg-lead' }, 'Alle Daten bleiben auf diesem Gerät im Browser gespeichert. Es wird nichts hochgeladen.'),
        this.list,
        this.storage,
      ),
    );
  }

  async render() {
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    const tours = await listTours();
    if (!tours.length) {
      this.list.replaceChildren(
        h('div', { class: 'rg-dropzone-big' },
          icon('upload', 'rg-icon-xl'),
          h('h2', {}, 'Ziehe deine 360°-Fotos hierher'),
          h('p', {}, 'Es wird automatisch ein neuer Rundgang angelegt.'),
          h('div', { class: 'rg-row rg-center' },
            button('Bilder auswählen', () => this.actions.pickImagesForNew(), { icon: 'plus', variant: 'primary' }),
            button('Rundgang importieren (.zip)', () => this.actions.importZip(), { icon: 'upload' })),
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
    const open = h('button', { type: 'button', class: 'rg-card-open', 'aria-label': `«${t.title}» öffnen` }, img);
    open.addEventListener('click', () => this.actions.open(t.id));
    return h('li', { class: 'rg-card' },
      open,
      h('div', { class: 'rg-card-body' },
        h('h2', { class: 'rg-card-title' }, h('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), this.actions.open(t.id)) }, t.title)),
        h('p', { class: 'rg-muted rg-small' },
          `${t.locations.length} Standorte · ${placed} im Plan · ${t.connections.length} Verbindungen`, h('br'),
          `geändert ${new Date(t.updatedAt).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' })}`),
        h('div', { class: 'rg-row' },
          button('Öffnen', () => this.actions.open(t.id), { variant: 'primary' }),
          iconButton('edit', `«${t.title}» umbenennen`, () => this.actions.rename(t)),
          iconButton('download', `«${t.title}» exportieren`, () => this.actions.exportTour(t)),
          iconButton('trash', `«${t.title}» löschen`, () => this.actions.remove(t)),
        ),
      ),
    );
  }

  destroy() {
    for (const u of this.urls) URL.revokeObjectURL(u);
  }
}
