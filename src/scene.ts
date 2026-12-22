// Two passes:
//  1. the croc point cloud is drawn into a tiny offscreen image, one pixel per
//     character cell (r = light, g = accent, b = fade);
//  2. a full-screen shader turns every cell into a glyph from a ramp.
// Scattered points land in single cells, so "falling apart" reads as loose
// characters dropping down a terminal.
import { buildCroc, type Cloud } from './croc';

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
  return c;
}

const pointsVert = /* glsl */ `
  attribute vec3 position, normal, aRand;
  attribute float aTone;
  uniform mat3 uRot;    // croc rotation and camera tilt
  uniform vec3 uOffset; // croc position as seen from the camera
  uniform vec2 uLens;   // focal length / aspect, focal length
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

    vec3 mv = uRot * p * uScale + uOffset;
    const float near = 0.1, far = 100.0;
    gl_Position = vec4(mv.xy * uLens, (mv.z * (far + near) + 2.0 * far * near) / (near - far), -mv.z);
    gl_PointSize = uSize * (12.5 / -mv.z);

    vec3 n = normalize(uRot * normal);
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
  precision highp float;
  varying float vLight, vAccent, vFade;
  void main() {
    if (vFade < 0.02) discard; // dropped characters don't block the ones behind
    gl_FragColor = vec4(vLight, vAccent, vFade, 1.0);
  }
`;

const asciiVert = /* glsl */ `
  attribute vec2 corner;
  varying vec2 vUv;
  void main() { vUv = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }
`;

const asciiFrag = /* glsl */ `
  precision highp float;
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

function compile(gl: WebGLRenderingContext, vert: string, frag: string) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Shader failed: ${gl.getProgramInfoLog(program)}`);
  }
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform(name: string) {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
      return uniforms.get(name)!;
    },
  };
}

function texture(gl: WebGLRenderingContext, filter: number) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

// everything that lives on the GPU; built again if the browser drops the context
function build(gl: WebGLRenderingContext, cloud: Cloud) {
  const points = compile(gl, pointsVert, pointsFrag);
  const ascii = compile(gl, asciiVert, asciiFrag);
  const attribute = (program: WebGLProgram, name: string, data: Float32Array<ArrayBuffer>, size: number) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, name);
    return () => {
      gl.enableVertexAttribArray(at);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    };
  };
  const cloudAttributes = [
    attribute(points.program, 'position', cloud.position, 3),
    attribute(points.program, 'normal', cloud.normal, 3),
    attribute(points.program, 'aTone', cloud.tone, 1),
    attribute(points.program, 'aRand', cloud.rand, 3),
  ];
  const quad = attribute(ascii.program, 'corner', new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2);

  const cells = texture(gl, gl.NEAREST);
  const depth = gl.createRenderbuffer();
  const target = gl.createFramebuffer();
  const atlas = texture(gl, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  return {
    points, ascii, target,
    bindCloud: () => cloudAttributes.forEach((bind) => bind()),
    bindQuad: () => {
      quad();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cells);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
    },
    drawAtlas() {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, makeAtlas(RAMP));
    },
    sizeCells(cols: number, rows: number) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cells);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, cols, rows);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cells, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    },
  };
}

// camera: 35 degree lens, a little above the croc and looking at it
const CAMERA_Y = 2.2, CAMERA_Z = 12.5;
const TILT = Math.atan2(CAMERA_Y, CAMERA_Z);
const FOCAL = 1 / Math.tan(35 / 2 * Math.PI / 180);
// the croc's resting pose: head toward the viewer, so the eyes and grin show
const YAW = -0.75, PITCH = 0.2;

export function createScene(canvas: HTMLCanvasElement, invalidate: () => void) {
  const context = canvas.getContext('webgl', {
    antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
  });
  if (!context) throw new Error('WebGL is unavailable');
  const gl = context;
  const cloud = buildCroc();
  let gpu = build(gl, cloud);
  gpu.drawAtlas();

  // anything that changes the picture without a state change forces the next frame
  let dirty = true;
  const redraw = () => { dirty = true; invalidate(); };

  // redraw the glyphs once JetBrains Mono has arrived (it may not be ready on first frame)
  const font = '600 60px "JetBrains Mono Variable"';
  if (!document.fonts.check(font)) document.fonts.load(font).then(() => {
    gpu.drawAtlas();
    redraw();
  });

  let fit = 1, aspect = 1, cols = 1, rows = 1, lastSize = '';
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = pixelRatio(w, h);
    const size = `${w}x${h}@${dpr}`;
    if (size === lastSize) return;
    lastSize = size;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const { cw, ch } = cellSize(w);
    cols = Math.ceil(w / cw);
    rows = Math.ceil(h / ch);
    gpu.sizeCells(cols, rows);
    aspect = w / h;
    fit = Math.min(1, aspect / 1.3); // shrink on narrow screens
    redraw(); // resizing wipes the canvas
  }
  resize();
  window.addEventListener('resize', resize);

  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    gpu = build(gl, cloud);
    gpu.drawAtlas();
    lastSize = '';
    resize();
  });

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

  let lastKey = '';
  let blank = false; // canvas already cleared for a fully fallen croc

  function render(time: number) {
    if (gl.isContextLost()) return;
    // fully fallen: nothing is visible, so clear once and stop drawing until it reforms
    if (state.scatter >= 1) {
      if (!blank || dirty) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      blank = true;
      dirty = false;
      lastKey = '';
      return;
    }
    blank = false;

    let yaw = YAW, pitch = PITCH;
    if (reduced) {
      // a fixed pose, frozen time, and a frame only when something visible changed
      const key = [state.x, state.y, state.scale, fit].join();
      if (key === lastKey && !dirty) return;
      lastKey = key;
      time = 0;
    } else {
      // look around slowly and follow the pointer, but never turn away
      pointer.sx += (pointer.x - pointer.sx) * 0.05;
      pointer.sy += (pointer.y - pointer.sy) * 0.05;
      yaw += Math.sin(time * 0.45) * 0.22 + pointer.sx * 0.35;
      pitch += pointer.sy * 0.2;
    }
    dirty = false;

    const scale = state.scale * fit;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch + TILT), sp = Math.sin(pitch + TILT);
    const ct = Math.cos(TILT), st = Math.sin(TILT);
    const y = state.y - CAMERA_Y;

    // pass 1: the point cloud, one pixel per character cell
    gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.target);
    gl.viewport(0, 0, cols, rows);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { program, uniform } = gpu.points;
    gl.useProgram(program);
    gpu.bindCloud();
    gl.uniformMatrix3fv(uniform('uRot'), false, [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
    gl.uniform3f(uniform('uOffset'), state.x * fit, y * ct + CAMERA_Z * st, y * st - CAMERA_Z * ct);
    gl.uniform2f(uniform('uLens'), FOCAL / aspect, FOCAL);
    gl.uniform1f(uniform('uSize'), 1.3);
    gl.uniform1f(uniform('uScale'), scale);
    gl.uniform1f(uniform('uIntro'), state.intro);
    gl.uniform1f(uniform('uScatter'), state.scatter);
    gl.uniform1f(uniform('uTime'), time);
    gl.drawArrays(gl.POINTS, 0, cloud.count);

    // pass 2: every cell becomes a glyph
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    const { program: screen, uniform: on } = gpu.ascii;
    gl.useProgram(screen);
    gpu.bindQuad();
    gl.uniform1i(on('uScene'), 0);
    gl.uniform1i(on('uAtlas'), 1);
    gl.uniform2f(on('uGrid'), cols, rows);
    gl.uniform1f(on('uGlyphs'), RAMP.length);
    gl.uniform1f(on('uTime'), time);
    gl.uniform1f(on('uScramble'), state.scramble);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  return { state, render };
}
