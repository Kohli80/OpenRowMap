import * as THREE from 'three';
import type { Steps } from '../breathe';
import { addMeadowDetail } from './meadow';
import type { LoadedRoute } from '../route/route';
import type { RouteMeta } from '../route/routeFormat';

/** Chunks nearer than this to the camera (metres to the chunk's edge) get the full-resolution mesh (G4). */
export const FINE_RANGE = 700;
/** Full-resolution meshes are dropped again beyond this distance. */
export const COARSE_RANGE = 900;
/** Beyond this distance flat ground is drawn with fewer triangles; it returns to the plain coarse mesh THIN_BACK metres nearer. */
export const THIN_RANGE = 2300;
const THIN_BACK = 300;
/** Ground counts as flat when fewer triangles move it by at most this much, metres: about two pixels at THIN_RANGE. */
export const THIN_TOLERANCE = 2.5;
/** In the water's mirror, full-resolution ground is only drawn up to this distance. */
const MIRROR_FINE_RANGE = 300;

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
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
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

/** The same vertices and normals with fewer triangles, for ground far away. */
function thinned(coarse: THREE.BufferGeometry, cells: ChunkCells): THREE.BufferGeometry {
  const positions = coarse.getAttribute('position');
  const far = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(coarse.attributes)) far.setAttribute(name, attribute);
  far.setIndex(thinnedIndex(positions.array, lattice(cells.rows, 2).length, lattice(cells.cols, 2).length, THIN_TOLERANCE));
  far.boundingSphere = coarse.boundingSphere!.clone();
  return far;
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
  coarse: THREE.BufferGeometry;
  /** For ground far away; the coarse one in a city, whose openings for the river it does not know. */
  thin: THREE.BufferGeometry;
  fine: THREE.BufferGeometry | null;
  /** Metres from the camera, and whether that is far enough for `thin`. */
  distance: number;
  far: boolean;
}

/**
 * Builds the terrain as chunk meshes covered with the base orthophoto (design R3).
 * Each chunk has two UV sets: `uv` into the base image and `uv1` into its own detail image,
 * so a detail texture can replace the base one per chunk. Images are not flipped: v grows southwards.
 * Chunks follow the imagery chunks (`ortho.detail.size` metres); far ones use every second vertex (G4), and
 * still further away fewer triangles where the ground is flat.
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

  for (let r0 = 0, row = 0; r0 < height - 1; r0 += cellsPerChunk, row++) {
    for (let c0 = 0, col = 0; c0 < width - 1; c0 += cellsPerChunk, col++) {
      const cells = { r0, c0, rows: Math.min(cellsPerChunk, height - 1 - r0), cols: Math.min(cellsPerChunk, width - 1 - c0) };
      const coarse = chunkGeometry(meta, ortho, h, cells, chunkSize, 2, openBelow);
      const mesh = new THREE.Mesh(coarse, ground);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      const chunk = { key: chunkKey(row, col), row, col, minX: minX + c0 * cellSize, minZ: minZ + r0 * cellSize, size: chunkSize, mesh, covered: [mesh] };
      chunks.push(chunk);
      states.push({ chunk, cells, coarse, thin: quay ? coarse : thinned(coarse, cells), fine: null, distance: 0, far: false });
      yield;
    }
  }
  // Never drawn: lets the shader for detail images be prepared before the first one arrives (warmUp.ts).
  const sample = new THREE.Mesh(states[0].coarse, spare[0]);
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
  const show = (s: ChunkState) => {
    s.chunk.mesh.geometry = s.fine && !(mirrored && s.distance > MIRROR_FINE_RANGE) ? s.fine : s.far ? s.thin : s.coarse;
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
        s.fine = chunkGeometry(meta, ortho, h, s.cells, chunkSize, 1, openBelow);
        built = true;
        fineChunks++;
      } else if (s.fine && d > far) {
        s.fine.dispose();
        s.fine = null;
        fineChunks--;
      }
      s.distance = d;
      s.far = d > (s.far ? THIN_RANGE - THIN_BACK : THIN_RANGE);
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
    setMirrored(on) {
      mirrored = on;
      for (const s of states) if (s.fine) show(s);
    },
    get fineChunks() {
      return fineChunks;
    },
  };
}
