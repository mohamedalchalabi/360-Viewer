/**
 * Vor/Zurück wie im Browser: Jeder Standortwechsel erzeugt einen Eintrag (#standort-id) mit der
 * damaligen Blickrichtung. Browser-Zurück und die «Zurück»-Taste führen zum vorherigen Standort
 * und stellen die Blickrichtung wieder her.
 */
import type { ViewPosition } from '../core/model';

interface NavState {
  rg: 1;
  id: string;
  view: ViewPosition | null;
  index: number;
}

export class NavHistory {
  private index = 0;
  private listeners = new Set<() => void>();
  private onPop: (id: string, view: ViewPosition | null) => void;
  private handler = (e: PopStateEvent) => {
    const s = e.state as NavState | null;
    if (s?.rg === 1) {
      this.index = s.index;
      this.onPop(s.id, s.view);
    } else {
      const id = decodeURIComponent(location.hash.slice(1));
      this.index = 0;
      if (id) this.onPop(id, null);
    }
    this.emit();
  };

  constructor(onPop: (id: string, view: ViewPosition | null) => void) {
    this.onPop = onPop;
    window.addEventListener('popstate', this.handler);
  }

  destroy() {
    window.removeEventListener('popstate', this.handler);
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  get canGoBack(): boolean {
    return this.index > 0;
  }

  /** Startpunkt setzen (ersetzt den aktuellen Eintrag). */
  init(id: string) {
    this.index = 0;
    history.replaceState({ rg: 1, id, view: null, index: 0 } satisfies NavState, '', '#' + encodeURIComponent(id));
    this.emit();
  }

  /** Vor dem Wechsel: Blickrichtung im aktuellen Eintrag merken. */
  rememberView(id: string, view: ViewPosition) {
    const cur = history.state as NavState | null;
    if (cur?.rg === 1 && cur.id === id) history.replaceState({ ...cur, view }, '', location.hash);
    else history.replaceState({ rg: 1, id, view, index: this.index } satisfies NavState, '', '#' + encodeURIComponent(id));
  }

  /** Nach dem Wechsel: neuen Eintrag anlegen. */
  push(id: string) {
    const cur = history.state as NavState | null;
    if (cur?.rg === 1 && cur.id === id) return;
    this.index++;
    history.pushState({ rg: 1, id, view: null, index: this.index } satisfies NavState, '', '#' + encodeURIComponent(id));
    this.emit();
  }

  back() {
    if (this.canGoBack) history.back();
  }
}
