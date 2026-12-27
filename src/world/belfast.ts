import * as THREE from 'three';
import type { BuildingPart } from '../route/routeFormat';
import { Mesher, type Vec3 } from './mesher';
import { Fitter, appendHull, halfBeam, hullAt, hullNormal, hullPoint, type Hull } from './shipModels';
import { SURFACE, addSurfaces } from './surfaces';

// HMS Belfast in the Pool of London (add-bridge-life). OpenStreetMap maps her as a pile of 33 boxes; their places give
// the layout of this model: turrets, superstructure, funnels and masts stand where the map has them.

/** Middle of the ship, the direction of the bow, and the length and beam from the map outline. */
export const BELFAST = { x: 1292.4, z: -231.3, bowX: -0.9578, bowZ: -0.2874, length: 186, beam: 21, water: 2.2 };
/** All boxes of the ship have this wall colour. */
const MAPPED_COLOUR = 0xb1b6ba;

/** Whether a building part belongs to the ship and is replaced by the model. */
export function isBelfast(p: BuildingPart): boolean {
  if (p.wallColor !== MAPPED_COLOUR) return false;
  return Math.hypot(p.rings[0][0] - BELFAST.x, p.rings[0][1] - BELFAST.z) < 110;
}

const C = (hex: number) => new THREE.Color(hex);
// Camouflage of 1942 to 1944: pale grey with panels of blue-grey and dark grey.
const LIGHT = C(0xa9b0b3);
const MID = C(0x6f8494);
const DARK = C(0x434c54);
const DECK = C(0xa58d6b);
const STEEL = C(0x7d868a);
const BLACK = C(0x1c1e20);

/** Share of the height of the hull where the black band at the waterline ends. */
const BAND = 0.13;

/** The ship with the waterline at y = 0 and the bow at +z. */
export function belfastModel(): Mesher {
  const m = new Mesher();
  const f = new Fitter(m);
  const { length: L, beam: B } = BELFAST;
  // The forecastle deck is one storey higher than the quarterdeck, which starts 33 m behind the middle.
  const step = 0.5 - 33 / L;
  const hull: Hull = {
    length: L, beam: B, stern: 0.2, bow: 0.42, transom: 0.16, stem: 0.015, round: 1.55, flare: 0.5,
    deck: (t) => (t < step ? 5.9 : t < step + 0.004 ? 5.9 + (2 * (t - step)) / 0.004 : 7.9 + 2.3 * Math.max(0, (t - 0.72) / 0.28) ** 1.7),
    bands: [[BAND, C(0x23262a)]],
  };
  const stations = [...Array.from({ length: 15 }, (_, i) => (i / 15) * step), step, step + 0.004, ...Array.from({ length: 26 }, (_, i) => step + 0.004 + ((i + 1) / 26) * (1 - step - 0.004))];
  appendHull(m, hull, DECK, stations);
  // Above the black band the hull is painted in panels, from [a0, a1] at the waterline to [b0, b1] at the deck as shares
  // of the length, with pale grey between them. Its faces are cut along the edges of the paint, so nothing lies on top.
  type Flat = [number, number];
  /** The part of a convex polygon where `side` is not negative. */
  const cut = (poly: Flat[], side: (p: Flat) => number) => poly.flatMap((p, i): Flat[] => {
    const q = poly[(i + 1) % poly.length];
    const [d, e] = [side(p), side(q)];
    const k = d / (d - e);
    const cross: Flat[] = (d > 1e-9 && e < -1e-9) || (d < -1e-9 && e > 1e-9) ? [[p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]] : [];
    return d >= -1e-9 ? [p, ...cross] : cross;
  });
  const panels: Array<[number, number, number, number, THREE.Color]> = [[0.02, 0.1, 0.02, 0.16, MID], [0.17, 0.27, 0.21, 0.24, DARK], [0.34, 0.4, 0.328, 0.46, MID], [0.47, 0.6, 0.52, 0.57, DARK], [0.63, 0.7, 0.6, 0.76, MID], [0.78, 0.88, 0.82, 0.9, DARK]];
  const between = [...panels, [1, 1, 1, 1, LIGHT] as const].map(([a, , b], i): (typeof panels)[number] => [panels[i - 1]?.[1] ?? 0, a, panels[i - 1]?.[3] ?? 0, b, LIGHT]);
  for (const [a0, a1, b0, b1, color] of [...panels, ...between]) {
    const [from, to] = [[a0, b0], [a1, b1]].map(([a, b]) => (up: number) => a + ((b - a) * (up - BAND)) / (1 - BAND));
    for (const [low, high] of [[BAND, 0.6], [0.6, 1]]) for (let i = 0; i + 1 < stations.length; i++) {
      const [t0, t1] = [stations[i], stations[i + 1]];
      const field = cut(cut([[from(low), low], [to(low), low], [to(high), high], [from(high), high]], ([t]) => t - t0), ([t]) => t1 - t);
      const share = ([t, up]: Flat) => [(t - t0) / (t1 - t0), (up - low) / (high - low)];
      // Two flat triangles between two stations, the front lower and the aft upper one.
      for (const s of [-1, 1]) for (const lower of [1, -1]) {
        const poly = cut(field, (p) => (share(p)[0] - share(p)[1]) * lower);
        if (poly.length < 3) continue;
        const [a, b, c] = [hullPoint(hull, s, t0, low), lower > 0 ? hullPoint(hull, s, t1, low) : hullPoint(hull, s, t0, high), hullPoint(hull, s, t1, high)];
        const on = (p: Flat) => {
          const [k, l] = lower > 0 ? share(p) : share(p).reverse();
          return a.map((v, i) => v + (b[i] - v) * k + (c[i] - b[i]) * l) as Vec3;
        };
        const normals = poly.map(([t, up]) => hullNormal(hull, s, t, up));
        m.face(poly.map(on), normals[0], color, normals);
      }
    }
  }
  // Flat stern and stem.
  for (const [t, d] of [[0, -1], [1, 1]]) for (const [low, high] of [[BAND, 0.6], [0.6, 1]]) {
    m.face([hullPoint(hull, -1, t, low), hullPoint(hull, 1, t, low), hullPoint(hull, 1, t, high), hullPoint(hull, -1, t, high)], [0, 0, d], LIGHT);
  }
  // Portholes in two rows, anchors and chains at the bow.
  for (let i = 0; i < 34; i++) {
    const [x, y, z] = hullAt(hull, 1, 0.12 + i * 0.02, 4.2);
    f.discs(x, y, z, 0.24, 0.17, STEEL, BLACK, 0.09);
  }
  for (const s of [-1, 1]) m.beam(hullAt(hull, s, 0.95, 6.6, 0.1), hullAt(hull, s, 0.95, 5.2, 0.1), 0.6, BLACK);

  const house = (z: number, length: number, width: number, y0: number, y1: number, color = LIGHT) => f.cabin(z, length, width, y0, y1, color, STEEL);
  /** Triple six-inch turret: a faceted gunhouse on its barbette, barrels raised a little. `dir` 1 points to the bow. */
  const turret = (z: number, base: number, dir: number, foot = base - 2.6) => {
    m.lathe(0, z, foot, [[0, 3.6], [base - foot, 3.6], [base - foot + 0.01, 0]], 20, STEEL, 0, true);
    const wide = 3.5;
    const p = (x: number, y: number, dz: number): Vec3 => [x, base + y, z + dir * dz];
    const low: Array<[number, number]> = [[-wide, -4], [wide, -4], [wide, 1.6], [2.3, 4], [-2.3, 4], [-wide, 1.6]];
    const high: Array<[number, number]> = [[-wide * 0.94, -3.8], [wide * 0.94, -3.8], [wide * 0.92, 1.2], [2.1, 2.9], [-2.1, 2.9], [-wide * 0.92, 1.2]];
    low.forEach(([x0, z0], i) => {
      const j = (i + 1) % low.length;
      m.face([p(x0, 0, z0), p(low[j][0], 0, low[j][1]), p(high[j][0], 2.4, high[j][1]), p(high[i][0], 2.4, high[i][1])], [(x0 + low[j][0]) / 2, 0.3, (dir * (z0 + low[j][1])) / 2], MID);
    });
    m.face(high.map(([x, dz]) => p(x, 2.4, dz)), [0, 1, 0], LIGHT);
    m.face(low.map(([x, dz]) => p(x, 0, dz)), [0, -1, 0], MID);
    for (const x of [-1.5, 0, 1.5]) {
      for (const [d0, d1, thick] of [[3, 6, 0.55], [6, 11, 0.36]]) m.beam(p(x, 1.3 + (d0 - 3) * 0.13, d0), p(x, 1.3 + (d1 - 3) * 0.13, d1), thick, STEEL);
      m.beam(p(x, 1.05, 2.8), p(x, 1.6, 3.6), 0.95, BLACK);
    }
  };
  // Along the ship as in the map; the bow is at +z.
  turret(62, 8.9, 1);
  turret(52, 11.4, 1, 7.8);
  turret(-52, 9.2, -1);
  turret(-62, 6.6, -1);
  f.box(-52, 13, 11, 5.9, 7.9, LIGHT);

  // Forward superstructure with the bridge, stepping back upwards.
  house(40, 26, 15, 7.9, 10.4);
  house(33, 19, 13.5, 10.4, 13.9);
  house(35, 13, 11.5, 13.9, 16.6, MID);
  house(36.5, 9, 10, 16.6, 19.2);
  f.panes(33.2, 40.2, 6, 0.3, 10, 17.5, 18.5);
  f.front(41, 1, 8, 7, 17.5, 18.5);
  f.panes(28.7, 41.3, 7, 0.9, 11.5, 14.8, 15.7);
  f.panes(24.5, 41, 9, 1, 13.5, 11.6, 12.4);
  f.box(37.5, 6, 12.6, 19.2, 19.35, STEEL);
  // Directors for the guns: drums with range-finder arms.
  for (const [z, y, foot] of [[34, 19.2, 19.2], [-40, 14.4, 13]]) {
    if (foot < y) m.lathe(0, z, foot, [[0, 1.1], [y - foot, 1.1], [y - foot, 1.5]], 16, STEEL, 0, true);
    m.lathe(0, z, y, [[0, 1.5], [1.4, 1.7], [2.6, 1.6], [2.9, 0]], 16, MID, 0, true);
    m.beam([-3.2, y + 1.8, z], [3.2, y + 1.8, z], 0.5, STEEL);
  }
  // Midships: hangar, boat deck, cranes, anti-aircraft guns.
  house(20, 12, 14.5, 7.9, 13.4);
  house(4, 24, 9, 7.9, 10.6);
  house(-14, 14, 10, 7.9, 11);
  house(-27, 14, 12, 5.9, 10.4);
  house(-40, 13, 9.5, 5.9, 13, MID);
  f.panes(-33, -21, 6, 0.9, 12, 8.8, 9.6);
  f.panes(-45, -35, 5, 1, 9.5, 11, 11.8);
  f.panes(15, 25, 4, 1.2, 14.5, 10.8, 11.8);

  /** Twin four-inch gun behind its shield. */
  for (const z of [-4, -12]) for (const s of [-1, 1]) {
    m.lathe(s * 7.2, z, 7.9, [[0, 1.3], [0.7, 1.2], [0.71, 0]], 12, STEEL, 0, true);
    m.box(s * 7.2, z, 0, 1, 2.4, 2.6, 8.6, 10.6, MID);
    for (const d of [-0.4, 0.4]) m.beam([s * 8, 9.9, z + d], [s * 11, 11.2, z + d], 0.2, STEEL);
  }
  // Two upright funnels with caps, pipes and rungs.
  for (const [z, y0] of [[2, 10.6], [-24.8, 10.4]]) {
    const ring = (rx: number, rz: number): Array<[number, number]> => Array.from({ length: 24 }, (_, i) => [rx * Math.cos((i / 24) * 2 * Math.PI), z + rz * Math.sin((i / 24) * 2 * Math.PI)]);
    const wall = (r0: [number, number], r1: [number, number], a: number, b: number, color: THREE.Color) => {
      const [p0, p1] = [ring(...r0), ring(...r1)];
      for (let i = 0; i < 24; i++) {
        const j = (i + 1) % 24;
        const n = (k: number): Vec3 => [Math.cos((k / 24) * 2 * Math.PI), 0, Math.sin((k / 24) * 2 * Math.PI)];
        m.face([[p0[i][0], a, p0[i][1]], [p0[j][0], a, p0[j][1]], [p1[j][0], b, p1[j][1]], [p1[i][0], b, p1[i][1]]], n(i + 0.5), color, [n(i), n(j), n(j), n(i)]);
      }
    };
    wall([2.1, 2.9], [2, 2.75], y0, 16.5, LIGHT);
    wall([2, 2.75], [1.95, 2.7], 16.5, 19.6, z > 0 ? MID : LIGHT);
    wall([1.95, 2.7], [2.15, 2.95], 19.55, 19.7, BLACK);
    wall([2.15, 2.95], [2.15, 2.95], 19.7, 20.9, BLACK);
    m.cap([ring(2.15, 2.95)], 20.9, C(0x0c0d0e));
    for (const s of [-1, 1]) m.beam([s * 0.8, y0, z + 3.1], [s * 0.8, 20.4, z + 2.95], 0.3, STEEL);
  }
  // Tripod masts with yards, platforms and radar.
  for (const [z, top, y0] of [[26, 32, 13.9], [-15, 28.5, 11]]) {
    m.beam([0, y0, z], [0, top, z], 0.6, STEEL);
    for (const s of [-1, 1]) m.beam([s * 2.6, y0 - 0.6, z - 4], [0, top * 0.78, z], 0.42, STEEL);
    f.box(z, 2.6, 3, top * 0.78, top * 0.78 + 0.3, STEEL);
    f.box(z, 1.8, 2, top * 0.78 + 0.3, top * 0.78 + 1.5, MID);
    m.beam([-5, top * 0.87, z], [5, top * 0.87, z], 0.18, STEEL);
    m.beam([-3, top * 0.95, z], [3, top * 0.95, z], 0.14, STEEL);
    m.beam([-1.7, top * 0.82, z + 1.4], [1.7, top * 0.82, z + 1.4], 0.9, STEEL);
    // Stays and signal halyards.
    for (const s of [-1, 1]) for (const d of [-3.5, -4.5]) m.beam([s * -d, top * 0.87, z], [s * 4.6, y0 - 2, z - 2 + d * 0.4], 0.05, BLACK);
  }
  m.beam([0, 31.8, 26], [0, 28.3, -15], 0.06, BLACK);
  m.beam([0, 28.3, -15], [0, 6.5, -90], 0.06, BLACK);
  m.beam([0, 31.8, 26], [0, 10.5, 90], 0.06, BLACK);
  // Boats on their davits, cranes.
  for (const s of [-1, 1]) {
    for (const z of [12, 4]) {
      f.boat(s * 6.6, 9.6, z, 8, 2.4);
      for (const d of [-3, 3]) m.beam([s * 5.6, 7.9, z + d], [s * 7, 11.3, z + d], 0.18, STEEL);
    }
    m.beam([s * 5.4, 7.9, 10], [s * 5.4, 14, 10], 0.5, STEEL);
    m.beam([s * 5.4, 14, 10], [s * 7.5, 16, -2], 0.35, STEEL);
  }
  // Railings along the deck edge.
  const edge = (t: number, s: number): Vec3 => [s * (halfBeam(hull, t) - 0.15), hull.deck(t), (t - 0.5) * L];
  for (const s of [-1, 1]) {
    f.rail(Array.from({ length: 10 }, (_, i) => edge(0.02 + ((step - 0.03) * i) / 9, s)), 1.05, 2.6);
    f.rail(Array.from({ length: 20 }, (_, i) => edge(step + 0.01 + ((0.985 - step) * i) / 19, s)), 1.05, 2.6);
  }
  // Hatches, winches, bollards; visitors; the white ensign.
  for (const [z, w, h] of [[74, 2.2, 0.9], [70, 1.2, 1.4], [80, 1.6, 0.8]]) f.box(z, w, w * 1.3, hull.deck(0.5 + z / L), hull.deck(0.5 + z / L) + h, STEEL);
  for (const z of [-76, -71]) f.box(z, 2, 2.4, 5.9, 6.7, STEEL);
  for (const s of [-1, 1]) for (const z of [84, 66, -70, -82]) for (const d of [-0.4, 0.4]) f.pole(s * (halfBeam(hull, 0.5 + z / L) - 0.7), z + d, hull.deck(0.5 + z / L), hull.deck(0.5 + z / L) + 0.6, 0.18, BLACK);
  const shirts = [0xb23a35, 0xe8e4da, 0x3f6d8c, 0xd9b54a, 0x5a7a52, 0x2f3d55];
  [[-3, -72], [1.5, -74], [2.3, -73.5], [-4, -44], [6, 46], [-5.5, 47], [2.5, 71], [-1, 86]].forEach(([x, z], i) => f.person(x, hull.deck(0.5 + z / L), z, i * 1.7, false, shirts[i % 6], 0x2c3444, 0x4a3626));
  m.beam([0, 5.9, -91.5], [0, 11.5, -93], 0.12, C(0xe8e8e4));
  // The ensign in nine fields: red cross, blue corner at the staff. Its free end hangs a little.
  const [across, high] = [[-92.8, -94.6, -95, -96.6], [9.2, 10.15, 10.45, 11.4]];
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    const at = (a: number, b: number): Vec3 => [0, high[b] + (across[a] - across[0]) * 0.055, across[a]];
    m.face([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], [s, 0, 0], C(i === 1 || k === 1 ? 0xc02026 : i === 0 && k === 2 ? 0x21386e : 0xf0efea));
  }
  return m;
}

/** The ship at her berth. */
export function buildBelfast(): THREE.Mesh {
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 25, specular: 0x202326 });
  addSurfaces(material, true, 0.3);
  const mesh = new THREE.Mesh(belfastModel().geometry(false, SURFACE.steel, true), material);
  mesh.name = 'HMS Belfast';
  mesh.position.set(BELFAST.x, BELFAST.water, BELFAST.z);
  mesh.rotation.y = Math.atan2(BELFAST.bowX, BELFAST.bowZ);
  return mesh;
}
