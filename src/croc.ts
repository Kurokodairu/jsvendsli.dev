// A cute crocodile modelled in code (no model file to download), then turned
// into a point cloud by sampling its surface.
//
// The body is one lofted shape: a superellipse cross-section swept along the
// spine from tail tip to snout, with width/height profiles, a swinging tail,
// bony scutes on the back, and a mouth line that curls up into a smile.

type Vec = [number, number, number];
type Mesh = { pos: Float32Array; nrm: Float32Array; tone: Float32Array; idx: Uint16Array };

// Every part is a grid of (U+1) x (V+1) points: u runs along an axis, v around
// it. Normals come from the faces, so shapes only have to describe positions.
function surface(U: number, V: number, at: (i: number, j: number) => [...Vec, tone?: number]): Mesh {
  const n = (U + 1) * (V + 1);
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), tone = new Float32Array(n);
  const idx = new Uint16Array(U * V * 6);
  for (let i = 0, k = 0; i <= U; i++) for (let j = 0; j <= V; j++, k++) {
    const [x, y, z, t = 0] = at(i, j);
    pos.set([x, y, z], k * 3);
    tone[k] = t;
  }
  for (let i = 0, k = 0; i < U; i++) for (let j = 0; j < V; j++, k += 6) {
    const a = i * (V + 1) + j, b = a + V + 1;
    idx.set([a, b, a + 1, b, b + 1, a + 1], k);
  }
  for (let t = 0; t < idx.length; t += 3) {
    const c = faceCross(pos, idx, t);
    for (let v = 0; v < 3; v++) for (let d = 0; d < 3; d++) nrm[idx[t + v] * 3 + d] += c[d];
  }
  return { pos, nrm, tone, idx };
}

// cross product of a triangle's edges: its direction is the face normal, its length twice the area
function faceCross(pos: Float32Array, idx: Uint16Array, t: number): Vec {
  const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
  const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
  const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

// tone:
// 0 = skin, 1 = bright (eyes, teeth), -1 = dark (pupils, nostrils, mouth), between = slightly lit
type Part = { geo: Mesh; n: number; tone?: number };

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

function body(): Mesh {
  const U = 320, V = 64;
  // Every ring has the same cross-section angles.
  const ring = Array.from({ length: V + 1 }, (_, j) => {
    const a = j / V * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    return { c, s, z: se(c), y: se(s), crest: Math.max(0, Math.sin(a * 13)) ** 3 };
  });
  const spine = Array.from({ length: U + 1 }, (_, i) => {
    const x = X0 + ((X1 - X0) * i) / U;
    return { x, ...profile(x), zc: swing(x), ridge: Math.max(0, Math.sin(x * 23)) ** 3 };
  });
  return surface(U, V, (i, j) => {
    const { x, w, h, yc, zc, ridge } = spine[i];
    const { c, s, z, y, crest } = ring[j];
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
    return [x, yc + h * r * y * (s > 0 ? 1 : 0.72), zc + w * r * z, tone];
  });
}

const sphere = (sx: number, sy: number, sz: number, x: number, y: number, z: number) =>
  surface(12, 20, (i, j) => {
    const a = i / 12 * Math.PI, b = j / 20 * Math.PI * 2, r = Math.sin(a);
    return [x - sx * Math.cos(a), y + sy * r * Math.sin(b), z + sz * r * Math.cos(b)];
  });

// a cone hanging from (x, y, z), point down
const tooth = (radius: number, height: number, x: number, y: number, z: number) =>
  surface(1, 8, (i, j) => {
    const b = j / 8 * Math.PI * 2;
    return [x - i * radius * Math.sin(b), y + (i - 0.5) * height, z + i * radius * Math.cos(b)];
  });

// a round tube bent through three points
function tube([a, b, c]: [Vec, Vec, Vec], radius: number) {
  const U = 24, V = 12;
  const rings = Array.from({ length: U + 1 }, (_, i) => {
    const t = i / U * 2 - 1; // -1 at a, 0 at b, 1 at c
    const p = a.map((_, d) => b[d] + t * (c[d] - a[d]) / 2 + t * t * ((a[d] + c[d]) / 2 - b[d]));
    const [tx, ty, tz] = unit(a.map((_, d) => (c[d] - a[d]) / 2 + 2 * t * ((a[d] + c[d]) / 2 - b[d])));
    const n = unit([0, tz, -ty]); // tangent x X axis: legs never run along the body
    const m = [n[1] * tz - n[2] * ty, n[2] * tx - n[0] * tz, n[0] * ty - n[1] * tx];
    return { p, n, m };
  });
  return surface(U, V, (i, j) => {
    const { p, n, m } = rings[i];
    const cos = Math.cos(j / V * Math.PI * 2) * radius, sin = Math.sin(j / V * Math.PI * 2) * radius;
    return p.map((v, d) => v + n[d] * cos + m[d] * sin) as Vec;
  });
}

function unit(v: number[]) {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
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
      p.push({ geo: tooth(0.045, 0.13, x, y - 0.06, z), n: 45, tone: 1 });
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
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  tone: Float32Array<ArrayBuffer>;
  rand: Float32Array<ArrayBuffer>;
};

export function buildCroc(): Cloud {
  const list = parts();
  const count = list.reduce((a, b) => a + b.n, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const tone = new Float32Array(count);
  const rand = new Float32Array(count * 3);
  let k = 0;
  for (const { geo, n, tone: flat } of list) {
    // pick triangles in proportion to their area, then a random spot inside
    const area = new Float32Array(geo.idx.length / 3);
    let total = 0;
    for (let t = 0; t < area.length; t++) area[t] = total += Math.hypot(...faceCross(geo.pos, geo.idx, t * 3));
    for (let i = 0; i < n; i++, k++) {
      const pick = Math.random() * total;
      let lo = 0, hi = area.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (area[mid] < pick) lo = mid + 1; else hi = mid;
      }
      let u = Math.random(), v = Math.random();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const weight = [1 - u - v, u, v];
      const p = [0, 0, 0], m = [0, 0, 0];
      let t = 0;
      for (let c = 0; c < 3; c++) {
        const at = geo.idx[lo * 3 + c];
        for (let d = 0; d < 3; d++) {
          p[d] += geo.pos[at * 3 + d] * weight[c];
          m[d] += geo.nrm[at * 3 + d] * weight[c];
        }
        t += geo.tone[at] * weight[c];
      }
      p[0] += 0.9; // centre the croc around the origin
      position.set(p, k * 3);
      normal.set(unit(m), k * 3);
      tone[k] = flat ?? t;
      rand.set([Math.random(), Math.random(), Math.random()], k * 3);
    }
  }
  return { count, position, normal, tone, rand };
}
