/**
 * Einstieg für das Viewer-Paket (nur Ansehen). Liest tour.json (eingebettet oder daneben)
 * und lädt die Bilder relativ zur index.html. Keine externen Verbindungen.
 */
import './styles/app.css';
import type { TourDoc } from './core/model';
import { migrateTour } from './core/tour';
import { ImageCache } from './services/image-cache';
import { h } from './ui/dom';
import { ViewerShell } from './viewer/viewer-shell';

async function loadTour(): Promise<TourDoc> {
  const inline = document.getElementById('rg-tour-data')?.textContent?.trim();
  if (inline && inline !== 'null') return migrateTour(JSON.parse(inline));
  const res = await fetch('tour.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('tour.json wurde nicht gefunden.');
  return migrateTour(await res.json());
}

async function main() {
  const app = document.getElementById('app')!;
  if (location.protocol === 'file:') {
    app.append(
      h('div', { class: 'rg-fatal' },
        h('h1', {}, 'Bitte über einen Webserver öffnen'),
        h('p', {}, 'Aus Sicherheitsgründen kann der Browser 360°-Bilder nicht direkt von der Festplatte (file://) anzeigen. Legen Sie den Ordner auf einen internen Webserver oder SharePoint und öffnen Sie dort index.html. Anleitung: siehe README.'),
      ),
    );
    return;
  }
  let tour: TourDoc;
  try {
    tour = await loadTour();
  } catch (e) {
    app.append(h('div', { class: 'rg-fatal' }, h('h1', {}, 'Rundgang konnte nicht geladen werden'), h('p', {}, String(e instanceof Error ? e.message : e))));
    return;
  }
  document.title = tour.title;
  const images = new ImageCache({
    get: async (path) => {
      const r = await fetch(path);
      return r.ok ? r.blob() : undefined;
    },
    url: (path) => new URL(path, location.href).href,
  });
  const shell = new ViewerShell(images, {});
  const header = h('header', { class: 'rg-topbar rg-topbar-view' }, h('h1', { class: 'rg-title' }, tour.title));
  app.append(h('div', { class: 'rg-app rg-mode-view' }, header, h('main', { class: 'rg-main' }, shell.el)));
  const hash = decodeURIComponent(location.hash.slice(1));
  shell.setInitialLocation(hash || null);
  await shell.setTour(tour);
}

void main();
