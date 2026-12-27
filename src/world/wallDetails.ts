import * as THREE from 'three';
import type { Building } from '../route/routeFormat';
import { facadeOf } from './buildings';
import type { Mesher, Vec3 } from './mesher';
import { outlineOf } from './roofDetails';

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
  const { ring, normals, mitres } = outlineOf(b.rings[0]);
  const lengths = ring.map(([x, z], i) => Math.hypot(ring[(i + 1) % ring.length][0] - x, ring[(i + 1) % ring.length][1] - z));
  const styles = lengths.map((len) => facadeStyle(b, len));
  if (!ring.length || styles[0].storeys < 2) return;
  const trim = wall.clone().lerp(new THREE.Color(0xc9c3b4), 0.4);
  const eave = b.top - b.roofHeight;
  const over = styles[0].ground + styles[0].storey * (styles[0].storeys > 6.5 ? 2 : 1);
  /** A belt above the base; the walls beside each other mostly have the same. */
  const belts = styles.map((s) => (s.divided || s.old) && over < eave - 1);
  const down: Vec3 = [0, -1, 0];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const next = (i + 1) % ring.length;
    const [bx, bz] = ring[next];
    const len = lengths[i];
    const s = styles[i];
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const n: Vec3 = [normals[i][0], 0, normals[i][1]];
    const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    const p = (u: number, out: number, y: number): Vec3 => [ax + ux * u + n[0] * out, y, az + uz * u + n[2] * out];
    const side = (d: number): Vec3 => [ux * d, 0, uz * d];
    // A bar along the whole wall. It meets the bars of the next walls at the corners; where these have none it ends in a face.
    const bar = (y0: number, y1: number, out: number, top = true, before = true, after = true) => {
      const p0 = (d: number, y: number): Vec3 => (before ? [ax + mitres[i][0] * d, y, az + mitres[i][1] * d] : p(0, d, y));
      const p1 = (d: number, y: number): Vec3 => (after ? [bx + mitres[next][0] * d, y, bz + mitres[next][1] * d] : p(len, d, y));
      m.face([p0(out, y0), p1(out, y0), p1(out, y1), p0(out, y1)], n, trim);
      if (top) m.face([p0(0, y1), p1(0, y1), p1(out, y1), p0(out, y1)], [0, 1, 0], trim);
      m.face([p0(0, y0), p1(0, y0), p1(out, y0), p0(out, y0)], down, trim);
      if (!before) m.face([p0(0, y0), p0(out, y0), p0(out, y1), p0(0, y1)], side(-1), trim);
      if (!after) m.face([p1(0, y0), p1(out, y0), p1(out, y1), p1(0, y1)], side(1), trim);
    };
    if (b.roof === 'flat' && !s.office) {
      bar(eave - 0.42, eave - 0.12, 0.34);
      bar(eave - 0.6, eave - 0.42, 0.16, false);
    }
    if (belts[i]) bar(over - 0.08, over + 0.2, 0.17, true, belts[(i + ring.length - 1) % ring.length], belts[next]);
    if (len < 3) continue;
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
          const [y0, y1, y2] = [y - 0.02, y + 0.16, y + 1.05];
          m.face([p(u0, out, y0), p(u1, out, y0), p(u1, out, y1), p(u0, out, y1)], n, SLAB);
          m.face([p(u0, 0, y0), p(u1, 0, y0), p(u1, out, y0), p(u0, out, y0)], down, SLAB);
          m.face([p(u0, 0, y1), p(u1, 0, y1), p(u1, out, y1), p(u0, out, y1)], [0, 1, 0], SLAB);
          const front = s.seed > 0.55 ? trim : RAIL;
          // The parapet, from outside and from inside.
          for (const d of [1, -1]) m.face([p(u0, out, y1), p(u1, out, y1), p(u1, out, y2), p(u0, out, y2)], [n[0] * d, 0, n[2] * d], front);
          for (const [u, d] of [[u0, -1], [u1, 1]] as const) {
            m.face([p(u, 0, y0), p(u, out, y0), p(u, out, y2), p(u, 0, y2)], side(d), front);
            m.face([p(u, 0, y1), p(u, out, y1), p(u, out, y2), p(u, 0, y2)], side(-d), front);
          }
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
          // The sill slopes outwards, so that rain runs off.
          const [u0, u1, y0, y1] = [u - half, u + half, y - 0.16, y - 0.03];
          m.face([p(u0, 0.17, y0), p(u1, 0.17, y0), p(u1, 0, y1), p(u0, 0, y1)], n, trim);
          m.face([p(u0, 0, y0), p(u1, 0, y0), p(u1, 0.17, y0), p(u0, 0.17, y0)], down, trim);
          for (const [e, d] of [[u0, -1], [u1, 1]] as const) m.face([p(e, 0, y0), p(e, 0.17, y0), p(e, 0, y1)], side(d), trim);
        }
      }
    }
  }
}
