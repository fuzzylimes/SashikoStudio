/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // Relative asset paths so the built site works from any folder (GitHub Pages, Cloudflare, etc).
  base: './',
  optimizeDeps: {
    // Manifold ships its own WebAssembly loader; let Vite serve it as-is.
    exclude: ['manifold-3d'],
  },
  worker: {
    // The template builder runs in a module worker that loads the Manifold WebAssembly.
    format: 'es',
  },
  server: {
    // Listen on the local network so the app can be opened on an iPad.
    host: true,
  },
  test: {
    environment: 'node',
  },
});
