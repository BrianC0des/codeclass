import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Dev: Vite on :5173 proxies /api to the PHP server (php -S 127.0.0.1:8000 -t public).
// Build: static bundle goes straight into public/dist so PHP serves it. No CDNs, no web fonts.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(here, '../public/dist'),
    emptyOutDir: true,
  },
});
