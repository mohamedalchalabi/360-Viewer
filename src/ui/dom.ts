/** Kleine DOM-Helfer ohne Framework. */

type Attrs = Record<string, string | number | boolean | null | undefined | EventListener | Partial<CSSStyleDeclaration>>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Nur http(s)- und mailto-Links zulassen. */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, location.href);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

export const icons = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  download: '<path d="M12 3v12m0 0 5-5m-5 5-5-5M5 21h14"/>',
  upload: '<path d="M12 21V9m0 0 5 5m-5-5-5 5M5 3h14"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>',
  wand: '<path d="m4 20 10-10M14 4v3M19 9h-3M17.5 5.5l-2 2"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
  wall: '<path d="M3 5h18v14H3z"/><path d="M3 12h18M9 5v7M15 12v7"/>',
  cursor: '<path d="m5 3 14 8-6 2-2 6z"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 6"/>',
  save: '<path d="M5 3h11l4 4v14H4V3z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  open: '<path d="M3 19V6h6l2 2h8v3"/><path d="m3 19 3-8h16l-3 8z"/>',
  grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
};

export function icon(name: keyof typeof icons, cls = ''): SVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="rg-icon ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  return wrap.firstElementChild as SVGElement;
}

export function iconButton(name: keyof typeof icons, label: string, onClick: (e: MouseEvent) => void, extra: Attrs = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'rg-btn rg-btn-icon', 'aria-label': label, title: label, ...extra }, icon(name));
  b.addEventListener('click', onClick as EventListener);
  return b;
}

export function button(label: string, onClick: (e: MouseEvent) => void, opts: { icon?: keyof typeof icons; variant?: 'primary' | 'danger' | 'ghost'; attrs?: Attrs } = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: `rg-btn ${opts.variant ? 'rg-btn-' + opts.variant : ''}`, ...(opts.attrs ?? {}) }, opts.icon ? icon(opts.icon) : null, h('span', {}, label));
  b.addEventListener('click', onClick as EventListener);
  return b;
}

// ---------- Meldungen ----------
let toastHost: HTMLElement | null = null;
export function toast(message: string, kind: 'info' | 'ok' | 'warn' | 'error' = 'info', ms = 4000): void {
  if (!toastHost) {
    toastHost = h('div', { class: 'rg-toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastHost);
  }
  const t = h('div', { class: `rg-toast rg-toast-${kind}` }, message);
  toastHost.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? Math.max(ms, 8000) : ms);
}

// ---------- Dialoge ----------
export function modal(title: string, body: Node, actions: { label: string; variant?: 'primary' | 'danger' | 'ghost'; value: string }[]): Promise<string | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'rg-dialog', 'aria-labelledby': 'rg-dlg-title' });
    const form = h('form', { method: 'dialog' });
    form.append(
      h('h2', { id: 'rg-dlg-title' }, title),
      h('div', { class: 'rg-dialog-body' }, body),
      h('div', { class: 'rg-dialog-actions' }, ...actions.map((a) => h('button', { class: `rg-btn ${a.variant ? 'rg-btn-' + a.variant : ''}`, value: a.value, type: 'submit' }, a.label))),
    );
    dlg.append(form);
    document.body.append(dlg);
    dlg.addEventListener('close', () => {
      const v = dlg.returnValue || null;
      dlg.remove();
      resolve(v === 'cancel' ? null : v);
    });
    dlg.showModal();
    const first = dlg.querySelector<HTMLElement>('input, textarea, select') ?? dlg.querySelector<HTMLElement>('.rg-btn-primary');
    first?.focus();
  });
}

export async function confirmDialog(title: string, text: string, okLabel = 'OK', danger = false): Promise<boolean> {
  const r = await modal(title, h('p', {}, text), [
    { label: 'Abbrechen', value: 'cancel', variant: 'ghost' },
    { label: okLabel, value: 'ok', variant: danger ? 'danger' : 'primary' },
  ]);
  return r === 'ok';
}

export async function promptDialog(title: string, label: string, value = '', type = 'text'): Promise<string | null> {
  const input = h('input', { type, value, class: 'rg-input', id: 'rg-prompt', step: type === 'number' ? 'any' : null, required: true });
  const body = h('div', {}, h('label', { for: 'rg-prompt', class: 'rg-label' }, label), input);
  const r = await modal(title, body, [
    { label: 'Abbrechen', value: 'cancel', variant: 'ghost' },
    { label: 'OK', value: 'ok', variant: 'primary' },
  ]);
  return r === 'ok' ? input.value : null;
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): ((...a: A) => void) & { flush(): void } {
  let t: ReturnType<typeof setTimeout> | null = null;
  let last: A | null = null;
  const d = (...a: A) => {
    last = a;
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn(...last!);
    }, ms);
  };
  d.flush = () => {
    if (t) {
      clearTimeout(t);
      t = null;
      fn(...last!);
    }
  };
  return d;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** Fortschrittsanzeige über der ganzen Seite (Export, Import, Speichern). */
export function progressOverlay(title: string, initial = 'Wird vorbereitet …') {
  const progress = h('progress', { max: 100, value: 0, 'aria-label': title });
  const label = h('p', { class: 'rg-small rg-muted' }, initial);
  const el = h('div', { class: 'rg-progress-overlay', role: 'status' }, h('div', { class: 'rg-progress-card' }, h('h2', {}, title), progress, label));
  return {
    el,
    show() {
      if (!el.isConnected) document.body.append(el);
    },
    set(done: number, total: number, text?: string) {
      progress.value = total ? Math.round((done / total) * 100) : 0;
      if (text !== undefined) label.textContent = text;
    },
    remove() {
      el.remove();
    },
  };
}
