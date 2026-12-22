import earcut from 'earcut';
import * as THREE from 'three';
import { minAreaRect } from '../route/footprint';
import type { LoadedRoute } from '../route/route';
import { PART_SURFACES, type BuildingPart, type PartSurface } from '../route/routeFormat';
import { addWallGrid } from './facade';
import { Mesher, type Ring, type Vec3 } from './mesher';

// Detailed buildings from OSM building parts (add-london-test-route): walls, and the roof shapes of the
// Simple 3D Buildings scheme, merged into one mesh per surface and map tile.

/** Edge of the tiles the parts are merged by, metres, so tiles out of view are skipped. */
const TILE = 640;
const DOME_STEPS = 6;
const ROUND_STEPS = 6;

const toRing = (flat: Float32Array): Ring => {
  const out: Ring = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
};

/** The part of a ring with lo <= d(x, z) <= hi, for a linear d given by its gradient (nx, nz) and offset. */
export function clipStrip(ring: Ring, nx: number, nz: number, lo: number, hi: number): Ring {
  const cut = (pts: Ring, sign: number, limit: number): Ring => {
    const out: Ring = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const da = sign * (a[0] * nx + a[1] * nz - limit);
      const db = sign * (b[0] * nx + b[1] * nz - limit);
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  };
  return cut(cut(ring, 1, lo), -1, hi);
}

/** A roof surface over rings, with a height per point. */
function surface(m: Mesher, rings: Ring[], height: (x: number, z: number) => number, color: THREE.Color): void {
  const flat: number[] = [];
  const holes: number[] = [];
  rings.forEach((ring, i) => {
    if (i > 0) holes.push(flat.length / 2);
    for (const [x, z] of ring) flat.push(x, z);
  });
  const tris = earcut(flat, holes, 2);
  for (let t = 0; t < tris.length; t += 3) {
    const p = [tris[t], tris[t + 1], tris[t + 2]].map((k): Vec3 => [flat[k * 2], height(flat[k * 2], flat[k * 2 + 1]), flat[k * 2 + 1]]);
    m.face(p, [0, 1, 0], color);
  }
}

/** True if the ring runs clockwise seen from above (x east, z south): its outside is then on the left. */
function clockwise(ring: Ring): boolean {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return area > 0;
}

/** Appends one part. `walls` takes the walls, `plain` the roof and the underside. */
export function appendPart(p: BuildingPart, walls: Mesher, plain: Mesher): void {
  const rings = p.rings.map(toRing);
  const outer = rings[0];
  const wall = new THREE.Color(p.wallColor);
  const roof = new THREE.Color(p.roofColor);
  const eave = Math.max(p.bottom, p.top - p.roofHeight);
  const rise = p.top - eave;

  // Roofs whose height depends only on the distance along one direction: a list of heights at positions.
  let nx = 0;
  let nz = 0;
  let profile: Array<[number, number]> | undefined;
  if (rise > 0.05 && (p.roof === 'skillion' || p.roof === 'gabled' || p.roof === 'round')) {
    if (p.direction >= 0) {
      nx = Math.sin((p.direction * Math.PI) / 180);
      nz = -Math.cos((p.direction * Math.PI) / 180);
    } else {
      const r = minAreaRect(p.rings[0]);
      // Across the longer side.
      [nx, nz] = [-r.uz, r.ux];
    }
    const d = outer.map(([x, z]) => x * nx + z * nz);
    const lo = Math.min(...d);
    const hi = Math.max(...d);
    if (hi - lo > 0.05) {
      if (p.roof === 'skillion') profile = [[lo, p.top], [hi, eave]];
      else if (p.roof === 'gabled') profile = [[lo, eave], [(lo + hi) / 2, p.top], [hi, eave]];
      else profile = Array.from({ length: ROUND_STEPS + 1 }, (_, i): [number, number] => {
        const a = (i / ROUND_STEPS) * Math.PI;
        return [(lo + hi) / 2 - ((hi - lo) / 2) * Math.cos(a), eave + rise * Math.sin(a)];
      });
    }
  }
  const heightAt = (x: number, z: number): number => {
    if (!profile) return eave;
    const d = x * nx + z * nz;
    let i = 1;
    while (i < profile.length - 1 && d > profile[i][0]) i++;
    const [d0, h0] = profile[i - 1];
    const [d1, h1] = profile[i];
    return h0 + (h1 - h0) * Math.min(1, Math.max(0, (d - d0) / (d1 - d0 || 1)));
  };

  // Walls, split where the roof profile bends.
  rings.forEach((ring, ri) => {
    const flip = clockwise(ring) === (ri === 0);
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const out: Vec3 = flip ? [(bz - az) / len, 0, -(bx - ax) / len] : [-(bz - az) / len, 0, (bx - ax) / len];
      const cuts = [0, 1];
      if (profile && profile.length > 2) {
        const da = ax * nx + az * nz;
        const db = bx * nx + bz * nz;
        for (const [d] of profile.slice(1, -1)) {
          const t = (d - da) / (db - da || 1e-9);
          if (t > 1e-4 && t < 1 - 1e-4) cuts.push(t);
        }
        cuts.sort((a, b) => a - b);
      }
      for (let k = 1; k < cuts.length; k++) {
        const P = (t: number): [number, number] => [ax + (bx - ax) * t, az + (bz - az) * t];
        const [x0, z0] = P(cuts[k - 1]);
        const [x1, z1] = P(cuts[k]);
        const [h0, h1] = [heightAt(x0, z0), heightAt(x1, z1)];
        if (Math.max(h0, h1) - p.bottom < 0.02) continue;
        const pts: Vec3[] = [[x0, p.bottom, z0], [x1, p.bottom, z1]];
        if (h1 > p.bottom + 1e-3) pts.push([x1, h1, z1]);
        if (h0 > p.bottom + 1e-3) pts.push([x0, h0, z0]);
        if (pts.length > 2) walls.face(pts, out, wall);
      }
    }
  });

  let cx = 0;
  let cz = 0;
  for (const [x, z] of outer) {
    cx += x / outer.length;
    cz += z / outer.length;
  }
  const scaled = (f: number): Ring => outer.map(([x, z]) => [cx + (x - cx) * f, cz + (z - cz) * f]);
  /** Sloping faces between the outline scaled by f0 at y0 and by f1 at y1. */
  const skirt = (f0: number, y0: number, f1: number, y1: number) => {
    const a = scaled(f0);
    const b = scaled(f1);
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      const facing: Vec3 = [(a[i][0] + a[j][0]) / 2 - cx, 0.2 + Math.hypot(a[i][0] - cx, a[i][1] - cz) * 0.2, (a[i][1] + a[j][1]) / 2 - cz];
      const pts: Vec3[] = [[a[i][0], y0, a[i][1]], [a[j][0], y0, a[j][1]]];
      if (f1 < 1e-3) pts.push([cx, y1, cz]);
      else pts.push([b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]]);
      plain.face(pts, facing, roof);
    }
  };
  if (profile) {
    for (let k = 1; k < profile.length; k++) {
      if (profile.length === 2) surface(plain, rings, heightAt, roof);
      else {
        const strip = clipStrip(outer, nx, nz, profile[k - 1][0], profile[k][0]);
        if (strip.length >= 3) surface(plain, [strip], heightAt, roof);
      }
    }
  } else if (rise > 0.05 && p.roof === 'pyramidal') skirt(1, eave, 0, p.top);
  else if (rise > 0.05 && p.roof === 'dome') {
    for (let k = 0; k < DOME_STEPS; k++) {
      const a0 = (k / DOME_STEPS) * (Math.PI / 2);
      const a1 = ((k + 1) / DOME_STEPS) * (Math.PI / 2);
      skirt(Math.cos(a0), eave + rise * Math.sin(a0), k === DOME_STEPS - 1 ? 0 : Math.cos(a1), eave + rise * Math.sin(a1));
    }
  } else if (rise > 0.05 && (p.roof === 'mansard' || p.roof === 'hipped')) {
    // About 45 degrees, also on large blocks.
    const f = Math.max(p.roof === 'mansard' ? 0.8 : 0.45, 1 - (rise * 1.1) / Math.max(1, minAreaRect(p.rings[0]).halfWidth));
    skirt(1, eave, f, p.top);
    plain.cap([scaled(f)], p.top, roof);
  } else plain.cap(rings, eave, roof);
}

export interface Parts {
  group: THREE.Group;
  triangles: number;
}

/** Builds the detailed buildings as merged meshes, one per surface and tile. */
export function buildParts(route: Pick<LoadedRoute, 'parts'>): Parts {
  const group = new THREE.Group();
  group.name = 'parts';
  if (route.parts.length === 0) return { group, triangles: 0 };
  const materials = {} as Record<PartSurface, THREE.Material>;
  for (const kind of PART_SURFACES) {
    const m = kind === 'glass' ? new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x8899aa }) : new THREE.MeshLambertMaterial({ vertexColors: true });
    if (kind !== 'plain') addWallGrid(m, kind);
    materials[kind] = m;
  }
  const tiles = new Map<string, Record<PartSurface, Mesher>>();
  for (const p of route.parts) {
    const key = `${Math.floor(p.rings[0][0] / TILE)}_${Math.floor(p.rings[0][1] / TILE)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { plain: new Mesher(), glass: new Mesher(), windows: new Mesher(), gothic: new Mesher() }));
    appendPart(p, t[p.surface], t.plain);
  }
  let triangles = 0;
  for (const t of tiles.values()) {
    for (const kind of PART_SURFACES) {
      if (t[kind].indices.length === 0) continue;
      const mesh = new THREE.Mesh(t[kind].geometry(), materials[kind]);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      triangles += t[kind].indices.length / 3;
    }
  }
  return { group, triangles };
}
