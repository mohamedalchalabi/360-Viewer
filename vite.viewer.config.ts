import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Nur-Ansehen-Viewer als EINE HTML-Datei. Wird als Vorlage in die App eingebettet.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist-viewer',
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 10000,
    rollupOptions: { input: 'viewer.html' },
  },
  worker: { format: 'es' },
});
