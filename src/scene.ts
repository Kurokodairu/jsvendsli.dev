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

    // intro: every point starts somewhere random and flies home, staggered
    vec3 start = (aRand * 2.0 - 1.0) * vec3(14.0, 8.0, 8.0);
    float it = clamp(uIntro * 1.6 - aRand.x * 0.6, 0.0, 1.0);
    it = 1.0 - pow(1.0 - it, 3.0);
    p = mix(start, p, it);

    // crumble: tail lets go first, head last; loose characters jitter, then
    // drop under gravity. Distances are divided by the croc's scale so the
    // fall covers the same share of the screen on any device.
    float order = clamp((position.x + 6.0) / 12.0, 0.0, 1.0);
    float s = clamp(uScatter * 1.9 - order * 0.7 - aRand.y * 0.2, 0.0, 1.0);
    float loose = smoothstep(0.0, 0.25, s);
    p += (aRand - 0.5) * vec3(0.8, 0.4, 0.8) * loose / uScale;
    p.y -= s * s * (7.0 + aRand.x * 9.0) / uScale;
    p.x += sin(uTime * 1.3 + aRand.z * 40.0) * 0.08 * loose / uScale;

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
    // codex-style flicker: some cells cycle random glyphs while scrambling
    float tick = floor(uTime * 18.0);
    if (hash(cell) < uScramble) idx = floor(hash(cell + tick) * uGlyphs);

    float a = texture2D(uAtlas, vec2((idx + cuv.x) / uGlyphs, cuv.y)).r;
    vec3 base = mix(vec3(0.28), vec3(0.96), b);
    vec3 col = mix(base, vec3(0.49, 1.0, 0.63), s.g);
    gl_FragColor = vec4(col * a, 1.0);
  }
`;

export function createScene(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 1);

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
  // redraw the glyphs once JetBrains Mono has arrived (it may not be ready on first frame)
  document.fonts.load('600 60px "JetBrains Mono Variable"').then(() => {
    const old = asciiMat.uniforms.uAtlas.value as THREE.Texture;
    asciiMat.uniforms.uAtlas.value = makeAtlas(RAMP);
    old.dispose();
  });

  const quadScene = new THREE.Scene();
  quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), asciiMat));
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let fit = 1;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    const { cw, ch } = cellSize(w);
    const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
    target.setSize(cols, rows);
    asciiMat.uniforms.uGrid.value.set(cols, rows);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit = Math.min(1, camera.aspect / 1.4); // shrink on narrow screens
  }
  resize();
  window.addEventListener('resize', resize);

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  });

  const state: CrocState = { intro: 0, scramble: 1, scatter: 0, x: 0, y: 0.4, scale: 1 };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let spin = -0.5;

  function render(time: number, dt: number) {
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    spin += dt * (reduced ? 0.08 : 0.32);

    group.rotation.set(0.18 + pointer.sy * 0.25, spin + pointer.sx * 0.5, 0);
    group.position.set(state.x * fit, state.y, 0);
    group.scale.setScalar(state.scale * fit);
    pointsMat.uniforms.uScale.value = state.scale * fit;

    pointsMat.uniforms.uIntro.value = state.intro;
    pointsMat.uniforms.uScatter.value = state.scatter;
    pointsMat.uniforms.uTime.value = time;
    asciiMat.uniforms.uTime.value = time;
    asciiMat.uniforms.uScramble.value = state.scramble;

    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
  }

  return { state, render, reduced };
}
