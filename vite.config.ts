/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the app below /<repo>/.
const PAGES_BASE = '/gelaendeplaner/';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  resolve: {
    // jsPDF's optional helpers (HTML and SVG import) are never used: see src/io/export/jspdfOptional.ts.
    alias: Object.fromEntries(
      ['html2canvas', 'dompurify', 'canvg'].map((m) => [m, fileURLToPath(new URL('./src/io/export/jspdfOptional.ts', import.meta.url))]),
    ),
  },
  plugins: [
    react(),
    // Installable web app for the iPad (stage 10): the app works offline; aerial tiles that were
    // shown or preloaded ("Luftbild offline") stay available. Updates load at the next start.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Festival-Geländeplaner',
        short_name: 'Geländeplaner',
        description: 'Festivalgelände auf dem Luftbild planen, vor Ort mit Live-Standort ansehen',
        lang: 'de',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        theme_color: '#2f6f4f',
        background_color: '#f4f5f2',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // LGL orthophoto tiles: kept long, they change only with a new flight.
            urlPattern: /^https:\/\/owsproxy\.lgl-bw\.de\/owsproxy\/ows\/WMS_LGL-BW_ATKIS_DOP_20_C/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'luftbild',
              expiration: { maxEntries: 6000, maxAgeSeconds: 60 * 60 * 24 * 120 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\//,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'osm',
              expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  // OpenLayers, proj4 and JSTS make a large but cacheable bundle; the service worker keeps it.
  build: { chunkSizeWarningLimit: 1500 },
  test: {
    include: ['src/**/*.test.ts', 'supabase/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
  },
}));
