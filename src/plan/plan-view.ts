/**
 * SVG-Darstellung eines Lageplans. Wird als Editor (Standorte ziehen, verbinden, Wände, Massstab)
 * und als Minikarte (nur Anzeige, Klick = Sprung) verwendet.
 */
import { DEG } from '../core/geo';
import type { Plan, TourDoc, Vec2 } from '../core/model';

const SVGNS = 'http://www.w3.org/2000/svg';

type ViewBox = { x: number; y: number; w: number; h: number };

export type PlanTool = 'select' | 'connect' | 'wall' | 'scale' | 'place';

export interface PlanViewOptions {
  editable: boolean;
  /** URL des Grundrissbilds für einen Plan */
  planImageUrl(plan: Plan): string | null;
  onLocationClick?(id: string): void;
  onLocationMove?(id: string, p: Vec2, done: boolean): void;
  onConnect?(a: string, b: string): void;
  onConnectionClick?(id: string): void;
  onWallAdd?(a: Vec2, b: Vec2): void;
  onWallClick?(index: number): void;
  /** Löschknopf (×) am ausgewählten Element (Wand oder Verbindung) */
  onDeleteSelected?(): void;
  onScalePoints?(a: Vec2, b: Vec2): void;
  onPlace?(p: Vec2): void;
  onDropLocation?(id: string, p: Vec2): void;
  onToolHint?(text: string): void;
}

export interface LiveView {
  locationId: string;
  /** Plan-Peilung der Blickrichtung */
  bearing: number;
  /** horizontales Sichtfeld in Grad */
  hfov: number;
}

export class PlanView {
  readonly el: HTMLDivElement;
  readonly svg: SVGSVGElement;
  private layers: Record<'bg' | 'walls' | 'conns' | 'scale' | 'live' | 'locs' | 'draft' | 'ui', SVGGElement>;
  private tour: TourDoc | null = null;
  planId: string | null = null;
  private vb: ViewBox = { x: 0, y: 0, w: 1000, h: 700 };
  private fitted: string | null = null;
  tool: PlanTool = 'select';
  selected: { kind: 'location' | 'connection' | 'wall'; id: string } | null = null;
  currentId: string | null = null;
  private live: LiveView | null = null;
  private pendingPoint: Vec2 | null = null;
  private pendingLoc: string | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private resizeObs: ResizeObserver;
  private sparse = true;

  constructor(private opts: PlanViewOptions) {
    this.el = document.createElement('div');
    this.el.className = 'rg-plan' + (opts.editable ? ' rg-plan-edit' : ' rg-plan-mini');
    this.svg = document.createElementNS(SVGNS, 'svg');
    this.svg.setAttribute('class', 'rg-plan-svg');
    this.svg.setAttribute('role', 'application');
    this.svg.setAttribute('aria-label', opts.editable ? 'Lageplan-Editor' : 'Minikarte');
    const mk = (cls: string) => {
      const g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('class', cls);
      this.svg.append(g);
      return g;
    };
    this.layers = { bg: mk('bg'), walls: mk('walls'), conns: mk('conns'), scale: mk('scale'), live: mk('live'), locs: mk('locs'), draft: mk('draft'), ui: mk('ui') };
    this.el.append(this.svg);
    this.bindPointer();
    this.resizeObs = new ResizeObserver(() => this.render());
    this.resizeObs.observe(this.el);
  }

  destroy() {
    this.resizeObs.disconnect();
  }

  get plan(): Plan | null {
    return this.tour?.plans.find((p) => p.id === this.planId) ?? null;
  }

  setTour(t: TourDoc) {
    this.tour = t;
    if (!this.planId || !t.plans.some((p) => p.id === this.planId)) this.planId = t.plans[0]?.id ?? null;
    if (this.selected?.kind === 'location' && !t.locations.some((l) => l.id === this.selected!.id)) this.selected = null;
    if (this.selected?.kind === 'connection' && !t.connections.some((c) => c.id === this.selected!.id)) this.selected = null;
    if (this.selected?.kind === 'wall' && !this.plan?.walls[Number(this.selected.id)]) this.selected = null;
    this.render();
  }

  setPlan(id: string) {
    if (this.planId !== id) {
      this.planId = id;
      this.fitted = null;
      this.cancelDraft();
      this.render();
    }
  }

  setTool(tool: PlanTool, placeLocationId: string | null = null) {
    this.tool = tool;
    this.pendingLoc = placeLocationId;
    this.cancelDraft();
    this.el.dataset.tool = tool;
    const hints: Record<PlanTool, string> = {
      select: 'Standorte ziehen. Shift + Ziehen von Punkt zu Punkt verbindet. Klick auf eine Verbindung oder Wand wählt sie aus – mit × oder Entf löschen.',
      connect: 'Ersten Standort anklicken, dann den zweiten. Esc bricht ab.',
      wall: 'Wand zeichnen: Anfangs- und Endpunkt anklicken (rastet an Wandenden ein). Bestehende Wand anklicken wählt sie aus – mit × oder Entf löschen. Wände verhindern Auto-Verbindungen.',
      scale: 'Massstab: zwei Punkte mit bekannter Distanz anklicken.',
      place: 'Klicke in den Plan, um den Standort zu platzieren.',
    };
    this.opts.onToolHint?.(hints[tool]);
  }

  cancelDraft() {
    this.pendingPoint = null;
    this.layers.draft.replaceChildren();
    if (this.tool === 'connect' && this.pendingLoc) this.pendingLoc = null;
  }

  setCurrent(id: string | null) {
    this.currentId = id;
    const loc = this.tour?.locations.find((l) => l.id === id);
    if (loc?.planId && loc.planId !== this.planId && !this.opts.editable) {
      this.planId = loc.planId;
      this.fitted = null;
    }
    this.render();
  }

  setLive(v: LiveView | null) {
    this.live = v;
    this.renderLive();
  }

  /** Ansicht auf den ganzen Plan einpassen. */
  fit() {
    const p = this.plan;
    if (!p) return;
    const pad = Math.max(p.width, p.height) * 0.04;
    this.vb = this.fitBox(p.width + 2 * pad, p.height + 2 * pad, -pad, -pad);
    this.fitted = p.id + ':' + p.width + 'x' + p.height;
    this.render();
  }

  zoomBy(f: number, center?: Vec2) {
    const c = center ?? { x: this.vb.x + this.vb.w / 2, y: this.vb.y + this.vb.h / 2 };
    const w = this.vb.w * f;
    const h = this.vb.h * f;
    this.vb = { x: c.x - ((c.x - this.vb.x) * w) / this.vb.w, y: c.y - ((c.y - this.vb.y) * h) / this.vb.h, w, h };
    this.render();
  }

  private fitBox(w: number, h: number, x: number, y: number) {
    const r = this.el.getBoundingClientRect();
    const aspect = r.width > 0 && r.height > 0 ? r.width / r.height : w / h;
    if (w / h > aspect) {
      const nh = w / aspect;
      return { x, y: y - (nh - h) / 2, w, h: nh };
    }
    const nw = h * aspect;
    return { x: x - (nw - w) / 2, y, w: nw, h };
  }

  /** Plan-Einheiten pro Bildschirm-Pixel */
  private get upp(): number {
    const r = this.el.getBoundingClientRect();
    return r.width > 0 ? this.vb.w / r.width : 1;
  }

  render() {
    const t = this.tour;
    const p = this.plan;
    if (!t || !p) return;
    const r = this.el.getBoundingClientRect();
    if (r.width === 0) return;
    const key = p.id + ':' + p.width + 'x' + p.height;
    if (this.fitted !== key) {
      const pad = Math.max(p.width, p.height) * 0.04;
      this.vb = this.fitBox(p.width + 2 * pad, p.height + 2 * pad, -pad, -pad);
      this.fitted = key;
    } else {
      // Seitenverhältnis an Containergrösse anpassen
      const aspect = r.width / r.height;
      const cx = this.vb.x + this.vb.w / 2;
      const cy = this.vb.y + this.vb.h / 2;
      this.vb.h = this.vb.w / aspect;
      this.vb.x = cx - this.vb.w / 2;
      this.vb.y = cy - this.vb.h / 2;
    }
    this.svg.setAttribute('viewBox', `${this.vb.x} ${this.vb.y} ${this.vb.w} ${this.vb.h}`);
    const u = this.upp;

    // Hintergrund
    const bg = this.layers.bg;
    bg.replaceChildren();
    const url = this.opts.planImageUrl(p);
    bg.append(svgEl('rect', { x: 0, y: 0, width: p.width, height: p.height, class: 'plan-area' }));
    if (url) bg.append(svgEl('image', { href: url, x: 0, y: 0, width: p.width, height: p.height, preserveAspectRatio: 'none' }));
    else {
      const step = gridStep(p.width);
      const grid = svgEl('g', { class: 'plan-grid' });
      for (let x = step; x < p.width; x += step) grid.append(svgEl('line', { x1: x, y1: 0, x2: x, y2: p.height }));
      for (let y = step; y < p.height; y += step) grid.append(svgEl('line', { x1: 0, y1: y, x2: p.width, y2: y }));
      bg.append(grid);
    }
    // Nordpfeil (Plan-Nord = oben)
    if (this.opts.editable) {
      const nx = p.width - 40 * u;
      const ny = 50 * u;
      const n = svgEl('g', { class: 'plan-north', transform: `translate(${nx} ${ny}) scale(${u})` });
      n.append(svgEl('path', { d: 'M0 -22 L9 6 L0 0 L-9 6 Z' }), svgEl('text', { x: 0, y: 22, 'text-anchor': 'middle' }, 'N'));
      bg.append(n);
    }

    // Wände
    const walls = this.layers.walls;
    walls.replaceChildren();
    p.walls.forEach((w, i) => {
      const sel = this.selected?.kind === 'wall' && this.selected.id === String(i);
      const line = svgEl('line', { x1: w[0][0], y1: w[0][1], x2: w[1][0], y2: w[1][1], class: 'wall' + (sel ? ' selected' : ''), 'stroke-width': 6 * u, 'data-wall': i });
      walls.append(line);
      if (this.opts.editable) walls.append(svgEl('line', { x1: w[0][0], y1: w[0][1], x2: w[1][0], y2: w[1][1], class: 'hit', 'stroke-width': 16 * u, 'data-wall': i }));
    });

    // Verbindungen
    const byId = new Map(t.locations.map((l) => [l.id, l]));
    const conns = this.layers.conns;
    conns.replaceChildren();
    for (const c of t.connections) {
      const a = byId.get(c.a);
      const b = byId.get(c.b);
      if (!a?.position || !b?.position) continue;
      const aHere = a.planId === p.id;
      const bHere = b.planId === p.id;
      if (!aHere && !bHere) continue;
      const sel = this.selected?.kind === 'connection' && this.selected.id === c.id;
      if (aHere && bHere) {
        const attrs = { x1: a.position.x, y1: a.position.y, x2: b.position.x, y2: b.position.y };
        conns.append(svgEl('line', { ...attrs, class: 'conn' + (c.auto ? ' auto' : '') + (sel ? ' selected' : ''), 'stroke-width': (sel ? 5 : 3) * u, 'stroke-dasharray': c.auto ? `${8 * u} ${5 * u}` : null }));
        if (this.opts.editable) conns.append(svgEl('line', { ...attrs, class: 'hit', 'stroke-width': 16 * u, 'data-conn': c.id }));
      } else {
        // Verbindung zu anderem Geschoss: kurzer Stummel mit Markierung
        const here = aHere ? a : b;
        conns.append(svgEl('circle', { cx: here.position!.x, cy: here.position!.y, r: 15 * u, class: 'conn-floor' + (sel ? ' selected' : ''), 'stroke-width': 2.5 * u, 'data-conn': c.id }));
      }
    }

    // Massstab
    const sc = this.layers.scale;
    sc.replaceChildren();
    if (p.scale && this.opts.editable) {
      const [a, b] = [p.scale.a, p.scale.b];
      sc.append(
        svgEl('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'scale', 'stroke-width': 2 * u, 'stroke-dasharray': `${4 * u} ${3 * u}` }),
        svgEl('text', { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - 8 * u, 'font-size': 13 * u, 'text-anchor': 'middle', class: 'scale-label' }, `${fmt(p.scale.meters)} m`),
      );
    }

    // Standorte
    const locs = this.layers.locs;
    locs.replaceChildren();
    const sorted = [...t.locations].sort((x, y) => x.order - y.order);
    const onPlan = sorted.filter((l) => l.planId === p.id && l.position);
    let minD = Infinity;
    for (let i = 0; i < onPlan.length; i++)
      for (let j = i + 1; j < onPlan.length; j++)
        minD = Math.min(minD, Math.hypot(onPlan[i].position!.x - onPlan[j].position!.x, onPlan[i].position!.y - onPlan[j].position!.y));
    this.sparse = minD / u > 140;
    sorted.forEach((l, idx) => {
      if (l.planId !== p.id || !l.position) return;
      const isCur = l.id === this.currentId;
      const sel = this.selected?.kind === 'location' && this.selected.id === l.id;
      const pending = this.pendingLoc === l.id && this.tool === 'connect';
      const g = svgEl('g', {
        class: 'loc' + (isCur ? ' current' : '') + (sel ? ' selected' : '') + (pending ? ' pending' : '') + (l.id === t.startLocationId ? ' start' : ''),
        transform: `translate(${l.position.x} ${l.position.y})`,
        'data-loc': l.id,
        tabindex: 0,
        role: 'button',
        'aria-label': `${l.title}${isCur ? ' (aktueller Standort)' : ''}`,
      });
      const rad = (this.opts.editable ? 11 : 7) * u * (isCur ? 1.25 : 1);
      g.append(svgEl('circle', { r: rad + 2 * u, class: 'halo' }), svgEl('circle', { r: rad, class: 'dot', 'stroke-width': 2.5 * u }));
      if (this.opts.editable) {
        g.append(svgEl('text', { y: 4.5 * u, 'font-size': 11 * u, 'text-anchor': 'middle', class: 'num' }, String(idx + 1)));
        // Beschriftung nur für aktuellen/ausgewählten Standort oder wenn Platz ist (sonst Tooltip)
        if (isCur || sel || this.sparse) g.append(svgEl('text', { x: rad + 5 * u, y: -rad - 2 * u, 'font-size': 12.5 * u, class: 'label' }, l.title));
      }
      const title = svgEl('title', {}, l.title);
      g.append(title);
      locs.append(g);
    });
    this.renderDeleteHandle();
    this.renderLive();
  }

  /** Mitte der ausgewählten Wand/Verbindung (für den Löschknopf) */
  private selectedMid(): Vec2 | null {
    const s = this.selected;
    const p = this.plan;
    if (!s || !p || !this.opts.editable) return null;
    if (s.kind === 'wall') {
      const w = p.walls[Number(s.id)];
      return w ? { x: (w[0][0] + w[1][0]) / 2, y: (w[0][1] + w[1][1]) / 2 } : null;
    }
    if (s.kind === 'connection') {
      const c = this.tour?.connections.find((x) => x.id === s.id);
      const a = this.tour?.locations.find((l) => l.id === c?.a);
      const b = this.tour?.locations.find((l) => l.id === c?.b);
      if (!a?.position || !b?.position || a.planId !== p.id || b.planId !== p.id) return null;
      return { x: (a.position.x + b.position.x) / 2, y: (a.position.y + b.position.y) / 2 };
    }
    return null;
  }

  private renderDeleteHandle() {
    const ui = this.layers.ui;
    ui.replaceChildren();
    const m = this.selectedMid();
    if (!m || !this.opts.onDeleteSelected) return;
    const what = this.selected!.kind === 'wall' ? 'Wand' : 'Verbindung';
    const g = svgEl('g', {
      class: 'del-handle',
      transform: `translate(${m.x} ${m.y}) scale(${this.upp})`,
      'data-del': '1',
      tabindex: 0,
      role: 'button',
      'aria-label': `Ausgewählte ${what} löschen`,
    });
    g.append(svgEl('circle', { r: 12 }), svgEl('path', { d: 'M-4.5 -4.5 L4.5 4.5 M4.5 -4.5 L-4.5 4.5' }), svgEl('title', {}, `${what} löschen (Entf)`));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.opts.onDeleteSelected?.();
      }
    });
    ui.append(g);
  }

  /** Rastet auf ein nahes Wandende ein, damit Wände sauber aneinander anschliessen. */
  private snapToWallEnd(p: Vec2): { p: Vec2; snapped: boolean } {
    const walls = this.plan?.walls ?? [];
    const tol = 10 * this.upp;
    let best: Vec2 | null = null;
    let bd = tol;
    for (const w of walls)
      for (const e of w) {
        const d = Math.hypot(e[0] - p.x, e[1] - p.y);
        if (d <= bd) {
          bd = d;
          best = { x: e[0], y: e[1] };
        }
      }
    return best ? { p: best, snapped: true } : { p, snapped: false };
  }

  private renderLive() {
    const live = this.layers.live;
    live.replaceChildren();
    const t = this.tour;
    const v = this.live;
    if (!t || !v) return;
    const loc = t.locations.find((l) => l.id === v.locationId);
    if (!loc?.position || loc.planId !== this.planId) return;
    const u = this.upp;
    const len = (this.opts.editable ? 90 : 55) * u;
    const { x, y } = loc.position;
    const half = Math.min(v.hfov, 170) / 2;
    const pt = (b: number, r: number) => ({ x: x + Math.sin(b * DEG) * r, y: y - Math.cos(b * DEG) * r });
    const l1 = pt(v.bearing - half, len);
    const l2 = pt(v.bearing + half, len);
    const large = half * 2 > 180 ? 1 : 0;
    live.append(
      svgEl('path', { d: `M${x} ${y} L${l1.x} ${l1.y} A${len} ${len} 0 ${large} 1 ${l2.x} ${l2.y} Z`, class: 'cone' }),
      svgEl('line', { x1: x, y1: y, x2: pt(v.bearing, len * 1.35).x, y2: pt(v.bearing, len * 1.35).y, class: 'heading', 'stroke-width': 2.5 * u }),
    );
  }

  // ---------- Interaktion ----------
  toPlan(clientX: number, clientY: number): Vec2 {
    const m = this.svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  }

  private bindPointer() {
    const svg = this.svg;
    let drag: null | { mode: 'pan' | 'move' | 'link'; id?: string; start: Vec2; startVb?: ViewBox; moved: boolean; sx: number; sy: number } = null;
    let pinch: null | { d: number; vb: ViewBox; c: Vec2 } = null;

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const f = Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100) * 0.0025);
      this.zoomBy(f, this.toPlan(e.clientX, e.clientY));
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), vb: { ...this.vb }, c: this.toPlan((a.x + b.x) / 2, (a.y + b.y) / 2) };
        drag = null;
        return;
      }
      if (e.button !== 0) return;
      const target = e.target as Element;
      if (this.opts.editable && target.closest('[data-del]')) {
        e.preventDefault();
        this.opts.onDeleteSelected?.();
        return;
      }
      const locEl = target.closest('[data-loc]') as SVGGElement | null;
      const p = this.toPlan(e.clientX, e.clientY);
      svg.setPointerCapture(e.pointerId);
      if (this.opts.editable && this.tool === 'select' && locEl) {
        const id = locEl.dataset.loc!;
        drag = { mode: e.shiftKey ? 'link' : 'move', id, start: p, moved: false, sx: e.clientX, sy: e.clientY };
      } else {
        drag = { mode: 'pan', start: p, startVb: { ...this.vb }, moved: false, sx: e.clientX, sy: e.clientY };
      }
    });

    svg.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const f = pinch.d / Math.max(d, 1);
        const w = pinch.vb.w * f;
        const h = pinch.vb.h * f;
        this.vb = { x: pinch.c.x - ((pinch.c.x - pinch.vb.x) * w) / pinch.vb.w, y: pinch.c.y - ((pinch.c.y - pinch.vb.y) * h) / pinch.vb.h, w, h };
        this.render();
        return;
      }
      // Vorschau beim Zeichnen
      if (!drag && this.pendingPoint && (this.tool === 'wall' || this.tool === 'scale')) {
        let p = this.toPlan(e.clientX, e.clientY);
        if (this.tool === 'wall') p = this.snapToWallEnd(p).p;
        this.drawDraft(this.pendingPoint, p);
      }
      if (!drag && this.tool === 'connect' && this.pendingLoc) {
        const from = this.tour?.locations.find((l) => l.id === this.pendingLoc);
        if (from?.position) this.drawDraft(from.position, this.toPlan(e.clientX, e.clientY));
      }
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.moved = true;
      if (drag.mode === 'pan' && drag.startVb) {
        const m = svg.getScreenCTM();
        if (!m) return;
        const dx = (e.clientX - drag.sx) / m.a;
        const dy = (e.clientY - drag.sy) / m.d;
        this.vb = { ...drag.startVb, x: drag.startVb.x - dx, y: drag.startVb.y - dy };
        this.svg.setAttribute('viewBox', `${this.vb.x} ${this.vb.y} ${this.vb.w} ${this.vb.h}`);
      } else if (drag.mode === 'move' && drag.id) {
        this.opts.onLocationMove?.(drag.id, this.clampToPlan(this.toPlan(e.clientX, e.clientY)), false);
      } else if (drag.mode === 'link' && drag.id) {
        const from = this.tour?.locations.find((l) => l.id === drag!.id);
        if (from?.position) this.drawDraft(from.position, this.toPlan(e.clientX, e.clientY));
      }
    });

    const end = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (pinch) {
        if (this.pointers.size < 2) pinch = null;
        return;
      }
      const d = drag;
      drag = null;
      if (!d) return;
      const p = this.toPlan(e.clientX, e.clientY);
      if (d.mode === 'move' && d.id) {
        if (d.moved) this.opts.onLocationMove?.(d.id, this.clampToPlan(p), true);
        else this.clickLocation(d.id);
        return;
      }
      if (d.mode === 'link' && d.id) {
        this.layers.draft.replaceChildren();
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-loc]') as SVGGElement | null;
        if (hit && hit.dataset.loc !== d.id) this.opts.onConnect?.(d.id, hit.dataset.loc!);
        return;
      }
      if (d.mode === 'pan' && !d.moved && e.type === 'pointerup') this.click(e, p);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);

    svg.addEventListener('keydown', (e) => {
      const locEl = (e.target as Element).closest?.('[data-loc]') as SVGGElement | null;
      if (locEl && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        this.clickLocation(locEl.dataset.loc!);
      }
    });

    // Drag & Drop von Standorten aus der Liste
    this.el.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('application/x-rg-location')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }
    });
    this.el.addEventListener('drop', (e) => {
      const id = e.dataTransfer?.getData('application/x-rg-location');
      if (id) {
        e.preventDefault();
        e.stopPropagation();
        this.opts.onDropLocation?.(id, this.clampToPlan(this.toPlan(e.clientX, e.clientY)));
      }
    });
  }

  private clampToPlan(p: Vec2): Vec2 {
    const pl = this.plan;
    if (!pl) return p;
    return { x: Math.min(pl.width, Math.max(0, p.x)), y: Math.min(pl.height, Math.max(0, p.y)) };
  }

  private clickLocation(id: string) {
    if (this.opts.editable && this.tool === 'connect') {
      if (!this.pendingLoc) {
        this.pendingLoc = id;
        this.render();
        this.opts.onToolHint?.('Jetzt den zweiten Standort anklicken.');
      } else if (this.pendingLoc !== id) {
        const a = this.pendingLoc;
        this.pendingLoc = null;
        this.layers.draft.replaceChildren();
        this.opts.onConnect?.(a, id);
        this.render();
      }
      return;
    }
    if (this.opts.editable) this.selected = { kind: 'location', id };
    this.opts.onLocationClick?.(id);
    this.render();
  }

  private click(e: PointerEvent, p: Vec2) {
    // Wegen setPointerCapture ist e.target beim pointerup immer das SVG → Element unter dem Zeiger suchen
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const target = (under && this.svg.contains(under) ? under : (e.target as Element)) as Element;
    if (!this.opts.editable) {
      const hit = target.closest('[data-loc]') as SVGGElement | null;
      if (hit) this.opts.onLocationClick?.(hit.dataset.loc!);
      return;
    }
    switch (this.tool) {
      case 'select': {
        const conn = target.closest('[data-conn]') as SVGElement | null;
        const wall = target.closest('[data-wall]') as SVGElement | null;
        if (conn) {
          this.selected = { kind: 'connection', id: conn.dataset.conn! };
          this.opts.onConnectionClick?.(conn.dataset.conn!);
        } else if (wall) {
          this.selected = { kind: 'wall', id: wall.dataset.wall! };
          this.opts.onWallClick?.(Number(wall.dataset.wall));
        } else this.selected = null;
        this.render();
        break;
      }
      case 'connect':
        if (this.pendingLoc) {
          this.pendingLoc = null;
          this.layers.draft.replaceChildren();
          this.render();
        }
        break;
      case 'wall':
      case 'scale': {
        let q = this.clampToPlan(p);
        if (this.tool === 'wall') {
          const snap = this.snapToWallEnd(q);
          q = snap.p;
          // Klick auf eine bestehende Wand (nicht auf ihr Ende) → auswählen statt neu zeichnen
          const wallEl = target.closest('[data-wall]') as SVGElement | null;
          if (!this.pendingPoint && wallEl && !snap.snapped) {
            this.selected = { kind: 'wall', id: wallEl.dataset.wall! };
            this.opts.onWallClick?.(Number(wallEl.dataset.wall));
            this.render();
            return;
          }
          if (this.selected) {
            this.selected = null;
            this.opts.onWallClick?.(-1);
            this.render();
          }
        }
        if (!this.pendingPoint) {
          this.pendingPoint = q;
          this.drawDraft(q, q);
        } else {
          const a = this.pendingPoint;
          this.pendingPoint = null;
          this.layers.draft.replaceChildren();
          if (Math.hypot(q.x - a.x, q.y - a.y) < 3 * this.upp) return;
          if (this.tool === 'wall') this.opts.onWallAdd?.(a, q);
          else this.opts.onScalePoints?.(a, q);
        }
        break;
      }
      case 'place':
        this.opts.onPlace?.(this.clampToPlan(p));
        break;
    }
  }

  private drawDraft(a: Vec2, b: Vec2) {
    const u = this.upp;
    this.layers.draft.replaceChildren(
      svgEl('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'draft ' + this.tool, 'stroke-width': (this.tool === 'wall' ? 6 : 3) * u, 'stroke-dasharray': `${6 * u} ${4 * u}` }),
      svgEl('circle', { cx: a.x, cy: a.y, r: 5 * u, class: 'draft-pt' }),
    );
  }
}

function svgEl(tag: string, attrs: Record<string, string | number | null | undefined>, text?: string): SVGElement {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function gridStep(width: number): number {
  const raw = width / 20;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}

function fmt(n: number): string {
  return n.toLocaleString('de-CH', { maximumFractionDigits: 2 });
}

