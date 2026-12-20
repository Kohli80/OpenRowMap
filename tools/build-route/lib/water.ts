import earcut from 'earcut';
import type { Vec2 } from './geo.ts';

export interface LocalPolygon {
  outer: Vec2[];
  holes: Vec2[][];
}

export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** Sutherland-Hodgman clip of a ring against an axis-aligned rectangle. */
export function clipRing(ring: Vec2[], r: Rect): Vec2[] {
  type Edge = { inside: (p: Vec2) => boolean; cut: (a: Vec2, b: Vec2) => Vec2 };
  const atX = (x: number) => (a: Vec2, b: Vec2) => ({ x, z: a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x) });
  const atZ = (z: number) => (a: Vec2, b: Vec2) => ({ x: a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z), z });
  const edges: Edge[] = [
    { inside: (p) => p.x >= r.minX, cut: atX(r.minX) },
    { inside: (p) => p.x <= r.maxX, cut: atX(r.maxX) },
    { inside: (p) => p.z >= r.minZ, cut: atZ(r.minZ) },
    { inside: (p) => p.z <= r.maxZ, cut: atZ(r.maxZ) },
  ];
  let out = ring;
  for (const e of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      if (e.inside(cur)) {
        if (!e.inside(prev)) out.push(e.cut(prev, cur));
        out.push(cur);
      } else if (e.inside(prev)) {
        out.push(e.cut(prev, cur));
      }
    }
    if (out.length === 0) break;
  }
  return out;
}

/** Drops the duplicated closing point of an OSM ring. */
export function openRing(ring: Vec2[]): Vec2[] {
  const a = ring[0];
  const b = ring[ring.length - 1];
  return a.x === b.x && a.z === b.z ? ring.slice(0, -1) : ring;
}

/** Triangulates polygons (with holes) into a flat x/z vertex list and triangle indices. */
export function triangulate(polygons: LocalPolygon[]): { vertices: Vec2[]; indices: number[] } {
  const vertices: Vec2[] = [];
  const indices: number[] = [];
  for (const poly of polygons) {
    const rings = [poly.outer, ...poly.holes].filter((r) => r.length >= 3);
    if (rings.length === 0 || rings[0] !== poly.outer) continue;
    const flat: number[] = [];
    const holeIndices: number[] = [];
    for (let i = 0; i < rings.length; i++) {
      if (i > 0) holeIndices.push(flat.length / 2);
      for (const p of rings[i]) flat.push(p.x, p.z);
    }
    const base = vertices.length;
    for (let i = 0; i < flat.length; i += 2) vertices.push({ x: flat[i], z: flat[i + 1] });
    for (const idx of earcut(flat, holeIndices, 2)) indices.push(base + idx);
  }
  return { vertices, indices };
}

/**
 * Even-odd scanline rasterisation of all rings onto grid vertices.
 * Returns 1 for grid vertices inside water, row-major (z rows, x columns).
 */
export function rasterise(
  rings: Vec2[][],
  grid: { width: number; height: number; minX: number; minZ: number; cellSize: number },
): Uint8Array {
  const mask = new Uint8Array(grid.width * grid.height);
  for (let row = 0; row < grid.height; row++) {
    const z = grid.minZ + row * grid.cellSize;
    const xs: number[] = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i];
        const b = ring[j];
        if (a.z > z !== b.z > z) xs.push(a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - grid.minX) / grid.cellSize));
      const c1 = Math.min(grid.width - 1, Math.floor((xs[k + 1] - grid.minX) / grid.cellSize));
      for (let c = c0; c <= c1; c++) mask[row * grid.width + c] = 1;
    }
  }
  return mask;
}
