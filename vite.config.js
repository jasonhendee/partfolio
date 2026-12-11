import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The app is served from this computer, so one large bundle is fine. The dev server proxies the API
// to a running `partfolio ui`; changeOrigin sends that server's own Host header, which its DNS
// rebinding check requires.
export default defineConfig({
  root: 'app',
  publicDir: '../assets',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { proxy: { '/api': { target: `http://localhost:${process.env.PARTFOLIO_PORT ?? 4141}`, changeOrigin: true } } },
});
