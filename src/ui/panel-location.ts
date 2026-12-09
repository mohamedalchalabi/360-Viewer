/** Panel «Standort»: Titel, Ausrichtung (Heading-Offset), Startansicht, Wege, Info-Hotspots. */
import { arrowsFor, bearing, normDeg, signedDeg } from '../core/geo';
import type { Location, TourDoc } from '../core/model';
import { newId } from '../core/ids';
import { button, h, icon, iconButton, toast } from './dom';
import type { EditorCtx } from './context';

export const LOCATION_ORIGIN = 'location-panel';

export class LocationPanel {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private headingNum: HTMLInputElement | null = null;
  private renderedFor: string | null = null;

  constructor(private ctx: EditorCtx) {
    this.body = h('div', { class: 'rg-panel-body' });
    this.el = h('section', { class: 'rg-panel rg-panel-location', 'aria-label': 'Standort bearbeiten' }, this.body);
  }

  /** Bei eigener Änderung (Schieberegler) nur die Werte aktualisieren, nicht neu zeichnen. */
  update(t: TourDoc, origin?: string) {
    const id = this.ctx.currentId();
    if (origin === LOCATION_ORIGIN && id === this.renderedFor) {
      const l = t.locations.find((x) => x.id === id);
      if (l && this.headingNum && document.activeElement !== this.headingNum) this.headingNum.value = num1(l.headingOffset);
      return;
    }
    this.render(t);
  }

  render(t: TourDoc) {
    const id = this.ctx.currentId();
    const l = t.locations.find((x) => x.id === id);
    this.renderedFor = id;
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.fk;
    if (!l) {
      this.body.replaceChildren(h('p', { class: 'rg-empty-inline' }, 'Kein Standort ausgewählt.'));
      return;
    }
    this.body.replaceChildren(
      this.titleSection(l),
      this.headingSection(t, l),
      this.viewSection(t, l),
      this.linksSection(t, l),
      this.hotspotSection(l),
      h('div', { class: 'rg-section rg-danger-zone' },
        button('Standort löschen', () => void this.ctx.deleteLocation(l.id), { icon: 'trash', variant: 'danger' })),
    );
    if (focusKey) (this.body.querySelector(`[data-fk="${focusKey}"]`) as HTMLElement | null)?.focus();
  }

  private titleSection(l: Location): HTMLElement {
    const input = h('input', { class: 'rg-input', id: 'rg-loc-title', value: l.title, 'data-fk': 'title' });
    input.addEventListener('change', () => {
      const v = input.value.trim() || l.source.fileName.replace(/\.[^.]+$/, '');
      this.ctx.store.update((t) => {
        const x = t.locations.find((y) => y.id === l.id);
        if (x) x.title = v;
      });
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    const t = this.ctx.store.current;
    const planSel = h('select', { class: 'rg-input', id: 'rg-loc-plan', 'data-fk': 'plan' },
      h('option', { value: '', selected: !l.planId }, '– kein Plan –'),
      ...t.plans.map((p) => h('option', { value: p.id, selected: p.id === l.planId }, p.title)));
    planSel.addEventListener('change', () => {
      const v = planSel.value || null;
      this.ctx.store.update((d) => {
        const x = d.locations.find((y) => y.id === l.id);
        if (x) {
          x.planId = v;
          if (!v) x.position = null;
        }
      });
      if (v) this.ctx.placeLocation(l.id);
    });
    const src = l.source;
    return h('div', { class: 'rg-section' },
      h('label', { for: 'rg-loc-title', class: 'rg-label' }, 'Titel'),
      input,
      h('p', { class: 'rg-muted rg-small' },
        `Datei: ${src.fileName} · ${src.width}×${src.height} px`,
        src.capturedAt ? ` · aufgenommen ${new Date(src.capturedAt).toLocaleString('de-CH')}` : ''),
      h('div', { class: 'rg-row rg-wrap' },
        h('label', { for: 'rg-loc-plan', class: 'rg-label-inline' }, 'Geschoss'), planSel,
        button(l.position ? 'Im Plan neu platzieren' : 'Im Plan platzieren', () => this.ctx.placeLocation(l.id), { icon: 'map', variant: 'ghost' })),
    );
  }

  private headingSection(t: TourDoc, l: Location): HTMLElement {
    const range = h('input', { type: 'range', min: -180, max: 180, step: 0.5, value: signedDeg(l.headingOffset), id: 'rg-heading', class: 'rg-range', 'aria-describedby': 'rg-heading-help', 'data-fk': 'heading' });
    const num = h('input', { type: 'number', min: -180, max: 360, step: 0.5, value: num1(l.headingOffset), class: 'rg-input rg-input-num', 'aria-label': 'Heading-Offset in Grad', 'data-fk': 'heading-num' });
    this.headingNum = num;
    const set = (v: number, coalesce = true) => {
      this.ctx.store.update((d) => {
        const x = d.locations.find((y) => y.id === l.id);
        if (x) x.headingOffset = normDeg(Math.round(v * 10) / 10);
      }, { coalesce: coalesce ? 'heading:' + l.id : undefined, origin: LOCATION_ORIGIN });
    };
    range.addEventListener('input', () => {
      set(Number(range.value));
      num.value = num1(normDeg(Number(range.value)));
    });
    num.addEventListener('change', () => {
      const v = Number(num.value.replace(',', '.'));
      if (isFinite(v)) {
        set(v, false);
        range.value = String(signedDeg(v));
      }
    });
    const nudge = (d: number) => {
      const cur = this.ctx.store.location(l.id)?.headingOffset ?? 0;
      set(cur + d);
      range.value = String(signedDeg(cur + d));
      num.value = num1(normDeg(cur + d));
    };

    // Hilfe: «Ich schaue gerade auf …» → Heading aus Plan berechnen
    const neighbours = arrowsFor(l, t.locations, t.connections, t.plans)
      .map((a) => t.locations.find((x) => x.id === a.targetId))
      .filter((x): x is Location => !!x && !!x.position && x.planId === l.planId);
    let alignRow: HTMLElement | null = null;
    if (l.position && neighbours.length) {
      const sel = h('select', { class: 'rg-input', 'aria-label': 'Standort, auf den die Bildmitte gerade zeigt' }, ...neighbours.map((n) => h('option', { value: n.id }, n.title)));
      alignRow = h('div', { class: 'rg-row rg-wrap' },
        h('span', { class: 'rg-small' }, 'Ich schaue im Bild gerade genau auf:'), sel,
        button('Ausrichten', () => {
          const target = t.locations.find((x) => x.id === sel.value);
          const v = this.ctx.shell.view;
          if (!target?.position || !l.position || !v) return;
          const b = bearing(l.position, target.position);
          set(b - v.yaw, false);
          toast(`Ausgerichtet: Blick auf «${target.title}».`, 'ok', 2500);
          this.render(this.ctx.store.current);
        }, { variant: 'ghost' }));
    }

    return h('div', { class: 'rg-section' },
      h('h3', { class: 'rg-h3' }, icon('compass'), ' Bild ausrichten'),
      h('div', { class: 'rg-row' },
        h('button', { type: 'button', class: 'rg-btn rg-btn-sm', 'aria-label': '1 Grad nach links', onclick: () => nudge(-1) }, '−1°'),
        range,
        h('button', { type: 'button', class: 'rg-btn rg-btn-sm', 'aria-label': '1 Grad nach rechts', onclick: () => nudge(1) }, '+1°'),
        num, h('span', {}, '°'),
      ),
      h('p', { id: 'rg-heading-help', class: 'rg-muted rg-small' },
        'Drehen, bis die Linie im Plan in dieselbe Richtung zeigt wie der Blick im Bild. ',
        l.source.poseHeading !== null ? `Startwert aus Bild-Metadaten (GPano): ${fmt(l.source.poseHeading)}°.` : ''),
      alignRow,
    );
  }

  private viewSection(t: TourDoc, l: Location): HTMLElement {
    const isStart = t.startLocationId === l.id;
    const sv = l.startView;
    const link = `${location.href.split('#')[0]}#${l.id}`;
    return h('div', { class: 'rg-section' },
      h('h3', { class: 'rg-h3' }, icon('eye'), ' Ansicht'),
      h('div', { class: 'rg-row rg-wrap' },
        button('Aktuelle Ansicht als Start', () => {
          const v = this.ctx.shell.view;
          if (!v) return;
          this.ctx.store.update((d) => {
            const x = d.locations.find((y) => y.id === l.id);
            if (x) x.startView = { yaw: Math.round(v.yaw * 10) / 10, pitch: Math.round(v.pitch * 10) / 10, zoom: Math.round(v.zoom ?? 30) };
          });
          toast('Startansicht gespeichert.', 'ok', 2000);
        }, { icon: 'target' }),
        isStart
          ? h('span', { class: 'rg-badge start' }, 'Startstandort des Rundgangs')
          : button('Als Startstandort', () => this.ctx.store.update((d) => (d.startLocationId = l.id)), { icon: 'home', variant: 'ghost' }),
      ),
      h('p', { class: 'rg-muted rg-small' }, sv ? `Startansicht: ${fmt(sv.yaw)}° / Neigung ${fmt(sv.pitch)}°` : 'Keine Startansicht gespeichert (Bildmitte).'),
      h('div', { class: 'rg-row rg-wrap' },
        h('code', { class: 'rg-code', title: 'Direktlink auf diesen Standort' }, `#${l.id}`),
        button('Link kopieren', () => {
          void navigator.clipboard?.writeText(link).then(() => toast('Link kopiert.', 'ok', 2000), () => toast(link, 'info', 8000));
        }, { icon: 'link', variant: 'ghost' })),
    );
  }

  private linksSection(t: TourDoc, l: Location): HTMLElement {
    const arrows = arrowsFor(l, t.locations, t.connections, t.plans);
    const others = [...t.locations].sort((a, b) => a.order - b.order).filter((x) => x.id !== l.id && !arrows.some((a) => a.targetId === x.id));
    const addSel = h('select', { class: 'rg-input', 'aria-label': 'Standort zum Verbinden' }, ...others.map((o) => h('option', { value: o.id }, o.title)));
    const items = arrows.map((a) => {
      const target = t.locations.find((x) => x.id === a.targetId)!;
      const crossFloor = a.computedYaw === null;
      const setOverride = (yaw: number | null) =>
        this.ctx.store.update((d) => {
          const c = d.connections.find((x) => x.id === a.connectionId);
          if (!c) return;
          if (yaw === null) delete c.yawOverride[l.id];
          else c.yawOverride[l.id] = Math.round(normDeg(yaw) * 10) / 10;
        });
      return h('li', { class: 'rg-linkitem' },
        h('div', {},
          h('strong', {}, target.title),
          h('span', { class: 'rg-muted rg-small' },
            ` · ${fmt(a.yaw)}°`,
            a.meters !== null ? ` · ${a.meters.toFixed(1)} m` : '',
            a.overridden ? ' · korrigiert' : '',
            crossFloor && !a.overridden ? ' · anderes Geschoss/ohne Plan: Richtung bitte setzen' : ''),
        ),
        h('div', { class: 'rg-row rg-wrap' },
          button('Hingehen', () => {
            const tv = this.ctx.shell.tv;
            const link = tv?.tourPlugin.getCurrentNode()?.links?.find((x) => x.nodeId === a.targetId);
            if (tv && link) void tv.tourPlugin.setCurrentNode(a.targetId, undefined, link);
          }, { variant: 'ghost' }),
          button('Pfeil = Blickrichtung', () => {
            const v = this.ctx.shell.view;
            if (v) setOverride(v.yaw);
          }, { variant: 'ghost', attrs: { title: 'Pfeil genau dorthin setzen, wohin du gerade schaust (z. B. auf die Tür)' } }),
          a.overridden ? button('Korrektur zurücksetzen', () => setOverride(null), { variant: 'ghost' }) : null,
          iconButton('trash', `Verbindung zu «${target.title}» entfernen`, () =>
            this.ctx.store.update((d) => {
              d.connections = d.connections.filter((c) => c.id !== a.connectionId);
            }), { class: 'rg-btn rg-btn-icon rg-btn-sm' }),
        ),
      );
    });
    return h('div', { class: 'rg-section' },
      h('h3', { class: 'rg-h3' }, icon('link'), ` Wege (${arrows.length})`),
      arrows.length ? h('ul', { class: 'rg-linklist' }, ...items) : h('p', { class: 'rg-muted' }, 'Noch keine Verbindungen. Im Lageplan verbinden oder «Auto-Verbinden» nutzen.'),
      h('p', { class: 'rg-muted rg-small' }, 'Tipp: Im Bearbeiten-Modus lässt sich jeder Pfeil im Bild seitlich ziehen, damit er genau auf die Tür zeigt.'),
      others.length
        ? h('div', { class: 'rg-row rg-wrap' }, addSel, button('Verbinden', () => {
          const b = addSel.value;
          if (!b) return;
          this.ctx.store.update((d) => d.connections.push({ id: newId('c'), a: l.id, b, yawOverride: {}, auto: false }));
        }, { icon: 'plus', variant: 'ghost' }))
        : null,
    );
  }

  private hotspotSection(l: Location): HTMLElement {
    return h('div', { class: 'rg-section' },
      h('h3', { class: 'rg-h3' }, icon('info'), ` Info-Hotspots (${l.hotspots.length})`),
      l.hotspots.length
        ? h('ul', { class: 'rg-linklist' },
          ...l.hotspots.map((hs) => h('li', { class: 'rg-linkitem' },
            h('div', {}, h('strong', {}, hs.title || 'Ohne Titel'), hs.link ? h('span', { class: 'rg-muted rg-small' }, ' · mit Link') : null),
            h('div', { class: 'rg-row rg-wrap' },
              button('Zeigen', () => {
                const tv = this.ctx.shell.tv;
                if (!tv) return;
                void tv.viewer.animate({ yaw: (hs.yaw * Math.PI) / 180, pitch: (hs.pitch * Math.PI) / 180, speed: 500 }).then(() => this.ctx.shell.openHotspot(l.id, hs.id, null));
              }, { variant: 'ghost' }),
              button('Bearbeiten', () => void this.ctx.editHotspot(l.id, hs.id), { variant: 'ghost' }),
              button('Verschieben', () => this.ctx.startHotspotPlacement(hs.id), { variant: 'ghost' }),
              iconButton('trash', `Hotspot «${hs.title}» löschen`, () =>
                this.ctx.store.update((d) => {
                  const x = d.locations.find((y) => y.id === l.id);
                  if (x) x.hotspots = x.hotspots.filter((y) => y.id !== hs.id);
                }), { class: 'rg-btn rg-btn-icon rg-btn-sm' }),
            ))))
        : h('p', { class: 'rg-muted' }, 'Hotspots zeigen Infos zu Anlagen, z. B. Anlagennummer, Wartungsintervall oder Link zum Datenblatt.'),
      button('Hotspot setzen', () => this.ctx.startHotspotPlacement(), { icon: 'plus', variant: 'primary' }),
    );
  }
}

function fmt(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString('de-CH');
}

function num1(n: number): string {
  return String(Math.round(n * 10) / 10);
}
