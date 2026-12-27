// What can be seen from the river: ground and houses behind ridges and other houses never show, however the boat rides.
// Worked out once by tools/build-seen and stored beside the route. Keep this file free of imports so Node can load it.

/** The list holds while the camera is at most this far above the water, metres … */
export const SEEN_HEIGHT = 10;
/** … and at most this far from the boat, in plan. */
export const SEEN_ASIDE = 20;

/** Buildings whose ground rises more than this under their outline are left out: a mapping error or a cellar in the rock. */
export const MAX_GROUND_RANGE = 20;

/** Edge of the cells in which houses and ridges hide what lies behind them, metres. */
const CELL = 5;
/** Metres between the places on the way from which one looks around, and directions at each. */
const STEP = 25;
const RAYS = 2160;
/** What hides must rise this much above the line of sight, and what is hidden is taken this much higher than it is, metres. */
const MARGIN = 1;
const GROUND_MARGIN = 3;

interface Grid {
  width: number;
  height: number;
  cellSize: number;
  minX: number;
  minZ: number;
}

export interface House {
  top: number;
  roofHeight: number;
  rings: ArrayLike<number>[];
}

/** One flag (0 or 1) per cell of the height grid, row by row, and per building in the order of the route's file. */
export interface Seen {
  /** Cells that can be seen from the river. */
  ground: Uint8Array;
  /** Cells that lie wholly under the water's surface. */
  bed: Uint8Array;
  houses: Uint8Array;
}

/** Number that changes with the data the list was made from. */
export function fingerprint(...data: ArrayLike<number>[]): number {
  let h = 2166136261;
  for (const list of data) {
    h = Math.imul(h ^ list.length, 16777619);
    for (let i = 0; i < list.length; i++) h = Math.imul(h ^ Math.round(list[i] * 100), 16777619);
  }
  return h >>> 0;
}

export function encodeSeen(seen: Seen, print: number): Uint8Array {
  const lists = [seen.ground, seen.bed, seen.houses];
  const bytes = lists.map((l) => Math.ceil(l.length / 8));
  const out = new Uint8Array(12 + bytes[0] + bytes[1] + bytes[2]);
  new DataView(out.buffer).setUint32(0, print, true);
  new DataView(out.buffer).setUint32(4, seen.ground.length, true);
  new DataView(out.buffer).setUint32(8, seen.houses.length, true);
  let at = 12;
  lists.forEach((list, k) => {
    for (let i = 0; i < list.length; i++) if (list[i]) out[at + (i >> 3)] |= 1 << (i & 7);
    at += bytes[k];
  });
  return out;
}

export function decodeSeen(data: ArrayBuffer): Seen & { print: number } {
  const view = new DataView(data);
  const [cells, houses] = [view.getUint32(4, true), view.getUint32(8, true)];
  const bytes = new Uint8Array(data, 12);
  if (bytes.length !== 2 * Math.ceil(cells / 8) + Math.ceil(houses / 8)) throw new Error('seen.bin is damaged');
  let at = 0;
  const list = (n: number) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = (bytes[at + (i >> 3)] >> (i & 7)) & 1;
    at += Math.ceil(n / 8);
    return out;
  };
  return { print: view.getUint32(0, true), ground: list(cells), bed: list(cells), houses: list(houses) };
}

/** Cells of the height grid that a mesh of triangles covers completely and whose ground lies below it. */
export function coveredCells(grid: Grid, heights: ArrayLike<number>, positions: ArrayLike<number>, indices: ArrayLike<number>): Uint8Array {
  const { cellSize: c, minX, minZ, width } = grid;
  const [w, d] = [width - 1, grid.height - 1];
  const out = new Uint8Array(w * d);
  const edge = new Uint8Array(w * d);
  const sides = new Map<number, number>();
  const count = positions.length / 3;
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]];
    const x = v.map((i) => (positions[i * 3] - minX) / c);
    const z = v.map((i) => (positions[i * 3 + 2] - minZ) / c);
    const level = Math.min(...v.map((i) => positions[i * 3 + 1]));
    const area = (x[1] - x[0]) * (z[2] - z[0]) - (x[2] - x[0]) * (z[1] - z[0]);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [v[k], v[(k + 1) % 3]];
      const key = Math.min(a, b) * count + Math.max(a, b);
      sides.set(key, (sides.get(key) ?? 0) + 1);
    }
    if (Math.abs(area) < 1e-9) continue;
    for (let j = Math.max(0, Math.floor(Math.min(...z) - 0.5)); j <= Math.min(d - 1, Math.ceil(Math.max(...z))); j++) {
      for (let i = Math.max(0, Math.floor(Math.min(...x) - 0.5)); i <= Math.min(w - 1, Math.ceil(Math.max(...x))); i++) {
        const [px, pz] = [i + 0.5, j + 0.5];
        let inside = true;
        for (let k = 0; k < 3 && inside; k++) {
          const n = (k + 1) % 3;
          inside = ((x[n] - x[k]) * (pz - z[k]) - (px - x[k]) * (z[n] - z[k])) * Math.sign(area) >= -1e-9;
        }
        if (!inside) continue;
        const q = j * width + i;
        if (Math.max(heights[q], heights[q + 1], heights[q + width], heights[q + width + 1]) < level - 0.2) out[j * w + i] = 1;
      }
    }
  }
  // Not where the shore or an island cuts through the cell.
  for (const [key, uses] of sides) {
    if (uses !== 1) continue;
    const [a, b] = [Math.floor(key / count), key % count];
    const [ax, az, bx, bz] = [(positions[a * 3] - minX) / c, (positions[a * 3 + 2] - minZ) / c, (positions[b * 3] - minX) / c, (positions[b * 3 + 2] - minZ) / c];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * 5));
    for (let s = 0; s <= steps; s++) {
      const [px, pz] = [ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps];
      // With what lies within a fifth of a cell, so the samples leave no gap.
      for (let j = Math.floor(pz - 0.2); j <= Math.floor(pz + 0.2); j++) {
        for (let i = Math.floor(px - 0.2); i <= Math.floor(px + 0.2); i++) if (i >= 0 && j >= 0 && i < w && j < d) edge[j * w + i] = 1;
      }
    }
  }
  for (let q = 0; q < out.length; q++) if (edge[q]) out[q] = 0;
  return out;
}

/**
 * Looks around from SEEN_HEIGHT above the water, along the way and up to SEEN_ASIDE beside it and beyond its ends. From
 * lower down one sees less, and in the water's mirror too. Houses hide only with their inner part, a metre lower than they are.
 */
export function lookAround(grid: Grid, heights: ArrayLike<number>, houses: readonly House[], path: { length: number; poseAt(d: number): { x: number; y: number; z: number; dirX: number; dirZ: number } }): Pick<Seen, 'ground' | 'houses'> {
  const { width, cellSize, minX, minZ } = grid;
  const [w, d] = [width - 1, grid.height - 1];
  const W = Math.floor((w * cellSize) / CELL);
  const D = Math.floor((d * cellSize) / CELL);
  const vertex = (c: number, r: number) => heights[Math.min(d, r) * width + Math.min(w, c)];
  /** Terrain: lowest corner around each cell for hiding, highest for being seen. */
  const hides = new Float32Array(W * D);
  const shows = new Float32Array(W * D);
  const cellOf = new Int32Array(W * D);
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const c = Math.min(w - 1, Math.floor(((i + 0.5) * CELL) / cellSize));
      const r = Math.min(d - 1, Math.floor(((j + 0.5) * CELL) / cellSize));
      const corners = [vertex(c, r), vertex(c + 1, r), vertex(c, r + 1), vertex(c + 1, r + 1)];
      const q = j * W + i;
      hides[q] = Math.min(...corners);
      shows[q] = Math.max(...corners) + GROUND_MARGIN;
      cellOf[q] = r * w + c;
    }
  }
  // Which house stands in a cell; several can, so the list goes on in `next`.
  const eaves = new Float32Array(W * D);
  const first = new Int32Array(W * D).fill(-1);
  const houseOf: number[] = [];
  const next: number[] = [];
  const stands = (k: number, i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= D) return;
    houseOf.push(k);
    next.push(first[j * W + i]);
    first[j * W + i] = houseOf.length - 1;
  };
  houses.forEach((b, k) => {
    const ring = b.rings[0];
    const n = ring.length / 2;
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      const g = vertex(Math.max(0, Math.round((ring[i * 2] - minX) / cellSize)), Math.max(0, Math.round((ring[i * 2 + 1] - minZ) / cellSize)));
      [low, high] = [Math.min(low, g), Math.max(high, g)];
      // The outline itself, also of houses smaller than a cell.
      const [bx, bz] = [ring[((i + 1) % n) * 2], ring[((i + 1) % n) * 2 + 1]];
      const steps = Math.ceil(Math.hypot(bx - ring[i * 2], bz - ring[i * 2 + 1]) / 2) || 1;
      let last = -1;
      for (let s = 0; s < steps; s++) {
        const x = Math.floor((ring[i * 2] + ((bx - ring[i * 2]) * s) / steps - minX) / CELL);
        const z = Math.floor((ring[i * 2 + 1] + ((bz - ring[i * 2 + 1]) * s) / steps - minZ) / CELL);
        if (z * W + x !== last) stands(k, x, z);
        last = z * W + x;
      }
    }
    // A house that may be missing from the picture hides nothing.
    if (high - low > MAX_GROUND_RANGE * 0.5 || b.rings.length > 1) return;
    let [z0, z1] = [Infinity, -Infinity];
    for (let i = 0; i < n; i++) [z0, z1] = [Math.min(z0, ring[i * 2 + 1]), Math.max(z1, ring[i * 2 + 1])];
    for (let j = Math.max(0, Math.floor((z0 - minZ) / CELL)); j <= Math.min(D - 1, Math.floor((z1 - minZ) / CELL)); j++) {
      const z = minZ + (j + 0.5) * CELL;
      const cuts: number[] = [];
      for (let i = 0, p = n - 1; i < n; p = i++) {
        const [az, bz] = [ring[i * 2 + 1], ring[p * 2 + 1]];
        if (az > z !== bz > z) cuts.push(ring[i * 2] + ((z - az) / (bz - az)) * (ring[p * 2] - ring[i * 2]));
      }
      cuts.sort((a, b2) => a - b2);
      for (let i = 0; i + 1 < cuts.length; i += 2) {
        for (let c = Math.max(0, Math.ceil((cuts[i] - minX) / CELL - 0.5)); c <= Math.min(W - 1, Math.floor((cuts[i + 1] - minX) / CELL - 0.5)); c++) {
          eaves[j * W + c] = Math.max(eaves[j * W + c], b.top - b.roofHeight);
        }
      }
    }
  });
  const ground = Float32Array.from(hides);
  for (let j = 1; j < D - 1; j++) {
    for (let i = 1; i < W - 1; i++) {
      const q = j * W + i;
      const lowest = Math.min(eaves[q], eaves[q - 1], eaves[q + 1], eaves[q - W], eaves[q + W]);
      if (lowest > 0) hides[q] = Math.max(ground[q], lowest);
    }
  }

  const seen = { ground: new Uint8Array(w * d), houses: new Uint8Array(houses.length) };
  const look = (x0: number, z0: number, eye: number) => {
    for (let a = 0; a < RAYS; a++) {
      const [ux, uz] = [Math.sin((a / RAYS) * 2 * Math.PI), Math.cos((a / RAYS) * 2 * Math.PI)];
      let horizon = -Infinity;
      for (let q = 0; ; q++) {
        const i = Math.floor(x0 + ux * q);
        const j = Math.floor(z0 + uz * q);
        if (i < 0 || j < 0 || i >= W || j >= D) break;
        const at = j * W + i;
        const far = Math.max(1, q) * CELL;
        if ((shows[at] - eye) / far >= horizon) seen.ground[cellOf[at]] = 1;
        for (let e = first[at]; e >= 0; e = next[e]) if ((houses[houseOf[e]].top + MARGIN - eye) / far >= horizon) seen.houses[houseOf[e]] = 1;
        // The eye itself may stand beside or on what lies next to it.
        if (q > 1) horizon = Math.max(horizon, (hides[at] - MARGIN - eye) / far);
      }
    }
  };
  for (let s = -SEEN_ASIDE; s <= path.length + SEEN_ASIDE + STEP; s += STEP) {
    const p = path.poseAt(s);
    const over = s < 0 ? s : Math.max(0, Math.min(SEEN_ASIDE, s - path.length));
    for (const side of [-SEEN_ASIDE, 0, SEEN_ASIDE]) {
      look((p.x + p.dirX * over + p.dirZ * side - minX) / CELL, (p.z + p.dirZ * over - p.dirX * side - minZ) / CELL, p.y + SEEN_HEIGHT);
    }
  }
  // One cell more on every side.
  const wide = new Uint8Array(w * d);
  for (let r = 0; r < d; r++) {
    for (let c = 0; c < w; c++) {
      if (!seen.ground[r * w + c]) continue;
      for (let j = Math.max(0, r - 1); j <= Math.min(d - 1, r + 1); j++) for (let i = Math.max(0, c - 1); i <= Math.min(w - 1, c + 1); i++) wide[j * w + i] = 1;
    }
  }
  return { ground: wide, houses: seen.houses };
}
