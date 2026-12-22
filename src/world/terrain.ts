import * as THREE from 'three';
import { addMeadowDetail } from './meadow';
import type { LoadedRoute } from '../route/route';

/** Cells per chunk edge; must match CHUNK_CELLS in tools/build-route/build.ts (imagery chunks). */
export const CHUNK = 64;

export interface TerrainChunk {
  key: string;
  row: number;
  col: number;
  minX: number;
  minZ: number;
  /** Chunk edge in metres. */
  size: number;
  mesh: THREE.Mesh;
  material: THREE.MeshLambertMaterial;
}

export interface Terrain {
  group: THREE.Group;
  chunks: TerrainChunk[];
  /** Terrain height at a point (bilinear), metres above sea level. */
  heightAt(x: number, z: number): number;
}

export const chunkKey = (row: number, col: number) => `${row}_${col}`;

/**
 * Builds the terrain as chunk meshes covered with the base orthophoto (design R3).
 * Each chunk has two UV sets: `uv` into the base image and `uv1` into its own detail image,
 * so a detail texture can replace the base one per chunk. Images are not flipped: v grows southwards.
 */
export function buildTerrain(route: LoadedRoute, baseTexture: THREE.Texture | null): Terrain {
  const { width, height, cellSize, minX, minZ } = route.meta.terrain;
  const ortho = route.meta.ortho;
  const h = route.heights;
  const chunkSize = CHUNK * cellSize;

  const group = new THREE.Group();
  group.name = 'terrain';
  const chunks: TerrainChunk[] = [];

  for (let r0 = 0, row = 0; r0 < height - 1; r0 += CHUNK, row++) {
    for (let c0 = 0, col = 0; c0 < width - 1; c0 += CHUNK, col++) {
      const rows = Math.min(CHUNK, height - 1 - r0) + 1;
      const cols = Math.min(CHUNK, width - 1 - c0) + 1;
      const positions = new Float32Array(rows * cols * 3);
      const uvBase = new Float32Array(rows * cols * 2);
      const uvDetail = new Float32Array(rows * cols * 2);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const gi = (r0 + r) * width + (c0 + c);
          const vi = r * cols + c;
          const x = minX + (c0 + c) * cellSize;
          const z = minZ + (r0 + r) * cellSize;
          positions.set([x, h[gi], z], vi * 3);
          uvBase.set([(x - ortho.minX) / ortho.sizeX, (z - ortho.minZ) / ortho.sizeZ], vi * 2);
          uvDetail.set([(c * cellSize) / chunkSize, (r * cellSize) / chunkSize], vi * 2);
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
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvBase, 2));
      geometry.setAttribute('uv1', new THREE.BufferAttribute(uvDetail, 2));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const material = new THREE.MeshLambertMaterial({ map: baseTexture, color: baseTexture ? 0xffffff : 0x7f9a5a });
      addMeadowDetail(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      chunks.push({
        key: chunkKey(row, col),
        row,
        col,
        minX: minX + c0 * cellSize,
        minZ: minZ + r0 * cellSize,
        size: chunkSize,
        mesh,
        material,
      });
    }
  }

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

  return { group, chunks, heightAt };
}
