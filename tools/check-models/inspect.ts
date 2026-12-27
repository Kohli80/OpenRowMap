// Looks at a model from many sides and finds what is wrong with it: holes, loose parts, flickering faces.
import type { Mesher, Vec3 } from '../../src/world/mesher.ts';

export type Solid = Pick<Mesher, 'positions' | 'normals' | 'colors' | 'indices'>;

export interface Model {
  name: string;
  /** All meshes of the model, in one coordinate system with y up. */
  meshes: Solid[];
  /** Water or ground: what lies below is hidden, and what touches it is held by it. */
  ground: number;
  /** Height of the land at a place, where the model stands on uneven ground; what touches it is held too. */
  land?: (x: number, z: number) => number;
  /** Closest distance from which the rower sees the model, metres. */
  from: number;
  /** Also seen from right below, like bridges. */
  below?: boolean;
  /** Stands on the water or a road: the eye is never below its ground. */
  level?: boolean;
}

export interface Fault {
  kind: 'broken' | 'hole' | 'loose' | 'flicker';
  /** Where, in the coordinates of the model. */
  at: Vec3;
  /** Square metres seen (hole, flicker) or metres to the rest of the model (loose). */
  size: number;
  colour: string;
  note: string;
}

/** Angle of one pixel on the tablet, 1600 pixels high with 55 degrees. */
const PIXEL = 0.00065;
/** Pixels along the longer side of a view: enough for what the rower can see, within these limits. */
const [FEWEST, MOST] = [250, 1100];
/** A fault counts when it covers this many pixels of the tablet at the closest distance, and of the view drawn here. */
const SEEN = 9;
const LEAST = 4;
/** Views: degrees round the model, and above the horizon. The quick check takes every second one of the first. */
const AROUND = Array.from({ length: 12 }, (_, i) => i * 30 + 7);
const ABOVE = [-7, 3, 20, 50, 80];
/** Parts may stand this far from what holds them: metres, and pixels at the closest distance. */
const GAP = 0.06;
const GAP_PIXELS = 2;

/** Smallest distance between two faces that the depth buffer still tells apart, metres; the near plane is at 0.5 m. */
export const depthStep = (distance: number): number => (2 * distance * distance) / (0.5 * 2 ** 24);

interface Triangles {
  count: number;
  /** Nine numbers per triangle. */
  p: Float64Array;
  /** Unit normal by the winding, which decides what the graphics card draws. */
  n: Float64Array;
  colour: string[];
}

function collect(model: Model, faults: Fault[]): Triangles {
  if (!model.meshes.some((m) => m.indices.length)) throw new Error(`${model.name} has no faces`);
  const count = model.meshes.reduce((n, m) => n + m.indices.length / 3, 0);
  const p = new Float64Array(count * 9);
  const n = new Float64Array(count * 3);
  const colour: string[] = [];
  let t = 0;
  for (const m of model.meshes) {
    for (let i = 0; i < m.indices.length; i += 3, t++) {
      for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) p[t * 9 + k * 3 + c] = m.positions[m.indices[i + k] * 3 + c];
      const q = p.subarray(t * 9, t * 9 + 9);
      const [ux, uy, uz, vx, vy, vz] = [q[3] - q[0], q[4] - q[1], q[5] - q[2], q[6] - q[0], q[7] - q[1], q[8] - q[2]];
      const w = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(w[0], w[1], w[2]);
      const v = m.indices[i] * 3;
      colour.push('#' + [0, 1, 2].map((c) => Math.round(255 * Math.min(1, m.colors[v + c]) ** (1 / 2.2)).toString(16).padStart(2, '0')).join(''));
      if (!Number.isFinite(l)) {
        faults.push({ kind: 'broken', at: [q[0], q[1], q[2]], size: 0, colour: colour[t], note: 'a corner is not a number' });
        p.fill(0, t * 9, t * 9 + 9);
        continue;
      }
      for (let c = 0; c < 3; c++) n[t * 3 + c] = l > 0 ? w[c] / l : 0;
      const agrees = n[t * 3] * m.normals[v] + n[t * 3 + 1] * m.normals[v + 1] + n[t * 3 + 2] * m.normals[v + 2];
      if (l > 1e-4 && !(agrees > -0.2)) faults.push({ kind: 'broken', at: [q[0], q[1], q[2]], size: 0, colour: colour[t], note: 'the normal points to the back of the face' });
    }
  }
  return { count, p, n, colour };
}

export interface View {
  right: Vec3;
  up: Vec3;
  /** Towards the eye. */
  eye: Vec3;
}

export function viewFrom(around: number, above: number): View {
  const [a, e] = [(around * Math.PI) / 180, (above * Math.PI) / 180];
  return { eye: [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], right: [Math.cos(a), 0, -Math.sin(a)], up: [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)] };
}

export interface Picture {
  width: number;
  height: number;
  /** Metres per pixel. */
  scale: number;
  /** Nearest triangle per pixel, -1 for none, and its depth. */
  first: Int32Array;
  depth: Float64Array;
  /** Triangle right behind a front face, facing the same way in another colour; -1 for none. */
  second: Int32Array;
  place(x: number, y: number): Vec3;
}

/** Draws all triangles, also those that face away, and keeps the nearest. */
function draw(tri: Triangles, view: View, ground: number, close: number, pixels: number): Picture {
  const { p, n, count, colour } = tri;
  const { right, up, eye } = view;
  const flat = new Float64Array(count * 9);
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < count * 3; i++) {
    const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
    const a = x * right[0] + z * right[2];
    const b = x * up[0] + y * up[1] + z * up[2];
    flat[i * 3] = a;
    flat[i * 3 + 1] = b;
    flat[i * 3 + 2] = x * eye[0] + y * eye[1] + z * eye[2];
    [x0, x1, y0, y1] = [Math.min(x0, a), Math.max(x1, a), Math.min(y0, b), Math.max(y1, b)];
  }
  const scale = Math.max(x1 - x0, y1 - y0, 0.01) / pixels;
  const width = Math.ceil((x1 - x0) / scale) + 1;
  const height = Math.ceil((y1 - y0) / scale) + 1;
  const first = new Int32Array(width * height).fill(-1);
  const second = new Int32Array(width * height).fill(-1);
  const depth = new Float64Array(width * height).fill(-Infinity);
  const place = (px: number, py: number): Vec3 => {
    const [a, b, c] = [x0 + (px + 0.5) * scale, y1 - (py + 0.5) * scale, depth[py * width + px]];
    return [right[0] * a + up[0] * b + eye[0] * c, up[1] * b + eye[1] * c, right[2] * a + up[2] * b + eye[2] * c];
  };
  /** Calls `visit` for every pixel of every triangle, with the depth there. */
  const each = (visit: (t: number, q: number, d: number) => void) => {
    for (let t = 0; t < count; t++) {
      const o = t * 9;
      const ax = (flat[o] - x0) / scale - 0.5;
      const ay = (y1 - flat[o + 1]) / scale - 0.5;
      const bx = (flat[o + 3] - x0) / scale - 0.5;
      const by = (y1 - flat[o + 4]) / scale - 0.5;
      const cx = (flat[o + 6] - x0) / scale - 0.5;
      const cy = (y1 - flat[o + 7]) / scale - 0.5;
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      const r0 = Math.max(0, Math.ceil(Math.min(ay, by, cy)));
      const r1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)));
      // Weights of the corners a and b are linear in x and y.
      const ux = (by - cy) / area;
      const vx = (cy - ay) / area;
      const dz = flat[o + 2] * ux + flat[o + 5] * vx - flat[o + 8] * (ux + vx);
      for (let y = r0; y <= r1; y++) {
        // The stretch of the row between the edges.
        let from = Infinity;
        let to = -Infinity;
        for (let k = 0; k < 3; k++) {
          const px = k === 0 ? ax : k === 1 ? bx : cx;
          const py = k === 0 ? ay : k === 1 ? by : cy;
          const qx = k === 0 ? bx : k === 1 ? cx : ax;
          const qy = k === 0 ? by : k === 1 ? cy : ay;
          if ((py > y && qy > y) || (py < y && qy < y)) continue;
          if (py === qy) {
            from = Math.min(from, px, qx);
            to = Math.max(to, px, qx);
            continue;
          }
          const x = px + ((y - py) / (qy - py)) * (qx - px);
          if (x < from) from = x;
          if (x > to) to = x;
        }
        const first = Math.max(0, Math.ceil(from - 1e-9));
        const last = Math.min(width - 1, Math.floor(to + 1e-9));
        if (first > last) continue;
        const u = ((bx - first) * (cy - y) - (cx - first) * (by - y)) / area;
        const v = ((cx - first) * (ay - y) - (ax - first) * (cy - y)) / area;
        let d = u * flat[o + 2] + v * flat[o + 5] + (1 - u - v) * flat[o + 8];
        // Under water or in the ground nothing shows.
        const level = up[1] * (y1 - (y + 0.5) * scale) - ground + 1e-6;
        for (let q = y * width + first, end = y * width + last; q <= end; q++, d += dz) if (level + eye[1] * d >= 0) visit(t, q, d);
      }
    }
  };
  const facing = (t: number) => n[t * 3] * eye[0] + n[t * 3 + 1] * eye[1] + n[t * 3 + 2] * eye[2];
  each((t, q, d) => {
    // Where a front and a back face meet, the front one counts.
    if (d > depth[q] + 1e-6 || (d > depth[q] - 1e-6 && facing(t) > 0 && (first[q] < 0 || facing(first[q]) <= 0))) {
      depth[q] = Math.max(d, depth[q]);
      first[q] = t;
    }
  });
  if (close > 0) {
    each((t, q, d) => {
      const f = first[q];
      if (f < 0 || f === t || second[q] >= 0 || colour[f] === colour[t]) return;
      const [a, b] = [facing(f), facing(t)];
      if (a < 0.2 || b < 0.2) return;
      const same = n[f * 3] * n[t * 3] + n[f * 3 + 1] * n[t * 3 + 1] + n[f * 3 + 2] * n[t * 3 + 2];
      // Distance across the faces, not along the line of sight.
      if (same > 0.999 && (depth[q] - d) * a < close) second[q] = t;
    });
  }
  return { width, height, scale, first, depth, second, place };
}

/** Groups of triangles that touch each other; sampled finer than the gap that may stay between them. */
function groups(tri: Triangles, axis: number, cell: number): Int32Array {
  const parent = Int32Array.from({ length: tri.count }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // Boxes first, in order along the longest side: only triangles whose boxes come close are measured.
  const boxes = Array.from({ length: tri.count }, (_, t) => {
    const q = tri.p.subarray(t * 9, t * 9 + 9);
    return [0, 1, 2].map((c) => [Math.min(q[c], q[c + 3], q[c + 6]) - cell / 2, Math.max(q[c], q[c + 3], q[c + 6]) + cell / 2]);
  });
  const order = boxes.map((_, t) => t).sort((s, t) => boxes[s][axis][0] - boxes[t][axis][0]);
  let open: number[] = [];
  for (const t of order) {
    const b = boxes[t];
    open = open.filter((o) => boxes[o][axis][1] >= b[axis][0]);
    for (const o of open) {
      const c = boxes[o];
      if (b[0][0] > c[0][1] || c[0][0] > b[0][1] || b[1][0] > c[1][1] || c[1][0] > b[1][1] || b[2][0] > c[2][1] || c[2][0] > b[2][1]) continue;
      if (root(o) !== root(t) && apart(tri.p, t, o) <= cell) parent[root(t)] = root(o);
    }
    open.push(t);
  }
  return Int32Array.from({ length: tri.count }, (_, i) => root(i));
}

/** Distance of point q from triangle t. */
function pointToTriangle(p: Float64Array, t: number, q: Vec3): number {
  const o = t * 9;
  const sub = (a: number, b: number): Vec3 => [p[o + a] - p[o + b], p[o + a + 1] - p[o + b + 1], p[o + a + 2] - p[o + b + 2]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const [u, v] = [sub(3, 0), sub(6, 0)];
  const w: Vec3 = [q[0] - p[o], q[1] - p[o + 1], q[2] - p[o + 2]];
  const [uu, uv, vv, wu, wv] = [dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v)];
  const d = uu * vv - uv * uv;
  if (d > 1e-14) {
    const [s, r] = [(vv * wu - uv * wv) / d, (uu * wv - uv * wu) / d];
    if (s >= 0 && r >= 0 && s + r <= 1) return Math.hypot(w[0] - s * u[0] - r * v[0], w[1] - s * u[1] - r * v[1], w[2] - s * u[2] - r * v[2]);
  }
  let best = Infinity;
  for (const [a, b] of [[0, 3], [3, 6], [6, 0]]) {
    const e = sub(b, a);
    const k: Vec3 = [q[0] - p[o + a], q[1] - p[o + a + 1], q[2] - p[o + a + 2]];
    const s = Math.min(1, Math.max(0, dot(k, e) / (dot(e, e) || 1)));
    best = Math.min(best, Math.hypot(k[0] - s * e[0], k[1] - s * e[1], k[2] - s * e[2]));
  }
  return best;
}

/** Where the edge a-b passes through triangle t. */
function pierces(p: Float64Array, t: number, a: Vec3, b: Vec3): boolean {
  const o = t * 9;
  const u = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]];
  const v = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const h = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]];
  const det = u[0] * h[0] + u[1] * h[1] + u[2] * h[2];
  if (Math.abs(det) < 1e-14) return false;
  const s = [a[0] - p[o], a[1] - p[o + 1], a[2] - p[o + 2]];
  const x = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
  const q = [s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0]];
  const y = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
  const r = (v[0] * q[0] + v[1] * q[1] + v[2] * q[2]) / det;
  return x >= 0 && y >= 0 && x + y <= 1 && r >= 0 && r <= 1;
}

/** Distance of two triangles, metres: 0 where they cross, else from corners and edge points to the other one. */
function apart(p: Float64Array, a: number, b: number): number {
  let best = Infinity;
  for (const [s, t] of [[a, b], [b, a]]) {
    const corner = (k: number): Vec3 => [p[s * 9 + k * 3], p[s * 9 + k * 3 + 1], p[s * 9 + k * 3 + 2]];
    for (let k = 0; k < 3; k++) {
      const [u, v] = [corner(k), corner((k + 1) % 3)];
      if (pierces(p, t, u, v)) return 0;
      for (const f of [0, 0.25, 0.5, 0.75]) best = Math.min(best, pointToTriangle(p, t, [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f, u[2] + (v[2] - u[2]) * f]));
    }
  }
  return best;
}

const known = new WeakMap<Model, { faults: Fault[]; triangles: Set<number> }>();

function loose(model: Model, tri: Triangles): { faults: Fault[]; triangles: Set<number> } {
  let l = known.get(model);
  if (!l) known.set(model, (l = findLoose(model, tri)));
  return l;
}

function findLoose(model: Model, tri: Triangles): { faults: Fault[]; triangles: Set<number> } {
  if (!tri.count) return { faults: [], triangles: new Set() };
  const size = [0, 1, 2].map((c) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = c; i < tri.p.length; i += 3) [lo, hi] = [Math.min(lo, tri.p[i]), Math.max(hi, tri.p[i])];
    return hi - lo;
  });
  const group = groups(tri, size.indexOf(Math.max(...size)), Math.max(GAP, GAP_PIXELS * PIXEL * model.from));
  const members = new Map<number, number[]>();
  group.forEach((g, t) => (members.get(g) ?? members.set(g, []).get(g)!).push(t));
  const lowest = (list: number[]) => list.reduce((y, t) => Math.min(y, tri.p[t * 9 + 1], tri.p[t * 9 + 4], tri.p[t * 9 + 7]), Infinity);
  const { land } = model;
  const onLand = (list: number[]) => !!land && list.some((t) => [0, 3, 6].some((k) => tri.p[t * 9 + k + 1] <= land(tri.p[t * 9 + k], tri.p[t * 9 + k + 2]) + 0.1));
  const held = [...members.values()].filter((l) => lowest(l) <= model.ground + 0.1 || onLand(l)).flat();
  const main = held.length ? held : [...members.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const inMain = new Set(main);
  const faults: Fault[] = [];
  const triangles = new Set<number>();
  for (const list of members.values()) {
    if (inMain.has(list[0])) continue;
    let near = Infinity;
    const sample = list.filter((_, i) => i % Math.ceil(list.length / 12) === 0);
    for (const t of sample) for (const o of main) {
      if (Math.abs(tri.p[o * 9] - tri.p[t * 9]) - near > size[0]) continue;
      near = Math.min(near, pointToTriangle(tri.p, o, [tri.p[t * 9], tri.p[t * 9 + 1], tri.p[t * 9 + 2]]));
    }
    const at: Vec3 = [0, 1, 2].map((c) => list.reduce((s, t) => s + (tri.p[t * 9 + c] + tri.p[t * 9 + 3 + c] + tri.p[t * 9 + 6 + c]) / 3, 0) / list.length) as Vec3;
    faults.push({ kind: 'loose', at, size: near, colour: tri.colour[list[0]], note: `${list.length} triangles hang free` });
    for (const t of list) triangles.add(t);
  }
  return { faults, triangles };
}

/** Everything that is wrong with a model, worst first; `quick` looks from fewer sides. */
export function inspect(model: Model, quick = false): Fault[] {
  const faults: Fault[] = [];
  const tri = collect(model, faults);
  const close = depthStep(model.from * 2);
  const found = new Map<string, Fault>();
  let [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let i = 0; i < tri.p.length; i++) [lo[i % 3], hi[i % 3]] = [Math.min(lo[i % 3], tri.p[i]), Math.max(hi[i % 3], tri.p[i])];
  const size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  // Seen from below, the ground hides what stands behind its edge.
  const y = model.ground;
  const plate: Vec3[] = [[lo[0], y, lo[2]], [hi[0], y, lo[2]], [hi[0], y, hi[2]], [lo[0], y, lo[2]], [hi[0], y, hi[2]], [lo[0], y, hi[2]]];
  const plated: Triangles = { count: tri.count + 2, p: Float64Array.from([...tri.p, ...plate.flat()]), n: Float64Array.from([...tri.n, 0, -1, 0, 0, -1, 0]), colour: [...tri.colour, 'ground', 'ground'] };
  const pixels = Math.min(quick ? MOST / 2 : MOST, Math.max(FEWEST, Math.ceil(size / (model.from * PIXEL * 2))));
  const least = SEEN * (model.from * PIXEL) ** 2;
  const lines = model.below ? [...ABOVE, -40] : ABOVE;
  for (const above of lines) {
    if (above < 0 && model.level) continue;
    for (const [turn, around] of AROUND.entries()) {
      if (quick && turn % 2) continue;
      const view = viewFrom(around, above);
      const pic = draw(above < 0 && !model.below ? plated : tri, view, model.below && above < 0 ? -Infinity : model.ground, close, pixels);
      const here = new Map<string, { n: number; at: Vec3; t: number; kind: Fault['kind'] }>();
      for (let q = 0; q < pic.first.length; q++) {
        const t = pic.first[q];
        if (t < 0) continue;
        const back = tri.n[t * 3] * view.eye[0] + tri.n[t * 3 + 1] * view.eye[1] + tri.n[t * 3 + 2] * view.eye[2] < -0.01;
        const kind = back ? 'hole' : pic.second[q] >= 0 ? 'flicker' : undefined;
        if (!kind) continue;
        const key = `${kind} ${kind === 'hole' ? t : `${Math.min(t, pic.second[q])}-${Math.max(t, pic.second[q])}`}`;
        const h = here.get(key);
        // Earth is in front of what lies lower than the land.
        if (above < 0 && model.land) {
          const [x, y, z] = pic.place(q % pic.width, Math.floor(q / pic.width));
          if (y < model.land(x, z) + 0.3) continue;
        }
        if (h) h.n++;
        else here.set(key, { n: 1, at: pic.place(q % pic.width, Math.floor(q / pic.width)), t, kind });
      }
      for (const [key, h] of here) {
        const area = h.n * pic.scale ** 2;
        // The coarser picture of the quick check hits the edge of a pane, 1 cm in front of its wall, by chance.
        if (h.n < (quick ? 2 : 1) * LEAST || area < least || area <= (found.get(key)?.size ?? 0)) continue;
        const other = h.kind === 'flicker' ? ` with ${tri.colour[+key.split('-')[1]]}` : '';
        found.set(key, { kind: h.kind, at: h.at, size: area, colour: tri.colour[h.t], note: `seen from ${around}° round, ${above}° up${other}` });
      }
    }
  }
  return [...faults, ...found.values(), ...loose(model, tri).faults].sort((a, b) => a.kind.localeCompare(b.kind) || b.size - a.size);
}

/** Picture of a model, lit from the upper left: holes magenta, loose parts cyan, flicker yellow. Returns RGB bytes. */
export function portrait(model: Model, around: number, above: number, pixels = 900, mark = true): { width: number; height: number; rgb: Uint8Array } {
  const tri = collect(model, []);
  const view = viewFrom(around, above);
  const pic = draw(tri, view, model.below && above < 0 ? -Infinity : model.ground, mark ? depthStep(model.from * 2) : 0, pixels);
  const free = mark ? loose(model, tri).triangles : new Set<number>();
  const rgb = new Uint8Array(pic.width * pic.height * 3).fill(200);
  for (let q = 0; q < pic.first.length; q++) {
    const t = pic.first[q];
    if (t < 0) continue;
    const n = [tri.n[t * 3], tri.n[t * 3 + 1], tri.n[t * 3 + 2]];
    const back = n[0] * view.eye[0] + n[1] * view.eye[1] + n[2] * view.eye[2] < -0.01;
    const light = 0.55 + 0.45 * Math.max(0, (n[0] * (view.eye[0] - view.right[0]) + n[1] * (view.eye[1] + 1) + n[2] * (view.eye[2] - view.right[2])) / 2.2);
    const c = parseInt(tri.colour[t].slice(1), 16);
    const colour = back ? [255, 0, 255] : free.has(t) ? [0, 255, 255] : pic.second[q] >= 0 ? [255, 230, 0] : [c >> 16, (c >> 8) & 255, c & 255].map((v) => Math.min(255, v * light));
    rgb.set(colour, q * 3);
  }
  return { width: pic.width, height: pic.height, rgb };
}
