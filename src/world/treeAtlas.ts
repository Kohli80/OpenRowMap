/**
 * Tree pictures for the camera-facing tree quads: thousands of leaves are splatted with a depth test into one
 * cell per tree shape. Worked out beforehand (`npm run build:trees`, public/textures/trees.bin), because it takes
 * about a second. No imports here, because Node loads it as well.
 * Channels: R, G = normal x, y (0.5 = 0) in the quad's plane, B = brightness, A = coverage.
 * Row 0 is the bottom of the trees.
 */
export const CELL_WIDTH = 256;
export const CELL_HEIGHT = 512;
/** Cells from left to right. */
export const BROADLEAF_CELLS = 8;
export const CONIFER_CELLS = 2;
export const SHRUB_CELL = BROADLEAF_CELLS + CONIFER_CELLS;
export const SHRUB_CELLS = 2;
export const REED_CELL = SHRUB_CELL + SHRUB_CELLS;
/** Trees of streets and promenades: trunk bare to above head height, open crown. */
export const CITY_CELL = REED_CELL + 1;
export const CITY_CELLS = 3;
export const CELLS = CITY_CELL + CITY_CELLS;
export const ATLAS_WIDTH = CELL_WIDTH * CELLS;
/** Part of the cell's half width the crown radius fills; the rest is room for stray leaves. */
export const CROWN_FILL = 0.88;

export interface TreeAtlas {
  data: Uint8Array;
  width: number;
  height: number;
}

type V3 = [number, number, number];

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalize([x, y, z]: V3): V3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function onSphere(rnd: () => number): V3 {
  const y = rnd() * 2 - 1;
  const a = rnd() * Math.PI * 2;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

/** One cell being drawn; positions are metres: x from the trunk, y from the ground, z towards the viewer. */
class Cell {
  private readonly depth = new Float32Array(CELL_WIDTH * CELL_HEIGHT).fill(-Infinity);
  private readonly px: number;
  private readonly py: number;
  private readonly atlas: TreeAtlas;
  private readonly index: number;

  constructor(
    atlas: TreeAtlas,
    index: number,
    radius: number,
    height: number,
  ) {
    this.atlas = atlas;
    this.index = index;
    this.px = (CELL_WIDTH / 2) * (CROWN_FILL / radius);
    this.py = (CELL_HEIGHT * 0.98) / height;
    // Empty texels carry a neutral normal and brightness, so mipmaps do not bleed dark rims into the crowns.
    for (let r = 0; r < CELL_HEIGHT; r++) {
      for (let c = 0; c < CELL_WIDTH; c++) {
        const o = this.offset(c, r);
        atlas.data[o] = Math.round(64 + (c / CELL_WIDTH) * 127);
        atlas.data[o + 1] = 150;
        atlas.data[o + 2] = 130;
        atlas.data[o + 3] = 0;
      }
    }
  }

  private offset(c: number, r: number): number {
    return (r * this.atlas.width + this.index * CELL_WIDTH + c) * 4;
  }

  /** An elliptic leaf (or tuft) of half length `size` and half width `size * slim`, turned by `angle`. */
  splat(p: V3, size: number, slim: number, angle: number, n: V3, light: number): void {
    const cx = CELL_WIDTH / 2 + p[0] * this.px;
    const cy = p[1] * this.py;
    const rx = size * this.px;
    const ry = size * this.py;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    // A 2-texel border stays empty, so neighbouring cells do not bleed into each other.
    const c0 = Math.max(2, Math.floor(cx - rx));
    const c1 = Math.min(CELL_WIDTH - 3, Math.ceil(cx + rx));
    const r0 = Math.max(0, Math.floor(cy - ry));
    const r1 = Math.min(CELL_HEIGHT - 3, Math.ceil(cy + ry));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = (c + 0.5 - cx) / this.px;
        const dy = (r + 0.5 - cy) / this.py;
        const u = (dx * ca + dy * sa) / size;
        const v = (dy * ca - dx * sa) / (size * slim);
        if (u * u + v * v > 1) continue;
        const i = r * CELL_WIDTH + c;
        if (p[2] <= this.depth[i]) continue;
        this.depth[i] = p[2];
        const o = this.offset(c, r);
        const { data } = this.atlas;
        data[o] = Math.round((n[0] * 0.5 + 0.5) * 255);
        data[o + 1] = Math.round((n[1] * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round(Math.min(1, Math.max(0, light)) * 255);
        data[o + 3] = 255;
      }
    }
  }

  /** A tapering branch or trunk. */
  branch(a: V3, b: V3, ra: number, rb: number, light: number): void {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.05);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      this.splat(p, ra + (rb - ra) * t, 1, 0, [0, 0.1, 1], light);
    }
  }
}

/** A part of a crown, as shares of its half width and half height; the centre is relative to the crown's centre. */
interface Lobe {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
}

/** A crown of leaf clusters around an ellipsoid, or around several overlapping lobes for an uneven outline; brighter outside and on top, dark inside and below. */
function leafyCrown(
  cell: Cell,
  rnd: () => number,
  crown: { cy: number; rx: number; ry: number; taper: number; lobes?: Lobe[] },
  clusters: number,
  clusterRadius: number,
  leaves: number,
  leaf: number,
): void {
  const { cy, rx, ry, taper } = crown;
  const lobes = crown.lobes ?? [{ x: 0, y: 0, z: 0, rx: 1, ry: 1 }];
  const sizes = lobes.map((l) => l.rx * Math.sqrt(l.rx * l.ry));
  const total = sizes.reduce((a, b) => a + b, 0);
  for (let k = 0; k < clusters; k++) {
    // Larger lobes get more clusters.
    let pick = rnd() * total;
    let li = 0;
    while (li < lobes.length - 1 && pick > sizes[li]) pick -= sizes[li++];
    const lobe = lobes[li];
    const [lx, ly] = [lobe.rx * rx, lobe.ry * ry];
    const d = onSphere(rnd);
    const cr = Math.min(clusterRadius * (0.65 + rnd() * 0.7), 0.7 * Math.min(lx, ly));
    const reach = 0.55 + 0.45 * Math.sqrt(rnd());
    // Taper: narrower towards the top (positive) or the bottom (negative).
    const wide = 1 - taper * d[1];
    const c: V3 = [lobe.x * rx + d[0] * (lx - cr) * reach * wide, cy + lobe.y * ry + d[1] * (ly - cr) * reach, lobe.z * rx + d[2] * (lx - cr) * reach * wide];
    const tone = 0.88 + rnd() * 0.24;
    for (let i = 0; i < leaves; i++) {
      const e = onSphere(rnd);
      const s = cr * (0.55 + 0.5 * Math.sqrt(rnd()));
      const p: V3 = [c[0] + e[0] * s, c[1] + e[1] * s * 0.8, c[2] + e[2] * s];
      const out: V3 = [p[0] / rx, (p[1] - cy) / ry, p[2] / rx];
      // Depth inside its own lobe, so the gaps between the lobes stay dark.
      const own: V3 = [(p[0] - lobe.x * rx) / lx, (p[1] - cy - lobe.y * ry) / ly, (p[2] - lobe.z * rx) / lx];
      const outer = Math.min(1, Math.hypot(...own));
      const n = normalize([
        (out[0] + own[0]) * 0.3 + e[0] * 0.6 + (rnd() - 0.5) * 0.5,
        (out[1] + own[1]) * 0.3 + e[1] * 0.6 + 0.15 + (rnd() - 0.5) * 0.5,
        Math.abs((out[2] + own[2]) * 0.3 + e[2] * 0.6) + 0.15,
      ]);
      const up = (out[1] + 1) / 2;
      const light = (0.35 + 0.65 * outer * outer) * (0.56 + 0.46 * up) * (0.82 + 0.18 * Math.max(-1, Math.min(1, own[1]))) * (0.76 + 0.24 * e[1]) * tone * (0.82 + rnd() * 0.36);
      cell.splat(p, leaf * (0.7 + rnd() * 0.7), 0.6, rnd() * Math.PI, n, light);
    }
  }
}

/** Broadleaf shapes: where the foliage starts (share of the height), taper, side lobes, their size and lean to one side. */
const BROADLEAF_SHAPES = [
  { low: 0.12, taper: 0.12, lobes: 5, size: 0.52, lean: 0 }, // round, lumpy
  { low: 0.22, taper: -0.05, lobes: 6, size: 0.46, lean: 0.12 }, // spreading
  { low: 0.06, taper: 0.28, lobes: 4, size: 0.5, lean: 0 }, // broad at the foot
  { low: 0.28, taper: 0, lobes: 7, size: 0.42, lean: -0.15 }, // open, on a visible trunk
  { low: 0.14, taper: 0.2, lobes: 5, size: 0.48, lean: 0.18 }, // leaning over
  { low: 0.05, taper: 0.05, lobes: 4, size: 0.55, lean: 0, hanging: true }, // willow
  { low: 0.18, taper: 0.1, lobes: 8, size: 0.38, lean: -0.08 }, // ragged
  { low: 0.1, taper: 0.35, lobes: 6, size: 0.42, lean: 0.05 }, // pointed
];

/** Planes and limes, pruned below. */
const CITY_SHAPES = [
  { low: 0.27, taper: 0.1, lobes: 9, size: 0.36, lean: 0.05 },
  { low: 0.32, taper: 0.22, lobes: 8, size: 0.4, lean: -0.08 },
  { low: 0.24, taper: 0.3, lobes: 10, size: 0.34, lean: 0 },
];

function broadleaf(cell: Cell, seed: number, shapes: typeof BROADLEAF_SHAPES = BROADLEAF_SHAPES): void {
  const rnd = random(seed);
  // The foliage reaches low, as on trees along a river or forest edge.
  const shape = shapes[seed % shapes.length];
  const { low, taper } = shape;
  const top = 15.9;
  const cy = (top + low * 16) / 2;
  const ry = (top - low * 16) / 2;
  // A core and lobes around it, spread evenly over angle and height with some disorder.
  const lobes: Lobe[] = [{ x: shape.lean * 0.4, y: 0, z: 0, rx: shapes === CITY_SHAPES ? 0.52 : 0.68, ry: shapes === CITY_SHAPES ? 0.78 : 0.86 }];
  const turn = rnd() * Math.PI * 2;
  for (let i = 0; i < shape.lobes; i++) {
    const a = turn + i * 2.4 + (rnd() - 0.5) * 0.7;
    const y = -0.62 + (1.3 * (i + rnd() * 0.6)) / shape.lobes;
    const size = shape.size * (0.8 + rnd() * 0.4);
    // Lobes stay inside the crown's half width and height.
    const out = Math.max(0.1, (1 - size) * (1 - Math.max(0, y) * (0.35 + taper)) * (0.75 + rnd() * 0.25));
    lobes.push({ x: Math.cos(a) * out + shape.lean * y * 0.5, y: Math.max(size * 0.85 - 1, Math.min(1 - size * 0.85, y)), z: Math.sin(a) * out, rx: size, ry: size * 0.8 });
  }
  cell.branch([0, 0, 0], [(rnd() - 0.5) * 0.6 + shape.lean * 2, cy, 0], 0.26, 0.12, 0.32);
  for (const l of lobes.slice(1)) {
    const y = cy + l.y * ry;
    cell.branch([shape.lean, Math.max(low * 14, y - 3), 0], [l.x * 4, y, l.z * 4], 0.12, 0.03, 0.28);
  }
  leafyCrown(cell, rnd, { cy, rx: 4, ry, taper, lobes }, 110, 0.95, 180, 0.13);
  if (!shape.hanging) return;
  // Willow: long shoots hanging from the outside of the crown.
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 1.2 + 2.6 * Math.sqrt(rnd());
    const y0 = cy + ry * (0.75 - (r / 4) ** 2 * 0.9) * (0.6 + rnd() * 0.4);
    const len = Math.min(y0 - 0.4, 2 + rnd() * 4.5);
    const tone = 0.6 + rnd() * 0.35;
    for (let s = 0; s < len; s += 0.11) {
      const p: V3 = [Math.cos(a) * r + (rnd() - 0.5) * 0.1, y0 - s, Math.sin(a) * r];
      cell.splat(p, 0.12, 0.4, Math.PI / 2 + (rnd() - 0.5) * 0.9, normalize([Math.cos(a) * 0.7, 0.2, Math.abs(Math.sin(a)) + 0.2]), tone * (1 - (0.35 * s) / len) * (0.85 + rnd() * 0.3));
    }
  }
}

function conifer(cell: Cell, seed: number): void {
  const rnd = random(seed);
  cell.branch([0, 0, 0], [0, 15.6, 0], 0.22, 0.03, 0.28);
  const whorls = 34;
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    const y = 1.2 + t * 14.2;
    const reach = 4 * (1 - t) ** 0.85 + 0.15;
    for (let b = 0; b < 13; b++) {
      const a = rnd() * Math.PI * 2;
      const len = reach * (0.72 + rnd() * 0.28);
      const dir: V3 = [Math.cos(a), 0, Math.sin(a)];
      const tufts = Math.ceil(len * 16) + 3;
      for (let i = 0; i < tufts; i++) {
        const s = (i + rnd()) / tufts;
        const side = (rnd() - 0.5) * 0.7 * (1 - s * 0.6);
        const p: V3 = [
          dir[0] * len * s - dir[2] * side,
          y - 0.28 * len * s + (rnd() - 0.5) * 0.18,
          dir[2] * len * s + dir[0] * side,
        ];
        const n = normalize([dir[0] * 0.8 + (rnd() - 0.5) * 0.4, 0.45 + (rnd() - 0.5) * 0.4, Math.abs(dir[2]) * 0.8 + 0.2]);
        const light = (0.3 + 0.6 * s) * (0.75 + 0.25 * t) * (0.8 + rnd() * 0.4);
        cell.splat(p, 0.12 + rnd() * 0.08, 0.45, -0.4 * Math.sign(dir[0]) + (rnd() - 0.5), n, light);
      }
    }
  }
}

function shrub(cell: Cell, seed: number): void {
  const rnd = random(seed);
  const lobes: Lobe[] = [{ x: 0, y: -0.15, z: 0, rx: 0.75, ry: 0.8 }];
  for (let i = 0; i < 5; i++) {
    const size = 0.34 + rnd() * 0.2;
    lobes.push({ x: (i / 4 - 0.5) * 2 * (1 - size), y: (1 - size) * (rnd() * 1.1 - 0.35), z: (rnd() - 0.5) * 0.6, rx: size, ry: size });
  }
  leafyCrown(cell, rnd, { cy: 0.85, rx: 1.4, ry: 1.12, taper: 0.1, lobes }, 66, 0.36, 180, 0.07);
}

/** A stand of reeds, 1 m wide and 2 m high: upright stems with hanging leaves and a few plumes. */
function reeds(cell: Cell, seed: number): void {
  const rnd = random(seed);
  const stem = (x0: number, z: number, h: number, lean: number, radius: number, light: number) => {
    const steps = Math.ceil(h * 45);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      cell.splat([x0 + lean * t * t, h * t, z], radius * (1.15 - t * 0.8), 1, 0, [lean, 0.35, 0.85], light * (0.3 + 0.7 * t));
    }
  };
  for (let b = 0; b < 95; b++) {
    const x0 = (rnd() * 2 - 1) * 0.46;
    const z = rnd() - 0.5;
    const h = 0.75 + 1.1 * rnd() ** 1.2;
    const light = 0.5 + rnd() * 0.5;
    stem(x0, z, h, (rnd() - 0.5) * 0.16, 0.011, light);
    // Long leaves leaving the stem upwards and bending over.
    for (let k = 0; k < 3; k++) {
      const y0 = h * (0.25 + rnd() * 0.6);
      const s = rnd() < 0.5 ? -1 : 1;
      const l = 0.22 + rnd() * 0.25;
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        cell.splat([x0 + s * l * 0.55 * t, y0 + l * (1.1 * t - 0.65 * t * t), z + 0.01], 0.013 * (1.2 - t), 1, 0, [s * 0.4, 0.5, 0.75], light * (0.75 + 0.4 * t));
      }
    }
    if (rnd() < 0.14) for (let i = 0; i < 9; i++) cell.splat([x0 + 0.02 * i * (rnd() - 0.5), h + 0.018 * i - 0.05, z + 0.02], 0.022 - i * 0.0015, 0.7, 1.4, [0, 0.4, 0.9], 0.95);
  }
}

/** Draws all cells. */
export function buildTreeAtlas(): TreeAtlas {
  const atlas = { data: new Uint8Array(ATLAS_WIDTH * CELL_HEIGHT * 4), width: ATLAS_WIDTH, height: CELL_HEIGHT };
  for (let i = 0; i < BROADLEAF_CELLS; i++) broadleaf(new Cell(atlas, i, 4, 16), 104 + i);
  for (let i = 0; i < CONIFER_CELLS; i++) conifer(new Cell(atlas, BROADLEAF_CELLS + i, 4, 16), 200 + i);
  for (let i = 0; i < SHRUB_CELLS; i++) shrub(new Cell(atlas, SHRUB_CELL + i, 1.4, 2), 300 + i);
  reeds(new Cell(atlas, REED_CELL, 0.5, 2), 400);
  for (let i = 0; i < CITY_CELLS; i++) broadleaf(new Cell(atlas, CITY_CELL + i, 4, 16), 501 + i, CITY_SHAPES);
  return atlas;
}
