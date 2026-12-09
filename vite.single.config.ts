import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { viewerTemplatePlugin } from './vite.shared.ts';

// Ganze App als EINE HTML-Datei (dist-single/rundgang.html).
export default defineConfig({
  base: './',
  plugins: [viewerTemplatePlugin(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist-single',
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 10000,
    rollupOptions: { input: 'index.html' },
  },
  // klassische Worker: Module-Worker aus Blob-URLs laufen unter file:// nicht
  worker: { format: 'iife' },
});
