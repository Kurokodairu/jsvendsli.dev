import './style.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { createScene } from './scene';
import { initHomelab } from './homelab';

gsap.registerPlugin(ScrollTrigger);

// the email address is stored reversed in the HTML so scrapers reading the source don't get it
document.querySelectorAll<HTMLAnchorElement>('a[data-m]').forEach((a) => {
  const addr = [...a.dataset.m!].reverse().join('');
  a.href = `mailto:${addr}`;
  a.textContent = `"${addr}"`;
});

const { state, render, reduced } = createScene(document.getElementById('gl') as HTMLCanvasElement);

// smooth, weighted scrolling driven by GSAP's clock
const lenis = new Lenis({ lerp: 0.09 });
lenis.on('scroll', ScrollTrigger.update);
let last = performance.now();
gsap.ticker.add((t) => {
  lenis.raf(t * 1000);
  const now = performance.now();
  // battery: draw nothing while the tab is in the background
  if (!document.hidden) render(t, Math.min((now - last) / 1000, 0.05));
  last = now;
});
gsap.ticker.lagSmoothing(0);

document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    lenis.scrollTo(a.getAttribute('href')!, { duration: 1.6 });
  }),
);

// text that resolves out of random characters
const GLYPHS = '.,:;-=+*x#%@01<>/\\';
function scramble(el: HTMLElement, delay = 0, duration = 1.1) {
  const text = el.dataset.text ?? el.textContent ?? '';
  el.dataset.text = text;
  el.setAttribute('aria-label', text);
  const o = { p: 0 };
  return gsap.to(o, {
    p: 1, delay, duration, ease: 'power2.out',
    onStart() { el.textContent = text.replace(/[^ ]/g, () => GLYPHS[(Math.random() * GLYPHS.length) | 0]); },
    onUpdate() {
      const n = Math.floor(o.p * text.length);
      el.textContent = text
        .split('')
        .map((c, i) => (i < n || c === ' ' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
        .join('');
    },
    onComplete() { el.textContent = text; },
  });
}

// ── intro ───────────────────────────────────────────────
if (reduced) {
  state.intro = 1;
  state.scramble = 0;
} else {
  gsap.to(state, { intro: 1, duration: 2.6, ease: 'power2.out' });
  gsap.to(state, { scramble: 0, duration: 2.8, ease: 'power3.in' });
  scramble(document.querySelector<HTMLElement>('.hero h1 [data-scramble]')!, 0.5, 1.4);
  gsap.set('.hero h1', { opacity: 1, delay: 0.5 });
  gsap.fromTo(['.hero .sub', '.top', '.hint'], { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 1, delay: 1.1, stagger: 0.12, ease: 'power3.out' });
}

// ── scroll: croc falls apart, then re-forms beside the contact block ──
// desktop: re-forms to the right of the contact block; phones: above it
gsap.matchMedia().add({ wide: '(min-aspect-ratio: 1/1)', tall: '(max-aspect-ratio: 1/1)' }, (ctx) => {
  const wide = ctx.conditions!.wide;
  gsap.timeline({
    scrollTrigger: { trigger: 'main', start: 'top top', end: 'bottom bottom', scrub: 1.2 },
  })
    // falls away before the homelab map, re-forms at contact
    .to(state, { scatter: 1, y: 1.2, duration: 0.22, ease: 'none' }, 0)
    .to(state, wide
      ? { scatter: 0, x: 3.7, y: -0.9, scale: 0.42, duration: 0.25, ease: 'none' }
      : { scatter: 0, x: 0, y: 1.3, scale: 0.95, duration: 0.25, ease: 'none' }, 0.72);
});

gsap.to('.hero-text, .hint-wrap', {
  y: -80, opacity: 0, ease: 'none',
  scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom 30%', scrub: true },
});

// homelab: the tree types itself out when it scrolls into view, then stays live
const homelab = initHomelab();
if (homelab) {
  const reveal = () => {
    const tl = gsap.timeline({ onComplete: () => { homelab.pre.classList.add('revealed'); gsap.set(homelab.lines(), { clearProps: 'clipPath' }); } });
    homelab.lines().forEach((ln) => {
      const n = Math.max(1, (ln.textContent ?? '').trimEnd().length);
      tl.fromTo(ln, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: Math.min(0.5, n * 0.006), ease: `steps(${Math.min(n, 60)})` }, '+=0.03');
    });
  };
  if (reduced) homelab.pre.classList.add('revealed');
  else ScrollTrigger.create({ trigger: '.homelab .tree', start: 'top 80%', once: true, onEnter: reveal });
}

// contact: the code block types itself out, line by line
const typing = gsap.timeline({ paused: true });
document.querySelectorAll<HTMLElement>('.code .ln').forEach((ln) => {
  const n = Math.max(1, (ln.textContent ?? '').length);
  typing.fromTo(ln,
    { clipPath: 'inset(0 100% 0 0)' },
    { clipPath: 'inset(0 0% 0 0)', duration: n * 0.028, ease: `steps(${n})` },
    '+=0.06');
});
if (reduced) typing.progress(1);
else ScrollTrigger.create({ trigger: '.code', start: 'top 78%', once: true, onEnter: () => { typing.play(); } });
