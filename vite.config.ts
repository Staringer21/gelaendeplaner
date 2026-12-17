/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the app below /<repo>/.
const PAGES_BASE = '/gelaendeplaner/';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  plugins: [react()],
  // OpenLayers, proj4 and JSTS make a large but cacheable bundle (~1.1 MB, ~310 kB gzip);
  // revisit code splitting with the offline cache in stage 10.
  build: { chunkSizeWarningLimit: 1500 },
  test: {
    include: ['src/**/*.test.ts', 'supabase/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
  },
}));
