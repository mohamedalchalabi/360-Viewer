/** Panel «Standorte»: Bilder hinzufügen, Fortschritt, Liste mit Vorschaubild und Umbenennen. */
import { compareByCaptureThenName } from '../core/tour';
import type { TourDoc } from '../core/model';
import type { ImportJob } from '../services/import';
import { button, h, icon, iconButton, promptDialog, toast } from './dom';
import type { EditorCtx } from './context';

export class LocationsPanel {
  readonly el: HTMLElement;
  private jobsEl: HTMLElement;
  private listEl: HTMLElement;
  private countEl: HTMLElement;

  constructor(private ctx: EditorCtx) {
    this.jobsEl = h('div', { class: 'rg-jobs', 'aria-live': 'polite' });
    this.listEl = h('ol', { class: 'rg-loclist' });
    this.countEl = h('span', { class: 'rg-muted' });
    this.el = h(
      'section',
      { class: 'rg-panel rg-panel-locations', 'aria-label': 'Standorte' },
      h('div', { class: 'rg-panel-toolbar' },
        button('Bilder hinzufügen', () => ctx.pickFiles(), { icon: 'plus', variant: 'primary' }),
        button('Nach Aufnahmezeit sortieren', () => this.sort(), { icon: 'layers', variant: 'ghost', attrs: { title: 'Nach Aufnahmezeit, danach nach Dateiname sortieren' } }),
        button('Nummerieren …', () => void this.numberAll(), { icon: 'edit', variant: 'ghost', attrs: { title: 'Allen Standorten fortlaufende Titel geben, z. B. «UG Technik 01», «UG Technik 02» … (ersetzt Kamera-Dateinamen)' } }),
      ),
      this.jobsEl,
      h('h2', { class: 'rg-h2' }, 'Standorte ', this.countEl),
      this.listEl,
    );
    ctx.queue.subscribe((jobs) => this.renderJobs(jobs));
  }

  private sort() {
    this.ctx.store.update((t) => {
      t.locations.sort(compareByCaptureThenName);
      t.locations.forEach((l, i) => (l.order = i));
    });
  }

  private async numberAll() {
    const n = this.ctx.store.current.locations.length;
    if (!n) return;
    const prefix = await promptDialog(
      'Standorte nummerieren',
      `Alle ${n} Standorte erhalten in ihrer aktuellen Reihenfolge fortlaufende Titel. Bezeichnung (z. B. «UG Technik»):`,
      'Standort',
    );
    if (prefix === null) return;
    const p = prefix.trim();
    const digits = String(n).length < 2 ? 2 : String(n).length;
    this.ctx.store.update((t) => {
      [...t.locations].sort((a, b) => a.order - b.order).forEach((l, i) => {
        const num = String(i + 1).padStart(digits, '0');
        l.title = p ? `${p} ${num}` : num;
      });
    });
    toast(`${n} Standorte umbenannt (Strg+Z macht es rückgängig). Einzelne Titel kannst du in der Liste anpassen.`, 'ok', 5000);
  }

  private renderJobs(jobs: ImportJob[]) {
    const items = jobs.map((j) =>
      h('div', { class: `rg-job rg-job-${j.status === 'fehler' ? 'error' : j.status === 'fertig' ? 'done' : 'busy'}` },
        h('div', { class: 'rg-job-head' },
          h('span', { class: 'rg-job-name', title: j.fileName }, j.fileName),
          h('span', { class: 'rg-job-status' }, j.status === 'läuft' ? `${Math.round(j.progress)} %` : j.status),
          j.status === 'fertig' || j.status === 'fehler' ? iconButton('close', 'Meldung ausblenden', () => this.ctx.queue.dismiss(j.key), { class: 'rg-btn rg-btn-icon rg-btn-sm' }) : null,
        ),
        j.status === 'läuft' || j.status === 'wartet'
          ? h('progress', { max: 100, value: Math.round(j.progress), 'aria-label': `Fortschritt ${j.fileName}` })
          : null,
        j.warning ? h('p', { class: 'rg-warn' }, '⚠ ', j.warning) : null,
        j.error ? h('p', { class: 'rg-error' }, j.error) : null,
      ),
    );
    const done = jobs.filter((j) => j.status === 'fertig' && !j.warning).length;
    const busy = jobs.some((j) => j.status === 'läuft' || j.status === 'wartet');
    if (!busy && done > 0) {
      setTimeout(() => this.ctx.queue.clearFinished(), 2500);
    }
    this.jobsEl.replaceChildren(...items);
  }

  render(t: TourDoc) {
    const current = this.ctx.currentId();
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.locTitle;
    const sorted = [...t.locations].sort((a, b) => a.order - b.order);
    this.countEl.textContent = `(${sorted.length})`;
    const degree = new Map<string, number>();
    for (const c of t.connections) {
      degree.set(c.a, (degree.get(c.a) ?? 0) + 1);
      degree.set(c.b, (degree.get(c.b) ?? 0) + 1);
    }
    if (!sorted.length) {
      this.listEl.replaceChildren(h('li', { class: 'rg-empty-inline' }, 'Noch keine Bilder. Ziehe deine 360°-Fotos auf die Seite oder klicke «Bilder hinzufügen».'));
      return;
    }
    this.listEl.replaceChildren(
      ...sorted.map((l, i) => {
        const thumb = this.ctx.images.cachedUrl(l.thumb);
        const title = h('input', {
          class: 'rg-input rg-inline-title',
          value: l.title,
          'aria-label': `Titel von Standort ${i + 1}`,
          'data-loc-title': l.id,
        });
        title.addEventListener('change', () => {
          const v = title.value.trim() || l.source.fileName.replace(/\.[^.]+$/, '');
          this.ctx.store.update((d) => {
            const x = d.locations.find((y) => y.id === l.id);
            if (x) x.title = v;
          });
        });
        title.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') title.blur();
          if (e.key === 'Escape') {
            title.value = l.title;
            title.blur();
          }
        });
        const deg = degree.get(l.id) ?? 0;
        const notPano = Math.abs(l.source.width / l.source.height - 2) > 0.02;
        const row = h('li', { class: 'rg-locitem' + (l.id === current ? ' current' : ''), draggable: 'true' },
          h('button', { type: 'button', class: 'rg-locthumb', 'aria-label': `Zu «${l.title}» wechseln`, title: 'Anzeigen' },
            thumb ? h('img', { src: thumb, alt: '', loading: 'lazy', width: 96, height: 48 }) : icon('image'),
            h('span', { class: 'rg-locnum' }, String(i + 1)),
          ),
          h('div', { class: 'rg-locmain' },
            title,
            h('div', { class: 'rg-badges' },
              l.position ? h('span', { class: 'rg-badge ok' }, 'im Plan') : h('span', { class: 'rg-badge todo' }, 'nicht platziert'),
              h('span', { class: 'rg-badge' + (deg ? '' : ' todo') }, deg === 1 ? '1 Weg' : `${deg} Wege`),
              l.hotspots.length ? h('span', { class: 'rg-badge' }, `${l.hotspots.length} Info`) : null,
              l.id === t.startLocationId ? h('span', { class: 'rg-badge start' }, 'Start') : null,
              notPano ? h('span', { class: 'rg-badge warn', title: 'Seitenverhältnis nicht 2:1' }, '⚠ nicht 2:1') : null,
            ),
          ),
          iconButton('trash', `Standort «${l.title}» löschen`, () => void this.ctx.deleteLocation(l.id), { class: 'rg-btn rg-btn-icon rg-btn-sm rg-btn-ghost' }),
        );
        row.querySelector('.rg-locthumb')!.addEventListener('click', () => this.ctx.goTo(l.id));
        row.addEventListener('dragstart', (e) => {
          if ((e.target as HTMLElement).tagName === 'INPUT') return e.preventDefault();
          e.dataTransfer?.setData('application/x-rg-location', l.id);
          e.dataTransfer!.effectAllowed = 'move';
        });
        return row;
      }),
    );
    if (focusedId) (this.listEl.querySelector(`[data-loc-title="${focusedId}"]`) as HTMLInputElement | null)?.focus();
  }
}
