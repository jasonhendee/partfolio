import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The local app is served from this computer, so one large bundle is fine. The dev server proxies
// the API to a running `partfolio ui`; changeOrigin sends that server's own Host header, which its
// DNS rebinding check requires.
//
// VITE_HOSTED=1 builds the web app, which keeps your data in your own GitHub repo. Its build.json
// names the build, so open pages can tell when a newer one is published.
const build = process.env.VITE_BUILD ?? 'dev';

// The built page may only load its own files and talk to its own server or api.github.com, so even
// a bug can't send your data anywhere else. Not in the dev server, which needs inline scripts.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com",
  "manifest-src 'self'",
  "base-uri 'none'",
].join('; ');

export default defineConfig(({ mode }) => ({
  root: 'app',
  base: './',
  publicDir: '../assets',
  plugins: [
    react(),
    { name: 'csp', apply: 'build', transformIndexHtml: (html) => html.replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">`) },
    { name: 'build-id', generateBundle() { this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ build }) }); } },
  ],
  define: { 'import.meta.env.VITE_BUILD': JSON.stringify(build) },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  // The web app's dev server (`npm run dev:web`) has no API to reach, so `npm run tunnel` may open
  // it to a phone (tools/tunnel.mjs). The local app's dev server forwards /api to your data, so it
  // answers only localhost, Vite's default.
  server: mode === 'web'
    ? { port: 5173, strictPort: true, allowedHosts: ['.devtunnels.ms'] }
    : { proxy: { '/api': { target: `http://localhost:${process.env.PARTFOLIO_PORT ?? 4141}`, changeOrigin: true } } },
}));
