import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa',
  plugins: [{
    name: 'site-pages',
    // Match GitHub Pages for unknown paths after Vite checks static assets.
    configurePreviewServer(server) {
      return () => {
        const page = readFileSync(resolve(server.config.root, server.config.build.outDir, '404.html'));
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0];
          if (path === '/index.html' || path === '/404.html') return next();
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page);
        });
      };
    },
  }],
  build: {
    // inline the font into the CSS: no separate request, no font swap on first paint
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? true : undefined),
  },
  preview: {
    // reach the preview server by the devserver's Tailscale name (http://devserver:4173)
    allowedHosts: ['devserver'],
  },
});
