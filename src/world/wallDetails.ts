import * as THREE from 'three';
import type { Building } from '../route/routeFormat';
import { facadeOf } from './buildings';
import { insideRing, type Mesher, type Ring, type Vec3 } from './mesher';

// Parts that stand out from the walls of houses by the river (add-shadows-and-sky-light): cornices, belts, window
// sills and balconies. They sit where the shader in facade.ts draws them, so both must follow the same rules.

const fract = (v: number) => v - Math.floor(v);
const SLAB = new THREE.Color(0xa9a7a0);
const RAIL = new THREE.Color(0x7d878b);
/** Walls get sills and balconies up to this distance from the rowing path, metres. */
export const NEAR_WALL = 140;

/** The way of building the facade shader picks, and its grid of windows. */
export function facadeStyle(b: Building, wallLen: number) {
  const f = facadeOf(b);
  const kind = Math.floor(f.kindSeed + 0.001);
  const seed = Math.min(1, fract(f.kindSeed) / 0.9);
  const storeys = Math.floor(f.wallHeight / f.storey + 0.5);
  const office = kind === 2 && storeys > 3.5 && seed > 0.3;
  const flats = !office && storeys > 4.5 && (kind === 0 || kind === 6) && fract(seed * 17.3) > 0.35;
  const old = !office && !flats && (kind === 0 || kind === 2 || kind === 6) && storeys > 1.5 && storeys < 10.5 && fract(seed * 23.9) > (storeys < 6.5 ? 0.35 : 0.15);
  const cells = Math.max(1, Math.floor(wallLen / (2.6 + seed) + 0.5));
  const group = 3 + Math.floor(fract(seed * 13.7) * 3);
  const divided = !flats && kind !== 3 && kind !== 4 && kind !== 5 && storeys > 2.5 && cells > 2 * group;
  return { ...f, kind, seed, storeys, office, flats, old, cells, divided };
}

/** `distance` is that of a point from the rowing path. */
export function appendWallDetails(b: Building, m: Mesher, wall: THREE.Color, distance: (x: number, z: number) => number): void {
  if (b.kind === 'small' || b.kind === 'industrial' || b.kind === 'religious') return;
  const flat = b.rings[0];
  const ring: Ring = [];
  for (let i = 0; i + 1 < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
  const trim = wall.clone().lerp(new THREE.Color(0xc9c3b4), 0.4);
  const eave = b.top - b.roofHeight;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 3) continue;
    const s = facadeStyle(b, len);
    if (s.storeys < 2) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    let n: Vec3 = [uz, 0, -ux];
    const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    if (insideRing(mx + n[0] * 0.05, mz + n[2] * 0.05, ring)) n = [-n[0], 0, -n[2]];
    const p = (u: number, out: number, y: number): Vec3 => [ax + ux * u + n[0] * out, y, az + uz * u + n[2] * out];
    const down: Vec3 = [0, -1, 0];
    // A bar along the wall: front, top and underside, without ends.
    const bar = (u0: number, u1: number, y0: number, y1: number, out: number, color: THREE.Color) => {
      m.face([p(u0, out, y0), p(u1, out, y0), p(u1, out, y1), p(u0, out, y1)], n, color);
      m.face([p(u0, 0, y1), p(u1, 0, y1), p(u1, out, y1), p(u0, out, y1)], [0, 1, 0], color);
      m.face([p(u0, 0, y0), p(u1, 0, y0), p(u1, out, y0), p(u0, out, y0)], down, color);
    };
    if (b.roof === 'flat' && !s.office) {
      bar(0, len, eave - 0.42, eave - 0.12, 0.34, trim);
      bar(0, len, eave - 0.6, eave - 0.42, 0.16, trim);
    }
    if (s.divided || s.old) {
      const over = s.ground + s.storey * (s.storeys > 6.5 ? 2 : 1);
      if (over < eave - 1) bar(0, len, over - 0.08, over + 0.2, 0.17, trim);
    }
    // Only walls that look at the river get the small parts.
    if (distance(mx, mz) > NEAR_WALL || distance(mx + n[0] * 5, mz + n[2] * 5) > distance(mx, mz) - 1) continue;
    const cell = len / s.cells;
    if (s.flats && len > 9) {
      const every = s.seed > 0.7 ? 3 : 2;
      for (let c = 1; c < s.cells; c += every) {
        for (let k = 1; k < s.storeys; k++) {
          const y = s.ground + k * s.storey;
          if (y + 1.2 > eave) continue;
          const [u0, u1, out] = [(c + 0.04) * cell, (c + 0.96) * cell, 0.95];
          bar(u0, u1, y - 0.02, y + 0.16, out, SLAB);
          const front = s.seed > 0.55 ? trim : RAIL;
          m.face([p(u0, out, y + 0.16), p(u1, out, y + 0.16), p(u1, out, y + 1.05), p(u0, out, y + 1.05)], n, front);
          for (const [u, d] of [[u0, -1], [u1, 1]] as const) m.face([p(u, 0, y), p(u, out, y), p(u, out, y + 1.05), p(u, 0, y + 1.05)], [ux * d, 0, uz * d], front);
        }
      }
    } else if (s.old) {
      for (let k = 0; k < s.storeys; k++) {
        if (k === 0 && s.seed > 0.4) continue; // shops
        const small = s.storeys > 3.5 && k > s.storeys - 1.5;
        const y = s.ground + (k + 0.24) * s.storey;
        if (y + 1 > eave) continue;
        const half = (small ? 0.15 : 0.18) * cell + 0.16;
        for (let c = 0; c < s.cells; c++) {
          const u = (c + 0.5) * cell;
          bar(u - half, u + half, y - 0.16, y - 0.03, 0.17, trim);
        }
      }
    }
  }
}
