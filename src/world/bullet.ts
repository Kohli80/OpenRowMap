import * as THREE from 'three';
import type { BuildingPart } from '../route/routeFormat';
import type { Mesher, Vec3 } from './mesher';

// 30 St Mary Axe, the Gherkin: OSM maps it as round glass slices under a glass dome much higher than wide. Its
// frame is a lattice of diagonals, 18 around, that turns 5 degrees per floor; six dark light wells wind up between
// them to a dark collar, with a clear glass cap above. No other mapped building has this shape.

const NODES = 18;
/** Height of a lattice row, two floors. */
const ROW = 8.3;
/** Every third strip is a light well, which makes six. */
const WELL_EVERY = 3;
/** Shares of the height where the dark collar begins and ends. */
const COLLAR = [0.8, 0.88];
/** Distance of the middle of the frame from the panes, metres; closer it would flicker from the river. */
const PROUD = 0.4;
const CLEAR = new THREE.Color(0x9fb4b6);
const DARK = new THREE.Color(0x22282c);
const FRAME = new THREE.Color(0xd3dad8);

export interface Bullet {
  /** Slices from bottom to top, then the dome. */
  parts: BuildingPart[];
  cx: number;
  cz: number;
}

/** Middle and radius of a part's outline. */
function circle(p: BuildingPart): { cx: number; cz: number; r: number } {
  const ring = p.rings[0];
  const n = ring.length / 2;
  let [cx, cz, r] = [0, 0, 0];
  for (let i = 0; i < n; i++) [cx, cz] = [cx + ring[i * 2] / n, cz + ring[i * 2 + 1] / n];
  for (let i = 0; i < n; i++) r += Math.hypot(ring[i * 2] - cx, ring[i * 2 + 1] - cz) / n;
  return { cx, cz, r };
}

/** Finds towers of round glass slices under a glass dome higher than wide. */
export function findBullets(parts: readonly BuildingPart[]): Bullet[] {
  return parts.flatMap((dome): Bullet[] => {
    if (dome.roof !== 'dome' || dome.surface !== 'glass' || dome.rings[0].length < 40) return [];
    const { cx, cz, r } = circle(dome);
    if (r < 15 || dome.roofHeight < 2 * r) return [];
    const slices = parts.filter((p) => {
      if (p === dome || p.roof !== 'flat' || p.surface !== 'glass' || p.top > dome.top - dome.roofHeight + 0.5) return false;
      const c = circle(p);
      return Math.hypot(c.cx - cx, c.cz - cz) < 3 && Math.abs(c.r - r) < r * 0.4;
    });
    return [{ parts: [...slices.sort((a, b) => a.bottom - b.bottom), dome], cx, cz }];
  });
}

/** Appends the lattice tower: panes to `glass`, the frame to `plain`. */
export function appendBullet(b: Bullet, glass: Mesher, plain: Mesher): void {
  const dome = b.parts[b.parts.length - 1];
  const eave = dome.top - dome.roofHeight;
  const domeRadius = circle(dome).r;
  const levels = [...b.parts.slice(0, -1).map((p) => ({ y: (p.bottom + p.top) / 2, r: circle(p).r })), { y: eave, r: domeRadius }];
  const radius = (y: number): number => {
    if (y >= eave) return domeRadius * Math.sqrt(Math.max(0, 1 - ((y - eave) / dome.roofHeight) ** 2));
    if (y <= levels[0].y) return levels[0].r;
    const i = levels.findIndex((l) => l.y >= y);
    const [lo, hi] = [levels[i - 1], levels[i]];
    return lo.r + ((hi.r - lo.r) * (y - lo.y)) / (hi.y - lo.y);
  };
  const base = b.parts[0].bottom;
  const height = dome.top - base;
  const rows = Math.round(height / ROW);
  const y = (k: number): number => base + (height * k) / rows;
  const angle = (i: number, k: number): number => ((i + k / 2) / NODES) * 2 * Math.PI;
  const at = (i: number, k: number, out = 0): Vec3 => {
    const r = radius(y(k)) + out;
    return [b.cx + Math.cos(angle(i, k)) * r, y(k), b.cz + Math.sin(angle(i, k)) * r];
  };
  const normal = (i: number, k: number): Vec3 => {
    const h = 0.5;
    const top = Math.min(y(k) + h, dome.top - 0.2);
    const slope = (radius(top - 2 * h) - radius(top)) / (2 * h);
    const l = Math.hypot(1, slope);
    return [Math.cos(angle(i, k)) / l, slope / l, Math.sin(angle(i, k)) / l];
  };
  const pane = (nodes: Array<[number, number]>, color: THREE.Color): void => {
    const normals = nodes.map(([i, k]) => normal(i, k));
    glass.face(nodes.map(([i, k]) => at(i, k)), normals[0], color, normals, nodes.map(([i, k]) => [angle(i, k) * domeRadius, y(k)]));
  };
  for (let k = 0; k < rows; k++) {
    const share = (k + 0.5) / rows;
    const last = k === rows - 1;
    for (let i = 0; i < NODES; i++) {
      const dark = share < COLLAR[1] && (share > COLLAR[0] || i % WELL_EVERY === 0);
      // Strip i lies between two neighbouring diagonals; the other diagonals cut it into triangles.
      pane([[i, k], [i + 1, k], [i, k + 1]], dark ? DARK : CLEAR);
      if (!last) pane([[i + 1, k], [i + 1, k + 1], [i, k + 1]], dark ? DARK : CLEAR);
      plain.beam(at(i, k, PROUD), at(i, k + 1, PROUD), 0.55, FRAME, last);
      plain.beam(at(i + 1, k, PROUD), at(i, k + 1, PROUD), 0.55, FRAME, last);
    }
  }
}
