// Renders the site's croc model (src/croc.ts) to text for `curl jsvendsli.dev/croc`.
// Same point cloud, same lighting and glyph ramp as the page, drawn with a tiny
// software z-buffer. Output: public/croc (ANSI colour) and public/croc.txt (plain).
// Run: node scripts/croc-txt.ts
import { writeFileSync } from 'node:fs';
import { buildCroc } from '../src/croc.ts';

const COLS = 78, ROWS = 20;
const RAMP = '.,:;-=+*x#%@';
const ASPECT = 2.0; // terminal cells are ~2x taller than wide

const cloud = buildCroc();
// view: from the side, a little from above and in front, so both eyes show
const yaw = -0.75, pitch = 0.42;
const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
const light = norm([0.35, 0.75, 0.55]);

function norm(v: number[]) { const l = Math.hypot(...v); return v.map((x) => x / l); }
function rot([x, y, z]: number[]) {
  const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;   // yaw around y
  return [x1, y * cp - z1 * sp, y * sp + z1 * cp];      // pitch around x
}

const pts: { x: number; y: number; z: number; l: number; tone: number }[] = [];
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (let i = 0; i < cloud.count; i++) {
  const p = rot([cloud.position[i * 3], cloud.position[i * 3 + 1], cloud.position[i * 3 + 2]]);
  const n = rot([cloud.normal[i * 3], cloud.normal[i * 3 + 1], cloud.normal[i * 3 + 2]]);
  const d = Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
  const rim = Math.pow(1 - Math.max(n[2], 0), 2) * 0.35;
  pts.push({ x: p[0], y: p[1], z: p[2], l: Math.min(1, 0.06 + Math.pow(d, 1.4) * 0.72 + rim * 0.5), tone: cloud.tone[i] });
  minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
}

const sx = (COLS - 2) / (maxX - minX);
const s = Math.min(sx, ((ROWS - 1) * ASPECT) / (maxY - minY));
const depth = Array.from({ length: ROWS }, () => new Float64Array(COLS).fill(-Infinity));
const cell: ({ l: number; tone: number } | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
for (const p of pts) {
  const c = Math.round((p.x - minX) * s) + 1;
  const r = ROWS - 1 - Math.round(((p.y - minY) * s) / ASPECT);
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
  if (p.z > depth[r][c]) { depth[r][c] = p.z; cell[r][c] = p; }
}

const GREEN = '\x1b[38;2;125;255;160m', DIM = '\x1b[38;2;110;110;110m', RESET = '\x1b[0m';
const shade = (l: number) => { const v = Math.round(80 + l * 160); return `\x1b[38;2;${v};${v};${v}m`; };
const plainRows: string[] = [], ansiRows: string[] = [];
for (const row of cell) {
  let plain = '', ansi = '';
  for (const p of row) {
    if (!p) { plain += ' '; ansi += ' '; continue; }
    let l = p.l;
    if (p.tone > 0.5) l = 1; else if (p.tone < -0.5) l = 0.05; else l = l + (1 - l) * p.tone * 0.4;
    l = Math.max(0, Math.min(1, l));
    const ch = RAMP[Math.min(RAMP.length - 1, Math.floor(l * RAMP.length))];
    plain += ch;
    ansi += (p.tone > 0.5 ? GREEN : shade(l)) + ch;
  }
  plainRows.push(plain.trimEnd());
  ansiRows.push(ansi + RESET);
}
// drop empty rows top and bottom
const keep = plainRows.map((r) => r.trim() !== '');
const first = keep.indexOf(true), last = keep.lastIndexOf(true);

const info = [
  ['Jørgen Svendsli', ''],
  ['# aka kurokodairu', 'dim'],
  ['', ''],
  ['email ', 'jsvendsli@gmail.com'],
  ['github', 'github.com/Kurokodairu'],
  ['web   ', 'https://jsvendsli.dev'],
];
const plainInfo = info.map(([a, b]) => (b && b !== 'dim' ? `  ${a}  ${b}` : `  ${a}`));
const ansiInfo = info.map(([a, b]) =>
  b === 'dim' ? `  ${DIM}${a}${RESET}` : b ? `  ${DIM}${a}${RESET}  ${GREEN}${b}${RESET}` : `  \x1b[1m${a}${RESET}`);

const out = (rows: string[], inf: string[]) => '\n' + rows.slice(first, last + 1).join('\n') + '\n\n' + inf.join('\n') + '\n\n';
writeFileSync('public/croc', out(ansiRows, ansiInfo));
writeFileSync('public/croc.txt', out(plainRows, plainInfo));
console.log(out(plainRows, plainInfo));
