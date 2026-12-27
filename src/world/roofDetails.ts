import * as THREE from 'three';
import { minAreaRect } from '../route/footprint';
import type { Building } from '../route/routeFormat';
import { OVERHANG, roofStandsOut } from './buildings';
import { insideRing, type Mesher, type Ring, type Vec3 } from './mesher';

// What stands on roofs (add-realistic-surfaces): parapets, lift housings and ventilators on flat roofs, chimneys and
// dormers and
// undersides on pitched ones. They break up the skyline, by which one tells a real town from boxes.

const COPING = new THREE.Color(0x8f9396);
const HOUSING = new THREE.Color(0xb3aea4);
const METAL = new THREE.Color(0x9aa0a3);
const CHIMNEY = new THREE.Color(0xb09a88);
const CAP = new THREE.Color(0x7d7a75);
const PANE = new THREE.Color(0x2b343b);
const ZINC = new THREE.Color(0x7c8486);
const PARAPET = 0.55;
const THICK = 0.35;

function signedArea(ring: Ring): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return area / 2;
}

/** The walls of an outline, for bands that run round it without gaps at the corners. */
export interface Outline {
  ring: Ring;
  area: number;
  /** Outward normal of the wall that starts at each corner. */
  normals: Ring;
  /** From each corner to the corner of a band that stands out by 1 m. */
  mitres: Ring;
}

export function outlineOf(flat: ArrayLike<number>): Outline {
  const all: Ring = [];
  for (let i = 0; i + 1 < flat.length; i += 2) all.push([flat[i], flat[i + 1]]);
  const ring = all.filter(([x, z], i) => {
    const [px, pz] = all[(i + all.length - 1) % all.length];
    return Math.hypot(x - px, z - pz) > 1e-3;
  });
  const area = signedArea(ring);
  const s = Math.sign(area);
  const normals = ring.map(([ax, az], i): [number, number] => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    return [((bz - az) / len) * s, (-(bx - ax) / len) * s];
  });
  const mitres = normals.map(([nx, nz], i): [number, number] => {
    const [px, pz] = normals[(i + normals.length - 1) % normals.length];
    // Very sharp corners are cut short.
    const k = 1 / Math.max(0.25, 1 + nx * px + nz * pz);
    return [(nx + px) * k, (nz + pz) * k];
  });
  return { ring, area, normals, mitres };
}

/** Random numbers that stay the same for a building. */
function randomOf(b: Building): () => number {
  let s = (Math.abs(Math.round(b.rings[0][0] * 73856.093 + b.rings[0][1] * 19349.663)) % 2147483646) + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

/** What one sees of a pitched roof from below: its eaves and verges. */
function appendUnderside(b: Building, m: Mesher, wall: THREE.Color): void {
  const r = minAreaRect(b.rings[0]);
  const [ol, ow] = [r.halfLength + OVERHANG, r.halfWidth + OVERHANG];
  const low = b.top - (b.roofHeight / Math.max(r.halfWidth, 0.1)) * ow;
  const p = (u: number, y: number, v: number): Vec3 => [r.cx + u * r.ux - v * r.uz, y, r.cz + u * r.uz + v * r.ux];
  // One flat face closes a hipped roof; where it stands out over the walls it is there already.
  if (b.roof === 'hipped') {
    if (!roofStandsOut(b, r)) m.face([p(-ol, low, -ow), p(ol, low, -ow), p(ol, low, ow), p(-ol, low, ow)], [0, -1, 0], wall);
    return;
  }
  // The back of the two slopes: fewer triangles than strips along the edges.
  for (const s of [1, -1]) m.face([p(-ol, low, s * ow), p(ol, low, s * ow), p(ol, b.top, 0), p(-ol, b.top, 0)], [0, -1, 0], wall);
}

export function appendRoofDetails(b: Building, m: Mesher, wall = new THREE.Color(b.color)): void {
  const height = b.top - b.base;
  if (b.roof !== 'flat') appendUnderside(b, m, wall);
  if (b.kind === 'small' || height < 3.5) return;
  const random = randomOf(b);
  const r = minAreaRect(b.rings[0]);
  const at = (u: number, v: number): [number, number] => [r.cx + u * r.ux - v * r.uz, r.cz + u * r.uz + v * r.ux];
  /** The sides of a block whose top and bottom are hidden or made apart. */
  const sides = (u: number, v: number, length: number, width: number, y0: number, y1: number, color: THREE.Color) =>
    m.walls([[at(u - length / 2, v - width / 2), at(u + length / 2, v - width / 2), at(u + length / 2, v + width / 2), at(u - length / 2, v + width / 2)]], y0, y1, color);

  if (b.roof === 'flat') {
    const { ring, area, normals, mitres } = outlineOf(b.rings[0]);
    if (Math.abs(area) < 40 || ring.length > 60) return;
    // The parapet: the wall goes on above the roof, with a metal coping.
    const y = b.top + PARAPET;
    for (let i = 0; i < ring.length; i++) {
      const n: Vec3 = [normals[i][0], 0, normals[i][1]];
      /** From one height and distance off the wall to another, along the whole wall. */
      const strip = (d0: number, h0: number, d1: number, h1: number, facing: Vec3, color: THREE.Color) => {
        const j = (i + 1) % ring.length;
        const p = (k: number, d: number, h: number): Vec3 => [ring[k][0] + mitres[k][0] * d, h, ring[k][1] + mitres[k][1] * d];
        m.face([p(i, d0, h0), p(j, d0, h0), p(j, d1, h1), p(i, d1, h1)], facing, color);
      };
      strip(0, b.top, 0, y - 0.12, n, wall);
      strip(0, y - 0.12, 0.07, y, n, COPING);
      strip(0.07, y, -THICK, y, [0, 1, 0], COPING);
      strip(-THICK, b.top, -THICK, y, [-n[0], 0, -n[2]], wall);
    }
    if (b.kind === 'religious') return;
    const yards = b.rings.slice(1).map((flat) => outlineOf(flat).ring);
    const taken: Array<[number, number, number]> = [];
    // On the roof with all corners and edges, not over a yard and not in another one.
    const fits = (u: number, v: number, w: number) =>
      taken.every(([x, z, size]) => Math.max(Math.abs(x - u), Math.abs(z - v)) > size + w) &&
      [-w, 0, w].every((du) => [-w, 0, w].every((dv) => insideRing(...at(u + du, v + dv), ring) && !yards.some((yard) => insideRing(...at(u + du, v + dv), yard))));
    const place = (size: number): [number, number] | undefined => {
      for (let i = 0; i < 8; i++) {
        const [u, v] = [(random() * 1.5 - 0.75) * r.halfLength, (random() * 1.1 - 0.55) * r.halfWidth];
        if (!fits(u, v, size)) continue;
        taken.push([u, v, size]);
        return [u, v];
      }
      return undefined;
    };
    const large = Math.abs(area);
    // Lift housing on taller blocks, then machines and ventilators.
    if (height > 13 && large > 150) {
      for (let i = 0; i < (large > 900 ? 2 : 1); i++) {
        const q = place(4);
        if (!q) continue;
        const [x, z] = at(...q);
        const [l, w, h] = [4 + random() * 3.5, 3 + random() * 1.5, 2.4 + random() * 0.9];
        sides(...q, l, w, b.top, b.top + h, HOUSING);
        m.box(x, z, r.ux, r.uz, l + 0.4, w + 0.4, b.top + h, b.top + h + 0.15, COPING);
        if (random() > 0.5) m.beam([x, b.top + h, z], [x, b.top + h + 3 + random() * 3, z], 0.09, METAL);
      }
    }
    const count = Math.min(b.kind === 'industrial' || b.kind === 'commercial' ? 7 : 4, Math.floor(large / 130));
    for (let i = 0; i < count; i++) {
      const q = place(1.4);
      if (!q) continue;
      const [x, z] = at(...q);
      if (random() > 0.45) m.box(x, z, r.ux, r.uz, 1.4 + random() * 1.4, 1.1 + random() * 0.6, b.top, b.top + 1.1 + random() * 0.7, METAL);
      else m.lathe(x, z, b.top, [[0, 0.28], [0.9, 0.28], [0.95, 0.42], [1.15, 0.42], [1.25, 0]], 7, METAL);
    }
    return;
  }

  // Pitched roofs. Height of the roof at v metres across from the ridge.
  const slope = b.roofHeight / Math.max(r.halfWidth, 0.1);
  const roofAt = (v: number) => b.top - slope * Math.abs(v);
  const ridge = b.roof === 'gabled' ? r.halfLength : Math.max(0, r.halfLength - r.halfWidth);
  if (b.kind === 'industrial' || b.kind === 'religious' || r.halfWidth < 2.5) return;
  // Side by side only where the ridge is long enough.
  const chimneys = Math.min(4, 1 + Math.floor(r.halfLength / 9), Math.max(1, Math.floor(ridge * 0.6)));
  const stacks: Array<[number, number, number]> = [];
  for (let i = 0; i < chimneys; i++) {
    const u = ((i + 0.3 + 0.4 * random()) / chimneys) * 2 * ridge - ridge;
    const v = (random() > 0.5 ? 1 : -1) * Math.min(1.2, r.halfWidth * 0.3);
    const [x, z] = at(u, v);
    const top = b.top + 0.9 + random() * 0.5;
    const long = 0.6 + random() * 0.9;
    stacks.push([u, v, long]);
    sides(u, v, long, 0.55, roofAt(v) - 0.6, top, CHIMNEY);
    m.box(x, z, r.ux, r.uz, long + 0.2, 0.75, top, top + 0.12, CAP);
  }
  // Dormers in a row on steep, high roofs; an upright window with a small gable.
  if (b.roofHeight < 2.8 || slope < 0.55 || random() > 0.65) return;
  const step = 3.6 + random() * 1.6;
  const n = Math.min(14, Math.floor((2 * ridge - 1) / step));
  const [w, h] = [0.75, 1.5];
  const v0 = r.halfWidth * 0.66;
  const y0 = roofAt(v0);
  const v1 = v0 - (h + 0.5) / slope;
  if (v1 < 0.2) return;
  for (let i = 0; i < n; i++) {
    const u = (i - (n - 1) / 2) * step;
    for (const s of [-1, 1]) {
      // No dormer runs into a chimney.
      if (stacks.some(([cu, cv, long]) => cv * s > 0 && Math.abs(cu - u) < w + long / 2 + 0.2 && Math.abs(cv) + 0.4 > v1)) continue;
      const p = (du: number, y: number, v: number): Vec3 => {
        const [x, z] = at(u + du, s * v);
        return [x, y, z];
      };
      const out: Vec3 = [-r.uz * s, 0, r.ux * s];
      const sideways: Vec3 = [r.ux, 0, r.uz];
      const back = v0 - h / slope;
      m.face([p(-w, y0, v0), p(w, y0, v0), p(w, y0 + h, v0), p(0, y0 + h + 0.5, v0), p(-w, y0 + h, v0)], out, wall);
      m.face([p(-w * 0.6, y0 + 0.3, v0 + 0.06), p(w * 0.6, y0 + 0.3, v0 + 0.06), p(w * 0.6, y0 + h - 0.1, v0 + 0.06), p(-w * 0.6, y0 + h - 0.1, v0 + 0.06)], out, PANE);
      for (const d of [-1, 1]) {
        m.face([p(d * w, y0, v0), p(d * w, y0 + h, v0), p(d * w, y0 + h, back)], [sideways[0] * d, 0, sideways[2] * d], wall);
        m.face([p(d * w, y0 + h, v0), p(0, y0 + h + 0.5, v0), p(0, y0 + h + 0.5, v1), p(d * w, y0 + h, back)], [sideways[0] * d, 1, sideways[2] * d], ZINC);
      }
    }
  }
}
