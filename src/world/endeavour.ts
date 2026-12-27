import * as THREE from 'three';
import { Mesher, type Vec3 } from './mesher';
import { appendEnsign, appendLoft, appendSides, appendTube } from './shipLoft';
import { Fitter, hullAt, type Hull } from './shipModels';
import { SURFACE } from './surfaces';

// The replica of HMB Endeavour, James Cook's ship, in Darling Harbour: a broad collier with a bluff bow, oiled sides, a
// black band above the pale bottom, blue upper works aft and three masts. After photographs of the replica.

const C = (hex: number) => new THREE.Color(hex);
const BOTTOM = C(0xdfe5dd);
const TAR = C(0x24211f);
const OILED = C(0xa8693a);
const BLUE = C(0x2b3f7e);
const YELLOW = C(0xd9a93c);
const PLANKS = C(0xb39468);
const SPAR = C(0xa9743f);
const ROPE = C(0x2d2721);
const RED = C(0x9c3a2c);
const CANVAS = C(0xcfc3a6);
const GLASS = C(0x1f2a33);

const L = 34;
const rail = (t: number) => 4.3 + 2.8 * Math.max(0, (0.46 - t) / 0.46) ** 1.4 + 1.5 * Math.max(0, (t - 0.62) / 0.38) ** 1.5;
const hull: Hull = { length: L, beam: 8.9, stern: 0.42, bow: 0.26, transom: 0.62, stem: 0.1, round: 2.4, flare: 0.22, deck: rail, bands: [] };
/** Steps down from the quarterdeck and up to the forecastle. */
const [AFT, FORE] = [0.33, 0.83];
const deck = (t: number) => (t <= AFT ? Math.max(4.6, rail(t) - 1.15) : t < FORE ? 3.15 : rail(t) - 0.75);
const deckAt = (z: number) => deck(0.5 + z / L);

/** The ship with the waterline at y = 0 and the bow at +z. */
export function endeavourModel(): Mesher {
  const m = new Mesher();
  const f = new Fitter(m);
  const stations = [0, 0.04, 0.09, 0.15, 0.21, 0.27, AFT, AFT + 0.001, 0.39, 0.46, 0.54, 0.62, 0.7, 0.74, 0.78, FORE - 0.001, FORE, 0.86, 0.89, 0.92, 0.945, 0.965, 0.98, 0.992, 1];
  // The blue of the upper works runs out towards the waist.
  const blue = (t: number) => 1.5 * Math.min(1, Math.max(0, (0.66 - t) / 0.36));
  appendSides(m, hull, [
    [() => 0.45, BOTTOM],
    [() => 1.45, TAR],
    [(t) => (1.45 + rail(t) - blue(t) * 1.1) / 2, OILED],
    [(t) => rail(t) - blue(t) * 1.1, OILED],
    [(t) => rail(t) - blue(t), YELLOW],
    [(t) => rail(t), BLUE],
  ], stations);
  // Rail, inner side of the bulwark, deck.
  const inside = (s: number, t: number, y: number): Vec3 => {
    const p = hullAt(hull, s, t, rail(t));
    return [s * Math.max(0.12, Math.abs(p[0]) - 0.28), y, p[2] * (1 - 0.012)];
  };
  for (let i = 0; i + 1 < stations.length; i++) {
    const [a, b] = [stations[i], stations[i + 1]];
    for (const s of [-1, 1]) {
      m.face([hullAt(hull, s, a, rail(a)), hullAt(hull, s, b, rail(b)), inside(s, b, rail(b)), inside(s, a, rail(a))], [0, 1, 0], TAR);
      m.face([inside(s, a, deck(a)), inside(s, b, deck(b)), inside(s, b, rail(b)), inside(s, a, rail(a))], [-s, 0, 0], RED);
    }
    m.face([inside(-1, a, deck(a)), inside(1, a, deck(a)), inside(1, b, deck(b)), inside(-1, b, deck(b))], [0, 1, a < 0.5 ? 0.01 : -0.01], PLANKS);
  }
  for (const [t, d] of [[0, 1], [1, -1]]) {
    m.face([hullAt(hull, -1, t, rail(t)), hullAt(hull, 1, t, rail(t)), inside(1, t, rail(t)), inside(-1, t, rail(t))], [0, 1, 0], TAR);
    m.face([inside(-1, t, deck(t)), inside(1, t, deck(t)), inside(1, t, rail(t)), inside(-1, t, rail(t))], [0, 0, d], RED);
  }
  const stern = -L / 2;
  // Stern: windows of the great cabin, gilded mouldings, lantern; rudder and stem post.
  for (const x of [-2, -1, 0, 1, 2]) {
    f.box(stern - 0.02, 0.12, 0.74, 4, 5.15, YELLOW, x);
    f.box(stern - 0.05, 0.12, 0.54, 4.1, 5.05, GLASS, x);
    f.box(stern - 0.07, 0.12, 0.06, 4.1, 5.05, YELLOW, x);
  }
  for (const y of [3.55, 5.55, 6.95]) f.box(stern - 0.02, 0.2, 5.5, y, y + 0.16, YELLOW);
  f.box(stern - 0.3, 0.7, 0.3, -0.6, 3.6, TAR);
  m.lathe(0, stern - 0.3, 7.1, [[0, 0.1], [0.5, 0.12], [0.55, 0.3], [1.15, 0.36], [1.4, 0.1], [1.41, 0]], 8, YELLOW);
  for (const s of [-1, 1]) {
    // Window at the quarter, with its carved frame.
    const [x, , z] = hullAt(hull, 1, 0.09, 4.6);
    f.box(z, 1.5, 0.3, 3.9, 5.5, YELLOW, s * x);
    f.box(z, 1, 0.3, 4.2, 5.2, GLASS, s * (x + 0.05));
  }
  appendLoft(m, [[-0.6, 16.4, 17.25], [2, 16.4, 17.4], [4.4, 16.5, 18], [5.6, 16.6, 18.9], [6.1, 16.7, 19]].map(([y, a, b]): Vec3[] => [[-0.2, y, a], [0.2, y, a], [0.2, y, b], [-0.2, y, b]]), TAR, false);
  // Planks at the side that spread the shrouds, steps, scuppers.
  type Mast = { z: number; top: number; topmast: number; truck: number; r: number; yards: Array<[number, number, boolean]>; shrouds: number };
  const masts: Mast[] = [
    { z: 10.6, top: 17.6, topmast: 27.6, truck: 34, r: 0.33, yards: [[14.4, 14.6, true], [20.6, 12, true], [28.4, 8, false]], shrouds: 6 },
    { z: -1, top: 18.8, topmast: 29.6, truck: 38, r: 0.36, yards: [[15.2, 16, true], [21.6, 13, true], [31.4, 8.6, false]], shrouds: 7 },
    { z: -9.4, top: 13.8, topmast: 20, truck: 25, r: 0.24, yards: [[12.3, 9.6, false], [17.2, 7, true]], shrouds: 4 },
  ];
  for (const { z, top, topmast, truck, r, yards, shrouds } of masts) {
    const foot = deckAt(z) - 0.2;
    // Lower mast with its iron bands, topmast before it, topgallant mast.
    appendTube(m, [0, foot, z], [0, top + 1.6, z], r, r * 0.8, SPAR, 10);
    for (let y = foot + 2.4; y < top - 1; y += 1.9) m.lathe(0, z, y, [[0, r * 0.9], [0, r * 1.08], [0.22, r * 1.08], [0.22, r * 0.8]], 10, TAR, 0, true);
    appendTube(m, [0, top - 0.6, z + r * 1.6], [0, topmast + 1, z + r * 1.6], r * 0.62, r * 0.45, SPAR);
    appendTube(m, [0, topmast - 0.4, z + r * 2.4], [0, truck, z + r * 2.4], r * 0.4, r * 0.18, SPAR);
    m.lathe(0, z + r * 2.4, truck - 0.02, [[0, 0], [0.01, 0.12], [0.1, 0.16], [0.16, 0]], 8, YELLOW, 0, true);
    // The top: a platform with a railing aft; crosstrees above.
    const wide = shrouds > 4 ? 1.75 : 1.15;
    m.lathe(0, z + 0.1, top - 0.12, [[0, 0], [0, wide], [0.16, wide], [0.17, 0]], 14, TAR);
    f.rail([[-wide * 0.75, top, z - wide * 0.5], [wide * 0.75, top, z - wide * 0.5]], 0.95, 1.2, TAR);
    for (const s of [-1, 1]) m.beam([s * 0.12, topmast + 0.1, z - 0.5], [s * 0.12, topmast + 0.1, z + 1.2], 0.12, TAR);
    m.beam([-0.9, topmast + 0.18, z + r * 2], [0.9, topmast + 0.18, z + r * 2], 0.12, TAR);
    // Yards, thinner towards the ends, with the sails rolled up on them.
    for (const [y, long, sail] of yards) {
      const [h, front] = [long / 2, z + r * (y > topmast ? 2.4 : y > top ? 1.6 : 0) + (y > topmast ? 0.2 : r + 0.14)];
      const round = (x: number, q: number, up: number, out: number): Vec3[] => Array.from({ length: 8 }, (_, i) => [x * h, y + up + q * Math.sin(((i + 0.5) / 8) * 2 * Math.PI), front + out + q * Math.cos(((i + 0.5) / 8) * 2 * Math.PI)]);
      appendLoft(m, [round(-1, 0.08, 0, 0), round(0, 0.17, 0, 0), round(1, 0.08, 0, 0)], TAR);
      if (sail) {
        m.surface = SURFACE.cloth;
        appendLoft(m, [[-0.86, 0.1], [-0.62, 0.23], [-0.3, 0.27], [0, 0.34], [0.3, 0.27], [0.62, 0.23], [0.86, 0.1]].map(([x, q]) => round(x, q, 0.2, 0.06)), CANVAS);
        m.surface = -1;
      }
      for (const s of [-1, 1]) {
        if (sail) {
          for (const k of [0.2, 0.42, 0.64]) m.lathe(s * h * k, front + 0.06, y + 0.2, [[-0.33, 0], [-0.32, 0.05], [0.32, 0.05], [0.33, 0]], 6, ROPE);
        }
        // Lifts that hold the ends of the yard.
        const hold = y > topmast ? truck - 1.5 : y > top ? topmast : top;
        m.beam([s * h * 0.96, y, front], [0, hold, front - 0.1], 0.045, ROPE, false);
      }
    }
    for (const s of [-1, 1]) {
      const span = shrouds * 0.52;
      const t = 0.5 + (z - 0.3 - span / 2) / L;
      const [y0, x0] = [rail(t) - 0.7, hullAt(hull, 1, t, rail(t) - 0.7)[0]];
      f.box(z - 0.3 - span / 2, span + 0.5, 0.9, y0, y0 + 0.14, TAR, s * (x0 + 0.2));
      // Shrouds from the plank to the top, crossed by ratlines.
      const foots = Array.from({ length: shrouds }, (_, i): Vec3 => [s * (x0 + 0.5), y0 + 0.1, z - 0.3 - i * 0.52]);
      const heads = foots.map((_, i): Vec3 => [s * 0.3, top - 0.2, z - 0.1 - i * 0.07]);
      const on = (i: number, k: number) => foots[i].map((v, c) => v + (heads[i][c] - v) * k) as Vec3;
      foots.forEach((p, i) => m.beam(p, heads[i], 0.07, ROPE, false));
      const steps = Math.round((top - y0) / 0.95);
      for (let q = 1; q < steps - 1; q++) m.beam(on(0, q / steps), on(shrouds - 1, q / steps), 0.04, ROPE, false);
      // The same above the top, and backstays down to the side.
      const [out, high] = [wide * 0.95, topmast - 0.1];
      for (const d of [0.35, -0.15, -0.65]) m.beam([s * out * (d < 0 ? 0.93 : 0.97), top + 0.02, z + d], [s * 0.14, high, z + r * 1.6 + d * 0.1], 0.05, ROPE, false);
      for (let q = 1; q < 8; q++) {
        const k = q / 9;
        const x = s * (out * 0.95 * (1 - k) + 0.14 * k);
        m.beam([x, top + (high - top) * k, z + 0.35 * (1 - k) + r * 1.6 * k], [x, top + (high - top) * k, z - 0.65 * (1 - k) + r * 1.6 * k], 0.035, ROPE, false);
      }
      m.beam([s * (x0 + 0.4), y0 + 0.1, z - 0.4 - span], [0, truck - 2, z + r * 2.4], 0.05, ROPE, false);
    }
  }
  // Bowsprit with the jibboom, its yard, and the stays that run down to it from mast to mast.
  const sprit = (k: number): Vec3 => [0, 5.7 + 7 * k, 15 + 10.4 * k];
  appendTube(m, sprit(0), sprit(0.62), 0.32, 0.24, SPAR, 10);
  appendTube(m, [0, sprit(0.45)[1] + 0.32, sprit(0.45)[2]], [0, sprit(1)[1] + 0.32, sprit(1)[2]], 0.17, 0.1, SPAR);
  for (const s of [-1, 1]) appendTube(m, [0, sprit(0.42)[1] - 0.38, sprit(0.42)[2]], [s * 4.6, sprit(0.42)[1] - 0.38, sprit(0.42)[2]], 0.13, 0.07, TAR);
  const [fore, main, mizzen] = masts;
  const stays: Array<[Vec3, Vec3, number]> = [
    [[0, fore.top, fore.z + 0.4], sprit(0.55), 0.09],
    [[0, fore.topmast, fore.z + 0.5], [0, sprit(0.92)[1] + 0.3, sprit(0.92)[2]], 0.06],
    [[0, fore.truck - 2, fore.z + 0.8], [0, sprit(0.99)[1] + 0.32, sprit(0.99)[2]], 0.045],
    [[0, main.top, main.z + 0.4], [0, deckAt(9.6) + 1, fore.z - 0.3], 0.09],
    [[0, main.topmast, main.z + 0.5], [0, fore.top + 0.8, fore.z - 0.2], 0.06],
    [[0, main.truck - 2, main.z + 0.8], [0, fore.topmast + 0.6, fore.z + 0.5], 0.045],
    [[0, mizzen.top, mizzen.z + 0.3], [0, 4.6, main.z - 0.3], 0.07],
    [[0, mizzen.topmast, mizzen.z + 0.4], [0, main.top - 0.6, main.z - 0.2], 0.05],
    [sprit(0.6), [0, 1.6, 17.2], 0.07],
    [[0, sprit(0.98)[1] + 0.3, sprit(0.98)[2]], [0, 4.6, 18], 0.05],
  ];
  for (const [a, b, thick] of stays) m.beam(a, b, thick, ROPE, false);
  // Gaff and boom of the mizzen sail, which is rolled up along the gaff.
  appendTube(m, [0, 9.6, mizzen.z - 0.1], [0, 16.2, mizzen.z - 6.6], 0.13, 0.08, SPAR);
  m.surface = SURFACE.cloth;
  appendTube(m, [0, 9.7, mizzen.z - 0.5], [0, 13.6, mizzen.z - 4.35], 0.3, 0.16, CANVAS);
  m.surface = -1;
  m.beam([0, 16.1, mizzen.z - 6.5], [0, mizzen.topmast, mizzen.z], 0.045, ROPE, false);

  // Along the rail stand the heads of the timbers, with the ropes made fast; lighter rails close the quarterdeck.
  for (const s of [-1, 1]) {
    for (let t = 0.36; t < 0.82; t += 0.034) {
      const p = hullAt(hull, s, t, rail(t));
      f.box(p[2], 0.16, 0.18, rail(t) - 0.05, rail(t) + 0.42, TAR, p[0] - s * 0.14);
    }
    const top = (t: number): Vec3 => {
      const p = hullAt(hull, s, t, rail(t));
      return [p[0] - s * 0.14, rail(t) - 0.03, p[2]];
    };
    f.rail([0.01, 0.08, 0.16, 0.24, 0.32].map(top), 0.6, 0.9, TAR);
    // Guns on their red carriages, muzzles just inside the bulwark.
    for (const z of [2.6, 5.6]) {
      f.box(z, 0.7, 1.1, 3.1, 3.65, RED, s * 3);
      appendTube(m, [s * 2.3, 3.8, z], [s * 3.8, 3.85, z], 0.17, 0.12, TAR);
    }
    // Anchor on its beam at the bow.
    const [x, y, z] = hullAt(hull, s, 0.93, 4.6);
    m.beam([x * 0.7, rail(0.93) + 0.1, z - 0.2], [x + s * 1.5, rail(0.93) + 0.5, z + 1.1], 0.3, TAR);
    m.beam([x + s * 1.2, rail(0.93) + 0.45, z + 0.9], [x + s * 0.5, y - 1.6, z + 0.4], 0.2, TAR);
    m.beam([x + s * 0.55, y - 1.5, z - 0.6], [x + s * 0.55, y - 1.5, z + 1.4], 0.18, TAR);
  }
  // On deck: the longboat on its chocks, hatches, windlass, capstan, wheel.
  f.boat(0, 4.45, 4.8, 6.6, 2.2);
  for (const z of [3.2, 6.4]) f.box(z, 0.3, 1.8, 3.05, 4, SPAR);
  f.box(8.6, 1.2, 1.6, 3.05, 3.6, SPAR);
  f.box(-3.6, 1.4, 1.8, 3.05, 3.6, SPAR);
  appendTube(m, [-1.7, deckAt(13) + 0.5, 13], [1.7, deckAt(13) + 0.5, 13], 0.3, 0.3, SPAR, 10);
  for (const x of [-1.5, 1.5]) f.box(13, 0.7, 0.25, deckAt(13) - 0.15, deckAt(13) + 0.95, TAR, x);
  m.lathe(0, -7, deckAt(-7) - 0.1, [[0, 0.5], [0.3, 0.32], [0.9, 0.32], [0.95, 0.52], [1.2, 0.52], [1.21, 0]], 12, RED, 0, true);
  f.box(-12.4, 0.9, 0.5, deckAt(-12.4) - 0.1, deckAt(-12.4) + 1.1, SPAR);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    const [c, q] = [Math.cos(a) * 0.75, Math.sin(a) * 0.75];
    m.beam([-c, deckAt(-12.4) + 0.95 - q, -11.87], [c, deckAt(-12.4) + 0.95 + q, -11.87], 0.08, SPAR);
  }
  // The red ensign, and a few visitors.
  appendTube(m, [0, rail(0) - 0.6, stern + 0.2], [0, 11.6, stern - 1], 0.08, 0.05, SPAR, 6);
  m.surface = SURFACE.cloth;
  appendEnsign(m, 9.4, stern - 0.85, 3, C(0xb82a2e), C(0x22366e), C(0xe8e4dc));
  m.surface = -1;
  const shirts = [0xe8e4da, 0x3f6d8c, 0xd9b54a, 0x5a7a52, 0xb23a35, 0x2f3d55];
  [[1.8, -13.5], [-1.4, -10.8], [1.6, -8.2], [2.2, 0.6], [-1.8, -4.4], [1.4, 12]].forEach(([x, z], i) => f.person(x, deckAt(z) - 0.03, z, i * 1.8, false, shirts[i], 0x2c3444, 0x4a3626));
  return m;
}
