import * as THREE from 'three';
import { Mesher, type Vec3 } from './mesher';
import { appendBall, appendEnsign, appendLoft, appendSides, appendTube } from './shipLoft';
import { Fitter, halfBeam, hullAt, type Hull } from './shipModels';
import { SURFACE } from './surfaces';

// HMAS Vampire (D11), destroyer of the Daring class, as she lies at the maritime museum in Darling Harbour: two double
// turrets in front, one aft, slim upright funnels, white-grey radar domes. After photographs from the side and from above.

const C = (hex: number) => new THREE.Color(hex);
const GREY = C(0x8c9b95);
const PALE = C(0xa3afa9);
const DECK = C(0x77807d);
const STEEL = C(0x6d7774);
const BLACK = C(0x1d1f21);
const DOME = C(0xa9b4ae);
const AWNING = C(0xc2ab8e);
const WHITE = C(0xe9ebe8);

const L = 118.9;
/** The forecastle deck ends here; behind it the main deck lies one storey lower. */
const STEP = 0.5 - 6 / L;
const hull: Hull = {
  length: L, beam: 13.1, stern: 0.36, bow: 0.42, transom: 0.6, stem: 0.02, round: 1.9, flare: 0.5,
  deck: (t) => (t < STEP ? 3.7 : t < STEP + 0.012 ? 3.7 + (2.7 * (t - STEP)) / 0.012 : 6.4 + 2.3 * Math.max(0, (t - 0.62) / 0.38) ** 1.7),
  bands: [],
};
const deckAt = (z: number) => hull.deck(0.5 + z / L);

/** The ship with the waterline at y = 0 and the bow at +z. */
export function vampireModel(): Mesher {
  const m = new Mesher();
  const f = new Fitter(m);
  const stations = [...Array.from({ length: 11 }, (_, i) => (i / 10) * STEP), STEP + 0.004, STEP + 0.008, STEP + 0.012, ...Array.from({ length: 24 }, (_, i) => STEP + 0.012 + ((i + 1) / 24) * (0.988 - STEP))];
  appendSides(m, hull, [[() => 1.1, BLACK], [(t) => (1.1 + hull.deck(t)) / 2, GREY], [(t) => hull.deck(t), GREY]], stations);
  for (let i = 0; i + 1 < stations.length; i++) {
    const [a, b] = [stations[i], stations[i + 1]];
    m.face([hullAt(hull, -1, a, hull.deck(a)), hullAt(hull, 1, a, hull.deck(a)), hullAt(hull, 1, b, hull.deck(b)), hullAt(hull, -1, b, hull.deck(b))], [0, 1, -0.01], DECK);
  }
  // Portholes, anchors, and the number with its shadow on bow and stern.
  for (let i = 0; i < 16; i++) {
    const [x, y, z] = hullAt(hull, 1, 0.56 + i * 0.019, 4.9);
    f.discs(x - 0.02, y, z, 0.21, 0.15, STEEL, BLACK, 0.08);
  }
  for (const s of [-1, 1]) {
    m.beam(hullAt(hull, s, 0.945, 7.2, 0.08), hullAt(hull, s, 0.945, 5.6, 0.08), 0.45, STEEL);
    m.beam(hullAt(hull, s, 0.933, 5.9, 0.08), hullAt(hull, s, 0.957, 5.9, 0.08), 0.4, STEEL);
    const digit = (t: number, y0: number, y1: number, wide: number, lean: number, out: number, color: THREE.Color) => {
      const p = (dt: number, y: number, o: number) => hullAt(hull, s, t + (dt + (lean * (y - y0)) / (y1 - y0)) / L, y, o);
      const ring = (o: number): Vec3[] => [p(0, y0, o), p(wide, y0, o), p(wide, y1, o), p(0, y1, o)];
      appendLoft(m, [ring(-0.05), ring(out)], color, false);
    };
    for (const d of [0, 1.35]) {
      digit(0.895 + (d - 0.22) / L, 3.8, 6.4, 0.55, 0.5, 0.05, BLACK);
      digit(0.895 + d / L, 3.9, 6.5, 0.55, 0.5, 0.09, WHITE);
    }
    for (const d of [0, 0.7]) digit(0.05 + d / L, 2.1, 3.1, 0.24, 0, 0.06, WHITE);
  }

  const house = (z0: number, z1: number, width: number, y0: number, y1: number, color = GREY) => f.cabin((z0 + z1) / 2, z1 - z0, width, y0, y1, color, DECK);
  /** Double 4.5 inch turret: a house with rounded corners, two barrels. `dir` 1 points to the bow. */
  const turret = (z: number, base: number, dir: number, foot: number) => {
    m.lathe(0, z, foot, [[0, 2.2], [base - foot, 2.2], [base - foot + 0.01, 0]], 18, STEEL, 0, true);
    const outline = (k: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [];
      for (const [cx, cz, from] of [[1.55, 1.3, 0], [-1.55, 1.3, 90], [-1.55, -2, 180], [1.55, -2, 270]]) for (let a = 0; a <= 90; a += 30) {
        const q = ((from + a) * Math.PI) / 180;
        pts.push([(cx + 0.75 * Math.cos(q)) * k, (cz + 0.75 * Math.sin(q)) * k]);
      }
      return pts;
    };
    const ring = (y: number, k: number): Vec3[] => outline(k).map(([x, dz]) => [x, base + y, z + dir * dz]);
    appendLoft(m, [ring(-0.05, 1), ring(2.6, 1), ring(2.95, 0.93), ring(3.05, 0.8)], PALE);
    for (const x of [-0.95, 0.95]) {
      m.box(x, z + dir * 2.05, 0, 1, 0.12, 0.8, base + 0.9, base + 2.7, BLACK);
      appendTube(m, [x, base + 1.65, z + dir * 1.9], [x, base + 1.95, z + dir * 4], 0.27, 0.22, STEEL);
      appendTube(m, [x, base + 1.94, z + dir * 3.9], [x, base + 2.45, z + dir * 7.2], 0.14, 0.11, STEEL);
    }
    m.box(1.2, z - dir * 0.6, 0, 1, 0.9, 0.8, base + 3, base + 3.35, STEEL);
  };
  /** A mast of four legs with cross-braces between them. */
  const lattice = (z: number, y0: number, y1: number, w0: number, w1: number, floors: number, thick = 0.16) => {
    const leg = (x: number, d: number, k: number): Vec3 => {
      const w = (w0 + (w1 - w0) * k) / 2;
      return [x * w, y0 + (y1 - y0) * k, z + d * w];
    };
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    corners.forEach(([x, d], i) => {
      m.beam(leg(x, d, 0), leg(x, d, 1), thick, STEEL);
      const [x2, d2] = corners[(i + 1) % 4];
      for (let k = 0; k < floors; k++) {
        m.beam(leg(x, d, k / floors), leg(x2, d2, (k + 1) / floors), thick * 0.6, STEEL);
        m.beam(leg(x, d, (k + 1) / floors), leg(x2, d2, (k + 1) / floors), thick * 0.6, STEEL);
      }
    });
  };
  /** Slim oval funnel with a black top and a red badge. */
  const funnel = (z: number, y0: number, y1: number) => {
    const ring = (y: number, k: number): Vec3[] => Array.from({ length: 20 }, (_, i) => [1.15 * k * Math.cos((i / 20) * 2 * Math.PI), y, z + 1.7 * k * Math.sin((i / 20) * 2 * Math.PI)]);
    appendLoft(m, [ring(y0, 1.06), ring(y1 - 1.5, 1)], GREY);
    appendLoft(m, [ring(y1 - 1.5, 1.07), ring(y1, 1.07)], BLACK);
    for (const s of [-1, 1]) f.box(z, 0.7, 0.06, y1 - 3, y1 - 2.1, C(0xa8322b), s * 1.17);
  };

  // In front: turret A on the forecastle, B on the deck house, then the bridge.
  turret(37.8, deckAt(37.8) + 0.3, 1, deckAt(37.8) - 0.2);
  house(2, 33, 10.6, 6.2, 9.2);
  f.panes(6, 24, 7, 1.7, 10.6, 7.5, 8.1);
  turret(27.8, 9.5, 1, 9.2);
  house(8, 23, 8.6, 9.2, 12);
  house(9.5, 22, 7.6, 12, 14.6, PALE);
  house(18, 20.8, 10.2, 12.1, 13.2);
  f.front(22, 1, 6.6, 7, 13.1, 14);
  f.panes(14.5, 21.4, 6, 0.3, 7.6, 13.1, 14);
  f.panes(10, 21, 6, 1.1, 8.6, 10.3, 10.9);
  house(11, 17.5, 5.2, 14.6, 16.4);
  f.rail([[3.6, 14.6, 10], [3.6, 14.6, 21.6], [-3.6, 14.6, 21.6], [-3.6, 14.6, 10]], 1, 1.6);
  m.lathe(0, 19.4, 14.6, [[0, 0.7], [1.5, 0.7], [1.5, 1], [2.3, 1], [2.31, 0]], 14, STEEL, 0, true);
  for (const s of [-1, 1]) {
    f.door(5.3, 4.6, 6.5, STEEL);
    // Signal lamps, whip aerials, ladders.
    m.lathe(s * 4.4, 19.5, 13.2, [[0, 0.12], [0.8, 0.12], [0.8, 0.32], [1.4, 0.32], [1.41, 0]], 10, STEEL, 0, true);
    appendTube(m, [s * 3.3, 14.6, 12], [s * 3.9, 24, 12.8], 0.07, 0.04, STEEL, 6);
    m.beam([s * 4.8, 6.4, 1], [s * 4.8, 9.2, 2.2], 0.5, STEEL);
    // Rafts in their white drums.
    for (const z of [24.4, 6]) appendTube(m, [s * 4.6, 9.75, z], [s * 4.6, 9.75, z + 1.5], 0.36, 0.36, WHITE);
    for (const z of [24.8, 25.5, 6.4, 7.1]) f.box(z, 0.12, 0.6, 9.2, 9.75, STEEL, s * 4.6);
  }
  // Lattice foremast with the fire control radar under its dome, topmast and yards; funnel behind.
  lattice(9, 12, 19.4, 3.2, 1.9, 4);
  f.box(9.4, 3.4, 3.2, 19.4, 19.6, STEEL);
  m.lathe(0, 10, 19.6, [[0, 0.8], [0.7, 0.7]], 14, STEEL, 0, true);
  appendBall(m, 0, 21.4, 10, 1.35, DOME);
  appendTube(m, [0, 19.6, 8.2], [0, 28.6, 8.2], 0.2, 0.08, STEEL);
  for (const [y, w] of [[19.9, 4.6], [23.4, 1.7], [25, 1.3], [26.6, 1]]) m.beam([-w, y, 8.2], [w, y, 8.2], 0.12, STEEL);
  for (const s of [-1, 1]) {
    m.beam([s * 4.4, 19.8, 8.2], [s * 4.4, 21.1, 8.2], 0.1, STEEL);
    m.beam([s * 4.5, 19.9, 8.2], [s * 4.9, 9.2, 5.5], 0.04, BLACK);
  }
  f.box(7.9, 0.5, 2.6, 21.8, 22.3, STEEL);
  funnel(4, 9.2, 18);

  // Midships: awning over the end of the forecastle, boats on their davits.
  m.surface = SURFACE.cloth;
  f.box(-2.1, 8, 10.4, 8.95, 9.05, AWNING);
  m.surface = -1;
  for (const s of [-1, 1]) {
    for (const z of [1.7, -2, -5.4]) f.pole(s * 5, z, 6.3, 8.98, 0.06, STEEL);
    f.boat(s * 5.6, 7.1, -9.8, 7.6, 2.3);
    f.box(-9.6, 2.2, 1.4, 7.6, 8.5, WHITE, s * 5.6);
    for (const z of [-12.4, -7.2]) {
      m.beam([s * 4.6, 3.7, z], [s * 5.2, 9.4, z], 0.26, STEEL);
      m.beam([s * 5.2, 9.4, z], [s * 5.7, 9.4, z], 0.2, STEEL);
      m.beam([s * 5.6, 9.4, z], [s * 5.6, 7.6, z], 0.06, BLACK);
    }
  }
  // Aft: a long deck house, on it the after superstructure with funnel, search radar and the second dome.
  house(-44.5, -8, 9.4, 3.6, 6.2);
  f.box(-26.5, 37.6, 9.8, 6.2, 6.32, DECK);
  house(-27, -8.6, 7.4, 6.3, 8.8);
  house(-20.5, -9, 5.4, 8.8, 11.4, PALE);
  f.panes(-26, -10, 6, 1.6, 7.4, 7.5, 8.05);
  for (const z of [-41, -33, -18]) f.door(4.7, z, 3.95, STEEL);
  for (const s of [-1, 1]) {
    for (const z of [-37, -28.5, -22.5]) f.buoy(s * 4.72, 5.1, z, s, 0.4);
    // Bofors guns on their platforms beside the superstructure.
    for (const z of [-17.5, -24]) {
      m.lathe(s * 4.2, z, 6.3, [[0, 1.15], [1.1, 1.15], [1.1, 1], [0.3, 1], [0.31, 0]], 16, PALE, 0, true);
      m.lathe(s * 4.2, z, 6.4, [[0, 0.4], [1.2, 0.35], [1.21, 0]], 10, STEEL, 0, true);
      appendTube(m, [s * 4, 7.7, z], [s * 6.4, 9.1, z], 0.13, 0.08, STEEL);
      f.box(z, 0.8, 0.8, 7.4, 8.1, STEEL, s * 4);
    }
  }
  funnel(-15.8, 11.4, 14.8);
  lattice(-15.8, 11.4, 18.4, 4.2, 0.6, 4, 0.14);
  appendTube(m, [0, 18.2, -15.8], [0, 20.4, -15.8], 0.12, 0.07, STEEL);
  m.beam([-4.8, 18.3, -15.8], [4.8, 18.3, -15.8], 0.16, STEEL);
  for (const x of [-4.7, -2.4, 2.4, 4.7]) m.beam([x, 17.7, -15.8], [x, 19.2, -15.8], 0.1, STEEL);
  // The dish of the search radar: a curved grid before its feed.
  m.lathe(0, -10.6, 11.4, [[0, 0.95], [1.6, 0.6], [2.6, 0.5], [2.61, 0]], 12, STEEL, 0, true);
  const dish = (a: number, y: number, o: number): Vec3 => [Math.sin(a) * 3.6, y, -12.7 + Math.cos(a) * 3.2 + o];
  for (let i = 0; i < 6; i++) {
    const [a, b] = [-0.8 + (i * 1.6) / 6, -0.8 + ((i + 1) * 1.6) / 6];
    const ring = (q: number): Vec3[] => [dish(q, 14.3, 0), dish(q, 14.3, 0.14), dish(q, 16.8, 0.14), dish(q, 16.8, 0)];
    appendLoft(m, [ring(a), ring(b)], BLACK, false);
  }
  m.beam([0, 13.8, -10.6], [0, 14.6, -9.5], 0.5, STEEL);
  m.beam([0, 14.2, -10], [0, 14.6, -12.6], 0.18, STEEL);
  m.beam([0, 14.5, -12.6], [0, 15.8, -12.6], 0.3, STEEL);
  m.lathe(0, -23.2, 8.8, [[0, 1.9], [1.5, 1.9], [1.51, 1.2], [2, 1.1], [2.01, 0]], 18, PALE, 0, true);
  appendBall(m, 0, 11.9, -23.2, 1.35, DOME);
  house(-31, -27, 6, 6.3, 8.2);
  turret(-35.5, 6.6, -1, 6.3);

  // Quarterdeck: the covered well of the mortar, capstan, crane and ensign.
  f.box(-47.4, 5.6, 7.4, 3.6, 5, GREY);
  f.box(-47.4, 5, 6.8, 5, 5.12, PALE);
  m.lathe(0, -54, 3.7, [[0, 0.5], [0.5, 0.35], [0.8, 0.5], [0.81, 0]], 12, STEEL, 0, true);
  m.beam([-2.5, 3.7, -52], [-2.5, 6.4, -52], 0.3, STEEL);
  m.beam([-2.5, 6.3, -52], [-2.5, 7.6, -56], 0.22, STEEL);
  appendTube(m, [0, 3.6, -58.7], [0, 8.6, -59.6], 0.07, 0.05, WHITE, 6);
  m.surface = SURFACE.cloth;
  appendEnsign(m, 7, -59.45, 2.6, C(0xf0f0ec), C(0x22366e), C(0xc02830));
  m.surface = -1;
  // Forecastle: capstan, breakwater, bollards, jackstaff.
  m.lathe(0, 47.5, deckAt(47.5) - 0.1, [[0, 0.6], [0.6, 0.4], [1, 0.6], [1.01, 0]], 12, STEEL, 0, true);
  for (const s of [-1, 1]) {
    m.beam([0, deckAt(44) + 0.25, 44.4], [s * 3.6, deckAt(42) + 0.25, 42.4], 0.5, GREY);
    for (const z of [51, 40, 20, -30, -46, -56]) for (const d of [-0.35, 0.35]) f.pole(s * (halfBeam(hull, 0.5 + z / L) - 0.6), z + d, deckAt(z) - 0.1, deckAt(z) + 0.55, 0.16, BLACK);
  }
  appendTube(m, [0, deckAt(58.6) - 0.1, 58.6], [0, deckAt(58.6) + 2.4, 58.6], 0.06, 0.04, WHITE, 6);
  const edge = (t: number, s: number): Vec3 => [s * (halfBeam(hull, t) - 0.12), hull.deck(t) - 0.03, (t - 0.5) * L];
  for (const s of [-1, 1]) {
    f.rail(Array.from({ length: 9 }, (_, i) => edge(0.01 + ((STEP - 0.02) * i) / 8, s)), 1.05, 2.4);
    f.rail(Array.from({ length: 16 }, (_, i) => edge(STEP + 0.016 + ((0.97 - STEP) * i) / 15, s)), 1.05, 2.4);
  }
  // Visitors.
  const shirts = [0xb23a35, 0xe8e4da, 0x3f6d8c, 0xd9b54a, 0x5a7a52, 0x2f3d55];
  [[2.6, 46], [-1.6, 50], [5.2, 24], [5, -1], [4.2, -3], [2.2, -52], [1.2, -55.5], [-2, -54]].forEach(([x, z], i) => f.person(x, deckAt(z) - 0.02, z, i * 1.7, false, shirts[i % 6], 0x2c3444, 0x4a3626));
  return m;
}
