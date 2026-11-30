import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiPort = process.env.DDW_API_PORT ?? '4680';

export default defineConfig({
  root: 'src/web',
  // Absolute, so the server's index.html fallback works at any depth (/board/abc).
  // The CLI and the desktop app both load the page over HTTP from the root.
  base: '/',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.PORT ?? 5173),
    strictPort: true,
    // changeOrigin stays false so the API sees the Vite Host header, which
    // matches the page's Origin and passes the server's same-origin check.
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/web'),
    emptyOutDir: true,
    // gallery.html is a development page and is left out of the build.
    rollupOptions: { input: resolve(import.meta.dirname, 'src/web/index.html') },
  },
});
