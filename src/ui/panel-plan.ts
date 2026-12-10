/** Panel «Lageplan»: Geschosse, Grundriss, Standorte platzieren, Verbindungen, Wände, Massstab, Auto-Verbinden. */
import { maxDistanceUnits, suggestForPlan } from '../core/autoconnect';
import { metersPerUnit } from '../core/geo';
import { newId } from '../core/ids';
import type { TourDoc, Vec2 } from '../core/model';
import { createPlan, hasConnection } from '../core/tour';
import { serpentine } from '../core/layout';
import { putFile } from '../services/db';
import { pdfFirstPageToPng, planImage } from '../services/pdf';
import { PlanView, type PlanTool } from '../plan/plan-view';
import { button, confirmDialog, h, icon, iconButton, promptDialog, toast } from './dom';
import type { EditorCtx } from './context';

const ORIGIN = 'plan-panel';

export class PlanPanel {
  readonly el: HTMLElement;
  readonly view: PlanView;
  private floorSel: HTMLSelectElement;
  private toolBtns = new Map<PlanTool, HTMLButtonElement>();
  private hint: HTMLElement;
  private selInfo: HTMLElement;
  private unplaced: HTMLElement;
  private autoInput: HTMLInputElement;
  private autoUnit: HTMLElement;
  private scaleInfo: HTMLElement;
  private wallInfo: HTMLElement;
  private bgRemove: HTMLButtonElement;

  constructor(private ctx: EditorCtx) {
    this.view = new PlanView({
      editable: true,
      planImageUrl: (p) => (p.image ? ctx.images.cachedUrl(p.image) ?? null : null),
      onLocationClick: (id) => {
        if (id !== ctx.currentId()) ctx.goTo(id);
        this.renderSelection();
      },
      onLocationMove: (id, p, done) => this.moveLocation(id, p, done),
      onConnect: (a, b) => this.connect(a, b),
      onConnectionClick: () => this.renderSelection(),
      onWallClick: () => this.renderSelection(),
      onDeleteSelected: () => this.deleteSelected(),
      onWallAdd: (a, b) =>
        ctx.store.update((t) => {
          const pl = t.plans.find((x) => x.id === this.view.planId);
          pl?.walls.push([[r1(a.x), r1(a.y)], [r1(b.x), r1(b.y)]]);
        }),
      onScalePoints: (a, b) => void this.setScale(a, b),
      onPlace: (p) => this.placeAt(p),
      onDropLocation: (id, p) => this.placeLocation(id, p),
      onToolHint: (t) => (this.hint.textContent = t),
    });

    this.floorSel = h('select', { class: 'rg-input', 'aria-label': 'Geschoss / Plan' });
    this.floorSel.addEventListener('change', () => {
      this.view.setPlan(this.floorSel.value);
      this.render(ctx.store.current);
    });

    const tools: [PlanTool, string, Parameters<typeof icon>[0], string][] = [
      ['select', 'Auswählen', 'cursor', 'Standorte verschieben, Linien auswählen (V)'],
      ['connect', 'Verbinden', 'link', 'Zwei Standorte nacheinander anklicken (C)'],
      ['wall', 'Wand', 'wall', 'Wand zeichnen: verhindert Auto-Verbindungen (W)'],
      ['scale', 'Massstab', 'ruler', 'Zwei Punkte anklicken und Distanz in Metern eingeben (M)'],
    ];
    const toolbar = h('div', { class: 'rg-seg', role: 'radiogroup', 'aria-label': 'Werkzeug' });
    for (const [id, label, ic, title] of tools) {
      const b = h('button', { type: 'button', class: 'rg-seg-btn', role: 'radio', 'aria-checked': 'false', title }, icon(ic), h('span', {}, label));
      b.addEventListener('click', () => this.setTool(id));
      this.toolBtns.set(id, b);
      toolbar.append(b);
    }

    this.hint = h('p', { class: 'rg-hint', 'aria-live': 'polite' });
    this.selInfo = h('div', { class: 'rg-selinfo' });
    this.unplaced = h('div', { class: 'rg-unplaced' });
    this.autoInput = h('input', { type: 'number', class: 'rg-input rg-input-num', min: 1, step: 1, 'aria-label': 'Maximale Distanz für Auto-Verbinden' });
    this.autoUnit = h('span', {});
    this.autoInput.addEventListener('change', () => {
      const v = Number(this.autoInput.value);
      if (!(v > 0)) return;
      const hasScale = !!metersPerUnit(ctx.store.plan(this.view.planId)?.scale);
      ctx.store.update((t) => {
        if (hasScale) t.settings.autoConnectMaxMeters = v;
        else t.settings.autoConnectMaxPercent = v;
      });
    });
    this.scaleInfo = h('span', { class: 'rg-muted' });
    this.wallInfo = h('div', { class: 'rg-row rg-wrap rg-wallinfo' });
    const fileInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,application/pdf', hidden: true });
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      fileInput.value = '';
      if (f) void this.loadBackground(f);
    });
    this.bgRemove = button('Grundriss entfernen', () => void this.removeBackground(), { variant: 'ghost' });

    this.el = h(
      'section',
      { class: 'rg-panel rg-panel-plan', 'aria-label': 'Lageplan' },
      h('div', { class: 'rg-row rg-wrap' },
        h('label', { class: 'rg-label-inline' }, 'Geschoss ', this.floorSel),
        iconButton('plus', 'Geschoss hinzufügen', () => void this.addFloor(), { class: 'rg-btn rg-btn-icon rg-btn-sm' }),
        iconButton('edit', 'Geschoss umbenennen', () => void this.renameFloor(), { class: 'rg-btn rg-btn-icon rg-btn-sm' }),
        iconButton('trash', 'Geschoss löschen', () => void this.deleteFloor(), { class: 'rg-btn rg-btn-icon rg-btn-sm' }),
      ),
      h('div', { class: 'rg-row rg-wrap' },
        button('Grundriss laden', () => fileInput.click(), { icon: 'upload', attrs: { title: 'PNG, JPG oder PDF (Seite 1)' } }),
        this.bgRemove,
        fileInput,
      ),
      h('div', { class: 'rg-row rg-wrap' }, toolbar,
        h('div', { class: 'rg-zoom' },
          iconButton('plus', 'Plan vergrössern', () => this.view.zoomBy(0.8), { class: 'rg-btn rg-btn-icon rg-btn-sm' }),
          h('button', { type: 'button', class: 'rg-btn rg-btn-icon rg-btn-sm', 'aria-label': 'Plan verkleinern', title: 'Plan verkleinern', onclick: () => this.view.zoomBy(1.25) }, '−'),
          button('Einpassen', () => this.view.fit(), { variant: 'ghost' }),
        ),
      ),
      this.hint,
      h('div', { class: 'rg-planwrap' }, this.view.el),
      this.selInfo,
      this.wallInfo,
      this.unplaced,
      h('div', { class: 'rg-row rg-wrap rg-auto' },
        button('Auto-Verbinden', () => this.autoConnect(), { icon: 'wand', variant: 'primary', attrs: { title: 'Verbindet nahe Standorte (nur Vorschlag – jede Verbindung kann wieder entfernt werden)' } }),
        h('label', { class: 'rg-label-inline' }, 'max. ', this.autoInput, ' ', this.autoUnit),
        button('Auto-Verbindungen entfernen', () => this.removeAuto(), { variant: 'ghost' }),
      ),
      h('p', { class: 'rg-muted rg-small' }, 'Massstab: ', this.scaleInfo),
    );
    this.setTool('select');
  }

  setTool(t: PlanTool, placeId: string | null = null) {
    this.view.setTool(t, placeId);
    for (const [id, b] of this.toolBtns) b.setAttribute('aria-checked', String(id === t));
    this.renderWallInfo();
  }

  /** Löscht die Auswahl im Plan (Wand, Verbindung) bzw. nimmt einen Standort aus dem Plan. */
  private deleteSelected(): boolean {
    const s = this.view.selected;
    if (!s) return false;
    if (s.kind === 'connection') this.removeConnection(s.id);
    else if (s.kind === 'wall') this.removeWall(Number(s.id));
    else if (s.kind === 'location') this.unplace(s.id);
    return true;
  }

  private renderWallInfo() {
    if (!this.wallInfo || !this.ctx.store.loaded) return;
    const plan = this.ctx.store.plan(this.view.planId);
    const n = plan?.walls.length ?? 0;
    const show = n > 0 || this.view.tool === 'wall';
    this.wallInfo.hidden = !show;
    if (!show) return;
    this.wallInfo.replaceChildren(
      h('span', { class: 'rg-small' }, icon('wall'), ` ${n} ${n === 1 ? 'Wand' : 'Wände'} auf diesem Geschoss`),
      ...(n ? [button('Letzte Wand entfernen', () => this.removeWall(n - 1), { icon: 'undo', variant: 'ghost', attrs: { class: 'rg-btn rg-btn-ghost rg-btn-sm' } }),
      button('Alle Wände entfernen', () => void this.removeAllWalls(), { icon: 'trash', variant: 'ghost', attrs: { class: 'rg-btn rg-btn-ghost rg-btn-sm' } })] : []),
    );
  }

  /** Tastenkürzel, wenn der Plan den Fokus hat */
  handleKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape') {
      this.view.cancelDraft();
      this.setTool('select');
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') return this.deleteSelected();
    const map: Record<string, PlanTool> = { v: 'select', c: 'connect', w: 'wall', m: 'scale' };
    const t = map[e.key.toLowerCase()];
    if (t && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.setTool(t);
      return true;
    }
    return false;
  }

  render(t: TourDoc) {
    // Geschoss-Auswahl
    const cur = this.view.planId && t.plans.some((p) => p.id === this.view.planId) ? this.view.planId : t.plans[0]?.id;
    this.floorSel.replaceChildren(...t.plans.map((p) => h('option', { value: p.id, selected: p.id === cur }, p.title)));
    this.view.setTour(t);
    if (cur && cur !== this.view.planId) this.view.setPlan(cur);
    const plan = t.plans.find((p) => p.id === this.view.planId);
    this.bgRemove.hidden = !plan?.image;
    const mpu = metersPerUnit(plan?.scale);
    this.scaleInfo.textContent = mpu
      ? `${plan!.scale!.meters} m festgelegt (1 m ≈ ${(1 / mpu).toFixed(1)} Plan-Einheiten).`
      : 'nicht festgelegt – Distanzen sind relativ. Werkzeug «Massstab» verwenden.';
    if (document.activeElement !== this.autoInput) {
      this.autoInput.value = String(mpu ? t.settings.autoConnectMaxMeters : t.settings.autoConnectMaxPercent);
    }
    this.autoUnit.textContent = mpu ? 'm' : '% der Planbreite';
    this.renderWallInfo();

    // nicht platzierte Standorte
    const todo = [...t.locations].sort((a, b) => a.order - b.order).filter((l) => !l.position || !l.planId);
    this.unplaced.replaceChildren(
      h('h3', { class: 'rg-h3' }, `Nicht platziert (${todo.length})`),
      todo.length
        ? h('p', { class: 'rg-muted rg-small' }, 'In den Plan ziehen oder anklicken und dann im Plan klicken.')
        : h('p', { class: 'rg-muted rg-small' }, 'Alle Standorte sind platziert.'),
      ...(todo.length >= 2
        ? [h('div', { class: 'rg-row rg-wrap' },
          button(`Alle ${todo.length} automatisch anordnen`, () => this.arrangeUnplaced(), {
            icon: 'grid',
            variant: 'ghost',
            attrs: { title: 'Legt die Standorte in ihrer Reihenfolge als Schlangenlinie in den Plan. Danach verschieben oder direkt «Auto-Verbinden» – praktisch ohne Grundriss.' },
          }))]
        : []),
      h('div', { class: 'rg-chips' },
        ...todo.map((l) => {
          const thumb = this.ctx.images.cachedUrl(l.thumb);
          const chip = h('button', { type: 'button', class: 'rg-chip', draggable: 'true', title: `«${l.title}» platzieren` },
            thumb ? h('img', { src: thumb, alt: '' }) : null, h('span', {}, l.title));
          chip.addEventListener('click', () => this.ctx.placeLocation(l.id));
          chip.addEventListener('dragstart', (e) => {
            e.dataTransfer?.setData('application/x-rg-location', l.id);
          });
          return chip;
        }),
      ),
    );
    this.renderSelection();
  }

  private renderSelection() {
    const t = this.ctx.store.current;
    const s = this.view.selected;
    const parts: (Node | null)[] = [];
    if (s?.kind === 'connection') {
      const c = t.connections.find((x) => x.id === s.id);
      const a = t.locations.find((l) => l.id === c?.a);
      const b = t.locations.find((l) => l.id === c?.b);
      if (c && a && b) {
        parts.push(
          h('span', {}, h('strong', {}, 'Verbindung: '), `${a.title} ↔ ${b.title}`, c.auto ? ' (automatisch)' : ''),
          button('Entfernen', () => this.removeConnection(c.id), { icon: 'trash', variant: 'danger' }),
        );
      }
    } else if (s?.kind === 'wall') {
      parts.push(h('strong', {}, 'Wand ausgewählt'), button('Wand löschen', () => this.removeWall(Number(s.id)), { icon: 'trash', variant: 'danger' }));
    } else if (s?.kind === 'location') {
      const l = t.locations.find((x) => x.id === s.id);
      if (l) parts.push(h('span', {}, h('strong', {}, 'Standort: '), l.title), button('Aus Plan entfernen', () => this.unplace(l.id), { variant: 'ghost' }));
    }
    this.selInfo.replaceChildren(...parts.filter((p): p is Node => !!p));
    this.selInfo.hidden = parts.length === 0;
  }

  // ---------- Aktionen ----------
  /** Legt alle nicht platzierten Standorte der Reihe nach als Schlangenlinie in den Plan. */
  private arrangeUnplaced() {
    const plan = this.ctx.store.plan(this.view.planId);
    if (!plan) return;
    const todo = [...this.ctx.store.current.locations].sort((a, b) => a.order - b.order).filter((l) => !l.position || !l.planId);
    const pts = serpentine(todo.length, plan.width, plan.height);
    this.ctx.store.update((t) => {
      todo.forEach((l0, i) => {
        const l = t.locations.find((x) => x.id === l0.id);
        if (l) {
          l.planId = plan.id;
          l.position = pts[i];
        }
      });
    });
    this.setTool('select');
    this.view.fit();
    toast(`${todo.length} Standorte angeordnet. Jetzt verschieben oder «Auto-Verbinden» klicken.`, 'ok', 5000);
  }

  private moveLocation(id: string, p: Vec2, done: boolean) {
    this.ctx.store.update(
      (t) => {
        const l = t.locations.find((x) => x.id === id);
        if (l) {
          l.position = { x: r1(p.x), y: r1(p.y) };
          l.planId = this.view.planId;
        }
      },
      { coalesce: 'move:' + id, origin: done ? undefined : ORIGIN },
    );
  }

  placeLocation(id: string, p: Vec2) {
    this.ctx.store.update((t) => {
      const l = t.locations.find((x) => x.id === id);
      if (l) {
        l.position = { x: r1(p.x), y: r1(p.y) };
        l.planId = this.view.planId;
      }
    });
    this.setTool('select');
  }

  private placeAt(p: Vec2) {
    const id = this.placingId;
    if (id) this.placeLocation(id, p);
    this.placingId = null;
    // nächsten unplatzierten Standort direkt anbieten
    const next = [...this.ctx.store.current.locations].sort((a, b) => a.order - b.order).find((l) => !l.position);
    if (next && id) {
      this.startPlacing(next.id);
      this.hint.textContent = `Platziert. Nächster: «${next.title}» – in den Plan klicken (Esc beendet).`;
    }
  }

  private placingId: string | null = null;

  startPlacing(id: string) {
    this.placingId = id;
    this.setTool('place', id);
    const l = this.ctx.store.location(id);
    if (l) this.hint.textContent = `«${l.title}» platzieren: in den Plan klicken. Esc bricht ab.`;
    // Plan sichtbar machen (die Liste «Nicht platziert» liegt darunter)
    this.hint.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  private unplace(id: string) {
    this.ctx.store.update((t) => {
      const l = t.locations.find((x) => x.id === id);
      if (l) l.position = null;
    });
    this.view.selected = null;
  }

  private connect(a: string, b: string) {
    const t = this.ctx.store.current;
    if (hasConnection(t, a, b)) {
      toast('Diese Standorte sind bereits verbunden.', 'info');
      return;
    }
    this.ctx.store.update((d) => d.connections.push({ id: newId('c'), a, b, yawOverride: {}, auto: false }));
    const la = t.locations.find((l) => l.id === a);
    const lb = t.locations.find((l) => l.id === b);
    toast(`Verbunden: ${la?.title} ↔ ${lb?.title}`, 'ok', 2500);
  }

  private removeConnection(id: string) {
    this.view.selected = null;
    this.ctx.store.update((t) => {
      t.connections = t.connections.filter((c) => c.id !== id);
    });
  }

  private removeWall(i: number) {
    this.view.selected = null;
    this.ctx.store.update((t) => {
      t.plans.find((p) => p.id === this.view.planId)?.walls.splice(i, 1);
    });
    toast('Wand entfernt (Strg+Z macht es rückgängig).', 'ok', 2500);
  }

  private async removeAllWalls() {
    const n = this.ctx.store.plan(this.view.planId)?.walls.length ?? 0;
    if (!n) return;
    if (!(await confirmDialog('Alle Wände entfernen', `Alle ${n} Wände auf diesem Geschoss entfernen? (Strg+Z macht es rückgängig.)`, 'Entfernen', true))) return;
    this.view.selected = null;
    this.ctx.store.update((t) => {
      const p = t.plans.find((x) => x.id === this.view.planId);
      if (p) p.walls = [];
    });
  }

  private autoConnect() {
    const t = this.ctx.store.current;
    const plan = t.plans.find((p) => p.id === this.view.planId);
    if (!plan) return;
    const placed = t.locations.filter((l) => l.planId === plan.id && l.position);
    if (placed.length < 2) {
      toast('Zuerst mindestens zwei Standorte im Plan platzieren.', 'warn');
      return;
    }
    const s = suggestForPlan(plan, t.locations, t.connections, t.settings);
    if (!s.length) {
      const max = maxDistanceUnits(plan, t.settings);
      toast(`Keine neuen Verbindungen gefunden (max. Distanz ${Math.round(max)} Plan-Einheiten). Distanz erhöhen?`, 'info');
      return;
    }
    this.ctx.store.update((d) => {
      for (const x of s) d.connections.push({ id: newId('c'), a: x.a, b: x.b, yawOverride: {}, auto: true });
    });
    toast(`${s.length} Verbindungen vorgeschlagen (gestrichelt). Falsche Verbindungen anklicken und entfernen.`, 'ok', 6000);
  }

  private removeAuto() {
    const t = this.ctx.store.current;
    const onPlan = new Set(t.locations.filter((l) => l.planId === this.view.planId).map((l) => l.id));
    const n = t.connections.filter((c) => c.auto && (onPlan.has(c.a) || onPlan.has(c.b))).length;
    if (!n) return toast('Keine automatischen Verbindungen auf diesem Geschoss.', 'info');
    this.ctx.store.update((d) => {
      d.connections = d.connections.filter((c) => !(c.auto && (onPlan.has(c.a) || onPlan.has(c.b))));
    });
    toast(`${n} automatische Verbindungen entfernt.`, 'ok');
  }

  private async setScale(a: Vec2, b: Vec2) {
    const v = await promptDialog('Massstab festlegen', 'Wie viele Meter liegen zwischen den beiden Punkten?', '', 'number');
    this.setTool('select');
    const m = Number(String(v ?? '').replace(',', '.'));
    if (!(m > 0)) return;
    this.ctx.store.update((t) => {
      const p = t.plans.find((x) => x.id === this.view.planId);
      if (p) p.scale = { a: [r1(a.x), r1(a.y)], b: [r1(b.x), r1(b.y)], meters: m };
    });
    toast('Massstab gespeichert.', 'ok');
  }

  private async loadBackground(f: File) {
    const t = this.ctx.store.current;
    const plan = t.plans.find((p) => p.id === this.view.planId);
    if (!plan) return;
    try {
      toast('Grundriss wird verarbeitet …', 'info', 2000);
      const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
      const r = isPdf ? await pdfFirstPageToPng(f) : await planImage(f);
      const ext = r.blob.type === 'image/jpeg' ? 'jpg' : r.blob.type === 'image/webp' ? 'webp' : 'png';
      const path = `plans/${plan.id}-${Date.now().toString(36)}.${ext}`;
      await putFile(t.id, path, r.blob);
      await this.ctx.images.objectUrl(path);
      const placed = t.locations.some((l) => l.planId === plan.id && l.position);
      const sx = r.width / plan.width;
      const sy = r.height / plan.height;
      this.ctx.store.update((d) => {
        const p = d.plans.find((x) => x.id === plan.id)!;
        // vorhandene Positionen proportional mitskalieren, damit nichts «verrutscht»
        if (placed || p.walls.length || p.scale) {
          for (const l of d.locations) if (l.planId === p.id && l.position) l.position = { x: r1(l.position.x * sx), y: r1(l.position.y * sy) };
          p.walls = p.walls.map(([a, b]) => [[r1(a[0] * sx), r1(a[1] * sy)], [r1(b[0] * sx), r1(b[1] * sy)]]);
          if (p.scale) p.scale = { ...p.scale, a: [p.scale.a[0] * sx, p.scale.a[1] * sy], b: [p.scale.b[0] * sx, p.scale.b[1] * sy] };
        }
        p.image = path;
        p.width = r.width;
        p.height = r.height;
      });
      this.view.fit();
      toast('Grundriss geladen.', 'ok');
    } catch (e) {
      toast(`Grundriss konnte nicht geladen werden: ${e instanceof Error ? e.message : e}`, 'error');
    }
  }

  private async removeBackground() {
    if (!(await confirmDialog('Grundriss entfernen', 'Das Hintergrundbild dieses Geschosses entfernen? Standorte und Verbindungen bleiben erhalten.', 'Entfernen', true))) return;
    this.ctx.store.update((t) => {
      const p = t.plans.find((x) => x.id === this.view.planId);
      if (p) p.image = null;
    });
  }

  private async addFloor() {
    const name = await promptDialog('Geschoss hinzufügen', 'Name des Geschosses (z. B. «UG» oder «Technikzentrale 3. OG»)', '');
    if (!name?.trim()) return;
    const p = createPlan(name.trim());
    this.ctx.store.update((t) => t.plans.push(p));
    this.view.setPlan(p.id);
    this.render(this.ctx.store.current);
  }

  private async renameFloor() {
    const p = this.ctx.store.plan(this.view.planId);
    if (!p) return;
    const name = await promptDialog('Geschoss umbenennen', 'Neuer Name', p.title);
    if (!name?.trim()) return;
    this.ctx.store.update((t) => {
      const x = t.plans.find((y) => y.id === p.id);
      if (x) x.title = name.trim();
    });
  }

  private async deleteFloor() {
    const t = this.ctx.store.current;
    const p = t.plans.find((x) => x.id === this.view.planId);
    if (!p) return;
    if (t.plans.length === 1) return toast('Das letzte Geschoss kann nicht gelöscht werden.', 'warn');
    const n = t.locations.filter((l) => l.planId === p.id).length;
    if (!(await confirmDialog('Geschoss löschen', `«${p.title}» löschen? ${n} Standorte werden aus dem Plan entfernt (die Bilder bleiben).`, 'Löschen', true))) return;
    this.ctx.store.update((d) => {
      d.plans = d.plans.filter((x) => x.id !== p.id);
      for (const l of d.locations) if (l.planId === p.id) {
        l.planId = null;
        l.position = null;
      }
    });
    this.view.setPlan(this.ctx.store.current.plans[0].id);
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10;

