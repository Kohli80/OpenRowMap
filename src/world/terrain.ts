import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';

/** Cells per chunk edge; each chunk is one mesh, so off-screen chunks are culled. */
const CHUNK = 64;

// Low-poly palette.
const RIVERBED = new THREE.Color(0x6f6a52);
const MEADOW = new THREE.Color(0x8db25a);
const FIELD = new THREE.Color(0xa5b866);
const FOREST = new THREE.Color(0x3e6a34);
const DARK_FOREST = new THREE.Color(0x2f5530);
const ROCK = new THREE.Color(0x8b8577);

/** Builds the terrain as a group of chunk meshes with vertex colours from height and slope. */
export function buildTerrain(route: LoadedRoute): THREE.Group {
  const { width, height, cellSize, minX, minZ } = route.meta.terrain;
  const h = route.heights;
  const waterLevel = route.path.poseAt(0).y;
  const colors = vertexColours(h, width, height, cellSize, waterLevel);

  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const group = new THREE.Group();
  group.name = 'terrain';

  for (let r0 = 0; r0 < height - 1; r0 += CHUNK) {
    for (let c0 = 0; c0 < width - 1; c0 += CHUNK) {
      const rows = Math.min(CHUNK, height - 1 - r0) + 1;
      const cols = Math.min(CHUNK, width - 1 - c0) + 1;
      const positions = new Float32Array(rows * cols * 3);
      const chunkColours = new Float32Array(rows * cols * 3);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const gi = (r0 + r) * width + (c0 + c);
          const vi = (r * cols + c) * 3;
          positions[vi] = minX + (c0 + c) * cellSize;
          positions[vi + 1] = h[gi];
          positions[vi + 2] = minZ + (r0 + r) * cellSize;
          chunkColours.set(colors.subarray(gi * 3, gi * 3 + 3), vi);
        }
      }
      const index: number[] = [];
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c;
          const b = a + 1;
          const d = a + cols;
          const e = d + 1;
          // Counter-clockwise seen from above (+y), so faces point up.
          index.push(a, d, b, b, d, e);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(chunkColours, 3));
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  return group;
}

function vertexColours(h: Float32Array, width: number, height: number, cell: number, waterLevel: number): Float32Array {
  const out = new Float32Array(width * height * 3);
  const c = new THREE.Color();
  const at = (col: number, row: number) =>
    h[Math.min(height - 1, Math.max(0, row)) * width + Math.min(width - 1, Math.max(0, col))];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const dx = (at(col + 1, row) - at(col - 1, row)) / (2 * cell);
      const dz = (at(col, row + 1) - at(col, row - 1)) / (2 * cell);
      const slope = Math.hypot(dx, dz); // rise per metre
      const above = h[i] - waterLevel;

      if (above < 0) c.copy(RIVERBED);
      else if (slope > 0.9) c.copy(ROCK);
      else if (slope > 0.22) c.copy(above > 200 ? DARK_FOREST : FOREST);
      else if (above < 25) c.copy(MEADOW);
      else c.copy(FIELD).lerp(FOREST, Math.min(1, slope / 0.22) * 0.6);

      // Small per-vertex variation for the low-poly look.
      const n = hash(col, row) * 0.12 - 0.06;
      out[i * 3] = clamp01(c.r + n);
      out[i * 3 + 1] = clamp01(c.g + n);
      out[i * 3 + 2] = clamp01(c.b + n * 0.5);
    }
  }
  return out;
}

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
