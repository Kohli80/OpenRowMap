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
 * Makes every triangle face up (+y) and splits triangles by longest-edge bisection until no edge
 * exceeds `maxEdge` metres. Earcut produces kilometre-long slivers; once split, per-vertex water
 * levels follow the river closely. Shared edges reuse their midpoint, so neighbours split alike.
 */
export function subdivide(mesh: { vertices: Vec2[]; indices: number[] }, maxEdge: number): { vertices: Vec2[]; indices: number[] } {
  const vertices = mesh.vertices.slice();
  const midpoints = new Map<string, number>();
  const midpoint = (a: number, b: number): number => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let m = midpoints.get(key);
    if (m === undefined) {
      m = vertices.length;
      vertices.push({ x: (vertices[a].x + vertices[b].x) / 2, z: (vertices[a].z + vertices[b].z) / 2 });
      midpoints.set(key, m);
    }
    return m;
  };
  const len = (a: number, b: number) => Math.hypot(vertices[a].x - vertices[b].x, vertices[a].z - vertices[b].z);

  const out: number[] = [];
  const stack: Array<[number, number, number]> = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    // Up-facing (+y) when (b - a) x (c - a) has a positive y component.
    const ny = (vertices[b].z - vertices[a].z) * (vertices[c].x - vertices[a].x) - (vertices[b].x - vertices[a].x) * (vertices[c].z - vertices[a].z);
    if (ny === 0) continue; // degenerate
    stack.push(ny > 0 ? [a, b, c] : [a, c, b]);
  }
  while (stack.length > 0) {
    const [a, b, c] = stack.pop()!;
    const ab = len(a, b);
    const bc = len(b, c);
    const ca = len(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= maxEdge) {
      out.push(a, b, c);
      continue;
    }
    // Rotate so the longest edge is (p, q) with r opposite; splitting keeps the winding.
    const [p, q, r] = longest === ab ? [a, b, c] : longest === bc ? [b, c, a] : [c, a, b];
    const m = midpoint(p, q);
    stack.push([p, m, r], [m, q, r]);
  }
  return { vertices, indices: out };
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

/**
 * Like `subdivide`, but `limit` gives the longest edge allowed around a point, so the mesh can be fine at the shore
 * and coarse in the middle. Every triangle is split at its longest edge only, and so are the neighbours this
 * concerns (Rivara 1984): no vertex ends up in the middle of another triangle's edge.
 */
export function refine(mesh: { vertices: Vec2[]; indices: number[] }, limit: (middle: Vec2) => number): { vertices: Vec2[]; indices: number[] } {
  const start = subdivide(mesh, Infinity);
  const { vertices } = start;
  let triangles = start.indices;
  const key = (a: number, b: number) => (a < b ? a * 4194304 + b : b * 4194304 + a);
  const length = (a: number, b: number) => Math.hypot(vertices[a].x - vertices[b].x, vertices[a].z - vertices[b].z);
  /** The triangle turned so that its longest edge comes first; equal lengths are told apart by the key, alike for both sides. */
  const turned = (a: number, b: number, c: number): [number, number, number] => {
    const edges: Array<[number, number, number]> = [[a, b, c], [b, c, a], [c, a, b]];
    return edges.reduce((m, e) => {
      const d = length(e[0], e[1]) - length(m[0], m[1]);
      return d > 1e-6 || (d > -1e-6 && key(e[0], e[1]) > key(m[0], m[1])) ? e : m;
    });
  };
  for (let round = 0; round < 60; round++) {
    const marked = new Map<number, number>();
    const mark = (a: number, b: number) => {
      const k = key(a, b);
      if (marked.has(k)) return false;
      marked.set(k, vertices.length);
      vertices.push({ x: (vertices[a].x + vertices[b].x) / 2, z: (vertices[a].z + vertices[b].z) / 2 });
      return true;
    };
    const list: Array<[number, number, number]> = [];
    for (let i = 0; i < triangles.length; i += 3) list.push(turned(triangles[i], triangles[i + 1], triangles[i + 2]));
    for (const [a, b, c] of list) {
      const middle = { x: (vertices[a].x + vertices[b].x + vertices[c].x) / 3, z: (vertices[a].z + vertices[b].z + vertices[c].z) / 3 };
      if (length(a, b) > Math.min(limit(middle), limit(vertices[a]), limit(vertices[b]), limit(vertices[c]))) mark(a, b);
    }
    if (!marked.size) break;
    for (let changed = true; changed; ) {
      changed = false;
      for (const [a, b, c] of list) if ((marked.has(key(b, c)) || marked.has(key(c, a))) && mark(a, b)) changed = true;
    }
    const next: number[] = [];
    for (const [a, b, c] of list) {
      const m = marked.get(key(a, b));
      if (m === undefined) {
        next.push(a, b, c);
        continue;
      }
      // First the longest edge, then the others within the two halves.
      for (const [p, q, r, e] of [[m, b, c, marked.get(key(b, c))], [c, a, m, marked.get(key(c, a))]] as Array<[number, number, number, number | undefined]>) {
        if (e === undefined) next.push(p, q, r);
        else if (p === m) next.push(p, q, e, p, e, r);
        else next.push(p, e, r, e, q, r);
      }
    }
    triangles = next;
  }
  return { vertices, indices: triangles };
}
