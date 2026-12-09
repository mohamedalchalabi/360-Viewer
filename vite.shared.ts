import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Stellt die gebündelte Viewer-Vorlage (eine HTML-Datei) als virtuelles Modul bereit.
 * Die App braucht sie, um im Browser das «Viewer-Paket» zu erzeugen.
 * Voraussetzung: vorher `npm run build:viewer` ausführen (macht `npm run build` automatisch).
 */
export function viewerTemplatePlugin(): Plugin {
  const id = 'virtual:viewer-template';
  const resolved = '\0' + id;
  return {
    name: 'rundgang-viewer-template',
    resolveId(source) {
      return source === id ? resolved : null;
    },
    load(source) {
      if (source !== resolved) return null;
      const file = resolve(import.meta.dirname, 'dist-viewer/viewer.html');
      if (!existsSync(file)) {
        this.warn('dist-viewer/viewer.html fehlt – zuerst «npm run build:viewer» ausführen. Viewer-Paket-Export ist deaktiviert.');
        return 'export default "";';
      }
      return `export default ${JSON.stringify(readFileSync(file, 'utf8'))};`;
    },
  };
}
