/**
 * Viewer-Komponente: Photo Sphere Viewer + VirtualTourPlugin (3D-Bodenpfeile) + Markers + Gallery + Autorotate.
 *
 * Abweichungen vom Plugin-Standard (begründet):
 *  - Übergänge: Das Plugin dreht vor dem Wechsel auf den Pfeil und übernimmt dessen Yaw unverändert ins
 *    Zielbild. Für «Blickrichtung bleibt erhalten» braucht es aber die Umrechnung über die Heading-Offsets
 *    beider Bilder. Darum wird setCurrentNode() der Plugin-Instanz umhüllt: eigener kurzer Zoom/Schwenk,
 *    dann Aufruf des Originals mit berechnetem Ziel-Yaw (fade ohne Rotation → kein Ruckeln).
 *  - Bilder laden: Panoramen liegen in IndexedDB. Der Texture-Loader wird für «rg:»-Adressen auf einen
 *    eigenen LRU-Cache umgeleitet (nur aktuelles Bild + Nachbarn im Speicher, Object-URLs sofort freigegeben).
 *  - Kompass: eigene Anzeige, weil Plan-Nord = Yaw + Heading-Offset (CompassPlugin kennt das nicht).
 */
import { Cache as PsvCache, EquirectangularAdapter, Viewer } from '@photo-sphere-viewer/core';
import '@photo-sphere-viewer/core/index.css';
import { AutorotatePlugin } from '@photo-sphere-viewer/autorotate-plugin';
import { GalleryPlugin } from '@photo-sphere-viewer/gallery-plugin';
import '@photo-sphere-viewer/gallery-plugin/index.css';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import '@photo-sphere-viewer/markers-plugin/index.css';
import { VirtualTourPlugin, type VirtualTourLink, type VirtualTourNode } from '@photo-sphere-viewer/virtual-tour-plugin';
import '@photo-sphere-viewer/virtual-tour-plugin/index.css';

import { arrowScaleForDistance, arrowsFor, DEG, nearestArrow, normDeg, signedDeg, transferYaw, type ArrowInfo } from '../core/geo';
import type { Location, TourDoc, ViewPosition } from '../core/model';
import { prefersReducedMotion } from '../services/device';
import type { ImageCache } from '../services/image-cache';
import { escapeHtml } from '../ui/dom';

const PANO_PREFIX = 'rg:';
const ARROW_PX = 72;

export interface ViewerCallbacks {
  /** Standort gewechselt (nach Abschluss des Übergangs) */
  onLocationChanged?(locId: string, via: 'link' | 'jump' | 'history' | 'init'): void;
  /** Blickrichtung/Zoom geändert (häufig!) */
  onViewChanged?(view: ViewPosition): void;
  /** Klick ins Bild (nur Bearbeiten, für Hotspots) */
  onImageClick?(pos: { yaw: number; pitch: number }): boolean | void;
  onHotspotClick?(locId: string, hotspotId: string, anchor: HTMLElement | null): void;
  /** Pfeil im Bearbeitungsmodus gezogen: neuer Bild-Yaw (Grad) */
  onArrowDragged?(fromId: string, connectionId: string, yaw: number, done: boolean): void;
  /** vor einem Wechsel über einen Pfeil (für den History-Stapel) */
  onBeforeNavigate?(fromId: string, fromView: ViewPosition): void;
}

type LinkData = { connectionId: string; targetId: string; yawDeg: number };

export class TourViewer {
  readonly viewer: Viewer;
  readonly tourPlugin: VirtualTourPlugin;
  readonly markers: MarkersPlugin;
  readonly gallery: GalleryPlugin;
  readonly autorotate: AutorotatePlugin;
  private tour: TourDoc | null = null;
  private nodeJson = new Map<string, string>();
  private structureKey = '';
  private editMode = false;
  private navigating = false;
  private pendingVia: 'link' | 'jump' | 'history' | 'init' = 'init';
  private pendingView: ViewPosition | null = null;
  private keepViewOnReload = false;
  private origSetCurrentNode: VirtualTourPlugin['setCurrentNode'];
  private disposed = false;

  constructor(container: HTMLElement, private images: ImageCache, private cb: ViewerCallbacks = {}) {
    PsvCache.enabled = false;
    this.viewer = new Viewer({
      container,
      adapter: [EquirectangularAdapter, { useXmpData: false }] as never,
      loadingTxt: 'Bild wird geladen …',
      defaultZoomLvl: 30,
      touchmoveTwoFingers: false,
      mousewheelCtrlKey: false,
      keyboard: 'always',
      navbar: ['autorotate', 'zoom', 'gallery', 'caption', 'fullscreen'],
      lang: {
        zoom: 'Zoom',
        zoomOut: 'Verkleinern',
        zoomIn: 'Vergrössern',
        moveUp: 'Nach oben',
        moveDown: 'Nach unten',
        moveLeft: 'Nach links',
        moveRight: 'Nach rechts',
        description: 'Beschreibung',
        download: 'Herunterladen',
        fullscreen: 'Vollbild',
        loading: 'Wird geladen …',
        menu: 'Menü',
        close: 'Schliessen',
        twoFingers: 'Mit zwei Fingern bewegen',
        ctrlZoom: 'Strg + Mausrad zum Zoomen',
        loadError: 'Das Bild konnte nicht geladen werden',
        webglError: 'Ihr Browser unterstützt kein WebGL',
        gallery: 'Bildleiste',
        autorotate: 'Automatisch drehen',
      } as never,
      plugins: [
        MarkersPlugin.withConfig({ clickEventOnMarker: false }),
        GalleryPlugin.withConfig({ visibleOnLoad: matchMedia('(min-width: 700px)').matches, hideOnClick: false, thumbnailSize: { width: 160, height: 80 } }),
        AutorotatePlugin.withConfig({ autostartDelay: null as unknown as number, autostartOnIdle: false, autorotateSpeed: '1.5rpm', autorotatePitch: 0 }),
        VirtualTourPlugin.withConfig({
          dataMode: 'client',
          positionMode: 'manual',
          renderMode: '3d',
          preload: false,
          showLinkTooltip: true,
          linksOnCompass: false,
          arrowStyle: { element: (link: VirtualTourLink) => this.buildArrow(link), size: { width: ARROW_PX, height: ARROW_PX } },
          // Pfeile perspektivisch am Boden, Blickwinkel auf die Bodenebene 25°–35°
          arrowsPosition: { minPitch: 25 * DEG, maxPitch: 35 * DEG, linkOverlapAngle: 20 * DEG },
          getLinkTooltip: (content: string) => content,
        }),
      ],
    });
    this.tourPlugin = this.viewer.getPlugin(VirtualTourPlugin) as VirtualTourPlugin;
    this.markers = this.viewer.getPlugin(MarkersPlugin) as MarkersPlugin;
    this.gallery = this.viewer.getPlugin(GalleryPlugin) as GalleryPlugin;
    this.autorotate = this.viewer.getPlugin(AutorotatePlugin) as AutorotatePlugin;

    // Panoramen aus dem eigenen Cache liefern (IndexedDB statt Netzwerk; dekodierte Bilder wiederverwenden)
    const tl = this.viewer.textureLoader as unknown as {
      loadFile: (url: string, p?: ((n: number) => void) | null, k?: string) => Promise<Blob>;
      blobToImage: (b: Blob) => Promise<HTMLImageElement>;
    };
    const origFile = tl.loadFile.bind(tl);
    const origToImage = tl.blobToImage.bind(tl);
    tl.loadFile = (url, onProgress, key) => {
      if (typeof url === 'string' && url.startsWith(PANO_PREFIX)) {
        onProgress?.(0);
        return this.images.panorama(url.slice(PANO_PREFIX.length)).then((r) => {
          onProgress?.(100);
          return r.blob;
        });
      }
      return origFile(url, onProgress, key);
    };
    tl.blobToImage = (blob) => this.images.decodedFor(blob) ?? origToImage(blob);

    // Übergänge mit erhaltener Blickrichtung
    this.origSetCurrentNode = this.tourPlugin.setCurrentNode.bind(this.tourPlugin);
    (this.tourPlugin as { setCurrentNode: VirtualTourPlugin['setCurrentNode'] }).setCurrentNode = (id, options, fromLink) =>
      this.navigate(id, options, fromLink);

    this.tourPlugin.addEventListener('node-changed', ({ node }) => {
      const via = this.pendingVia;
      this.pendingVia = 'jump';
      this.updateMemory(node.id);
      this.cb.onLocationChanged?.(node.id, via);
    });
    this.tourPlugin.addEventListener('enter-arrow', ({ link }) => {
      const target = this.tour?.locations.find((l) => l.id === link.nodeId);
      if (target) this.images.preload(target.image);
    });
    this.viewer.addEventListener('position-updated', () => this.emitView());
    this.viewer.addEventListener('zoom-updated', () => this.emitView());
    this.viewer.addEventListener('click', ({ data }) => {
      if (!this.editMode || data.rightclick || data.marker) return;
      if ((data.target as HTMLElement | undefined)?.closest?.('.psv-virtual-tour-link')) return;
      this.cb.onImageClick?.({ yaw: normDeg(data.yaw / DEG), pitch: data.pitch / DEG });
    });
    this.markers.addEventListener('select-marker', ({ marker }) => {
      const cur = this.currentId;
      if (cur) this.cb.onHotspotClick?.(cur, marker.id, (marker.domElement as HTMLElement | undefined) ?? null);
    });
    this.viewer.addEventListener('key-press', (e) => this.onKey(e));
    // Tastaturbedienung: Ansicht fokussierbar; Klick in die Ansicht holt den Fokus
    container.tabIndex = 0;
    container.setAttribute('role', 'application');
    container.setAttribute('aria-roledescription', '360°-Ansicht');
    container.setAttribute('aria-label', '360°-Ansicht. Pfeiltasten links/rechts: umsehen. Pfeil hoch oder W: vorwärts gehen. Pfeil runter oder S: zurück gehen. Plus/Minus: Zoom.');
    container.addEventListener('pointerdown', () => {
      if (document.activeElement !== container) container.focus({ preventScroll: true });
    });
  }

  get currentId(): string | null {
    return this.tourPlugin.getCurrentNode()?.id ?? null;
  }

  setEditMode(on: boolean): void {
    this.editMode = on;
    this.viewer.container.classList.toggle('rg-edit', on);
    if (this.tour) this.sync(this.tour, true);
  }

  getView(): ViewPosition {
    const p = this.viewer.getPosition();
    return { yaw: normDeg(p.yaw / DEG), pitch: p.pitch / DEG, zoom: this.viewer.getZoomLevel() };
  }

  private emitView() {
    this.cb.onViewChanged?.(this.getView());
  }

  /** Rundgang anzeigen bzw. nach Änderungen aktualisieren. */
  sync(tour: TourDoc, force = false, startId?: string): void {
    this.tour = tour;
    if (!tour.locations.length) return;
    const nodes = tour.locations.map((l) => this.buildNode(tour, l));
    const structure = tour.locations.map((l) => `${l.id}:${l.image}`).sort().join(',');
    const current = this.currentId;
    if (structure !== this.structureKey || !current) {
      this.structureKey = structure;
      this.nodeJson = new Map(nodes.map((n) => [n.id, nodeKey(n)]));
      const keep = current && tour.locations.some((l) => l.id === current) ? current : null;
      if (keep) {
        this.keepViewOnReload = true;
        this.pendingView = this.getView();
      }
      this.pendingVia = keep ? 'jump' : 'init';
      this.tourPlugin.setNodes(nodes, keep ?? startId);
      return;
    }
    for (const n of nodes) {
      const key = nodeKey(n);
      if (force || this.nodeJson.get(n.id) !== key) {
        this.nodeJson.set(n.id, key);
        this.tourPlugin.updateNode({ id: n.id, name: n.name, links: n.links, markers: n.markers, thumbnail: n.thumbnail });
      }
    }
  }

  private buildNode(tour: TourDoc, l: Location): VirtualTourNode {
    const arrows = arrowsFor(l, tour.locations, tour.connections, tour.plans);
    const byId = new Map(tour.locations.map((x) => [x.id, x]));
    return {
      id: l.id,
      panorama: PANO_PREFIX + l.image,
      name: l.title,
      thumbnail: this.images.cachedUrl(l.thumb),
      links: arrows
        .filter((a) => byId.has(a.targetId))
        .map((a) => {
          const { scale, depth } = arrowScaleForDistance(a.meters);
          const size = Math.round(ARROW_PX * scale);
          const data: LinkData = { connectionId: a.connectionId, targetId: a.targetId, yawDeg: a.yaw };
          return {
            nodeId: a.targetId,
            position: { yaw: a.yaw * DEG, pitch: 0 },
            linkOffset: { depth },
            arrowStyle: { size: { width: size, height: size } },
            data,
          } satisfies VirtualTourLink;
        }),
      markers: l.hotspots.map((h) => ({
        id: h.id,
        position: { yaw: h.yaw * DEG, pitch: h.pitch * DEG },
        html: `<span class="rg-hotspot-icon" aria-hidden="true">i</span>`,
        size: { width: 34, height: 34 },
        anchor: 'center center',
        className: 'rg-hotspot',
        tooltip: { content: escapeHtml(h.title || 'Info'), position: 'top center' },
        data: { hotspot: true },
      })),
    };
  }

  private buildArrow(link: VirtualTourLink): HTMLElement {
    const el = document.createElement('div');
    el.className = 'rg-arrow' + (this.editMode ? ' psv--capture-event rg-arrow-edit' : '');
    el.dataset.target = link.nodeId;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="46" class="rg-arrow-bg"/>
      <path d="M50 16 L80 58 L62 58 L62 84 L38 84 L38 58 L20 58 Z" class="rg-arrow-fg"/></svg>`;
    if (this.editMode) this.attachArrowDrag(el, link);
    return el;
  }

  /** Bearbeiten: Pfeil seitlich ziehen = Richtung korrigieren; kurzer Klick = hingehen. */
  private attachArrowDrag(el: HTMLElement, link: VirtualTourLink) {
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const data = link.data as LinkData;
      const from = this.currentId;
      if (!from) return;
      const startX = ev.clientX;
      const startY = ev.clientY;
      let moved = false;
      const rect = this.viewer.container.getBoundingClientRect();
      const yawAt = (e: PointerEvent) => {
        const p = this.viewer.dataHelper.viewerCoordsToSphericalCoords({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        return p ? normDeg(p.yaw / DEG) : null;
      };
      const move = (e: PointerEvent) => {
        if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return;
        moved = true;
        const y = yawAt(e);
        if (y !== null) this.cb.onArrowDragged?.(from, data.connectionId, y, false);
      };
      const up = (e: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (moved) {
          const y = yawAt(e);
          if (y !== null) this.cb.onArrowDragged?.(from, data.connectionId, y, true);
        } else {
          this.tourPlugin.setCurrentNode(link.nodeId, undefined, link);
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  /**
   * Wechsel zu einem Standort.
   *  - über Pfeil (fromLink): kurzer Schwenk/Zoom in Pfeilrichtung, Blickrichtung bleibt erhalten
   *  - Sprung (Galerie/Minikarte): Startansicht des Ziels
   *  - History: gespeicherte Ansicht
   */
  private async navigate(
    id: string,
    options?: Parameters<VirtualTourPlugin['setCurrentNode']>[1],
    fromLink?: VirtualTourLink,
  ): Promise<boolean> {
    const tour = this.tour;
    const target = tour?.locations.find((l) => l.id === id);
    if (!tour || !target) return false;
    const fromId = this.currentId;
    const from = tour.locations.find((l) => l.id === fromId);
    const reduced = prefersReducedMotion();
    const ms = tour.settings.transitionMs;

    // Neuaufbau nach Strukturänderung: aktuelle Ansicht behalten
    if (this.keepViewOnReload && this.pendingView) {
      const v = this.pendingView;
      this.keepViewOnReload = false;
      this.pendingView = null;
      return this.origSetCurrentNode(id, { ...options, effect: 'none', rotation: false, showLoader: false, rotateTo: toRad(v), zoomTo: v.zoom }, fromLink);
    }

    if (from && fromLink && from.id !== id) {
      if (this.navigating) return false;
      this.navigating = true;
      const view = this.getView();
      this.cb.onBeforeNavigate?.(from.id, view);
      const linkYaw = (fromLink.data as LinkData | undefined)?.yawDeg ?? normDeg(((fromLink.position as { yaw?: number } | undefined)?.yaw ?? 0) / DEG);
      try {
        if (!reduced) {
          // «Schritt»: leicht hineinzoomen und kurz (max. ±20°) in Richtung Pfeil schwenken
          const diff = signedDeg(linkYaw - view.yaw);
          const pan = Math.max(-20, Math.min(20, diff));
          await this.viewer.animate({
            yaw: normDeg(view.yaw + pan) * DEG,
            pitch: view.pitch * DEG,
            zoom: Math.min(100, (view.zoom ?? 50) + 15),
            speed: 260,
          });
        }
        // Blickrichtung erhalten (wie Street View): gleiche Plan-Peilung wie vor dem Klick
        const yawB = transferYaw(view.yaw, from.headingOffset, target.headingOffset);
        this.pendingVia = 'link';
        return await this.origSetCurrentNode(
          id,
          {
            showLoader: false,
            effect: reduced ? 'none' : 'fade',
            rotation: false,
            speed: reduced ? 0 : ms,
            rotateTo: { yaw: yawB * DEG, pitch: view.pitch * DEG },
            zoomTo: view.zoom,
            ...options,
          },
          fromLink,
        );
      } finally {
        this.navigating = false;
      }
    }

    // Sprung (Galerie, Minikarte, History, Deep-Link)
    const sv = this.pendingView ?? target.startView ?? { yaw: 0, pitch: 0, zoom: 30 };
    this.pendingView = null;
    if (from && from.id !== id && this.pendingVia !== 'history') this.cb.onBeforeNavigate?.(from.id, this.getView());
    if (this.pendingVia !== 'history' && this.pendingVia !== 'init') this.pendingVia = 'jump';
    return this.origSetCurrentNode(
      id,
      {
        showLoader: true,
        effect: reduced || !from ? 'none' : 'fade',
        rotation: false,
        speed: reduced ? 0 : ms,
        rotateTo: toRad(sv),
        zoomTo: sv.zoom ?? 30,
        ...options,
      },
      undefined,
    );
  }

  /** Zu Standort springen (Galerie, Minikarte, Deep-Link). */
  goTo(id: string, view?: ViewPosition | null, via: 'jump' | 'history' | 'init' = 'jump'): Promise<boolean> {
    if (id === this.currentId && view) {
      this.viewer.rotate(toRad(view));
      if (view.zoom !== undefined) this.viewer.zoom(view.zoom);
      return Promise.resolve(true);
    }
    this.pendingVia = via;
    this.pendingView = view ?? null;
    return this.tourPlugin.setCurrentNode(id);
  }

  /** Wie ↑ in Street View: Pfeil nahe der Blickrichtung gehen. back = ↓ (Pfeil hinter mir). */
  walk(back = false): boolean {
    const node = this.tourPlugin.getCurrentNode();
    if (!node || this.navigating) return false;
    const view = this.getView();
    const arrows = (node.links ?? []).map((l) => ({ link: l, yaw: (l.data as LinkData).yawDeg }));
    const best = nearestArrow(arrows, back ? normDeg(view.yaw + 180) : view.yaw, 90);
    if (!best) return false;
    void this.tourPlugin.setCurrentNode(best.link.nodeId, undefined, best.link);
    return true;
  }

  currentArrows(): ArrowInfo[] {
    const t = this.tour;
    const l = t?.locations.find((x) => x.id === this.currentId);
    return t && l ? arrowsFor(l, t.locations, t.connections, t.plans) : [];
  }

  private onKey(e: { key: string; originalEvent: KeyboardEvent; preventDefault(): void }) {
    const ev = e.originalEvent;
    const target = ev.target as HTMLElement | null;
    // Tastatur gehört dem Eingabefeld / der Seitenleiste / einem Dialog
    const busy = target?.closest?.('input, textarea, select, [contenteditable="true"], dialog, [role="tablist"], [role="radiogroup"], .rg-side, .rg-plan, .rg-popup');
    if (busy || ev.ctrlKey || ev.metaKey || ev.altKey || document.querySelector('dialog[open]')) {
      e.preventDefault();
      return;
    }
    const k = e.key;
    if (k === 'ArrowUp' || k === 'w' || k === 'W') {
      e.preventDefault();
      ev.preventDefault();
      this.walk(false);
    } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
      e.preventDefault();
      ev.preventDefault();
      this.walk(true);
    }
  }

  /** nur aktuelles Bild + direkte Nachbarn im Speicher halten */
  private updateMemory(id: string) {
    const t = this.tour;
    if (!t) return;
    const cur = t.locations.find((l) => l.id === id);
    if (!cur) return;
    const neighbours = t.connections
      .filter((c) => c.a === id || c.b === id)
      .map((c) => (c.a === id ? c.b : c.a))
      .map((n) => t.locations.find((l) => l.id === n)?.image)
      .filter((x): x is string => !!x);
    this.images.keepOnly([cur.image, ...neighbours]);
  }

  setAutorotate(on: boolean) {
    if (on) this.autorotate.start();
    else this.autorotate.stop();
  }

  resize() {
    this.viewer.autoSize();
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    this.viewer.destroy();
  }
}

function toRad(v: ViewPosition) {
  return { yaw: v.yaw * DEG, pitch: v.pitch * DEG };
}

function nodeKey(n: VirtualTourNode): string {
  return JSON.stringify({ n: n.name, l: n.links?.map((l) => [l.nodeId, l.position, l.linkOffset, l.arrowStyle?.size]), m: n.markers?.map((m) => [m.id, m.position, m.tooltip]), t: n.thumbnail });
}

