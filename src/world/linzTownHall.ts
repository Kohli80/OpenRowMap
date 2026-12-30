import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { shrink } from './linzCastle';
import type { Mesher, Ring, Vec3 } from './mesher';
import { SURFACE } from './surfaces';

// The Neues Rathaus in Linz: storeys of dark windows between slabs and posts of concrete that step back like terraces,
// overgrown, around a courtyard, under a roof of black ribs. Outline from OpenStreetMap (r366654), steps and heights read
// off the laser scan (DSM and DTM of the BEV, 1 m), axes, bays, stairs and plants off photographs. The courtyard and the
// roofs cannot be seen from the river and are plain; the two small light wells are left out.

const C = (hex: number) => new THREE.Color(hex);
const WINDOW = C(0x30383c);
const RIBS = C(0x2f3335);
const STONE = C(0x9b968b);
const GREENS = [C(0x4c6233), C(0x5d7339), C(0x3f5530), C(0x6f7d42)];
const BLOOM = C(0x8d7aa0);

/** Metres above the sea: the square in front, one storey, the upright front of the main block, its last storey and roof. */
export const TOWN_HALL = { square: 261, storey: 3.8, front: 280, last: 284.2, roof: 287.7 } as const;
/** Top of the lower wing, three storeys, and of the one at the square, one storey. */
const WING = TOWN_HALL.square + 3 * TOWN_HALL.storey;
const PAVILION = TOWN_HALL.square + TOWN_HALL.storey;
const BURIED = 250;
/** The slabs reach this far beyond the windows; the posts stand below them at this distance from each other, metres. */
const OUT = 1.1;
const AXES = 3.6;

export function appendLinzTownHall(l: Landmark, opaque: Mesher, glass: Mesher, detail: Mesher): void {
  const concrete = new THREE.Color(l.color);
  const light = concrete.clone().multiplyScalar(1.12);
  const outer = l.rings[0];
  const main: Ring = l.main!;
  const court = l.rings.slice(1).reduce((a, b) => (b.length > a.length ? b : a));
  const { square, storey, front, last, roof } = TOWN_HALL;
  /** Even noise from 0 to 1, always the same. */
  let seed = 7;
  const chance = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // The lower wing around the main block to the west and south, and the pavilion at the square, which it meets at `seam`.
  const seam: [number, number] = [-1493.97, 1339.31];
  const wing: Ring = [main[3], outer[39], outer[38], outer[36], outer[35], outer[34], outer[28], outer[27], outer[25], outer[24], outer[22], outer[20], seam, outer[4], outer[2], main[2]];
  const pavilion: Ring = [outer[4], seam, outer[19], outer[17], outer[10], outer[5]];
  const steps: Ring = [outer[17], outer[14], outer[13], outer[10]];

  const as = (surface: number, draw: () => void) => {
    opaque.surface = detail.surface = surface;
    draw();
    opaque.surface = detail.surface = -1;
  };
  const slab = (ring: Ring, y0: number, y1: number, out: number, holes: Ring[] = []) => as(SURFACE.concrete, () => opaque.prism([shrink(ring, -out), ...holes], y0, y1, concrete, light, true));
  /** Direction out of a ring at its edge from corner i. */
  const outward = (ring: Ring, i: number): { a: [number, number]; ux: number; uz: number; nx: number; nz: number; length: number } => {
    const turn = Math.sign(ring.reduce((s, [x, z], k) => s + x * ring[(k + 1) % ring.length][1] - ring[(k + 1) % ring.length][0] * z, 0));
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    return { a, ux, uz, nx: uz * turn, nz: -ux * turn, length };
  };
  /** Posts and hanging plants along the edges that face the river or the street upstream. */
  const dress = (ring: Ring, y0: number, y1: number, edges: number[]) => {
    for (const i of edges) {
      const e = outward(ring, i);
      const at = (s: number, out: number): [number, number] => [e.a[0] + e.ux * s + e.nx * out, e.a[1] + e.uz * s + e.nz * out];
      const n = Math.max(1, Math.round(e.length / AXES));
      as(SURFACE.concrete, () => {
        for (let k = 0; k <= n; k++) {
          const [x, z] = at((k * e.length) / n, OUT / 2 - 0.1);
          detail.box(x, z, e.ux, e.uz, 0.62, OUT, y0, y1 - 0.4, light);
        }
      });
      for (let y = y0 + storey; y < y1 + 0.1; y += storey) {
        // Plants hang over the edge of every terrace, more of them on the uppermost.
        for (let s = 1; s < e.length - 1; ) {
          const long = 0.8 + chance() * 3;
          if (chance() < (y > y1 - 1 ? 0.75 : 0.38)) {
            const [x, z] = at(Math.min(e.length - 1, s + long / 2), OUT + 0.06);
            detail.box(x, z, e.ux, e.uz, long, 0.55, y - 0.25 - chance() * 0.9, y + 0.15 + chance() * 0.5, GREENS[Math.floor(chance() * 4)]);
          }
          s += long + 0.4 + chance() * 2.5;
        }
      }
    }
  };
  const bush = (x: number, z: number, y: number, r: number, color: THREE.Color) =>
    detail.lathe(x, z, y, [[0, r * 0.6], [r * 0.4, r], [r * 0.95, r * 0.9], [r * 1.35, r * 0.5], [r * 1.5, 0]], 7, color, chance() * 6, true);

  // Storeys of the wing and the pavilion on a base of stone in the slope.
  as(SURFACE.stone, () => {
    opaque.prism([shrink(wing, -0.7)], BURIED, square, STONE, STONE);
    opaque.prism([shrink(pavilion, -0.7)], BURIED, square, STONE, STONE);
    opaque.prism([steps], BURIED, square, STONE, STONE);
  });
  for (const [ring, top] of [[wing, WING], [pavilion, PAVILION]] as const) {
    glass.walls([ring], square, top, WINDOW);
    for (let y = square + storey; y < top + 0.1; y += storey) {
      slab(ring, y - 1.15, y, OUT);
      slab(ring, y - 1.45, y - 1.15, OUT - 0.35);
    }
  }
  dress(wing, square, WING, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  dress(pavilion, square, PAVILION, [1, 2, 3, 4]);

  // The main block: five storeys upright, posts all around, open courtyard.
  as(SURFACE.stone, () => opaque.prism([shrink(main, -0.4), court], BURIED, square, STONE, STONE));
  glass.walls([main], square, front, WINDOW);
  // Plain walls to the courtyard.
  court.forEach((_, i) => {
    const { a, ux, uz, nx, nz, length } = outward(court, i);
    const [x, z] = [a[0] + ux * length, a[1] + uz * length];
    opaque.face([[a[0], square, a[1]], [x, square, z], [x, last, z], [a[0], last, a[1]]], [-nx, 0, -nz], concrete);
  });
  for (let y = square + storey; y < front + 0.1; y += storey) {
    slab(main, y - 1.15, y, OUT, [court]);
    slab(main, y - 1.45, y - 1.15, OUT - 0.35, [court]);
  }
  // Which edges of the main block look to the river (1) and upstream (2); above the wing only.
  dress(main, WING, front, [1, 2]);
  dress(main, square, WING, [0]);
  dress(main, WING, front, [0]);

  // The last storey stands back, with bays of rounded corners, under a roof of black ribs in steps.
  const ribs = (ring: Ring, y0: number, y1: number, n: number, by: number, holes: Ring[] = []) => {
    for (let k = 0; k < n; k++) {
      const [lo, hi] = [k, k + 1].map((i) => y0 + ((y1 - y0) * i) / n);
      // Every rib overhangs the groove under it.
      opaque.prism([shrink(ring, by * k), ...holes], lo + 0.16, hi, RIBS, RIBS, true);
      opaque.walls([shrink(ring, by * k + 0.35)], lo, lo + 0.16, RIBS);
    }
  };
  const back = shrink(main, 5.4);
  glass.walls([back], front, last - 1, WINDOW);
  slab(back, last - 1, last, 0.4, [court]);
  ribs(shrink(main, 5.6), last, roof, 4, 1.1, [court]);
  for (let i = 0; i < 4; i++) {
    const e = outward(main, i);
    const n = Math.round(e.length / 26);
    for (let k = 0; k < n; k++) {
      const middle = (e.length * (k + 0.5)) / n;
      const half = e.length / n / 2 - 3.4;
      const [near, far, cut] = [2.6, 7, 2.4];
      const p = (s: number, inward: number): [number, number] => [e.a[0] + e.ux * (middle + s) - e.nx * inward, e.a[1] + e.uz * (middle + s) - e.nz * inward];
      const bay: Ring = [p(-half, far), p(-half, near + cut), p(-half + cut * 0.3, near + cut * 0.3), p(-half + cut, near), p(half - cut, near), p(half - cut * 0.3, near + cut * 0.3), p(half, near + cut), p(half, far)];
      glass.walls([bay], front, last - 1.1, WINDOW);
      slab(bay, last - 1.1, last - 0.05, 0.5);
      slab(bay, last - 1.4, last - 1.1, 0.25);
      ribs(bay, last - 0.05, roof - 0.6, 3, 0.55);
    }
  }
  // Stairs between the terraces, seen as slanting cheeks of concrete.
  as(SURFACE.concrete, () => {
    const stairs = (ring: Ring, i: number, s: number, y: number, out: number, run: number) => {
      const e = outward(ring, i);
      const at = (d: number, h: number): Vec3 => [e.a[0] + e.ux * (s + d) + e.nx * out, h, e.a[1] + e.uz * (s + d) + e.nz * out];
      detail.beam(at(0, y + 0.3), at(run, y + storey + 0.3), 0.9, light);
    };
    stairs(main, 1, 62, WING, 2.6, 7);
    stairs(main, 2, 20, WING, 2.6, 7);
    stairs(wing, 11, 9, WING - storey, OUT + 0.6, 7);
  });

  // Bushes and small trees on the terraces.
  const plant = (ring: Ring, i: number, inward: number, y: number, r: number, gap: number) => {
    const e = outward(ring, i);
    for (let s = 2 + chance() * gap; s < e.length - 1.5; s += gap * (0.5 + chance())) {
      const back = inward + chance() * 1.5;
      bush(e.a[0] + e.ux * s - e.nx * back, e.a[1] + e.uz * s - e.nz * back, y - 0.05, r * (0.6 + 0.7 * chance()), r < 1.5 && chance() < 0.12 ? BLOOM : GREENS[Math.floor(chance() * 4)]);
    }
  };
  for (const i of [4, 6, 8, 9, 11, 12]) plant(wing, i, 1.4, WING, 1.3, 4.2);
  for (const i of [4, 6, 11]) plant(wing, i, 5, WING, 2.4, 7);
  for (const i of [0, 1, 2]) plant(main, i, 0.3, front, 0.7, 3.4);
  plant(pavilion, 1, 1, PAVILION, 0.8, 3);
}
