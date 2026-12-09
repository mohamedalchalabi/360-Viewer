/**
 * Viewer mit allen Bedienelementen, die auch im reinen Ansehen-Modus / Viewer-Paket gebraucht werden:
 * Panorama, Bodenpfeile, Bildleiste, Minikarte, Kompass, Zurück-Taste, Info-Hotspot-Anzeige, Deep-Links.
 */
import { DEG, normDeg, yawToBearing } from '../core/geo';
import type { Hotspot, Location, TourDoc, ViewPosition } from '../core/model';
import type { ImageCache } from '../services/image-cache';
import { PlanView } from '../plan/plan-view';
import { h, icon, iconButton, safeUrl } from '../ui/dom';
import { NavHistory } from './nav-history';
import { TourViewer, type ViewerCallbacks } from './tour-viewer';

export interface ShellOptions {
  /** Bearbeitungsfunktionen in der Hotspot-Anzeige */
  hotspotActions?: (loc: Location, hs: Hotspot, close: () => void) => HTMLElement[];
  onLocationChanged?(id: string): void;
  onViewChanged?(view: ViewPosition): void;
  onImageClick?: ViewerCallbacks['onImageClick'];
  onArrowDragged?: ViewerCallbacks['onArrowDragged'];
  /** Deep-Link auf einen Standort, der nicht in diesem Rundgang ist */
  onUnknownLocation?(id: string): void;
  emptyState?: () => HTMLElement;
}

export class ViewerShell {
  readonly el: HTMLElement;
  private stage: HTMLElement;
  private viewerHost: HTMLElement;
  tv: TourViewer | null = null;
  private tour: TourDoc | null = null;
  readonly nav: NavHistory;
  private minimap: PlanView;
  private minimapBox: HTMLElement;
  private compassRose: HTMLElement;
  private backBtn: HTMLButtonElement;
  private popup: HTMLElement;
  private empty: HTMLElement;
  private live: ViewPosition | null = null;
  private initialId: string | null = null;
  private thumbsReady: Promise<void> = Promise.resolve();
  private announce: HTMLElement;

  constructor(private images: ImageCache, private opts: ShellOptions = {}) {
    this.viewerHost = h('div', { class: 'rg-viewer' });
    this.minimap = new PlanView({
      editable: false,
      planImageUrl: (p) => (p.image ? this.images.cachedUrl(p.image) ?? null : null),
      onLocationClick: (id) => this.goTo(id),
    });
    const minimapToggle = iconButton('map', 'Minikarte ein-/ausblenden', () => {
      this.minimapBox.classList.toggle('collapsed');
      const collapsed = this.minimapBox.classList.contains('collapsed');
      minimapToggle.setAttribute('aria-expanded', String(!collapsed));
      if (!collapsed) this.minimap.render();
    }, { 'aria-expanded': 'true' });
    this.minimapBox = h('div', { class: 'rg-minimap' }, h('div', { class: 'rg-minimap-head' }, h('span', { class: 'rg-minimap-title' }, 'Lageplan'), minimapToggle), this.minimap.el);
    if (matchMedia('(max-width: 600px)').matches) this.minimapBox.classList.add('collapsed');

    this.compassRose = h('div', { class: 'rg-compass-rose' });
    this.compassRose.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30"/><path class="n" d="M32 8 L39 32 L25 32 Z"/><path class="s" d="M32 56 L39 32 L25 32 Z"/><text x="32" y="7" text-anchor="middle">N</text></svg>`;
    const compass = h('button', { type: 'button', class: 'rg-compass', title: 'Kompass – Klick: nach Plan-Nord schauen', 'aria-label': 'Nach Norden ausrichten' }, this.compassRose);
    compass.addEventListener('click', () => {
      const l = this.currentLocation;
      if (l && this.tv) this.tv.viewer.animate({ yaw: normDeg(-l.headingOffset) * DEG, pitch: this.tv.viewer.getPosition().pitch, speed: 400 });
    });
    this.backBtn = h('button', { type: 'button', class: 'rg-btn rg-back', disabled: true, title: 'Zurück zum vorherigen Standort' }, icon('back'), h('span', {}, 'Zurück'));
    this.backBtn.addEventListener('click', () => this.nav.back());
    this.popup = h('div', { class: 'rg-popup', role: 'dialog', 'aria-modal': 'false', hidden: true });
    this.empty = h('div', { class: 'rg-empty', hidden: true });
    this.announce = h('div', { class: 'rg-sr-only', 'aria-live': 'polite' });

    this.stage = h(
      'div',
      { class: 'rg-stage' },
      this.viewerHost,
      h('div', { class: 'rg-overlay-tl' }, this.backBtn, compass),
      this.minimapBox,
      this.popup,
      this.empty,
      this.announce,
    );
    this.el = this.stage;

    this.nav = new NavHistory((id, view) => {
      if (this.tour?.locations.some((l) => l.id === id || l.slug === id)) {
        const loc = this.tour.locations.find((l) => l.id === id || l.slug === id)!;
        this.tv?.goTo(loc.id, view, 'history');
      } else this.opts.onUnknownLocation?.(id);
    });
    this.nav.subscribe(() => (this.backBtn.disabled = !this.nav.canGoBack));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.popup.hidden) this.closePopup();
    });
  }

  get currentId(): string | null {
    return this.tv?.currentId ?? null;
  }

  get currentLocation(): Location | undefined {
    const id = this.currentId;
    return this.tour?.locations.find((l) => l.id === id);
  }

  get view(): ViewPosition | null {
    return this.tv ? this.tv.getView() : null;
  }

  /** Startstandort für die erste Anzeige (z. B. aus Deep-Link). */
  setInitialLocation(id: string | null) {
    this.initialId = id;
  }

  async setTour(tour: TourDoc) {
    const first = this.tour === null || this.tour.id !== tour.id;
    this.tour = tour;
    // Vorschaubilder und Pläne als Object-URL bereitstellen (für Galerie, Tooltips, Minikarte)
    const need = [...tour.locations.map((l) => l.thumb), ...tour.plans.map((p) => p.image).filter((x): x is string => !!x)].filter((p) => !this.images.cachedUrl(p));
    if (need.length) {
      this.thumbsReady = Promise.all(need.map((p) => this.images.objectUrl(p))).then(() => undefined);
      await this.thumbsReady;
      if (this.tour !== tour) return; // inzwischen neuer Stand
    }
    this.minimap.setTour(tour);
    this.minimapBox.hidden = !tour.locations.some((l) => l.position);
    if (!tour.locations.length) {
      this.tv?.destroy();
      this.tv = null;
      this.empty.hidden = false;
      this.empty.replaceChildren(this.opts.emptyState?.() ?? h('p', {}, 'Dieser Rundgang enthält noch keine Bilder.'));
      return;
    }
    this.empty.hidden = true;
    if (!this.tv) {
      this.tv = new TourViewer(this.viewerHost, this.images, {
        onLocationChanged: (id, via) => this.locationChanged(id, via),
        onViewChanged: (v) => this.viewChanged(v),
        onBeforeNavigate: (from, view) => this.nav.rememberView(from, view),
        onImageClick: (p) => this.opts.onImageClick?.(p),
        onArrowDragged: (...a) => this.opts.onArrowDragged?.(...a),
        onHotspotClick: (locId, hsId, anchor) => this.openHotspot(locId, hsId, anchor),
      });
      this.tv.setEditMode(this.editMode);
      this.stage.classList.toggle('rg-gallery-open', matchMedia('(min-width: 700px)').matches);
      this.tv.gallery.addEventListener('show-gallery', () => this.stage.classList.add('rg-gallery-open'));
      this.tv.gallery.addEventListener('hide-gallery', () => this.stage.classList.remove('rg-gallery-open'));
      const startId = this.resolveStart(tour);
      this.tv.setAutorotate(false);
      this.pendingInit = startId;
      this.tv.sync(tour, false, startId);
    } else {
      this.tv.sync(tour);
    }
    if (first) this.minimap.fit();
  }

  private pendingInit: string | null = null;
  private editMode = false;

  setEditMode(on: boolean) {
    this.editMode = on;
    this.tv?.setEditMode(on);
    this.stage.classList.toggle('rg-stage-edit', on);
  }

  private resolveStart(tour: TourDoc): string {
    const want = this.initialId;
    const byWant = want ? tour.locations.find((l) => l.id === want || l.slug === want) : undefined;
    return byWant?.id ?? tour.startLocationId ?? [...tour.locations].sort((a, b) => a.order - b.order)[0].id;
  }

  private locationChanged(id: string, via: string) {
    const loc = this.tour?.locations.find((l) => l.id === id);
    if (this.pendingInit) {
      this.pendingInit = null;
      this.nav.init(id);
      // erste Anzeige: Startansicht anwenden
      if (loc?.startView && this.tv) {
        this.tv.viewer.rotate({ yaw: loc.startView.yaw * DEG, pitch: loc.startView.pitch * DEG });
        if (loc.startView.zoom !== undefined) this.tv.viewer.zoom(loc.startView.zoom);
      }
    } else if (via === 'link' || via === 'jump') this.nav.push(id);
    this.closePopup();
    this.minimap.setCurrent(id);
    this.minimapBox.hidden = !this.tour?.locations.some((l) => l.position);
    if (loc) this.announce.textContent = `Standort: ${loc.title}`;
    this.viewChanged(this.tv!.getView());
    this.opts.onLocationChanged?.(id);
  }

  private viewChanged(v: ViewPosition) {
    this.live = v;
    const loc = this.currentLocation;
    if (!loc || !this.tv) return;
    const b = yawToBearing(v.yaw, loc.headingOffset);
    this.compassRose.style.transform = `rotate(${-b}deg)`;
    const vfov = this.tv.viewer.dataHelper.zoomLevelToFov(v.zoom ?? 50);
    const size = this.tv.viewer.getSize();
    const hfov = (2 * Math.atan(Math.tan((vfov * DEG) / 2) * (size.width / Math.max(1, size.height)))) / DEG;
    this.minimap.setLive({ locationId: loc.id, bearing: b, hfov });
    this.opts.onViewChanged?.(v);
  }

  get liveView(): ViewPosition | null {
    return this.live;
  }

  goTo(id: string, view?: ViewPosition | null) {
    if (!this.tv) return;
    void this.tv.goTo(id, view ?? null, 'jump');
  }

  // ---------- Info-Hotspots ----------
  openHotspot(locId: string, hsId: string, anchor?: HTMLElement | null) {
    const loc = this.tour?.locations.find((l) => l.id === locId);
    const hs = loc?.hotspots.find((x) => x.id === hsId);
    if (!loc || !hs) return;
    const url = safeUrl(hs.link);
    const close = () => this.closePopup();
    const closeBtn = iconButton('close', 'Schliessen', close, { class: 'rg-btn rg-btn-icon rg-popup-close' });
    const parts: (HTMLElement | null)[] = [
      h('div', { class: 'rg-popup-head' }, h('h3', { id: 'rg-popup-title' }, hs.title || 'Info'), closeBtn),
      hs.text ? h('p', { class: 'rg-popup-text' }, hs.text) : null,
      url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'rg-popup-link' }, icon('link'), h('span', {}, linkLabel(url))) : null,
      ...(this.opts.hotspotActions ? [h('div', { class: 'rg-popup-actions' }, ...this.opts.hotspotActions(loc, hs, close))] : []),
    ];
    this.popup.replaceChildren(...parts.filter((x): x is HTMLElement => !!x));
    this.popup.setAttribute('aria-labelledby', 'rg-popup-title');
    this.popup.hidden = false;
    // neben dem Hotspot positionieren, auf kleinen Bildschirmen unten
    const sr = this.stage.getBoundingClientRect();
    if (anchor && sr.width > 600) {
      const ar = anchor.getBoundingClientRect();
      const left = Math.min(sr.width - 340, Math.max(10, ar.left - sr.left + ar.width + 10));
      const top = Math.min(sr.height - 200, Math.max(10, ar.top - sr.top - 20));
      this.popup.style.left = `${left}px`;
      this.popup.style.top = `${top}px`;
      this.popup.classList.remove('docked');
    } else this.popup.classList.add('docked');
    closeBtn.focus();
  }

  closePopup() {
    if (!this.popup.hidden) {
      this.popup.hidden = true;
    }
  }

  resize() {
    this.tv?.resize();
    this.minimap.render();
  }

  destroy() {
    this.nav.destroy();
    this.minimap.destroy();
    this.tv?.destroy();
    this.tv = null;
  }
}

function linkLabel(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'mailto:') return u.pathname;
    const file = u.pathname.split('/').pop();
    return file && /\.\w{2,4}$/.test(file) ? `${decodeURIComponent(file)} (${u.hostname})` : `Link öffnen (${u.hostname})`;
  } catch {
    return 'Link öffnen';
  }
}
