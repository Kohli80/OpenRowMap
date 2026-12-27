import * as THREE from 'three';

/** Which part of a mesh is drawn: from near the water, in the water's mirror, from high above, or all of it for the shade. */
export type Part = 'low' | 'mirror' | 'high' | 'all';

/** Notes how many entries of the index each part takes; they all start at the front. */
export function setParts(geometry: THREE.BufferGeometry, parts: Record<Part, number>): void {
  geometry.userData.parts = parts;
}

export function drawPart(geometry: THREE.BufferGeometry, part: Part): void {
  const parts = geometry.userData.parts as Record<Part, number> | undefined;
  if (parts) geometry.setDrawRange(0, parts[part]);
}

/**
 * Right-angled triangles over a grid of 2^k cells, as few as an error in height allows (after Evans, Kirkpatrick and
 * Townsend, "Right-Triangulated Irregular Networks", as in Mapbox's Martini).
 */
class RightTriangles {
  private readonly side: number;
  private readonly count: number;
  private readonly parents: number;
  private readonly corners: Uint16Array;

  constructor(private readonly size: number) {
    this.side = size + 1;
    this.count = size * size * 2 - 2;
    this.parents = this.count - size * size;
    this.corners = new Uint16Array(this.count * 4);
    for (let i = 0; i < this.count; i++) {
      let id = i + 2;
      let [ax, ay, bx, by, cx, cy] = [0, 0, 0, 0, 0, 0];
      if (id & 1) bx = by = cx = size;
      else ax = ay = cy = size;
      while ((id >>= 1) > 1) {
        const mx = (ax + bx) >> 1;
        const my = (ay + by) >> 1;
        if (id & 1) [bx, by, ax, ay] = [ax, ay, cx, cy];
        else [ax, ay, bx, by] = [bx, by, cx, cy];
        cx = mx;
        cy = my;
      }
      this.corners.set([ax, ay, bx, by], i * 4);
    }
  }

  /** For each vertex, by how much the ground would be off without it and all finer ones; without end for those in `keep`. */
  errors(heightOf: (v: number) => number, keep: Uint8Array): Float32Array {
    const { side: n, corners: c } = this;
    const e = new Float32Array(n * n);
    for (let i = 0; i < keep.length; i++) if (keep[i]) e[i] = Infinity;
    for (let i = this.count - 1; i >= 0; i--) {
      const [ax, ay, bx, by] = [c[i * 4], c[i * 4 + 1], c[i * 4 + 2], c[i * 4 + 3]];
      const mx = (ax + bx) >> 1;
      const my = (ay + by) >> 1;
      const cx = mx + my - ay;
      const cy = my + ax - mx;
      const m = my * n + mx;
      e[m] = Math.max(e[m], Math.abs((heightOf(ay * n + ax) + heightOf(by * n + bx)) / 2 - heightOf(m)));
      if (i < this.parents) e[m] = Math.max(e[m], e[((ay + cy) >> 1) * n + ((ax + cx) >> 1)], e[((by + cy) >> 1) * n + ((bx + cx) >> 1)]);
    }
    return e;
  }

  triangles(errors: Float32Array, tolerance: number): number[] {
    const { side: n, size: s } = this;
    const out: number[] = [];
    const split = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
      const mx = (ax + bx) >> 1;
      const my = (ay + by) >> 1;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * n + mx] > tolerance) {
        split(cx, cy, ax, ay, mx, my);
        split(bx, by, cx, cy, mx, my);
      } else out.push(ay * n + ax, by * n + bx, cy * n + cx);
    };
    split(0, 0, s, s, s, 0);
    split(s, s, 0, 0, 0, s);
    return out;
  }
}

const grids = new Map<number, RightTriangles>();

/** How a cell of the grid may be drawn: as part of larger triangles, only as it is, or not at all. */
export const CELL = { FREE: 0, FIXED: 1, OPEN: 2 } as const;

/**
 * Triangle lists for the ground of a chunk with `side` × `side` vertices (2^k + 1), one for each of `tolerances`: the
 * most by which the ground may be off, metres. Vertices on the border stay in use, so no cracks open to other chunks.
 */
export function thinGround(positions: ArrayLike<number>, side: number, tolerances: readonly number[], cells?: Uint8Array): number[][] {
  let grid = grids.get(side);
  if (!grid) grids.set(side, (grid = new RightTriangles(side - 1)));
  const keep = new Uint8Array(side * side);
  for (let i = 0; i < side; i++) keep[i] = keep[(side - 1) * side + i] = keep[i * side] = keep[i * side + side - 1] = 1;
  if (cells) {
    // With all four corners in use, a cell is always drawn as two triangles of its own.
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === CELL.FREE) continue;
      const a = Math.floor(i / (side - 1)) * side + (i % (side - 1));
      keep[a] = keep[a + 1] = keep[a + side] = keep[a + side + 1] = 1;
    }
  }
  const errors = grid.errors((v) => positions[v * 3 + 1], keep);
  return tolerances.map((tolerance) => {
    const list = grid.triangles(errors, tolerance);
    if (!cells) return list;
    const out: number[] = [];
    const done = new Uint8Array(cells.length);
    for (let t = 0; t < list.length; t += 3) {
      const [u, v, w] = [list[t], list[t + 1], list[t + 2]];
      const [cu, cv, cw] = [u % side, v % side, w % side];
      const c = Math.min(cu, cv, cw);
      const low = Math.min(u, v, w);
      const r = Math.floor(low / side);
      const cell = r * (side - 1) + c;
      const single = Math.max(cu, cv, cw) - c === 1 && Math.floor(Math.max(u, v, w) / side) - r === 1;
      if (!single || cells[cell] === CELL.FREE) out.push(u, v, w);
      else if (cells[cell] === CELL.FIXED && !done[cell]) {
        // Split along the same diagonal as the full grid, so things stand on the ground as before.
        const a = r * side + c;
        out.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
        done[cell] = 1;
      }
    }
    return out;
  });
}

/** Whether `thinGround` can work on a chunk of this many cells. */
export const thinnable = (rows: number, cols: number) => rows === cols && rows >= 2 && (rows & (rows - 1)) === 0;

/** Order in which the ground lies in a mesh: seen from the river, seen only from high above, river bed. */
export const GROUND = { SEEN: 0, HIDDEN: 1, BED: 2 } as const;

/**
 * Puts the triangles of a grid with `cols` vertices per row into the order of `GROUND`. A triangle belongs to the first
 * kind that one of its cells has. Returns the list and how much of it to draw from near the water and from high above.
 */
export function sortGround(index: ArrayLike<number>, cols: number, kindOf: (row: number, col: number) => number): { index: number[]; low: number; high: number } {
  const lists: number[][] = [[], [], []];
  for (let t = 0; t < index.length; t += 3) {
    const [u, v, w] = [index[t], index[t + 1], index[t + 2]];
    const [cu, cv, cw] = [u % cols, v % cols, w % cols];
    const [c0, c1] = [Math.min(cu, cv, cw), Math.max(cu, cv, cw)];
    const [r0, r1] = [Math.floor(Math.min(u, v, w) / cols), Math.floor(Math.max(u, v, w) / cols)];
    let kind: number = GROUND.BED;
    for (let r = r0; r < r1 && kind > 0; r++) for (let c = c0; c < c1 && kind > 0; c++) kind = Math.min(kind, kindOf(r, c));
    lists[kind].push(u, v, w);
  }
  return { index: lists[0].concat(lists[1], lists[2]), low: lists[0].length, high: lists[0].length + lists[1].length };
}
