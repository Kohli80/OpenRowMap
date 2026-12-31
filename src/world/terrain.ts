import * as THREE from 'three';
import type { Steps } from '../breathe';
import { addMeadowDetail } from './meadow';
import { CELL, GROUND, drawPart, setParts, sortGround, thinGround, thinnable, type Part } from './groundMesh';
import { streetWidth } from '../route/bridgeUse';
import type { LoadedRoute } from '../route/route';
import type { RouteMeta } from '../route/routeFormat';

/** Chunks nearer than this to the camera (metres to the chunk's edge) get the full-resolution mesh (G4). */
export const FINE_RANGE = 700;
/** Full-resolution meshes are dropped again beyond this distance. */
export const COARSE_RANGE = 900;
/**
 * Ground is drawn with only as many triangles as its shape needs: from `from` metres on it may be off by `off` metres,
 * less than a pixel. A chunk returns to the finer list when it is THIN_BACK of the distance nearer.
 */
export const THIN_LEVELS = [
  { from: 0, off: 0.5 },
  { from: 1800, off: 1.2 },
  { from: 4500, off: 3 },
] as const;
const THIN_BACK = 0.9;
/** The same for the full-resolution mesh near the boat; at the shore and under streets it stays as it is. */
export const FINE_TOLERANCE = 0.1;
/** … and so do cells that bend by more than this across their middle, metres. */
const FINE_BEND = 0.3;
/** Cells from the water's edge in which nothing is left out. */
const SHORE_CELLS = 2;
/** In the water's mirror, full-resolution ground is only drawn up to this distance … */
const MIRROR_FINE_RANGE = 150;
/** … and from this one on two steps coarser instead of one. The last step, off by so many metres, serves the mirror alone. */
const MIRROR_COARSE_RANGE = 600;
const MIRROR_OFF = 6;
const OFFS = [...THIN_LEVELS.map((l) => l.off), MIRROR_OFF];

export interface TerrainChunk {
  key: string;
  row: number;
  col: number;
  minX: number;
  minZ: number;
  /** Chunk edge in metres. */
  size: number;
  mesh: THREE.Mesh;
  /** Everything covered with the chunk's picture: the ground and the roofs on it. */
  covered: THREE.Mesh[];
}

export interface Terrain {
  group: THREE.Group;
  chunks: TerrainChunk[];
  /** Shows the base image; shared by all chunks without a detail image, because every material costs time in every pass. */
  ground: THREE.MeshLambertMaterial;
  /** Covers a chunk with its detail image, or with the base image again. */
  setPicture(chunk: TerrainChunk, picture: THREE.Texture | null): void;
  /** Terrain height at a point (full resolution, same triangles as the mesh), metres above sea level. */
  heightAt(x: number, z: number): number;
  /** Switches chunks near the camera to the full-resolution mesh and far ones back (G4). */
  update(cameraX: number, cameraZ: number): void;
  /** What of the ground is drawn: 'low' leaves out what cannot be seen from the river. */
  setPart(part: Part): void;
  /** Call before and after drawing the water's mirror image, which needs no full-resolution ground except close by. */
  setMirrored(on: boolean): void;
  /** Chunks drawn with the full-resolution mesh. */
  readonly fineChunks: number;
}

export const chunkKey = (row: number, col: number) => `${row}_${col}`;

/** Vertex indices 0, step, 2·step, … along an edge of `n` cells, always including `n`. */
export function lattice(n: number, step: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(i);
  out.push(n);
  return out;
}

/** The part of the height grid a chunk covers: cells [c0, c0 + cols] x [r0, r0 + rows]. */
export interface ChunkCells {
  r0: number;
  c0: number;
  rows: number;
  cols: number;
}

/**
 * Builds the geometry of one chunk. `step` 1 is the full grid, 2 every second vertex.
 * With step 1, the vertices on the chunk's edges between two even vertices take the mean of those two,
 * so the edge is the same straight line as in a step-2 neighbour and no cracks open (G4).
 */
export function chunkGeometry(
  terrain: RouteMeta['terrain'],
  ortho: RouteMeta['ortho'],
  heights: Float32Array,
  cells: ChunkCells,
  chunkSize: number,
  step: 1 | 2,
  /** Leaves out the cells that slope from the land into water with its bed below this height; a quay covers them. */
  openBelow = -Infinity,
): THREE.BufferGeometry {
  const { width, cellSize, minX, minZ } = terrain;
  const { r0, c0 } = cells;
  const rs = lattice(cells.rows, step);
  const cs = lattice(cells.cols, step);
  const rows = rs.length;
  const cols = cs.length;
  const positions = new Float32Array(rows * cols * 3);
  const uvBase = new Float32Array(rows * cols * 2);
  const uvDetail = new Float32Array(rows * cols * 2);
  const at = (r: number, c: number) => heights[(r0 + r) * width + c0 + c];
  for (let j = 0; j < rows; j++) {
    const r = rs[j];
    for (let i = 0; i < cols; i++) {
      const c = cs[i];
      let y = at(r, c);
      if (step === 1) {
        // Odd vertices on an edge, between two even ones: on the coarse neighbour's straight edge.
        const onRowEdge = r === 0 || r === cells.rows;
        const onColEdge = c === 0 || c === cells.cols;
        if (onRowEdge && c % 2 === 1 && c < cells.cols) y = (at(r, c - 1) + at(r, c + 1)) / 2;
        else if (onColEdge && r % 2 === 1 && r < cells.rows) y = (at(r - 1, c) + at(r + 1, c)) / 2;
      }
      const vi = j * cols + i;
      const x = minX + (c0 + c) * cellSize;
      const z = minZ + (r0 + r) * cellSize;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;
      uvBase[vi * 2] = (x - ortho.minX) / ortho.sizeX;
      uvBase[vi * 2 + 1] = (z - ortho.minZ) / ortho.sizeZ;
      uvDetail[vi * 2] = (c * cellSize) / chunkSize;
      uvDetail[vi * 2 + 1] = (r * cellSize) / chunkSize;
    }
  }
  const full = new (rows * cols > 65535 ? Uint32Array : Uint16Array)((rows - 1) * (cols - 1) * 6);
  let k = 0;
  const wet = (v: number) => positions[v * 3 + 1] < openBelow;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      const n = +wet(a) + +wet(b) + +wet(d) + +wet(e);
      if (n > 0 && n < 4) continue;
      // Counter-clockwise seen from above (+y), so faces point up.
      full[k++] = a;
      full[k++] = d;
      full[k++] = b;
      full[k++] = b;
      full[k++] = d;
      full[k++] = e;
    }
  }
  const index = k < full.length ? full.slice(0, k) : full;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvBase, 2));
  geometry.setAttribute('uv1', new THREE.BufferAttribute(uvDetail, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  if (cells.rows % step === 0 && cells.cols % step === 0) geometry.setAttribute('normal', new THREE.BufferAttribute(gridNormals(positions, rows, cols, cellSize * step, openBelow), 3));
  else geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** The same as `computeVertexNormals`, but straight from the even grid and so in a quarter of the time. */
function gridNormals(positions: Float32Array, rows: number, cols: number, edge: number, openBelow: number): Float32Array {
  const n = new Float32Array(rows * cols * 3);
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const v = (j * cols + i) * 3;
      const w = v + cols * 3;
      const [a, b, d, e] = [positions[v + 1], positions[v + 4], positions[w + 1], positions[w + 4]];
      const wet = +(a < openBelow) + +(b < openBelow) + +(d < openBelow) + +(e < openBelow);
      if (wet > 0 && wet < 4) continue;
      // Slopes of the triangles (a, d, b) and (b, d, e).
      const [x1, z1, x2, z2] = [a - b, a - d, d - e, b - e];
      n[v] += x1;
      n[v + 1] += edge;
      n[v + 2] += z1;
      for (const o of [v + 3, w]) {
        n[o] += x1 + x2;
        n[o + 1] += 2 * edge;
        n[o + 2] += z1 + z2;
      }
      n[w + 3] += x2;
      n[w + 4] += edge;
      n[w + 5] += z2;
    }
  }
  for (let v = 0; v < n.length; v += 3) {
    const l = 1 / (Math.hypot(n[v], n[v + 1], n[v + 2]) || 1);
    n[v] *= l;
    n[v + 1] *= l;
    n[v + 2] *= l;
  }
  return n;
}

/**
 * Triangles of a grid of `rows` × `cols` vertices, in which four cells become one where that moves the ground by at
 * most `tolerance` metres. All vertices on the border of the grid and next to finer cells stay in use, so no cracks open.
 */
export function thinnedIndex(positions: ArrayLike<number>, rows: number, cols: number, tolerance: number): number[] {
  const blockRows = (rows - 1) >> 1;
  const blockCols = (cols - 1) >> 1;
  const at = (r: number, c: number) => r * cols + c;
  const y = (v: number) => positions[v * 3 + 1];
  const flat = new Uint8Array(blockRows * blockCols);
  for (let j = 0; j < blockRows; j++) {
    for (let i = 0; i < blockCols; i++) {
      const [r, c] = [j * 2, i * 2];
      const [a, b, d, e, m] = [at(r, c), at(r, c + 2), at(r + 2, c), at(r + 2, c + 2), at(r + 1, c + 1)];
      // The last cells of the terrain may be narrower than the others.
      const tx = (positions[m * 3] - positions[a * 3]) / (positions[b * 3] - positions[a * 3]);
      const tz = (positions[m * 3 + 2] - positions[a * 3 + 2]) / (positions[d * 3 + 2] - positions[a * 3 + 2]);
      // Same split as below: triangles (a, d, b) and (b, d, e).
      const middle = tx + tz <= 1 ? y(a) + (y(b) - y(a)) * tx + (y(d) - y(a)) * tz : y(e) + (y(d) - y(e)) * (1 - tx) + (y(b) - y(e)) * (1 - tz);
      const off = Math.max(
        Math.abs(middle - y(m)),
        Math.abs(y(a) + (y(b) - y(a)) * tx - y(at(r, c + 1))),
        Math.abs(y(d) + (y(e) - y(d)) * tx - y(at(r + 2, c + 1))),
        Math.abs(y(a) + (y(d) - y(a)) * tz - y(at(r + 1, c))),
        Math.abs(y(b) + (y(e) - y(b)) * tz - y(at(r + 1, c + 2))),
      );
      if (off <= tolerance) flat[j * blockCols + i] = 1;
    }
  }
  const merged = (j: number, i: number) => j >= 0 && i >= 0 && j < blockRows && i < blockCols && flat[j * blockCols + i] === 1;
  const out: number[] = [];
  // Counter-clockwise seen from above (+y), so faces point up.
  const cell = (a: number, b: number, d: number, e: number) => out.push(a, d, b, b, d, e);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) if (!merged(r >> 1, c >> 1)) cell(at(r, c), at(r, c + 1), at(r + 1, c), at(r + 1, c + 1));
  }
  for (let j = 0; j < blockRows; j++) {
    for (let i = 0; i < blockCols; i++) {
      if (!merged(j, i)) continue;
      const [r, c] = [j * 2, i * 2];
      // The corners, and between them the vertices that a finer neighbour or another chunk uses.
      const ring = [at(r, c)];
      if (!merged(j, i - 1)) ring.push(at(r + 1, c));
      ring.push(at(r + 2, c));
      if (!merged(j + 1, i)) ring.push(at(r + 2, c + 1));
      ring.push(at(r + 2, c + 2));
      if (!merged(j, i + 1)) ring.push(at(r + 1, c + 2));
      ring.push(at(r, c + 2));
      if (!merged(j - 1, i)) ring.push(at(r, c + 1));
      if (ring.length === 4) cell(ring[0], ring[3], ring[1], ring[2]);
      else ring.forEach((v, k) => out.push(at(r + 1, c + 1), v, ring[(k + 1) % ring.length]));
    }
  }
  return out;
}

/** The same vertices and normals with other triangles. */
function sharing(from: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(from.attributes)) geometry.setAttribute(name, attribute);
  geometry.boundingSphere = from.boundingSphere!.clone();
  return geometry;
}

/** Cells between land and the river bed, which a quay covers (see `chunkGeometry`). */
function openCells(positions: ArrayLike<number>, side: number, openBelow: number, cells: Uint8Array): void {
  const wet = (v: number) => +(positions[v * 3 + 1] < openBelow);
  for (let r = 0; r < side - 1; r++) {
    for (let c = 0; c < side - 1; c++) {
      const a = r * side + c;
      const n = wet(a) + wet(a + 1) + wet(a + side) + wet(a + side + 1);
      if (n > 0 && n < 4) cells[r * (side - 1) + c] = CELL.OPEN;
    }
  }
}

/** Cells of the height grid that must stay as they are: at the shore in every mesh, under streets in the full-resolution one. */
function fixedCells(route: LoadedRoute): { shore: Uint8Array; fine: Uint8Array } {
  const { width, height, cellSize, minX, minZ } = route.meta.terrain;
  const [w, d] = [width - 1, height - 1];
  let out = new Uint8Array(w * d);
  const mark = (r0: number, r1: number, c0: number, c1: number) => {
    for (let r = Math.max(0, r0); r <= Math.min(d - 1, r1); r++) out.fill(CELL.FIXED, r * w + Math.max(0, c0), r * w + Math.min(w - 1, c1) + 1);
  };
  const bed = route.seen?.bed;
  if (bed) for (let i = 0; i < bed.length; i++) {
    // Cells in the middle of the river have nothing but water around them.
    if (!bed[i] || (bed[i - 1] && bed[i + 1] && bed[i - w] && bed[i + w])) continue;
    const [r, c] = [Math.floor(i / w), i % w];
    mark(r - SHORE_CELLS, r + SHORE_CELLS, c - SHORE_CELLS, c + SHORE_CELLS);
  }
  const shore = out;
  out = shore.slice();
  for (const s of route.streets) {
    const reach = streetWidth(s) / 2 + 2;
    for (let k = 1; k < s.points.length; k++) {
      const [[ax, az], [bx, bz]] = [s.points[k - 1], s.points[k]];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (cellSize / 2)));
      for (let i = 0; i <= steps; i++) {
        const x = ax + ((bx - ax) * i) / steps - minX;
        const z = az + ((bz - az) * i) / steps - minZ;
        mark(Math.floor((z - reach) / cellSize), Math.floor((z + reach) / cellSize), Math.floor((x - reach) / cellSize), Math.floor((x + reach) / cellSize));
      }
    }
  }
  return { shore, fine: out };
}

/** Terrain below the lowest water is river bed. */
function quayOpening(water: Float32Array): number {
  let level = Infinity;
  for (let i = 1; i < water.length; i += 3) level = Math.min(level, water[i]);
  return level;
}

interface ChunkState {
  chunk: TerrainChunk;
  cells: ChunkCells;
  /** One for each of THIN_LEVELS. */
  coarse: THREE.BufferGeometry[];
  fine: THREE.BufferGeometry | null;
  /** Metres from the camera, and which of THIN_LEVELS that asks for. */
  distance: number;
  level: number;
}

/**
 * Builds the terrain as chunk meshes covered with the base orthophoto (design R3).
 * Each chunk has two UV sets: `uv` into the base image and `uv1` into its own detail image,
 * so a detail texture can replace the base one per chunk. Images are not flipped: v grows southwards.
 * Chunks follow the imagery chunks (`ortho.detail.size` metres); far ones use every second vertex (G4), and the
 * further away, the fewer triangles where the ground is even (groundMesh.ts).
 */
export function* buildTerrain(route: LoadedRoute, baseTexture: THREE.Texture | null): Steps<Terrain> {
  const meta = route.meta.terrain;
  const { width, height, cellSize, minX, minZ } = meta;
  const ortho = route.meta.ortho;
  const h = route.heights;
  const chunkSize = ortho.detail.size;
  const quay = route.meta.banks?.kind === 'quay';
  const rock = route.meta.banks?.kind === 'rock';
  // Among mountains the banks rise so high that coarse ground shows from further away.
  const [near, far] = rock ? [1500, 1800] : [FINE_RANGE, COARSE_RANGE];
  const openBelow = quay ? quayOpening(route.water.positions) : undefined;
  const cellsPerChunk = Math.round(chunkSize / cellSize);

  const group = new THREE.Group();
  group.name = 'terrain';
  const chunks: TerrainChunk[] = [];
  const states: ChunkState[] = [];

  const newMaterial = (map: THREE.Texture | null) => {
    const material = new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : 0x7f9a5a });
    // A photo already shows the shadows on the ground; the build has darkened it under crowns and beside walls.
    if (rock) material.defines = { ...material.defines, FJORD_ROCK: '' };
    else if (!quay) material.defines = { ...material.defines, SHADE_PHOTO: '' };
    addMeadowDetail(material);
    return material;
  };
  const ground = newMaterial(baseTexture);
  // Materials for detail images, used again and again: a new one would have to look up its shader.
  const placeholder = new THREE.DataTexture(new Uint8Array([127, 154, 90, 255]), 1, 1);
  placeholder.colorSpace = THREE.SRGBColorSpace;
  placeholder.channel = 1;
  placeholder.needsUpdate = true;
  const spare = [newMaterial(placeholder)];
  const pictured = new Map<TerrainChunk, THREE.MeshLambertMaterial>();

  const { seen } = route;
  const fixed = fixedCells(route);
  /** Gives a geometry its triangles, those that are often left out last. */
  const order = (geometry: THREE.BufferGeometry, index: ArrayLike<number>, { r0, c0, rows, cols }: ChunkCells, step: 1 | 2) => {
    const kind = (r: number, c: number) => {
      const i = r * (width - 1) + c;
      return !seen || seen.ground[i] ? GROUND.SEEN : seen.bed[i] ? GROUND.BED : GROUND.HIDDEN;
    };
    const sorted = sortGround(index, lattice(cols, step).length, (r, c) => {
      const [y, x] = [r0 + r * step, c0 + c * step];
      if (step === 1) return kind(y, x);
      const [y1, x1] = [Math.min(y + 1, r0 + rows - 1), Math.min(x + 1, c0 + cols - 1)];
      return Math.min(kind(y, x), kind(y, x1), kind(y1, x), kind(y1, x1));
    });
    geometry.setIndex(sorted.index);
    setParts(geometry, { low: sorted.low, mirror: sorted.low, high: sorted.high, all: sorted.index.length });
    return geometry;
  };
  const coarseLevels = (cells: ChunkCells): THREE.BufferGeometry[] => {
    const plain = chunkGeometry(meta, ortho, h, cells, chunkSize, 2, openBelow);
    const positions = plain.getAttribute('position').array;
    let lists: ArrayLike<number>[];
    if (thinnable(cells.rows, cells.cols)) {
      const side = cells.rows / 2 + 1;
      const own = new Uint8Array((side - 1) ** 2);
      // The shoreline stays exactly where it is.
      for (let i = 0; i < own.length; i++) {
        const q = (cells.r0 + Math.floor(i / (side - 1)) * 2) * (width - 1) + cells.c0 + (i % (side - 1)) * 2;
        if (fixed.shore[q] || fixed.shore[q + 1] || fixed.shore[q + width - 1] || fixed.shore[q + width]) own[i] = CELL.FIXED;
      }
      if (openBelow !== undefined) openCells(positions, side, openBelow, own);
      lists = thinGround(positions, side, OFFS, own);
    } else {
      // At the edge of the terrain; the simpler way does not know the openings of a quay.
      const all = plain.index!.array;
      lists = OFFS.map((off, i) => (i === 0 || quay ? all : thinnedIndex(positions, lattice(cells.rows, 2).length, lattice(cells.cols, 2).length, off)));
    }
    return lists.map((index) => order(sharing(plain), index, cells, 2));
  };
  const fineMesh = (cells: ChunkCells): THREE.BufferGeometry => {
    const full = chunkGeometry(meta, ortho, h, cells, chunkSize, 1, openBelow);
    if (!seen || !thinnable(cells.rows, cells.cols)) return order(full, full.index!.array, cells, 1);
    const side = cells.rows + 1;
    const positions = full.getAttribute('position').array;
    const own = new Uint8Array(cells.rows * cells.cols);
    for (let r = 0; r < cells.rows; r++) {
      for (let c = 0; c < cells.cols; c++) {
        const v = (r * side + c) * 3 + 1;
        const bend = Math.abs(positions[v] + positions[v + side * 3 + 3] - positions[v + 3] - positions[v + side * 3]) / 2;
        if (bend > FINE_BEND || fixed.fine[(cells.r0 + r) * (width - 1) + cells.c0 + c]) own[r * cells.cols + c] = CELL.FIXED;
      }
    }
    if (openBelow !== undefined) openCells(positions, side, openBelow, own);
    return order(full, thinGround(positions, side, [FINE_TOLERANCE], own)[0], cells, 1);
  };

  for (let r0 = 0, row = 0; r0 < height - 1; r0 += cellsPerChunk, row++) {
    for (let c0 = 0, col = 0; c0 < width - 1; c0 += cellsPerChunk, col++) {
      const cells = { r0, c0, rows: Math.min(cellsPerChunk, height - 1 - r0), cols: Math.min(cellsPerChunk, width - 1 - c0) };
      const coarse = coarseLevels(cells);
      const mesh = new THREE.Mesh(coarse[0], ground);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      const chunk = { key: chunkKey(row, col), row, col, minX: minX + c0 * cellSize, minZ: minZ + r0 * cellSize, size: chunkSize, mesh, covered: [mesh] };
      chunks.push(chunk);
      states.push({ chunk, cells, coarse, fine: null, distance: 0, level: 0 });
      yield;
    }
  }
  // Never drawn: lets the shader for detail images be prepared before the first one arrives (warmUp.ts).
  const sample = new THREE.Mesh(states[0].coarse[0], spare[0]);
  sample.visible = false;
  group.add(sample);

  const setPicture = (chunk: TerrainChunk, picture: THREE.Texture | null) => {
    const before = pictured.get(chunk);
    if (before && !picture) {
      pictured.delete(chunk);
      spare.push(before);
    }
    const material = picture ? (before ?? spare.pop() ?? newMaterial(picture)) : ground;
    if (picture) {
      material.map = picture;
      pictured.set(chunk, material);
    }
    for (const mesh of chunk.covered) mesh.material = material;
  };

  const heightAt = (x: number, z: number): number => {
    const fc = Math.min(width - 1.0001, Math.max(0, (x - minX) / cellSize));
    const fr = Math.min(height - 1.0001, Math.max(0, (z - minZ) / cellSize));
    const c = Math.floor(fc);
    const r = Math.floor(fr);
    const tx = fc - c;
    const tz = fr - r;
    const a = h[r * width + c];
    const b = h[r * width + c + 1];
    const d = h[(r + 1) * width + c];
    const e = h[(r + 1) * width + c + 1];
    // Same split as the mesh: triangles (a, d, b) and (b, d, e), diagonal from b to d.
    if (tx + tz <= 1) return a + (b - a) * tx + (d - a) * tz;
    return e + (d - e) * (1 - tx) + (b - e) * (1 - tz);
  };

  let fineChunks = 0;
  let mirrored = false;
  let part: Part = 'all';
  const show = (s: ChunkState) => {
    const { mesh } = s.chunk;
    if (s.fine && !(mirrored && s.distance > MIRROR_FINE_RANGE)) mesh.geometry = s.fine;
    // The waves hide more than less detail does.
    else mesh.geometry = s.coarse[mirrored ? Math.min(s.level + (s.distance > MIRROR_COARSE_RANGE ? 2 : 1), OFFS.length - 1) : s.level];
    drawPart(mesh.geometry, part);
    mesh.visible = mesh.geometry.drawRange.count > 0;
  };
  const update = (x: number, z: number) => {
    let built = false;
    for (const s of states) {
      const { chunk } = s;
      const dx = Math.max(chunk.minX - x, 0, x - (chunk.minX + chunk.size));
      const dz = Math.max(chunk.minZ - z, 0, z - (chunk.minZ + chunk.size));
      const d = Math.hypot(dx, dz);
      if (!s.fine && d < near && !built) {
        // At most one new mesh per frame, so crossing into a new chunk does not stall a frame.
        s.fine = fineMesh(s.cells);
        built = true;
        fineChunks++;
      } else if (s.fine && d > far) {
        s.fine.dispose();
        s.fine = null;
        fineChunks--;
      }
      s.distance = d;
      let level = 0;
      while (level + 1 < THIN_LEVELS.length && d > THIN_LEVELS[level + 1].from * (s.level > level ? THIN_BACK : 1)) level++;
      s.level = level;
      // Near ground first: it hides what lies behind it. After the water (0) and before the sky (1).
      chunk.mesh.renderOrder = 0.5 + d * 1e-6;
      show(s);
    }
  };

  return {
    group,
    chunks,
    ground,
    setPicture,
    heightAt,
    update,
    setPart(next) {
      if (next === part) return;
      part = next;
      states.forEach(show);
    },
    setMirrored(on) {
      mirrored = on;
      states.forEach(show);
    },
    get fineChunks() {
      return fineChunks;
    },
  };
}
