// SPDX-License-Identifier: AGPL-3.0-or-later
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist-app',
    emptyOutDir: true,
    rollupOptions: { input: { main: 'index.html', gallery: 'gallery.html' } },
  },
  // `vite` dev server: API calls go to a running `specdesk serve` on :3000.
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
