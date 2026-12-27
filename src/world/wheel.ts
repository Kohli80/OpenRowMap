import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import type { Wheel } from '../route/routeFormat';
import { Mesher, type Vec3 } from './mesher';

// The London Eye (add-london-test-route). In OSM its rim is a stack of flat blocks without spokes, so it gets
// its own model: a three-chord rim, cable spokes, level glass capsules, and two legs leaning in from the land.

const WHITE = new THREE.Color(0xe9ebea);
const CABLE = new THREE.Color(0xc3c8ca);
const GLASS = new THREE.Color(0x93abb8);
const SHELL = new THREE.Color(0xdfe5e7);

const RIM_STEPS = 64;
const CAPSULE_RINGS = 6;
const CAPSULE_SIDES = 8;

export function appendWheel(m: Mesher, w: Wheel): void {
  // u runs in the plane of the wheel, n across it towards the land.
  const [nx, nz] = [-w.uz * w.land, w.ux * w.land];
  const hub = w.ground + w.hub;
  const at = (angle: number, r: number, across: number): Vec3 => [
    w.x + w.ux * Math.cos(angle) * r + nx * across,
    hub + Math.sin(angle) * r,
    w.z + w.uz * Math.cos(angle) * r + nz * across,
  ];
  const outer = w.radius;
  const inner = w.radius - 3.4;
  for (let i = 0; i < RIM_STEPS; i++) {
    const [a, b] = [(i / RIM_STEPS) * 2 * Math.PI, ((i + 1) / RIM_STEPS) * 2 * Math.PI];
    for (const s of [-1, 1]) {
      m.beam(at(a, outer, s * 3), at(b, outer, s * 3), 0.7, WHITE);
      m.beam(at(a, outer, s * 3), at(b, inner, 0), 0.32, WHITE, false);
      m.beam(at(a, inner, 0), at(b, outer, s * 3), 0.32, WHITE, false);
      // Spokes from both ends of the hub to the inner chord.
      m.beam(at(a, 1.6, (i % 2 ? 1 : -1) * s * 4.2), at(a, inner, 0), 0.09, CABLE, false);
    }
    m.beam(at(a, inner, 0), at(b, inner, 0), 0.8, WHITE, false);
    m.beam(at(a, outer, -3), at(a, outer, 3), 0.35, WHITE, false);
  }
  // Hub and spindle, which sticks out over the legs on the land side.
  const spindle = (from: number, to: number, r: number) => {
    const N = 12;
    for (let k = 0; k < N; k++) {
      const [a, b] = [(k / N) * 2 * Math.PI, ((k + 1) / N) * 2 * Math.PI];
      const mid = (a + b) / 2;
      m.face([at(a, r, from), at(b, r, from), at(b, r, to), at(a, r, to)], [w.ux * Math.cos(mid), Math.sin(mid), w.uz * Math.cos(mid)], WHITE);
      for (const [end, s] of [[from, -1], [to, 1]]) m.face([at(a, r, end), at(b, r, end), at(0, 0, end)], [nx * s, 0, nz * s], WHITE);
    }
  };
  spindle(-6, 12, 1.5);
  spindle(-4.8, -3.6, 2.6);
  spindle(3.6, 4.8, 2.6);
  // Legs, thickest in the middle, and the cables holding the spindle back.
  const top = at(0, 0, 10);
  for (const s of [-1, 1]) {
    const foot: Vec3 = [w.x + nx * w.reach + w.ux * s * w.stance, w.ground - 1, w.z + nz * w.reach + w.uz * s * w.stance];
    const point = (f: number): Vec3 => [foot[0] + (top[0] - foot[0]) * f, foot[1] + (top[1] - foot[1]) * f, foot[2] + (top[2] - foot[2]) * f];
    const cuts = [0, 0.15, 0.4, 0.7, 0.9, 1];
    const sizes = [1.8, 2.7, 3.2, 2.8, 1.9];
    for (let k = 0; k < sizes.length; k++) m.beam(point(cuts[k]), point(cuts[k + 1]), sizes[k], WHITE);
    for (const d of [2, 5]) m.beam(at(0, 0, 12), [w.x + nx * w.reach * 1.75 + w.ux * s * d, w.ground, w.z + nz * w.reach * 1.75 + w.uz * s * d], 0.22, CABLE, false);
  }
  // Capsules stay level: egg shapes with their long side across the wheel.
  for (let i = 0; i < w.capsules; i++) {
    const a = ((i + 0.5) / w.capsules) * 2 * Math.PI;
    const [cx, cy, cz] = at(a, w.radius + 3.6, 0);
    const p = (ring: number, sideAt: number): Vec3 => {
      const f = (ring / CAPSULE_RINGS) * Math.PI;
      const r = 2.15 * Math.sin(f) ** 0.7;
      const g = (sideAt / CAPSULE_SIDES) * 2 * Math.PI;
      const across = -4 * Math.cos(f);
      return [cx + nx * across + w.ux * Math.cos(g) * r, cy + Math.sin(g) * r, cz + nz * across + w.uz * Math.cos(g) * r];
    };
    for (let ring = 0; ring < CAPSULE_RINGS; ring++) {
      for (let k = 0; k < CAPSULE_SIDES; k++) {
        const corners = [p(ring, k), p(ring, k + 1), p(ring + 1, k + 1), p(ring + 1, k)];
        const c = corners.reduce((sum, q) => [sum[0] + q[0] / 4, sum[1] + q[1] / 4, sum[2] + q[2] / 4], [0, 0, 0]);
        const pts = ring === 0 ? corners.slice(1) : ring === CAPSULE_RINGS - 1 ? corners.slice(0, 3) : corners;
        m.face(pts, [c[0] - cx, c[1] - cy, c[2] - cz], k >= CAPSULE_SIDES / 2 ? SHELL : GLASS);
      }
    }
    // Held from inside, whichever side of the rim they are on.
    for (const s of [-1.6, 1.6]) m.beam([cx + nx * s, cy, cz + nz * s], at(a, w.radius, s), 0.3, WHITE, false);
  }
}

/** The wheels of a route as one mesh, or undefined if it has none. */
export function buildWheels(route: Pick<LoadedRoute, 'meta'>): THREE.Mesh | undefined {
  if (!route.meta.wheels?.length) return undefined;
  const m = new Mesher();
  for (const w of route.meta.wheels) appendWheel(m, w);
  const mesh = new THREE.Mesh(m.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'wheels';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
