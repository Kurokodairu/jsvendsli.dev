import './style.css';
import Lenis from 'lenis';
import { initHomelab } from './homelab';

const clock = document.querySelector<HTMLTimeElement>('#oslo')!;
const oslo = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});
function updateClock() {
  const now = new Date();
  clock.dateTime = now.toISOString();
  clock.textContent = oslo.format(now);
  setTimeout(updateClock, 60_000 - now.getTime() % 60_000);
}
updateClock();

// Fetch public activity only when the footer is nearby. The source link
// remains available if GitHub is offline or rate-limited.
const latest = document.querySelector<HTMLAnchorElement>('#latest-commit')!;
let lastCommitCheck = 0;
async function updateCommit() {
  if (document.hidden || Date.now() - lastCommitCheck < 60_000) return;
  lastCommitCheck = Date.now();
  const query = new URLSearchParams({
    q: 'author:Kurokodairu is:public', sort: 'committer-date', order: 'desc', per_page: '1',
  });
  try {
    const response = await fetch(`https://api.github.com/search/commits?${query}`, {
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return;
    const { items } = await response.json();
    const sha = items?.[0]?.sha;
    const repo = items?.[0]?.repository?.full_name;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[a-f0-9]{40}([a-f0-9]{24})?$/.test(sha)) return;
    const label = repo.replace(/^Kurokodairu\//i, '');
    latest.href = `https://github.com/${repo}/commit/${sha}`;
    latest.textContent = `${label} ${sha.slice(0, 7)}`;
    latest.title = `Latest public commit by Kurokodairu in ${repo}`;
    latest.hidden = false;
  } catch {
    // Keep the last successful result.
  }
}

let refreshCommit = 0;
new IntersectionObserver(([entry]) => {
  clearInterval(refreshCommit);
  if (!entry.isIntersecting) return;
  updateCommit();
  refreshCommit = window.setInterval(updateCommit, 300_000);
}, { rootMargin: '300px' }).observe(document.querySelector('footer')!);

const motion = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = motion.matches;
motion.addEventListener('change', () => location.reload());

document.querySelectorAll<HTMLAnchorElement>('a[data-m]').forEach((a) => {
  const addr = [...a.dataset.m!].reverse().join('');
  a.href = `mailto:${addr}`;
  a.textContent = `"${addr}"`;
});

const clamp = (n: number) => Math.max(0, Math.min(1, n));

// Lenis sleeps between gestures. At the end of a wheel gesture, lock onto a
// section. Inside a section taller than the screen, scrolling stays free.
function weightedScroll() {
  const lenis = new Lenis({ autoRaf: true, lerp: 0.09 });
  const work = document.querySelector<HTMLElement>('.work')!;
  let settle = 0;
  function cancelSnap() {
    clearTimeout(settle);
  }
  lenis.on('virtual-scroll', ({ deltaY, event }) => {
    cancelSnap();
    if (event.type !== 'wheel' || event.ctrlKey || !deltaY) return;
    settle = window.setTimeout(() => {
      const y = lenis.targetScroll;
      const start = work.offsetTop;
      const end = start + Math.max(0, work.offsetHeight - innerHeight);
      if (y >= start && y <= end) return;
      const stops = [0, start, end, lenis.limit];
      // Never rest between sections: go on to the next one, or back if it was only a nudge.
      const above = Math.max(...stops.filter((stop) => stop <= y));
      const below = Math.min(...stops.filter((stop) => stop >= y));
      const down = deltaY > 0;
      const moved = down ? y - above : below - y;
      const stop = (moved > innerHeight * 0.08) === down ? below : above;
      if (stop !== y) lenis.scrollTo(stop, { duration: 1.05, easing: t => 1 - (1 - t) ** 3 });
    }, 160);
  });
  addEventListener('pointerdown', cancelSnap);
  addEventListener('keydown', (event) => {
    if (!['Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', ' ', 'Tab'].includes(event.key)) return;
    cancelSnap();
    // Release any remaining wheel inertia before the browser moves focus or scrolls.
    if (lenis.isScrolling === 'smooth') {
      lenis.stop();
      lenis.start();
    }
  });
  document.querySelectorAll<HTMLAnchorElement>('.top a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const section = document.querySelector<HTMLElement>(link.hash);
      if (!section) return;
      event.preventDefault();
      cancelSnap();
      if (location.hash !== link.hash) history.pushState(null, '', link.hash);
      section.focus({ preventScroll: true });
      // Projects and homelab usually share a screen: stay locked to it.
      const top = section.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(section).scrollMarginTop);
      const end = work.offsetTop + Math.max(0, work.offsetHeight - innerHeight);
      const target = !work.contains(section) ? section : Math.max(work.offsetTop, Math.min(top, end));
      lenis.scrollTo(target, { duration: 1.55, easing: t => (1 - Math.cos(Math.PI * t)) / 2 });
    });
  });
}

if (!reduced && matchMedia('(pointer: fine)').matches) weightedScroll();

// Only change text at the rate a new glyph is perceptible.
function scramble(el: HTMLElement) {
  const glyphs = '.,:;-=+*x#%@01<>/\\';
  const text = el.textContent!;
  el.setAttribute('aria-label', text);
  const start = performance.now();
  function tick() {
    const progress = clamp((performance.now() - start) / 1400);
    const n = Math.floor((1 - (1 - progress) ** 3) * text.length);
    el.textContent = text.slice(0, n) + text.slice(n).replace(/\S/g,
      () => glyphs[Math.floor(Math.random() * glyphs.length)]);
    if (progress < 1) setTimeout(tick, 50);
  }
  tick();
}

// Let the browser run the steps and discard each animation on completion.
function typeOnEnter(block: HTMLElement, tree: boolean) {
  if (reduced) return;
  block.classList.add('waiting');
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    let delay = 0;
    for (const line of block.querySelectorAll<HTMLElement>('.ln')) {
      const n = Math.max(1, line.textContent!.trimEnd().length);
      const duration = tree ? Math.min(500, n * 6) : n * 28;
      delay += tree ? 30 : 60;
      line.animate({ clipPath: ['inset(0 100% 0 0)', 'inset(0 0% 0 0)'] },
        { duration, delay, easing: `steps(${Math.min(n, 60)})`, fill: 'backwards' });
      delay += duration;
    }
    block.classList.remove('waiting');
  });
  observer.observe(block);
  if (!tree) block.addEventListener('focusin', () => {
    observer.disconnect();
    block.classList.remove('waiting');
    for (const animation of block.getAnimations({ subtree: true })) {
      if (animation.effect instanceof KeyframeEffect && animation.effect.target?.classList.contains('ln')) {
        animation.cancel();
      }
    }
  }, { once: true });
}

const homelab = initHomelab();
if (homelab) typeOnEnter(homelab, true);
typeOnEnter(document.querySelector('.code')!, false);

if (!reduced) {
  const hero = document.querySelector<HTMLElement>('.hero')!;
  const name = hero.querySelector<HTMLElement>('[data-scramble]')!;
  if (scrollY < innerHeight) scramble(name);
  let fade = -1;
  function fadeHero() {
    const next = clamp(scrollY / (innerHeight * 0.7));
    if (next === fade) return;
    fade = next;
    hero.style.setProperty('--fade', String(fade));
  }
  addEventListener('scroll', fadeHero);
  addEventListener('resize', fadeHero);
  fadeHero();
}

async function loadCroc() {
  const canvas = document.querySelector<HTMLCanvasElement>('#gl')!;
  const { createScene } = await import('./scene');
  let frame = 0;
  function invalidate() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
  }
  const { state, render } = createScene(canvas, invalidate);
  const start = performance.now();
  let last = start;
  const work = document.querySelector<HTMLElement>('.work')!;
  let fallEnd = 1;
  let riseStart = 1;
  let bottom = 2;
  let progress = 0;
  let target = 0;

  function onScroll() {
    const next = Math.max(0, Math.min(scrollY, bottom));
    if (next !== target) {
      target = next;
      invalidate();
    }
  }
  function resize() {
    // Keep the entire middle panel clear, even when its content grows taller.
    bottom = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    fallEnd = work.offsetTop * 0.84;
    riseStart = bottom - innerHeight * 0.68;
    invalidate();
    onScroll();
  }

  function draw(now: number) {
    frame = 0;
    if (document.hidden) return;
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05));
    last = now;
    if (reduced) {
      state.x = -0.75;
      state.scale = 0.88;
      state.intro = 1;
      state.scramble = 0;
    } else {
      const age = now - start;
      state.intro = 1 - (1 - clamp(age / 2600)) ** 3;
      state.scramble = 1 - clamp(age / 2800) ** 4;

      // Let the particles trail the scroll slightly, including on fast swipes.
      progress += (target - progress) * (1 - Math.exp(-dt * 6));
      if (Math.abs(target - progress) < 0.5) progress = target;
      const fall = clamp(progress / fallEnd);
      const rise = clamp((progress - riseStart) / (bottom - riseStart));
      const wide = innerWidth >= innerHeight;
      state.scatter = fall - rise;
      state.x = -0.75 + (wide ? 3.6 * rise : 0); // the head is nearer, so balance it
      state.y = 0.4 + 0.8 * fall + (wide ? -2.1 : 0.1) * rise;
      state.scale = 0.94 - (wide ? 0.52 : 0.05) * rise;
    }
    render((now - start) / 1000);
    // No polling while scattered, hidden or static. Scroll and resize wake us.
    if (!reduced && (state.scatter < 1 || target < fallEnd || target > riseStart)) invalidate();
    else progress = target;
  }

  if (!reduced) {
    resize();
    progress = target;
    new ResizeObserver(resize).observe(document.querySelector('main')!);
    addEventListener('resize', resize);
    addEventListener('scroll', onScroll);
  }
  document.addEventListener('visibilitychange', invalidate);
  invalidate();
}

loadCroc().catch(async (error) => {
  console.warn('Using static crocodile', error);
  document.querySelector('#gl')?.remove();
  const response = await fetch('/croc.txt').catch(() => null);
  if (!response?.ok) return;
  const art = document.createElement('pre');
  art.className = 'fallback';
  art.setAttribute('aria-hidden', 'true');
  art.textContent = (await response.text()).split('\n\n')[0].trimEnd();
  document.querySelector('.hero')?.prepend(art);
});
