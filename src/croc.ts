// A cute crocodile modelled in code (no model file to download), then turned
// into a point cloud by sampling its surface.
//
// The body is one lofted shape: a superellipse cross-section swept along the
// spine from tail tip to snout, with width/height profiles, a swinging tail,
// bony scutes on the back, and a mouth line that curls up into a smile.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';

// tone (carried in the colour attribute's red channel):
// 0 = skin, 1 = bright (eyes, teeth), -1 = dark (pupils, nostrils, mouth), between = slightly lit
type Part = { geo: THREE.BufferGeometry; n: number; tone?: number };

const X0 = -6.8, X1 = 4.95; // tail tip .. snout tip

//            x      w      h      yc
const KEYS: [number, number, number, number][] = [
  [-6.8, 0.03, 0.03, -0.1],
  [-5.2, 0.16, 0.15, -0.08],
  [-3.4, 0.36, 0.32, -0.04],
  [-1.8, 0.7, 0.5, 0.0],
  [-0.6, 0.98, 0.6, 0.04],
  [0.7, 1.02, 0.62, 0.05],
  [1.55, 0.78, 0.52, 0.08],
  [2.1, 0.64, 0.47, 0.1],
  [2.7, 0.5, 0.3, 0.03],
  [3.6, 0.42, 0.22, -0.01],
  [4.45, 0.42, 0.21, -0.01],
  [4.8, 0.3, 0.17, 0.0],
  [4.95, 0.02, 0.02, 0.0],
];

const smooth = (t: number) => t * t * (3 - 2 * t);
function profile(x: number) {
  for (let i = 0; i < KEYS.length - 1; i++) {
    const a = KEYS[i], b = KEYS[i + 1];
    if (x <= b[0]) {
      const t = smooth((x - a[0]) / (b[0] - a[0]));
      return { w: a[1] + (b[1] - a[1]) * t, h: a[2] + (b[2] - a[2]) * t, yc: a[3] + (b[3] - a[3]) * t };
    }
  }
  const k = KEYS[KEYS.length - 1];
  return { w: k[1], h: k[2], yc: k[3] };
}

// the tail swings sideways in a lazy S
function swing(x: number) {
  if (x > -1.2) return 0;
  const t = (-1.2 - x) / (-1.2 - X0);
  return Math.sin(t * 2.8) * 0.85 * t;
}

const se = (t: number, n = 2.6) => Math.sign(t) * Math.abs(t) ** (2 / n);

// where the mouth line sits (as sin of the angle around the cross-section)
const mouthS = (x: number) => -0.12 + Math.max(0, 2.75 - x) * 0.55;

function body(): THREE.BufferGeometry {
  const U = 320, V = 64;
  const size = (U + 1) * (V + 1) * 3;
  const pos = new Float32Array(size), col = new Float32Array(size);
  const idx = new Uint16Array(U * V * 6);
  let vertex = 0, index = 0;
  // Every ring has the same cross-section angles.
  const ring = Array.from({ length: V + 1 }, (_, j) => {
    const a = j / V * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    return { c, s, z: se(c), y: se(s), bump: Math.max(0, Math.sin(a * 13)) ** 3 };
  });
  for (let i = 0; i <= U; i++) {
    const x = X0 + ((X1 - X0) * i) / U;
    const { w, h, yc } = profile(x);
    const zc = swing(x);
    const ridge = Math.max(0, Math.sin(x * 23)) ** 3;
    for (const { c, s, z, y, bump: crest } of ring) {
      let tone = 0;
      let r = 1;
      // scutes: rows of bumps along the back and tail
      if (s > 0.35 && x < 1.7) {
        const bump = ridge * crest;
        r += bump * 0.09;
        tone = bump * 0.45;
      }
      // mouth: a dark line along the jaw that curls up toward the eye
      if (x > 2.15 && x < 4.85 && Math.abs(c) > 0.3 && Math.abs(s - mouthS(x)) < 0.075) tone = -1;
      col[vertex] = tone;
      pos[vertex++] = x;
      pos[vertex++] = yc + h * r * y * (s > 0 ? 1 : 0.72);
      pos[vertex++] = zc + w * r * z;
    }
  }
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V; j++) {
      const a = i * (V + 1) + j, b = a + V + 1;
      idx[index++] = a; idx[index++] = b; idx[index++] = a + 1;
      idx[index++] = b; idx[index++] = b + 1; idx[index++] = a + 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

const sphere = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
  const g = new THREE.SphereGeometry(1, 20, 12);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
};

function tube(points: [number, number, number][], radius: number) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, 24, radius, 12, false);
}

function parts(): Part[] {
  const p: Part[] = [{ geo: body(), n: 24000 }];

  for (const s of [1, -1]) {
    // big eyes on top of the head, pupils looking forward and out
    const head = profile(2.0);
    const ey = head.yc + head.h * 0.92;
    p.push({ geo: sphere(0.27, 0.25, 0.27, 2.0, ey, 0.3 * s), n: 1200, tone: 1 });
    p.push({ geo: sphere(0.12, 0.14, 0.12, 2.22, ey + 0.04, 0.42 * s), n: 260, tone: -1 });
    // brow ridge above each eye
    p.push({ geo: sphere(0.3, 0.09, 0.2, 1.95, ey + 0.2, 0.3 * s), n: 260 });

    // nostrils on the snout tip
    const tip = profile(4.65);
    p.push({ geo: sphere(0.075, 0.07, 0.075, 4.68, tip.yc + tip.h * 0.95, 0.12 * s), n: 70, tone: -1 });

    // teeth poking out along the mouth line
    for (let x = 2.8; x < 4.7; x += 0.27) {
      const pr = profile(x);
      const y = pr.yc + pr.h * 0.72 * se(mouthS(x)) - 0.02;
      const z = pr.w * 0.97 * s;
      const t = new THREE.ConeGeometry(0.045, 0.13, 8);
      t.rotateX(Math.PI);
      t.translate(x, y - 0.06, z);
      p.push({ geo: t, n: 45, tone: 1 });
    }

    // legs: shoulder -> elbow -> wrist, splayed out like a lizard
    for (const lx of [1.15, -1.25]) {
      const pr = profile(lx);
      const front = lx > 0 ? 1 : -1;
      p.push({
        geo: tube([[lx, pr.yc - 0.05, pr.w * 0.75 * s], [lx + 0.15 * front, pr.yc - 0.25, (pr.w + 0.42) * s], [lx + 0.28 * front, -0.78, (pr.w + 0.5) * s]], 0.16),
        n: 900,
      });
      const fx = lx + 0.38 * front, fz = (pr.w + 0.55) * s;
      p.push({ geo: sphere(0.24, 0.09, 0.2, fx, -0.86, fz), n: 260 });
      for (const k of [-1, 0, 1]) {
        p.push({ geo: sphere(0.09, 0.06, 0.06, fx + 0.24, -0.88, fz + k * 0.13), n: 45 });
      }
    }
  }
  return p;
}

export type Cloud = {
  count: number;
  position: Float32Array;
  normal: Float32Array;
  tone: Float32Array;
  rand: Float32Array;
};

export function buildCroc(): Cloud {
  const list = parts();
  const count = list.reduce((a, b) => a + b.n, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const tone = new Float32Array(count);
  const rand = new Float32Array(count * 3);
  const pos = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const col = new THREE.Color();
  let k = 0;
  for (const part of list) {
    const hasColor = !!part.geo.getAttribute('color');
    const sampler = new MeshSurfaceSampler(new THREE.Mesh(part.geo)).build();
    for (let i = 0; i < part.n; i++, k++) {
      sampler.sample(pos, nrm, hasColor ? col : undefined);
      // centre the croc around the origin
      pos.x += 0.9;
      pos.toArray(position, k * 3);
      nrm.toArray(normal, k * 3);
      tone[k] = part.tone ?? (hasColor ? col.r : 0);
      rand[k * 3] = Math.random();
      rand[k * 3 + 1] = Math.random();
      rand[k * 3 + 2] = Math.random();
    }
    part.geo.dispose();
  }
  return { count, position, normal, tone, rand };
}
