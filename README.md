# jsvendsli.dev

Personal site: an ASCII crocodile (three.js point cloud rendered as characters), a live homelab map, projects and contact links.

- `npm run dev` / `npm run build` (Vite, TypeScript, Three.js, Lenis and Web Animations)
- `src/croc.ts` models the croc in code (no model files), `src/scene.ts` renders it as ASCII
- Deployed to GitHub Pages by `.github/workflows/pages.yml` on push to `main`
- `public/sw.js` removes the service worker the old crypto desk installed on this domain;
  `public/404.html` forwards old desk links to crypto.jsvendsli.dev
- `curl jsvendsli.dev/croc` prints the croc + contact in colour (`/croc.txt` plain). Regenerate after
  changing the model: `node scripts/croc-txt.ts`
- Fonts: JetBrains Mono (OFL, `src/fonts/JetBrainsMono-OFL.txt`), inlined into the CSS at build
