import earcut from 'earcut';
import * as THREE from 'three';
import type { Steps } from '../breathe';
import type { LoadedRoute } from '../route/route';
import { minAreaRect, ringArea, type Rect } from '../route/footprint';
import { BUILDING_KINDS, type Building } from '../route/routeFormat';
import { createFacadeMaterial } from './facade';
import { fineDetail } from './fineDetail';
import { Mesher } from './mesher';
import { appendRoofDetails } from './roofDetails';
import { drawPart, setParts, type Part } from './groundMesh';
import { MAX_GROUND_RANGE } from '../route/seen';
import { SURFACE, addSurfaces } from './surfaces';
import { appendWallDetails } from './wallDetails';
import { chunkKey, type Terrain } from './terrain';

/** Wall colours the route tool gives houses in Austria without a colour in the map data (PLASTER in lib/buildings.ts). */
const PLASTER = new Set([0xe8e0d0, 0xd9cdb5, 0xf0ebe0, 0xcfc6b8, 0xe3d3a8, 0xc9b9a0, 0xdcdcd6, 0xb8b0a4, 0xe6d6c0, 0xeadcc4]);
/** Plaster as painted along the Danube: whites and creams, many yellows, some pink, green and light blue. */
const PAINTS = [0xf2ede0, 0xe9d08e, 0xf0e2b4, 0xe4bfa0, 0xefe9dd, 0xc9d2b4, 0xe8d9b8, 0xe6c879, 0xdcc3b4, 0xc8d0d2, 0xf4efe4, 0xe0b48c];

/** Colour of a building's walls. */
export function wallPaint(b: Building): THREE.Color {
  const known = b.kind === 'industrial' || !PLASTER.has(b.color);
  const at = Math.abs(Math.round(b.rings[0][0] * 7.3 + b.rings[0][1] * 3.1));
  if (known) return new THREE.Color(b.color);
  const paint = new THREE.Color(PAINTS[at % PAINTS.length]);
  // Tall blocks are painted paler than houses.
  return b.top - b.base > 16 ? paint.lerp(new THREE.Color(0xe4ded0), 0.6) : paint;
}

/** Geometry arrays for one batch of buildings. */
export interface BuildingArrays {
  wallPositions: number[];
  wallNormals: number[];
  wallColors: number[];
  /** Per wall vertex: metres along the wall, metres above the building's ground (D4). */
  wallUV: number[];
  /** Per wall vertex: storey height, kind + seed (kind code plus 0.9 x seed), wall length, wall height (D4). */
  wallFacade: number[];
  /** Per wall vertex: 1 if the wall's start / end corner is an inside corner (D5). */
  wallCorner: number[];
  wallIndices: number[];
  roofPositions: number[];
  roofNormals: number[];
  roofIndices: number[];
  /** Per roof vertex, only where buildings have a colour for their roof. */
  roofColors: number[];
}

export function emptyArrays(): BuildingArrays {
  return { wallPositions: [], wallNormals: [], wallColors: [], wallUV: [], wallFacade: [], wallCorner: [], wallIndices: [], roofPositions: [], roofNormals: [], roofIndices: [], roofColors: [] };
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
 * Inside corners of a ring (D5): true where the walls meet at an angle that opens towards the
 * air, so light reaches it from less of the sky. For a hole (courtyard) the outside is inside
 * the ring, so its convex corners are the inside corners.
 */
export function concaveCorners(ring: ArrayLike<number>, isHole: boolean): boolean[] {
  const n = ring.length / 2;
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
  const sign = Math.sign(area) || 1;
  const out: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const q = (i + 1) % n;
    const e1x = ring[i * 2] - ring[p * 2];
    const e1z = ring[i * 2 + 1] - ring[p * 2 + 1];
    const e2x = ring[q * 2] - ring[i * 2];
    const e2z = ring[q * 2 + 1] - ring[i * 2 + 1];
    const len = Math.hypot(e1x, e1z) * Math.hypot(e2x, e2z);
    const turn = len > 0 ? ((e1x * e2z - e1z * e2x) / len) * sign : 0;
    out.push(isHole ? turn > 0.1 : turn < -0.1);
  }
  return out;
}

/** Per-building facade values shared by all its walls (D4). */
export function facadeOf(b: Building): { ground: number; storey: number; kindSeed: number; wallHeight: number } {
  const ground = b.base + 1;
  const wallHeight = Math.max(0.5, b.top - b.roofHeight - ground);
  // The tagged storeys may not fit the measured height; storeys far from 3-4 m look wrong.
  let levels = Math.max(1, b.levels);
  if (wallHeight / levels > 4.4) levels = Math.max(1, Math.round(wallHeight / 3.4));
  const storey = Math.max(2, wallHeight / levels);
  // Deterministic seed from the first corner, in [0, 1).
  const h = Math.sin(b.rings[0][0] * 12.9898 + b.rings[0][1] * 78.233) * 43758.5453;
  const seed = h - Math.floor(h);
  return { ground, storey, kindSeed: BUILDING_KINDS.indexOf(b.kind) + 0.9 * seed, wallHeight };
}
/**
 * Appends one building: a wall quad per outline edge from base to the eaves, facing away from
 * the building, and a flat roof triangulated with earcut or a pitched roof (design R4,
 * add-realistic-buildings D3).
 */
export function appendBuilding(b: Building, color: THREE.Color, out: BuildingArrays): void {
  const eave = b.top - b.roofHeight;
  const f = facadeOf(b);
  b.rings.forEach((ring, ringIndex) => {
    const n = ring.length / 2;
    const concave = concaveCorners(ring, ringIndex > 0);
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
      out.wallPositions.push(ax, b.base, az, bx, b.base, bz, bx, eave, bz, ax, eave, az);
      for (let k = 0; k < 4; k++) {
        out.wallNormals.push(nx, 0, nz);
        out.wallColors.push(color.r, color.g, color.b);
        out.wallFacade.push(f.storey, f.kindSeed, len, f.wallHeight);
        out.wallCorner.push(concave[i] ? 1 : 0, concave[(i + 1) % n] ? 1 : 0);
      }
      out.wallUV.push(0, b.base - f.ground, len, b.base - f.ground, len, eave - f.ground, 0, eave - f.ground);
      // Wind the quad so its front face is on the normal's side.
      const faceNx = -(bz - az); // normal of (a_base, b_base, b_top) is ((b - a) x up) = (-dz, 0, dx)
      const faceNz = bx - ax;
      if (faceNx * nx + faceNz * nz > 0) out.wallIndices.push(v, v + 1, v + 2, v, v + 2, v + 3);
      else out.wallIndices.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
  });

  if (b.roof !== 'flat') {
    appendPitchedRoof(b, color, out);
    return;
  }
  const flat: number[] = [];
  const holes: number[] = [];
  b.rings.forEach((ring, i) => {
    if (i > 0) holes.push(flat.length / 2);
    for (const value of ring) flat.push(value);
  });
  const tris = earcut(flat, holes, 2);
  const v0 = out.roofPositions.length / 3;
  for (let i = 0; i < flat.length; i += 2) {
    out.roofPositions.push(flat[i], b.top, flat[i + 1]);
    out.roofNormals.push(0, 1, 0);
  }
  for (let t = 0; t < tris.length; t += 3) {
    const [a, c, d] = [tris[t], tris[t + 1], tris[t + 2]];
    // Up-facing if (c - a) x (d - a) has positive y.
    const y = (flat[c * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[c * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]);
    if (y >= 0) out.roofIndices.push(v0 + a, v0 + c, v0 + d);
    else out.roofIndices.push(v0 + a, v0 + d, v0 + c);
  }
}

/** Eave overhang of pitched roofs beyond the bounding rectangle, in metres (D3). */
export const OVERHANG = 0.3;

/** Adds a flat-shaded polygon (3 or 4 points) with its normal, wound so it faces along `facing`. */
function pushFace(positions: number[], normals: number[], indices: number[], pts: number[][], facing: [number, number, number]): void {
  const [a, b, c] = pts;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
  if (flip) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  const v0 = positions.length / 3;
  for (const p of pts) {
    positions.push(p[0], p[1], p[2]);
    normals.push(nx / len, ny / len, nz / len);
  }
  const tris = pts.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
  for (let t = 0; t < tris.length; t += 3) {
    if (flip) indices.push(v0 + tris[t], v0 + tris[t + 2], v0 + tris[t + 1]);
    else indices.push(v0 + tris[t], v0 + tris[t + 1], v0 + tris[t + 2]);
  }
}

/** True where the outline leaves so much of its rectangle open that one looks up into the roof there. */
export function roofStandsOut(b: Building, r: Rect): boolean {
  return 4 * r.halfLength * r.halfWidth - ringArea(b.rings[0]) > 1;
}

/** Plaster under a roof that stands out over wings and corners of the walls; it closes the attic from below. */
function appendCeiling(b: Building, r: Rect, y: number, halfLength: number, halfWidth: number, color: THREE.Color, out: BuildingArrays): void {
  const f = facadeOf(b);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [u * halfLength, v * halfWidth]);
  pushFace(out.wallPositions, [], out.wallIndices, corners.map(([u, v]) => [r.cx + u * r.ux - v * r.uz, y, r.cz + u * r.uz + v * r.ux]), [0, -1, 0]);
  for (const [u, v] of corners) {
    // The facade shader takes the direction along the wall from the normal, so it must not be exactly upright.
    out.wallNormals.push(-r.uz * 0.05, -0.9987, r.ux * 0.05);
    out.wallColors.push(color.r, color.g, color.b);
    // A short wall above the eaves: no windows.
    out.wallFacade.push(f.storey, f.kindSeed, 1, f.wallHeight);
    out.wallCorner.push(0, 0);
    out.wallUV.push(u + halfLength, f.wallHeight + 1 + v + halfWidth);
  }
}

/**
 * Gabled or hipped roof over the footprint's minimum-area rectangle (D3). The slopes reach the
 * eave height at the rectangle's long sides and run on past them by the overhang; the ridge
 * lies along the long side at the building top. Gable ends get triangular walls. The underside of the
 * overhang is in roofDetails.ts, as it shows only from nearby.
 */
export function appendPitchedRoof(b: Building, color: THREE.Color, out: BuildingArrays): void {
  const r = minAreaRect(b.rings[0]);
  const eave = b.top - b.roofHeight;
  const hw = r.halfWidth;
  const slope = b.roofHeight / Math.max(hw, 0.1); // drop per metre away from the ridge
  const ow = hw + OVERHANG;
  const ol = r.halfLength + OVERHANG;
  const low = b.top - slope * ow; // overhanging edge, a little below the eaves
  // Local (u along the ridge, v across) to world.
  const P = (u: number, y: number, v: number) => [r.cx + u * r.ux - v * r.uz, y, r.cz + u * r.uz + v * r.ux];
  const across = (s: number): [number, number, number] => [-r.uz * s, 1, r.ux * s];
  const along = (s: number): [number, number, number] => [r.ux * s, 1, r.uz * s];
  const { roofPositions: pos, roofNormals: nor, roofIndices: idx } = out;

  if (b.roof === 'gabled') {
    for (const s of [1, -1]) pushFace(pos, nor, idx, [P(-ol, low, s * ow), P(ol, low, s * ow), P(ol, b.top, 0), P(-ol, b.top, 0)], across(s));
    // Gable walls at the rectangle's short sides, from the eaves to the ridge; no windows above the eaves.
    const f = facadeOf(b);
    for (const s of [1, -1]) {
      const tri = [P(s * r.halfLength, eave, -hw), P(s * r.halfLength, eave, hw), P(s * r.halfLength, b.top, 0)];
      const n: [number, number, number] = [r.ux * s, 0, r.uz * s];
      pushFace(out.wallPositions, [], out.wallIndices, tri, n);
      for (let k = 0; k < 3; k++) {
        out.wallNormals.push(n[0], 0, n[2]);
        out.wallColors.push(color.r, color.g, color.b);
        out.wallFacade.push(f.storey, f.kindSeed, 2 * hw, f.wallHeight);
        out.wallCorner.push(0, 0);
      }
      out.wallUV.push(0, eave - f.ground, 2 * hw, eave - f.ground, hw, b.top - f.ground);
    }
    if (roofStandsOut(b, r)) appendCeiling(b, r, eave, r.halfLength, hw, color, out);
    return;
  }
  // Hipped: the ridge is shorter by the half width at each end; hips at 45° in plan.
  const ridge = Math.max(0, r.halfLength - hw);
  for (const s of [1, -1]) {
    pushFace(pos, nor, idx, [P(-ol, low, s * ow), P(ol, low, s * ow), P(ridge, b.top, 0), P(-ridge, b.top, 0)], across(s));
    pushFace(pos, nor, idx, [P(s * ol, low, -ow), P(s * ol, low, ow), P(s * ridge, b.top, 0)], along(s));
  }
  if (roofStandsOut(b, r)) appendCeiling(b, r, low, ol, ow, color, out);
}

/** Roofs get parapets, chimneys and dormers up to this distance from the rowing path, metres. */
const ROOF_DETAIL_RANGE = 450;
/** Walls get cornices and belts up to this distance, metres. */
const WALL_DETAIL_RANGE = 220;

/** Edge of the tiles that show parapets, chimneys and cornices together, metres. */
const DETAIL_TILE = 320;

/** True where the outline spans a cliff: a mapping error or a cellar in the rock, not a visible building. */
export function spansCliff(b: Building, heightAt: (x: number, z: number) => number): boolean {
  let low = Infinity;
  let high = -Infinity;
  const ring = b.rings[0];
  for (let k = 0; k < ring.length; k += 2) {
    const h = heightAt(ring[k], ring[k + 1]);
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  return high - low > MAX_GROUND_RANGE;
}

/** The water's mirror leaves out a house that rises less above the river than this, per metre of its distance from the way. */
const MIRROR_LEAST_HEIGHT = 0.05;

function centreOf(b: Building): [number, number] {
  const outer = b.rings[0];
  let [x, z] = [0, 0];
  for (let k = 0; k < outer.length; k += 2) {
    x += outer[k];
    z += outer[k + 1];
  }
  return [(x * 2) / outer.length, (z * 2) / outer.length];
}

/** Shows only the houses that a view needs; see `Part`. */
export function drawBuildings(group: THREE.Group, part: Part): void {
  for (const o of group.children) {
    if (!(o instanceof THREE.Mesh)) continue;
    drawPart(o.geometry, part);
    o.visible = o.geometry.drawRange.count > 0;
  }
}

/**
 * Builds merged wall and roof meshes per terrain chunk. Roofs use the chunk's terrain
 * material, so they show the orthophoto (and switch to detail imagery with the ground).
 */
export function* buildBuildings(route: LoadedRoute, terrain: Terrain): Steps<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'buildings';
  if (route.buildings.length === 0) return group;

  const { ortho } = route.meta;
  const chunkSize = terrain.chunks[0].size;
  const byChunk = new Map<string, BuildingArrays>();
  const roofParts = new Map<string, Mesher>();
  /** How much of a chunk's walls and roofs to draw for each view. */
  const partsOf = new Map<string, { walls: Record<Part, number>; roofs: Record<Part, number> }>();
  const path: Array<[number, number]> = [];
  for (let d = 0; d <= route.path.length; d += 50) {
    const p = route.path.poseAt(d);
    path.push([p.x, p.z]);
  }
  const fromPath = (x: number, z: number) => path.reduce((d, p) => Math.min(d, Math.hypot(p[0] - x, p[1] - z)), Infinity);
  const middle = route.path.poseAt(route.path.length / 2).y;
  const fromRiver = new Map<Building, number>();
  // Houses that never show from the river come last in each mesh, before them those too low and far away for the
  // water's mirror, and before these the ones with a flat roof: the mirror shows everything from below, so no flat roofs.
  const kind = (b: Building, i: number) => {
    const [x, z] = centreOf(b);
    const away = fromPath(x, z);
    fromRiver.set(b, away);
    if (route.seen && !route.seen.houses[i]) return 3;
    return b.top - middle < MIRROR_LEAST_HEIGHT * away ? 2 : b.roof === 'flat' ? 1 : 0;
  };
  const ordered = route.buildings.map((b, i) => ({ b, kind: kind(b, i) })).sort((p, q) => p.kind - q.kind);
  for (const { b, kind } of ordered) {
    yield;
    if (spansCliff(b, terrain.heightAt)) continue;
    const [cx, cz] = centreOf(b);
    const key = chunkKey(Math.floor((cz - ortho.minZ) / chunkSize), Math.floor((cx - ortho.minX) / chunkSize));
    if (!byChunk.has(key)) byChunk.set(key, emptyArrays());
    const arrays = byChunk.get(key)!;
    appendBuilding(b, wallPaint(b), arrays);
    let parts = partsOf.get(key);
    if (!parts) partsOf.set(key, (parts = { walls: { low: 0, mirror: 0, high: 0, all: 0 }, roofs: { low: 0, mirror: 0, high: 0, all: 0 } }));
    const { walls, roofs } = parts;
    walls.high = walls.all = arrays.wallIndices.length;
    roofs.high = roofs.all = arrays.roofIndices.length;
    if (kind < 3) walls.low = walls.all;
    if (kind < 2) walls.mirror = walls.all;
    if (kind < 3) roofs.low = roofs.all;
    if (kind < 1) roofs.mirror = roofs.all;
    if (b.roofColor !== undefined) {
      const c = new THREE.Color(b.roofColor);
      while (arrays.roofColors.length < arrays.roofPositions.length) arrays.roofColors.push(c.r, c.g, c.b);
    }
    const away = fromRiver.get(b)!;
    if (away < ROOF_DETAIL_RANGE) {
      const tile = `${Math.floor(cx / DETAIL_TILE)}_${Math.floor(cz / DETAIL_TILE)}`;
      let details = roofParts.get(tile);
      if (!details) roofParts.set(tile, (details = new Mesher()));
      appendRoofDetails(b, details, wallPaint(b));
      if (away < WALL_DETAIL_RANGE) appendWallDetails(b, details, wallPaint(b), fromPath);
    }
  }

  const detailMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  addSurfaces(detailMaterial);
  for (const m of roofParts.values()) {
    yield;
    if (m.indices.length === 0) continue;
    const mesh = new THREE.Mesh(m.geometry(false, SURFACE.plaster), detailMaterial);
    mesh.name = 'roof details';
    group.add(fineDetail(mesh, 420));
  }
  const wallMaterial = createFacadeMaterial();
  for (const chunk of terrain.chunks) {
    yield;
    const a = byChunk.get(chunk.key);
    if (!a) continue;

    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(a.wallPositions, 3));
    walls.setAttribute('normal', new THREE.Float32BufferAttribute(a.wallNormals, 3));
    walls.setAttribute('color', new THREE.Float32BufferAttribute(a.wallColors, 3));
    walls.setAttribute('wallUV', new THREE.Float32BufferAttribute(a.wallUV, 2));
    walls.setAttribute('wallFacade', new THREE.Float32BufferAttribute(a.wallFacade, 4));
    walls.setAttribute('wallCorner', new THREE.Float32BufferAttribute(a.wallCorner, 2));
    walls.setIndex(a.wallIndices);
    setParts(walls, partsOf.get(chunk.key)!.walls);
    walls.computeBoundingSphere();
    const wallMesh = new THREE.Mesh(walls, wallMaterial);
    wallMesh.matrixAutoUpdate = false;

    const n = a.roofPositions.length / 3;
    const uv = new Float32Array(n * 2);
    const uv1 = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = a.roofPositions[i * 3];
      const z = a.roofPositions[i * 3 + 2];
      uv[i * 2] = (x - ortho.minX) / ortho.sizeX;
      uv[i * 2 + 1] = (z - ortho.minZ) / ortho.sizeZ;
      uv1[i * 2] = (x - chunk.minX) / chunk.size;
      uv1[i * 2 + 1] = (z - chunk.minZ) / chunk.size;
    }
    const roofs = new THREE.BufferGeometry();
    roofs.setAttribute('position', new THREE.Float32BufferAttribute(a.roofPositions, 3));
    roofs.setAttribute('normal', new THREE.Float32BufferAttribute(a.roofNormals, 3));
    roofs.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // Tells the shared terrain material apart: no bank stones or rock on roofs (missing on terrain = 0).
    roofs.setAttribute('roof', new THREE.BufferAttribute(new Uint8Array(n).fill(1), 1));
    if (a.roofColors.length) roofs.setAttribute('roofTint', new THREE.Float32BufferAttribute(a.roofColors, 3));
    roofs.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    roofs.setIndex(a.roofIndices);
    setParts(roofs, partsOf.get(chunk.key)!.roofs);
    roofs.computeBoundingSphere();
    const roofMesh = new THREE.Mesh(roofs, terrain.ground);
    roofMesh.matrixAutoUpdate = false;
    chunk.covered.push(roofMesh);
    wallMesh.userData.tile = roofMesh.userData.tile = chunk.key;

    group.add(wallMesh, roofMesh);
  }
  return group;
}
