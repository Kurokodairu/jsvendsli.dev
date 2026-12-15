import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    // inline the font into the CSS: no separate request, no font swap on first paint
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? true : undefined),
  },
  preview: {
    // reach the preview server by the devserver's Tailscale name (http://devserver:4173)
    allowedHosts: ['devserver'],
  },
});
