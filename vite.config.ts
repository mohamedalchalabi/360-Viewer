import { defineConfig } from 'vite';
import { viewerTemplatePlugin } from './vite.shared.ts';

// Statische App (Editor + Ansehen) mit relativen Pfaden → läuft in jedem Unterordner.
export default defineConfig({
  base: './',
  plugins: [viewerTemplatePlugin()],
  build: { outDir: 'dist', target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
} as any);
