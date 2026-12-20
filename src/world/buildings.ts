import earcut from 'earcut';
import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import type { Building } from '../route/routeFormat';
import { chunkKey, type Terrain } from './terrain';

/** Plaster colours for walls, picked per building. */
const WALL_COLORS = [0xe8e0d0, 0xd9cdb5, 0xf0ebe0, 0xcfc6b8, 0xe3d3a8, 0xc9b9a0, 0xdcdcd6, 0xb8b0a4, 0xe6d6c0].map(
  (c) => new THREE.Color(c),
);

/** Geometry arrays for one batch of buildings. */
export interface BuildingArrays {
  wallPositions: number[];
  wallNormals: number[];
  wallColors: number[];
  wallIndices: number[];
  roofPositions: number[];
  roofIndices: number[];
}

export function emptyArrays(): BuildingArrays {
  return { wallPositions: [], wallNormals: [], wallColors: [], wallIndices: [], roofPositions: [], roofIndices: [] };
}

function inRing(x: number, z: number, ring: Float32Array): boolean {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = ring[i * 2];
    const az = ring[i * 2 + 1];
    const bx = ring[j * 2];
    const bz = ring[j * 2 + 1];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

/**
 * Appends one building: a wall quad per outline edge from base to top, facing away from
 * the building, and a flat roof triangulated with earcut, facing up (design R4).
 */
export function appendBuilding(b: Building, color: THREE.Color, out: BuildingArrays): void {
  b.rings.forEach((ring, ringIndex) => {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = ring[i * 2];
      const az = ring[i * 2 + 1];
      const bx = ring[((i + 1) % n) * 2];
      const bz = ring[((i + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      // Candidate normal; flip it if it points into the building.
      let nx = (bz - az) / len;
      let nz = -(bx - ax) / len;
      const mx = (ax + bx) / 2 + nx * 0.05;
      const mz = (az + bz) / 2 + nz * 0.05;
      const pointsIntoRing = inRing(mx, mz, ring);
      // Outer ring: outside is away from the building. Holes: the inside of the hole is.
      if (ringIndex === 0 ? pointsIntoRing : !pointsIntoRing) {
        nx = -nx;
        nz = -nz;
      }
      const v = out.wallPositions.length / 3;
      out.wallPositions.push(ax, b.base, az, bx, b.base, bz, bx, b.top, bz, ax, b.top, az);
      for (let k = 0; k < 4; k++) {
        out.wallNormals.push(nx, 0, nz);
        out.wallColors.push(color.r, color.g, color.b);
      }
      // Wind the quad so its front face is on the normal's side.
      const faceNx = -(bz - az); // normal of (a_base, b_base, b_top) is ((b - a) x up) = (-dz, 0, dx)
      const faceNz = bx - ax;
      if (faceNx * nx + faceNz * nz > 0) out.wallIndices.push(v, v + 1, v + 2, v, v + 2, v + 3);
      else out.wallIndices.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
  });

  const flat: number[] = [];
  const holes: number[] = [];
  b.rings.forEach((ring, i) => {
    if (i > 0) holes.push(flat.length / 2);
    for (const value of ring) flat.push(value);
  });
  const tris = earcut(flat, holes, 2);
  const v0 = out.roofPositions.length / 3;
  for (let i = 0; i < flat.length; i += 2) out.roofPositions.push(flat[i], b.top, flat[i + 1]);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, c, d] = [tris[t], tris[t + 1], tris[t + 2]];
    // Up-facing if (c - a) x (d - a) has positive y.
    const y = (flat[c * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[c * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]);
    if (y >= 0) out.roofIndices.push(v0 + a, v0 + c, v0 + d);
    else out.roofIndices.push(v0 + a, v0 + d, v0 + c);
  }
}

/**
 * Builds merged wall and roof meshes per terrain chunk. Roofs use the chunk's terrain
 * material, so they show the orthophoto (and switch to detail imagery with the ground).
 */
export function buildBuildings(route: LoadedRoute, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'buildings';
  if (route.buildings.length === 0) return group;

  const { ortho } = route.meta;
  const chunkSize = terrain.chunks[0].size;
  const byChunk = new Map<string, BuildingArrays>();
  route.buildings.forEach((b, i) => {
    const outer = b.rings[0];
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < outer.length; k += 2) {
      cx += outer[k];
      cz += outer[k + 1];
    }
    cx /= outer.length / 2;
    cz /= outer.length / 2;
    const key = chunkKey(Math.floor((cz - ortho.minZ) / chunkSize), Math.floor((cx - ortho.minX) / chunkSize));
    if (!byChunk.has(key)) byChunk.set(key, emptyArrays());
    appendBuilding(b, WALL_COLORS[(i * 2654435761) % WALL_COLORS.length], byChunk.get(key)!);
  });

  const wallMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const chunk of terrain.chunks) {
    const a = byChunk.get(chunk.key);
    if (!a) continue;

    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(a.wallPositions, 3));
    walls.setAttribute('normal', new THREE.Float32BufferAttribute(a.wallNormals, 3));
    walls.setAttribute('color', new THREE.Float32BufferAttribute(a.wallColors, 3));
    walls.setIndex(a.wallIndices);
    walls.computeBoundingSphere();
    const wallMesh = new THREE.Mesh(walls, wallMaterial);
    wallMesh.matrixAutoUpdate = false;

    const n = a.roofPositions.length / 3;
    const uv = new Float32Array(n * 2);
    const uv1 = new Float32Array(n * 2);
    const normals = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = a.roofPositions[i * 3];
      const z = a.roofPositions[i * 3 + 2];
      uv[i * 2] = (x - ortho.minX) / ortho.sizeX;
      uv[i * 2 + 1] = (z - ortho.minZ) / ortho.sizeZ;
      uv1[i * 2] = (x - chunk.minX) / chunk.size;
      uv1[i * 2 + 1] = (z - chunk.minZ) / chunk.size;
      normals[i * 3 + 1] = 1;
    }
    const roofs = new THREE.BufferGeometry();
    roofs.setAttribute('position', new THREE.Float32BufferAttribute(a.roofPositions, 3));
    roofs.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    roofs.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    roofs.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    roofs.setIndex(a.roofIndices);
    roofs.computeBoundingSphere();
    const roofMesh = new THREE.Mesh(roofs, chunk.material);
    roofMesh.matrixAutoUpdate = false;

    group.add(wallMesh, roofMesh);
  }
  return group;
}
