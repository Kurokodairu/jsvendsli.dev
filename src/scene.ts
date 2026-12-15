// Two passes:
//  1. the croc point cloud is drawn into a tiny offscreen image, one pixel per
//     character cell (r = light, g = accent, b = fade);
//  2. a full-screen shader turns every cell into a glyph from a ramp.
// Scattered points land in single cells, so "falling apart" reads as loose
// characters dropping down a terminal.
import * as THREE from 'three';
import { buildCroc } from './croc';

const RAMP = '.,:;-=+*x#%@';
// css px per character cell: smaller on narrow screens so the croc keeps its detail
const cellSize = (w: number) => {
  const cw = Math.min(7, Math.max(4.5, w / 105));
  return { cw, ch: cw * 1.7 };
};

export type CrocState = {
  intro: number;    // 0 = scattered noise, 1 = assembled
  scramble: number; // 0..1 random glyph flicker
  scatter: number;  // 0 = whole, 1 = fallen apart
  x: number; y: number; scale: number;
};

function makeAtlas(chars: string) {
  const cw = 48, ch = 80;
  const c = document.createElement('canvas');
  c.width = cw * chars.length;
  c.height = ch;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  g.font = `600 ${Math.round(ch * 0.74)}px "JetBrains Mono Variable", ui-monospace, Menlo, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  [...chars].forEach((k, i) => g.fillText(k, cw * i + cw / 2, ch / 2 + 3));
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

const pointsVert = /* glsl */ `
  attribute vec3 aRand;
  attribute float aTone;
  uniform float uIntro, uScatter, uTime, uSize, uScale;
  varying float vLight, vAccent, vFade;

  void main() {
    vec3 p = position;

    if (uIntro < 1.0) {
      // intro: every point starts somewhere random and flies home, staggered
      vec3 start = (aRand * 2.0 - 1.0) * vec3(14.0, 8.0, 8.0);
      float it = clamp(uIntro * 1.6 - aRand.x * 0.6, 0.0, 1.0);
      it = 1.0 - pow(1.0 - it, 3.0);
      p = mix(start, p, it);
    }

    float s = 0.0, loose = 0.0;
    if (uScatter > 0.0) {
      // crumble: tail lets go first, head last; loose characters jitter, then
      // drop under gravity. Distances are divided by the croc's scale so the
      // fall covers the same share of the screen on any device.
      float order = clamp((position.x + 6.0) / 12.0, 0.0, 1.0);
      s = clamp(uScatter * 1.9 - order * 0.7 - aRand.y * 0.2, 0.0, 1.0);
      loose = smoothstep(0.0, 0.25, s);
      p += (aRand - 0.5) * vec3(0.8, 0.4, 0.8) * loose / uScale;
      p.y -= s * s * (7.0 + aRand.x * 9.0) / uScale;
      p.x += sin(uTime * 1.3 + aRand.z * 40.0) * 0.08 * loose / uScale;
    }

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (12.5 / -mv.z);

    vec3 n = normalize(normalMatrix * normal);
    float l = max(dot(n, normalize(vec3(0.35, 0.75, 0.55))), 0.0);
    float rim = pow(1.0 - max(n.z, 0.0), 2.0) * 0.35;
    vLight = clamp(0.06 + pow(l, 1.4) * 0.72 + rim * 0.5, 0.0, 1.0);
    if (aTone > 0.5) vLight = 1.0;
    else if (aTone < -0.5) vLight = 0.05;
    else vLight = mix(vLight, 1.0, aTone * 0.4);
    vAccent = aTone > 0.5 ? 1.0 : 0.0;

    vFade = 1.0;
    if (uScatter == 0.0) return;

    // once loose, only a sparse sixth of the characters stay, a few in green
    float keep = step(aRand.z, 0.16);
    vFade = mix(1.0, keep, loose) * (1.0 - smoothstep(0.8, 1.0, s)); // gone by the end of the fall
    vLight = mix(vLight, 0.45 + aRand.x * 0.55, loose);
    vAccent = mix(vAccent, step(0.9, aRand.y), loose);
  }
`;

const pointsFrag = /* glsl */ `
  varying float vLight, vAccent, vFade;
  void main() {
    if (vFade < 0.02) discard; // dropped characters don't block the ones behind
    gl_FragColor = vec4(vLight, vAccent, vFade, 1.0);
  }
`;

const asciiVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const asciiFrag = /* glsl */ `
  uniform sampler2D uScene, uAtlas;
  uniform vec2 uGrid;
  uniform float uGlyphs, uTime, uScramble;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec2 cell = floor(vUv * uGrid);
    vec2 cuv = fract(vUv * uGrid);
    vec4 s = texture2D(uScene, (cell + 0.5) / uGrid);
    float b = s.r * s.b;
    if (b < 0.03) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

    float idx = floor(clamp(b, 0.0, 0.999) * uGlyphs);
    if (uScramble > 0.0) {
      float tick = floor(uTime * 18.0);
      if (hash(cell) < uScramble) idx = floor(hash(cell + tick) * uGlyphs);
    }

    float a = texture2D(uAtlas, vec2((idx + cuv.x) / uGlyphs, cuv.y)).r;
    vec3 base = mix(vec3(0.28), vec3(0.96), b);
    vec3 col = mix(base, vec3(0.49, 1.0, 0.63), s.g);
    gl_FragColor = vec4(col * a, 1.0);
  }
`;

// device pixels: never more than the screen has or 2x, and above ~4 MP only as
// many as keep each glyph cell at least 12 device px wide (sharp enough)
const MAX_PIXELS = 4.2e6, MIN_CELL_PX = 12;
const pixelRatio = (w: number, h: number) => {
  const dev = Math.min(window.devicePixelRatio || 1, 2);
  const budget = Math.sqrt(MAX_PIXELS / (w * h));
  return Math.min(dev, Math.max(budget, MIN_CELL_PX / cellSize(w).cw));
};

export function createScene(canvas: HTMLCanvasElement, invalidate: () => void) {
  // the screen pass is one opaque quad over every pixel: no depth, stencil or clear needed there
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 1);
  renderer.autoClear = false; // only the offscreen pass is cleared, once a frame

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 2.2, 12.5);
  camera.lookAt(0, 0, 0);

  const cloud = buildCroc();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(cloud.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(cloud.normal, 3));
  geo.setAttribute('aTone', new THREE.BufferAttribute(cloud.tone, 1));
  geo.setAttribute('aRand', new THREE.BufferAttribute(cloud.rand, 3));

  const pointsMat = new THREE.ShaderMaterial({
    vertexShader: pointsVert,
    fragmentShader: pointsFrag,
    uniforms: { uIntro: { value: 0 }, uScatter: { value: 0 }, uTime: { value: 0 }, uSize: { value: 1.3 }, uScale: { value: 1 } },
  });
  const croc = new THREE.Points(geo, pointsMat);
  croc.frustumCulled = false;
  const group = new THREE.Group();
  group.add(croc);
  scene.add(group);

  const target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });

  const asciiMat = new THREE.ShaderMaterial({
    vertexShader: asciiVert,
    fragmentShader: asciiFrag,
    uniforms: {
      uScene: { value: target.texture },
      uAtlas: { value: makeAtlas(RAMP) },
      uGrid: { value: new THREE.Vector2(1, 1) },
      uGlyphs: { value: RAMP.length },
      uTime: { value: 0 },
      uScramble: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
  });
  // anything that changes the picture without a state change forces the next frame
  let dirty = true;
  const redraw = () => { dirty = true; invalidate(); };

  // redraw the glyphs once JetBrains Mono has arrived (it may not be ready on first frame)
  const font = '600 60px "JetBrains Mono Variable"';
  if (!document.fonts.check(font)) document.fonts.load(font).then(() => {
    const old = asciiMat.uniforms.uAtlas.value as THREE.Texture;
    asciiMat.uniforms.uAtlas.value = makeAtlas(RAMP);
    old.dispose();
    redraw();
  });
  // three rebuilds its GL state on restore; the atlas canvas must be re-sent
  canvas.addEventListener('webglcontextrestored', () => {
    (asciiMat.uniforms.uAtlas.value as THREE.Texture).needsUpdate = true;
    redraw();
  });

  const quadScene = new THREE.Scene();
  quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), asciiMat));
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let fit = 1, lastSize = '';
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = pixelRatio(w, h);
    const size = `${w}x${h}@${dpr}`;
    if (size === lastSize) return;
    lastSize = size;
    renderer.setDrawingBufferSize(w, h, dpr);
    const { cw, ch } = cellSize(w);
    const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
    target.setSize(cols, rows);
    asciiMat.uniforms.uGrid.value.set(cols, rows);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit = Math.min(1, camera.aspect / 1.4); // shrink on narrow screens
    redraw(); // setSize wipes the canvas
  }
  resize();
  window.addEventListener('resize', resize);

  const state: CrocState = { intro: 0, scramble: 1, scatter: 0, x: 0, y: 0.4, scale: 1 };
  // read once: the page reloads when the preference changes
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  if (!reduced) {
    window.addEventListener('pointermove', (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    });
  }
  let spin = -0.5;

  // reduced motion: a fixed three-quarter side view, frozen time (no jitter or
  // glyph flicker), and a frame only when something visible changed
  const STATIC_TILT = 0.22, STATIC_YAW = 0.25;
  let lastKey = '';
  let blank = false; // canvas already cleared for a fully fallen croc

  function clearCanvas() {
    renderer.setRenderTarget(null);
    renderer.clear();
  }

  function render(time: number, dt: number) {
    // fully fallen: nothing is visible, so clear once and stop drawing until it reforms
    if (state.scatter >= 1) {
      if (!blank || dirty) clearCanvas();
      blank = true;
      dirty = false;
      lastKey = '';
      return;
    }
    blank = false;

    if (reduced) {
      const key = [state.intro, state.scramble, state.scatter, state.x, state.y, state.scale, fit].join();
      if (key === lastKey && !dirty) return;
      lastKey = key;
      time = 0;
      group.rotation.set(STATIC_TILT, STATIC_YAW, 0);
    } else {
      pointer.sx += (pointer.x - pointer.sx) * 0.05;
      pointer.sy += (pointer.y - pointer.sy) * 0.05;
      spin += dt * 0.32;
      group.rotation.set(0.18 + pointer.sy * 0.25, spin + pointer.sx * 0.5, 0);
    }
    dirty = false;

    group.position.set(state.x * fit, state.y, 0);
    group.scale.setScalar(state.scale * fit);
    pointsMat.uniforms.uScale.value = state.scale * fit;

    pointsMat.uniforms.uIntro.value = state.intro;
    pointsMat.uniforms.uScatter.value = state.scatter;
    pointsMat.uniforms.uTime.value = time;
    asciiMat.uniforms.uTime.value = time;
    asciiMat.uniforms.uScramble.value = state.scramble;

    renderer.setRenderTarget(target);
    renderer.clear(); // the only clear of the frame (autoClear is off)
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
  }

  return { state, render, reduced };
}
