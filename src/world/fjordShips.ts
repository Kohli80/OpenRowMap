import * as THREE from 'three';
import type { Mesher, Vec3 } from './mesher';
import { Fitter, appendHull, halfBeam, type Hull } from './shipModels';
import { SURFACE } from './surfaces';

// Ships of the Geirangerfjord (add-geirangerfjord-route), after photographs: cruise ship, coastal ship, car ferry,
// sightseeing catamaran and rigid inflatable boat. Waterline at y = 0, bow at +z, no names or badges of real lines.

const C = (hex: number) => new THREE.Color(hex);
const WHITE = C(0xeeeeea);
const SHADE = C(0xc9ccca);
const GLASS = [0x1f2a33, 0x2a343a, 0x1a242d, 0x31393b, 0x243039, 0x4a4b45].map(C);
const BALCONY = C(0x8fa6ae);
const DARK = C(0x24272a);
const TEAK = C(0xb08d62);
const ORANGE = C(0xe2662a);
const GOLD = C(0xc9a55a);
const NAVY = C(0x1f2745);
const STEEL = C(0xb9bebe);

const pane = (i: number) => GLASS[((i * 7) % 11) % GLASS.length];

/** A pane or panel on the side `s` (1: port, +x) between z0 and z1. */
function side(m: Mesher, s: number, x: number, z0: number, z1: number, y0: number, y1: number, color: THREE.Color): void {
  m.face([[s * x, y0, z0], [s * x, y0, z1], [s * x, y1, z1], [s * x, y1, z0]], [s, 0, 0], color);
}

/** Half width of the hull drawn so far at height y and place z: its sides are flat between the stations. */
function hullSide(m: Mesher): (y: number, z: number) => number {
  const p = m.positions;
  const tris: number[][] = [];
  for (let i = 0; i < m.indices.length; i += 3) {
    const t = [0, 1, 2].flatMap((k) => p.slice(m.indices[i + k] * 3, m.indices[i + k] * 3 + 3));
    if (Math.max(t[0], t[3], t[6]) > 0) tris.push(t);
  }
  return (y, z) => {
    let x = 0;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of tris) {
      const area = (by - ay) * (cz - az) - (cy - ay) * (bz - az);
      if (Math.abs(area) < 1e-9) continue;
      const u = ((y - ay) * (cz - az) - (cy - ay) * (z - az)) / area;
      const v = ((by - ay) * (z - az) - (y - ay) * (bz - az)) / area;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) x = Math.max(x, ax + u * (bx - ax) + v * (cx - ax));
    }
    return x;
  };
}

/** Windows in the hull that follow its curve, `gap` metres outside it; only the hull may be drawn before. */
function hullWindows(m: Mesher, hull: Hull, rows: Array<{ y: number; t0: number; t1: number; step: number; wide: number; high: number }>, gap: number): void {
  const half = hullSide(m);
  for (const { y, t0, t1, step, wide, high } of rows) {
    const n = Math.round(((t1 - t0) * hull.length) / step);
    for (let i = 0; i < n; i++) {
      const z = (t0 + ((i + 0.5) / n) * (t1 - t0) - 0.5) * hull.length;
      const corners = [[y, z - wide / 2], [y, z + wide / 2], [y + high, z + wide / 2], [y + high, z - wide / 2]].map(([b, c]): Vec3 => [half(b, c), b, c]);
      // Where the hull bends within a window, the pane stands off far enough to clear the bend.
      let bend = 0;
      for (const u of [0, 0.25, 0.5, 0.75, 1]) for (const v of [0, 0.5, 1]) {
        const flat = (corners[0][0] * (1 - u) + corners[1][0] * u) * (1 - v) + (corners[3][0] * (1 - u) + corners[2][0] * u) * v;
        bend = Math.max(bend, half(y + v * high, z + (u - 0.5) * wide) - flat);
      }
      for (const s of [-1, 1]) {
        const at = corners.map(([a, b, c]): Vec3 => [s * (a + bend + gap), b, c]);
        const color = pane(i + (s > 0 ? 3 : 0));
        m.face(at, [s, 0, 0], color);
        // Closed towards the hull at its rear edge.
        if (bend > 0.01) m.face([at[0], at[3], [s * corners[3][0], y + high, at[3][2]], [s * corners[0][0], y, at[0][2]]], [0, 0, -1], color);
      }
    }
  }
}

/** Moves what `draw` adds sideways by x. */
function aside(m: Mesher, x: number, draw: () => void): void {
  const from = m.positions.length;
  draw();
  for (let i = from; i < m.positions.length; i += 3) m.positions[i] += x;
}

/** Covered lifeboat hanging in its davits: from the deck above, or on arms from the roof edge `edge` (x, y) beside it. */
function lifeboat(m: Mesher, x: number, y: number, z: number, length: number, beam: number, edge?: [number, number]): void {
  const sections: Array<[number, number, number]> = [[-0.5, 0.25, 0.5], [-0.4, 0.85, 0.9], [0.1, 1, 1], [0.38, 0.8, 0.95], [0.5, 0.15, 0.6]];
  const ring = ([t, w, h]: [number, number, number]): Vec3[] => ([[0, 0], [0.7, 0.3], [1, 0.9], [1, 1.25], [0.72, 2.1], [0, 2.35]] as const).flatMap(([u, v]) => [[x + (u * w * beam) / 2, y + (0.9 + (v - 0.9) * h) * (beam / 3), z + t * length] as Vec3]);
  for (let i = 0; i + 1 < sections.length; i++) {
    const [a, b] = [ring(sections[i]), ring(sections[i + 1])];
    for (const s of [-1, 1]) for (let k = 0; k + 1 < a.length; k++) {
      const at = (p: Vec3): Vec3 => [x + (p[0] - x) * s, p[1], p[2]];
      m.face([at(a[k]), at(b[k]), at(b[k + 1]), at(a[k + 1])], [s, k < 2 ? -0.6 : k > 2 ? 0.9 : 0, 0], k < 3 ? WHITE : ORANGE);
    }
  }
  for (const [end, dir] of [[sections[0], -1], [sections[sections.length - 1], 1]] as const) {
    const half = ring(end);
    m.face([...half, ...half.slice(1, -1).reverse().map((p): Vec3 => [2 * x - p[0], p[1], p[2]])], [0, 0, dir], WHITE);
  }
  for (const d of [-0.32, 0.32]) {
    m.beam([x, y + beam * 0.75, z + d * length], [x, y + beam * (edge ? 1 : 1.25), z + d * length], 0.18, SHADE);
    if (edge) m.beam([edge[0], edge[1], z + d * length], [x, y + beam, z + d * length], 0.24, SHADE);
  }
}

const sphere = (r: number): Array<[number, number]> => Array.from({ length: 7 }, (_, i): [number, number] => [r - r * Math.cos((i / 6) * Math.PI), Math.max(0, r * Math.sin((i / 6) * Math.PI))]);

export interface LinerLook {
  hull: number;
  /** Line below the white decks. */
  line: number;
  funnel: number;
  funnelTop: number;
}
export const LINER_LOOKS: Record<'liner' | 'explorer', LinerLook> = {
  liner: { hull: 0xeeeeea, line: 0x1c4f86, funnel: 0x1c4f86, funnelTop: 0xeeeeea },
  explorer: { hull: 0x242a3a, line: 0xeeeeea, funnel: 0xb8432c, funnelTop: 0x1b1d20 },
};

/** Ocean cruise ship with eight decks of balconies. */
export function appendLiner(m: Mesher, L: number, B: number, look: LinerLook = LINER_LOOKS.liner): void {
  const f = new Fitter(m);
  const H = 12.5;
  const hull: Hull = {
    length: L, beam: B, stern: 0.07, bow: 0.24, transom: 0.86, stem: 0.02, round: 1.75, flare: 0.75,
    deck: (t) => H + (t > 0.8 ? 4.6 * ((t - 0.8) / 0.2) ** 1.4 : 0),
    bands: [[0.085, C(0x8a2a25)], [0.11, C(look.line)], [0.86, C(look.hull)], [0.92, C(look.line)], [1, C(look.hull)]],
  };
  m.surface = SURFACE.steel;
  appendHull(m, hull, TEAK);
  m.surface = -1;
  hullWindows(m, hull, [{ y: 4.6, t0: 0.12, t1: 0.82, step: 4.4, wide: 0.9, high: 0.9 }, { y: 7.8, t0: 0.1, t1: 0.86, step: 3.4, wide: 1.5, high: 1.1 }], 0.03);
  // Loading doors in the side.
  for (const s of [-1, 1]) for (const t of [0.27, 0.62]) side(m, s, halfBeam(hull, t) + 0.04, (t - 0.5) * L - 3, (t - 0.5) * L + 3, 2, 4.6, C(look.hull).multiplyScalar(0.82));

  // Promenade: set back, dark, with the lifeboats hanging outside.
  const [aft, fore] = [-0.465 * L, 0.33 * L];
  const mid = (aft + fore) / 2;
  const inner = B / 2 - 3.6;
  f.box(mid, fore - aft, inner * 2, H, H + 4.6, WHITE);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 56; i++) side(m, s, inner + 0.04, aft + 4 + i * ((fore - aft - 10) / 56), aft + 4 + (i + 0.78) * ((fore - aft - 10) / 56), H + 0.9, H + 3.3, pane(i));
    const n = 10;
    for (let i = 0; i < n; i++) lifeboat(m, s * (B / 2 - 1.5), H + 0.7, aft + 34 + i * ((fore - aft - 66) / (n - 1)), 11.5, 3.6);
    for (let i = 0; i <= 20; i++) {
      const z = aft + 6 + i * ((fore - aft - 14) / 20);
      const x = s * (halfBeam(hull, z / L + 0.5) - 0.3);
      m.beam([x, H, z], [x, H + 4.6, z], 0.35, WHITE);
    }
  }

  // Decks with balconies: slab, glass railing, dividing walls, dark doors behind.
  const decks = 8;
  const step = 3;
  const y0 = H + 4.6;
  const end = (d: number): [number, number] => [aft + Math.max(0, d - 2) * 2.6, fore - d * 2.1 - (d > 5 ? 9 : 0)];
  for (let d = 0; d < decks; d++) {
    const [a, b] = end(d);
    const y = y0 + d * step;
    const long = b - a;
    f.box((a + b) / 2, long - 1.6, B - 3.4, y, y + step, WHITE);
    f.cabin((a + b) / 2, long, B, y, y + 0.35, WHITE, TEAK);
    // The front end without balconies; longer where the deck above is set far back.
    const bare = d === 5 ? 14 : 9;
    const cabins = Math.round((long - 5 - bare) / 3.5);
    const pitch = (long - 5 - bare) / cabins;
    for (const s of [-1, 1]) {
      // Railing in long runs, now and then a stretch of wall between them, as at the stairs.
      side(m, s, B / 2 - 0.04, a + 5, b - bare, y + 0.35, y + 1.35, BALCONY);
      for (let i = 0; i <= cabins; i++) {
        const z = a + 5 + i * pitch;
        if (i < cabins) {
          const stairs = i % 19 === 9;
          if (stairs) side(m, s, B / 2, z, z + pitch, y + 0.35, y + step, WHITE);
          else side(m, s, B / 2 - 1.66, z + 0.25, z + pitch - 0.25, y + 0.35, y + 2.75, pane(i * 3 + d));
        }
        // Dividing wall, a thin wedge that closes at the railing or at the wall of the stairs.
        const edge = i % 19 === 9 || i % 19 === 10 ? B / 2 : B / 2 - 0.05;
        for (const face of [-1, 1]) m.face([[s * (B / 2 - 1.7), y + 0.35, z + face * 0.06], [s * edge, y + 0.35, z], [s * edge, y + step, z], [s * (B / 2 - 1.7), y + step, z + face * 0.06]], [0, 0, face], SHADE);
      }
    }
    // Windows towards bow and stern.
    const wide = B - 6;
    for (const [z, dir, count] of [[b - 0.8, 1, 9], [a + 0.8, -1, 7]] as const) for (let i = 0; i < count; i++) {
      const [x0, x1] = [-wide / 2 + (i * wide) / count + 0.35, -wide / 2 + ((i + 1) * wide) / count - 0.35];
      m.face([[x0, y + 0.8, z + dir * 0.03], [x1, y + 0.8, z + dir * 0.03], [x1, y + 2.5, z + dir * 0.03], [x0, y + 2.5, z + dir * 0.03]], [0, 0, dir], pane(i + d));
    }
    // Railing round the stern, seen from both sides.
    const round = [[B / 2 - 0.04, a + 5], [B / 2 - 0.04, a + 0.55], [B / 2 - 0.54, a + 0.05], [0.54 - B / 2, a + 0.05], [0.04 - B / 2, a + 0.55], [0.04 - B / 2, a + 5]];
    for (let i = 0; i + 1 < round.length; i++) for (const face of [-1, 1]) {
      const [[x0, z0], [x1, z1]] = [round[i], round[i + 1]];
      m.face([[x0, y + 0.35, z0], [x1, y + 0.35, z1], [x1, y + 1.35, z1], [x0, y + 1.35, z0]], [face * (z0 - z1), 0, face * (x1 - x0)], BALCONY);
    }
  }

  // Bridge right across the ship, its wings over the water.
  const by = y0 + 3 * step;
  const bz = end(3)[1] + 0.5;
  f.cabin(bz, 8, B + 5, by + 0.1, by + 3.4, WHITE, WHITE, 1.2, 0, true);
  for (let i = 0; i < 17; i++) {
    const [x0, x1] = [-B / 2 - 2 + (i * (B + 4)) / 17 + 0.15, -B / 2 - 2 + ((i + 1) * (B + 4)) / 17 - 0.15];
    m.face([[x0, by + 1.4, bz + 3.6], [x1, by + 1.4, bz + 3.6], [x1, by + 2.7, bz + 3.12], [x0, by + 2.7, bz + 3.12]], [0, 0.2, 1], GLASS[0]);
  }
  for (const s of [-1, 1]) side(m, s, B / 2 + 2.54, bz - 2.6, bz + 2.6, by + 1.4, by + 2.7, GLASS[0]);

  // Pool deck with glass screens, pools, loungers, a big funnel, masts and domes.
  const top = y0 + decks * step;
  const [ta, tb] = end(decks - 1);
  f.cabin((ta + tb) / 2, tb - ta, B, top, top + 0.4, WHITE, TEAK);
  for (const s of [-1, 1]) for (let i = 0; i < 30; i++) {
    const [z0, z1] = [ta + 12 + i * ((tb - ta - 30) / 30), ta + 12 + (i + 0.92) * ((tb - ta - 30) / 30)];
    for (const face of [-1, 1]) m.face([[s * (B / 2 - 0.4), top + 0.4, z0], [s * (B / 2 - 0.4), top + 0.4, z1], [s * (B / 2 - 0.4), top + 2.6, z1], [s * (B / 2 - 0.4), top + 2.6, z0]], [face, 0, 0], BALCONY);
  }
  f.cabin(tb - 22, 30, B - 6, top + 0.4, top + 4, WHITE, SHADE, 3, 2);
  for (const s of [-1, 1]) {
    side(m, s, B / 2 - 2.978, tb - 34, tb - 12, top + 1.2, top + 3.2, GLASS[2]);
    m.face([[s * (B / 2 - 3), top + 3.2, tb - 34], [s * (B / 2 - 3), top + 3.2, tb - 12], [s * (B / 2 - 2.978), top + 3.2, tb - 12], [s * (B / 2 - 2.978), top + 3.2, tb - 34]], [0, 1, 0], GLASS[2]);
  }
  f.front(tb - 7.6, 1, B - 9, 9, top + 1.2, top + 3.2, 1.6);
  for (const z of [tb - 58, tb - 82]) {
    f.cabin(z, 13, 8, top + 0.4, top + 1.1, WHITE, C(0x3aa6bd));
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) f.box(z - 9 + i * 2.2, 0.7, 1.9, top + 0.4, top + 0.75, C(i % 3 ? 0xe9e4d6 : 0x3f77a8), s * 9.4);
  }
  const fz = ta + (tb - ta) * 0.27;
  f.cabin(fz, 34, B - 9, top + 0.4, top + 5, WHITE, SHADE, 4, 4);
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) side(m, s, B / 2 - 4.46, fz - 13 + i * 3.8, fz - 13 + i * 3.8 + 2.9, top + 1.6, top + 3.8, pane(i));
  const funnel = (y: number, h: number, w: number, l: number, back: number, color: THREE.Color) => {
    const n = 16;
    const ring = (k: number): Array<[number, number]> => Array.from({ length: n }, (_, i): [number, number] => [w * (1 - 0.18 * k) * Math.cos((i / n) * 2 * Math.PI), fz - back * (k + (y - top - 5) / 14) + l * (1 - 0.1 * k) * Math.sin((i / n) * 2 * Math.PI)]);
    const [low, high] = [ring(0), ring(h / 14)];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const out = (k: number): Vec3 => [Math.cos((k / n) * 2 * Math.PI), 0.1, Math.sin((k / n) * 2 * Math.PI)];
      m.face([[low[i][0], y, low[i][1]], [low[j][0], y, low[j][1]], [high[j][0], y + h, high[j][1]], [high[i][0], y + h, high[i][1]]], out(i + 0.5), color, [out(i), out(j), out(j), out(i)]);
    }
    m.cap([high], y + h, DARK);
  };
  funnel(top + 5, 9.5, 4.6, 8, 4, C(look.funnel));
  funnel(top + 14.5, 2.2, 3.9, 7, 4, C(look.funnelTop));
  for (const d of [-1.6, 0, 1.6]) f.pole(d, fz - 5, top + 16, top + 18.6, 0.45, DARK);
  f.pole(0, tb - 16, top + 4, top + 17, 0.45, WHITE);
  f.box(tb - 16, 1, 7, top + 11, top + 11.5, WHITE);
  f.box(tb - 16, 0.8, 4.6, top + 14, top + 14.4, WHITE);
  f.radar(top + 11.5, tb - 15.4, 4.5);
  for (const [x, z, r, y] of [[-6, tb - 24, 2, 4], [6, tb - 24, 2, 4], [-4, fz + 11, 1.5, 5], [5, ta + 8, 1.7, 0.4]] as const) m.lathe(x, z, top + y - 0.1, sphere(r), 12, WHITE, 0, true);
  // Slides beside the funnel in bright colours, a sports court with its net.
  if (look === LINER_LOOKS.liner) {
    const turn = (i: number): Vec3 => [9 + 3.4 * Math.cos(i * 0.5), top + 12 - i * 0.45, fz + 22 + 3.4 * Math.sin(i * 0.5)];
    for (let i = 0; i < 24; i++) m.beam(turn(i), turn(i + 1), 1, C(i % 2 ? 0xe5a823 : 0x2f86b8));
    f.pole(9, fz + 22, top + 0.4, top + 12.5, 0.5, WHITE);
    for (let i = 0; i <= 24; i += 4) m.beam([9, turn(i)[1], fz + 22], turn(i), 0.3, WHITE, false);
  }
  // Mooring deck at the bow, with its winches and a mast.
  const bow = (t: number, s: number): [number, number, number] => [s * (halfBeam(hull, t) - 0.3), hull.deck(t), (t - 0.5) * L];
  for (const s of [-1, 1]) {
    f.rail([0.84, 0.88, 0.92, 0.96, 0.99].map((t) => bow(t, s)), 1.2, 5);
    f.box(0.4 * L, 3, 2, hull.deck(0.9) - 0.4, hull.deck(0.9) + 1.3, C(0x5f6d66), s * 4);
  }
  f.pole(0, 0.455 * L, hull.deck(0.955), hull.deck(0.955) + 8, 0.25, WHITE);
}

/** Coastal ship: navy hull with gold lines, white decks, two lifeboats on each side. */
export function appendCoaster(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const H = 9.4;
  const hull: Hull = {
    length: L, beam: B, stern: 0.07, bow: 0.3, transom: 0.85, stem: 0.02, round: 1.7, flare: 0.8,
    deck: (t) => H + (t > 0.7 ? 3.2 * ((t - 0.7) / 0.3) ** 1.5 : 0),
    bands: [[0.07, C(0x6c2623)], [0.1, GOLD], [0.93, NAVY], [1, GOLD]],
  };
  appendHull(m, hull, TEAK);
  hullWindows(m, hull, [{ y: 4.5, t0: 0.12, t1: 0.8, step: 3, wide: 0.7, high: 0.7 }, { y: 7.1, t0: 0.08, t1: 0.84, step: 2.5, wide: 1.2, high: 0.95 }], 0.012);
  const [aft, fore] = [-0.47 * L, 0.3 * L];
  for (let d = 0; d < 4; d++) {
    const [a, b] = [aft + (d > 1 ? (d - 1) * 9 : 0), fore - d * 1.6];
    const y = H + d * 2.8;
    const wide = d === 3 ? B - 5 : B - 0.6;
    f.cabin((a + b) / 2, b - a, wide, y, y + 2.8, WHITE, TEAK, 1.6, 0, d === 0);
    // Deck above with a narrow eave all round.
    f.cabin((a + b - 1.6) / 2, b - a - 0.8, wide + 0.5, y + 2.62, y + 2.8, WHITE, TEAK);
    const n = Math.round((b - a - 8) / 2.6);
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) side(m, s, wide / 2 + 0.03, a + 3 + i * 2.6, a + 3 + i * 2.6 + 1.9, y + 0.85, y + 2.15, pane(i + d));
    f.front(b - 0.45, 1, wide - 3, 11, y + 0.85, y + 2.15, 0.74);
    f.front(a, -1, wide - 4, 7, y + 0.6, y + 2.2);
  }
  // Bridge with windows all round and wings.
  const y = H + 11.2;
  const bz = fore - 9;
  f.cabin(bz, 9, B + 1.6, y, y + 3, WHITE, WHITE, 1, 0, true);
  f.front(bz + 4.2, 1, B - 1, 13, y + 1, y + 2.4, 0.47);
  for (const s of [-1, 1]) side(m, s, B / 2 + 0.82, bz - 3.4, bz + 3, y + 1, y + 2.4, GLASS[0]);
  f.cabin(bz - 26, 34, B - 6, y, y + 2.8, WHITE, SHADE, 1, 1);
  for (const s of [-1, 1]) for (let i = 0; i < 11; i++) side(m, s, B / 2 - 2.98, bz - 41.6 + i * 2.9, bz - 41.6 + i * 2.9 + 2.3, y + 0.8, y + 2.2, pane(i));
  for (const s of [-1, 1]) for (const z of [-20, -33]) lifeboat(m, s * (B / 2 - 0.9), H + 8.8, z, 9.5, 3.2, [s * (B / 2 - 2.4), y - 0.1]);
  // Funnel aft, masts, domes, railing round the sun deck.
  const fz = -0.27 * L;
  f.cabin(fz, 11, 7, y, y + 7.5, WHITE, DARK, 2.6, 1.2);
  f.cabin(fz - 0.7, 7.2, 6.2, y + 7.5, y + 9.2, NAVY, DARK, 0.8, 0.4);
  f.pole(0, bz - 3, y + 3, y + 11, 0.3, WHITE);
  f.box(bz - 3, 0.6, 5, y + 7, y + 7.3, WHITE);
  f.radar(y + 7.3, bz - 2.6, 3);
  for (const [x, z] of [[-4, bz - 12], [4, bz - 12]]) m.lathe(x, z, y + 2.7, sphere(1.3), 12, WHITE, 0, true);
  f.rail([[B / 2 - 2.6, y, bz - 43], [B / 2 - 2.6, y, aft + 18.4], [2.6 - B / 2, y, aft + 18.4], [2.6 - B / 2, y, bz - 43]], 1.1, 4);
  const bow = (t: number, s: number): [number, number, number] => [s * (halfBeam(hull, t) - 0.25), hull.deck(t), (t - 0.5) * L];
  for (const s of [-1, 1]) f.rail([0.82, 0.87, 0.92, 0.96, 0.99].map((t) => bow(t, s)), 1.1, 3);
  for (const s of [-1, 1]) f.box(0.38 * L, 2.2, 1.4, hull.deck(0.88) - 0.3, hull.deck(0.88) + 1, C(0x5f6d66), s * 2.6);
}

/** Car ferry of the seventies: black hull rising to a high bow visor, white house, wheelhouse in front. */
export function appendFerry(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const h = L / 2;
  const hull: Hull = {
    length: L, beam: B, stern: 0.08, bow: 0.3, transom: 0.8, stem: 0.06, round: 1.8, flare: 0.7,
    deck: (t) => 3.4 + (t > 0.45 ? 3.6 * ((t - 0.45) / 0.55) ** 1.5 : 0),
    bands: [[0.1, C(0x7a2a26)], [0.97, C(0x202022)], [1, WHITE]],
  };
  appendHull(m, hull, C(0x6f756f));
  // Car deck: white sides up to the saloon, sloping at the stern.
  const [a, b] = [-h + 9, h * 0.62];
  for (const s of [-1, 1]) {
    // They follow the hull at the bottom and lean out to the full width at the top.
    const at = (z: number): { low: Vec3; high: Vec3 } => {
      const [x, y] = [Math.min(B / 2 - 0.05, halfBeam(hull, z / L + 0.5) + 0.04), Math.max(3.3, hull.deck(z / L + 0.5) - 0.1)];
      const top = Math.max(y + 0.01, 3.3 + 4.3 * Math.min(1, (z - a + 7) / 11));
      return { low: [s * x, y, z], high: [s * (x + ((B / 2 - 0.05 - x) * (top - y)) / (7.6 - y)), top, z] };
    };
    const inner = (p: Vec3): Vec3 => [s * (B / 2 - 0.35), p[1], p[2]];
    const places = [a - 7, a - 1.5, a + 4, ...Array.from({ length: 10 }, (_, i) => a + 5 + ((b - a - 5) * i) / 9)];
    for (let i = 0; i + 1 < places.length; i++) {
      const [p, q] = [at(places[i]), at(places[i + 1])];
      m.face([p.low, q.low, q.high, p.high], [s, -0.1, 0], WHITE);
      // Thickness and inner side of the wall where the car deck is open.
      if (i < 3) m.face([p.high, q.high, inner(q.high), inner(p.high)], [0, 1, 0], WHITE);
      if (i < 3) m.face([inner(p.low), inner(q.low), inner(q.high), inner(p.high)], [-s, 0, 0], SHADE);
    }
    const front = at(b);
    m.face([[0, front.low[1], b], front.low, front.high, [0, 7.6, b]], [0, 0, 1], WHITE);
    m.face([[s * (B / 2 - 0.35), 3.3, a + 5], [s * (B / 2 - 0.35), 3.3, 12], [s * (B / 2 - 0.35), 7.6, 12], [s * (B / 2 - 0.35), 7.6, a + 5]], [-s, 0, 0], SHADE);
    for (let i = 0; i < 11; i++) if (i % 4 !== 3) side(m, s, B / 2, a + 10 + i * 2.9, a + 11.3 + i * 2.9, 5, 6.1, pane(i));
  }
  // Front end of the car deck.
  m.face([[-B / 2 + 0.35, 3.3, 12], [B / 2 - 0.35, 3.3, 12], [B / 2 - 0.35, 7.6, 12], [-B / 2 + 0.35, 7.6, 12]], [0, 0, -1], SHADE);
  const deck = (z0: number, z1: number, w: number, y0: number, y1: number, front = 0, back = 0) => f.cabin((z0 + z1) / 2, z1 - z0, w, y0, y1, WHITE, C(0x5d7a68), front, back);
  deck(a + 4, b + 2, B, 7.5, 7.8);
  // Saloon with its long row of windows; behind it the open sun deck.
  deck(a + 22, b + 1, B - 0.5, 7.8, 10.4, 1.2);
  for (const s of [-1, 1]) for (let i = 0; i < 15; i++) side(m, s, B / 2 - 0.2, b - 3.6 - i * 1.75, b - 2.5 - i * 1.75, 8.7, 9.7, pane(i));
  f.front(b + 0.585, 1, B - 2.5, 8, 8.7, 9.7, 0.46);
  f.rail([[B / 2 - 0.3, 7.8, a + 22], [B / 2 - 0.3, 7.8, a + 5], [0.3 - B / 2, 7.8, a + 5], [0.3 - B / 2, 7.8, a + 22]], 1.1, 2);
  f.rail([[B / 2 - 0.5, 10.4, b - 8], [B / 2 - 0.5, 10.4, a + 22], [0.5 - B / 2, 10.4, a + 22], [0.5 - B / 2, 10.4, b - 8]], 1.1, 2);
  // Wheelhouse with a black band of windows.
  deck(b - 9, b - 1, B - 3, 10.4, 11.3);
  f.cabin(b - 4.6, 7, B - 2, 11.3, 13.6, WHITE, WHITE, 0.7, 0, true);
  f.front(b - 1.31, 1, B - 3.4, 9, 12, 13.1, 0.335);
  for (const s of [-1, 1]) side(m, s, B / 2 - 0.985, b - 7.4, b - 2.2, 12, 13.1, GLASS[0]);
  f.cabin(b - 4.6, 7.8, B - 1.4, 13.6, 13.8, WHITE, WHITE);
  f.pole(0, b - 6, 13.8, 20, 0.16, WHITE);
  for (const [y, w] of [[16, 3], [18, 2]]) f.box(b - 6, 0.2, w, y, y + 0.16, WHITE);
  f.radar(16.16, b - 5.75, 2.2);
  // Funnel casings aft, second mast, boats, lifebuoys.
  f.cabin(a + 14, 5, 2, 7.8, 12.2, WHITE, DARK, 0.3, 0.6);
  for (const s of [-1, 1]) {
    f.box(a + 14, 3.4, 1.7, 7.8, 12.6, WHITE, s * (B / 2 - 2));
    f.box(a + 14, 2.4, 1.2, 12.6, 13.2, DARK, s * (B / 2 - 2));
    f.boat(s * (B / 2 - 1.4), 10.98, b - 16, 6, 2);
    for (const z of [a + 26, b - 11]) f.buoy(s * (B / 2 - 0.42), 11, z, s);
  }
  f.pole(0, a + 20, 7.8, 19, 0.14, WHITE);
  // Bow visor with its white edge, railing in front of it.
  const edge = (t: number, s: number): [number, number, number] => [s * (halfBeam(hull, t) - 0.12), hull.deck(t), (t - 0.5) * L];
  for (const s of [-1, 1]) f.rail([0.83, 0.88, 0.93, 0.97, 0.995].map((t) => edge(t, s)), 1.1, 1.8);
  f.pole(0, h - 1.4, hull.deck(0.98), hull.deck(0.98) + 3, 0.07, STEEL);
  // Cars on the open deck at the stern, and people upstairs.
  for (const [i, c] of [0x9c2b24, 0xd5d7d6, 0x31506e].entries()) aside(m, (i - 1) * 3.2, () => {
    const z = -h + 7 - i * 0.5;
    f.cabin(z, 4.2, 1.7, 3.65, 4.3, C(c), C(c), 0.1, 0.1);
    f.cabin(z - 0.2, 2.3, 1.5, 4.3, 4.9, GLASS[0], C(c), 0.5, 0.4);
    for (const s of [-1, 1]) for (const d of [-1.3, 1.3]) f.box(z + d, 0.62, 0.2, 3.4, 4, DARK, s * 0.78);
  });
  const coats = [0xb23a35, 0xe8e4da, 0x3f6d8c, 0xd9b54a, 0x5a7a52, 0x2f3d55];
  for (let i = 0; i < 12; i++) {
    const s = i % 2 ? 1 : -1;
    f.person(s * (B / 2 - 0.9 - (i % 3) * 0.4), i % 3 ? 10.4 : 7.8, i % 3 ? a + 23.5 + i * 0.75 : a + 7 + i, s * (1.3 + 0.2 * Math.sin(i)), false, coats[i % 6], 0x2c3444, 0x3a2a1e);
  }
  f.sideLights(B / 2 - 0.9, 13.8, b - 3, 0.3);
}

/** Sightseeing catamaran: navy hull, dark band of windows, wheelhouse far forward, open upper deck. */
export function appendCatamaran(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const h = L / 2;
  const hull: Hull = {
    length: L, beam: B, stern: 0.05, bow: 0.3, transom: 0.94, stem: 0.3, round: 1.9, flare: 0.5,
    deck: (t) => 2.5 + (t > 0.6 ? 0.9 * ((t - 0.6) / 0.4) ** 1.5 : 0),
    bands: [[0.62, NAVY], [0.68, C(0x3f77a8)], [1, WHITE]],
  };
  appendHull(m, hull, C(0x8b8f8c));
  // The tunnel between the hulls shows at the bow.
  const stem = (y: number) => h + 0.02 - L * 0.022 * hull.flare * (1 - (y + 0.6) / (hull.deck(1) + 0.6));
  m.face([[-B * 0.07, -0.4, stem(-0.4)], [B * 0.07, -0.4, stem(-0.4)], [B * 0.1, 1.4, stem(1.4)], [-B * 0.1, 1.4, stem(1.4)]], [0, 0, 1], DARK);
  const [a, b] = [-h + 6.5, h - 9];
  f.cabin((a + b) / 2, b - a, B - 0.7, 2.4, 5.3, WHITE, C(0x9ba09c), 3, 0);
  for (const s of [-1, 1]) {
    side(m, s, B / 2 - 0.33, a + 0.8, b - 3.6, 3, 4.75, C(0x33302e));
    for (let i = 1; i < 12; i++) side(m, s, B / 2 - 0.31, a + 0.8 + i * ((b - a - 4.4) / 12), a + 0.88 + i * ((b - a - 4.4) / 12), 3, 4.75, DARK);
  }
  f.front(b - 0.57, 1, B - 3.4, 6, 3, 4.75, 1.81);
  f.cabin((a + b) / 2 - 1, b - a - 1, B - 0.3, 5.3, 5.5, WHITE, C(0x8b8f8c), 0.5, 0);
  // Wheelhouse, leaning back.
  const w = b - 7;
  f.cabin(w, 8, B * 0.55, 5.5, 7.9, WHITE, WHITE, 2.4, 0.6);
  f.front(w + 3.23, 1, B * 0.44, 5, 6.3, 7.5, 1.2);
  for (const s of [-1, 1]) side(m, s, B * 0.275 + 0.008, w - 2.6, w + 1.4, 6.3, 7.5, GLASS[0]);
  f.pole(0, w - 2, 7.9, 11.4, 0.12, WHITE);
  f.box(w - 2, 0.2, 2.4, 9.8, 9.95, WHITE);
  f.pole(0, w - 1, 7.9, 8.4, 0.08, WHITE);
  f.radar(8.4, w - 1, 1.8);
  // Upper deck: railing with glass, benches and people.
  for (const s of [-1, 1]) f.rail([[s * (B / 2 - 0.4), 5.5, w - 4], [s * (B / 2 - 0.4), 5.5, a + 0.2], [s * 0.8, 5.5, a + 0.2]], 1.1, 2);
  const coats = [0xb23a35, 0xe8e4da, 0x3f6d8c, 0xd9b54a, 0x5a7a52, 0x8a5a80, 0x2f3d55];
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    const z = a + 3 + i * 2.6;
    f.box(z, 0.5, 3.4, 5.9, 5.98, C(0x6b5a48), s * 2.6);
    for (const x of [1.3, 3.9]) m.beam([s * x, 5.5, z], [s * x, 5.9, z], 0.12, STEEL, false);
  }
  for (let i = 0; i < 15; i++) {
    const s = i % 2 ? 1 : -1;
    if (i < 9) f.person(s * (B / 2 - 0.8), 5.5, a + 2 + i * 1.9, s * 1.4 + 0.3 * Math.sin(i * 2), false, coats[i % 7], 0x2c3444, 0x3a2a1e);
    else f.person(s * (1.4 + (i % 3)), 5.52, a + 3 + (i % 6) * 2.6, 0, true, coats[i % 7], 0x3d3a38, 0x6b4a2c);
  }
  // Silver boxes and stairs at the stern, lifebuoys, flag staff.
  for (const s of [-1, 1]) {
    f.box(-h + 4, 3.4, 2.4, 2.4, 5, C(0xb9bcba), s * (B / 2 - 2));
    f.buoy(s * (B / 2 - 0.36), 6.1, a + 9, s);
    f.rail([[s * (B / 2 - 0.3), 2.5, a], [s * (B / 2 - 0.3), 2.5, -h + 0.6]], 1.05, 1.5);
  }
  for (let i = 0; i < 9; i++) f.box(-h + 6.2 - i * 0.3, 0.3, 1.4, 5.2 - i * 0.31, 5.28 - i * 0.31, STEEL);
  for (const x of [-0.7, 0.7]) m.beam([x, 5.45, -h + 6.4], [x, 2.4, -h + 3.45], 0.12, STEEL);
  f.sideLights(B * 0.27, 7.9, w, 0.22);
}

/** Rigid inflatable boat: grey tubes round a white hull, seats in rows, passengers in yellow suits. */
export function appendRib(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const h = L / 2;
  const tube = C(0xc3c7c8);
  const r = 0.27;
  const hull: Hull = { length: L - 0.7, beam: B - 0.7, stern: 0.03, bow: 0.5, transom: 0.9, stem: 0.05, round: 1.6, flare: 0.6, deck: (t) => 0.42 + 0.3 * Math.max(0, (t - 0.5) / 0.5) ** 1.5, bands: [[1, C(0xe6e7e4)]] };
  appendHull(m, hull, C(0x4d5254));
  // The tube: from the stern along one side round the bow and back.
  const line: Vec3[] = [];
  for (let i = 0; i <= 28; i++) {
    const u = (i / 28) * 2 - 1;
    const t = 1 - Math.abs(u);
    const x = (B / 2 - r) * Math.sign(u) * Math.min(1, Math.abs(u) < 0.45 ? Math.sqrt(1 - (1 - Math.abs(u) / 0.45) ** 2) : 1);
    line.push([x, 0.52 + 0.42 * Math.max(0, (t - 0.45) / 0.55) ** 1.4, -h + 0.2 + (L - 0.5) * (t < 0.55 ? t * 1.3 : 0.715 + (t - 0.55) * 0.633)]);
  }
  // Floor up to the tube, which is wider than the hull towards the bow.
  for (let i = 6; i < 14; i++) {
    const [p, q] = [line[i], line[i + 1]].map(([x, y, z]): Vec3 => [x, y - 0.12, z]);
    m.face([p, q, [-q[0], q[1], q[2]], [-p[0], p[1], p[2]]], [0, 1, 0], C(0x4d5254));
  }
  const n = 8;
  m.surface = SURFACE.lacquer;
  const rings = line.map((p, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const d = new THREE.Vector3(b[0] - a[0], 0, b[2] - a[2]).normalize();
    return Array.from({ length: n }, (_, k) => {
      const q = (k / n) * 2 * Math.PI;
      const out: Vec3 = [-d.z * Math.cos(q), Math.sin(q), d.x * Math.cos(q)];
      return { at: [p[0] + out[0] * r, p[1] + out[1] * r, p[2] + out[2] * r] as Vec3, out };
    });
  });
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
    const q = [rings[i][k], rings[i + 1][k], rings[i + 1][(k + 1) % n], rings[i][(k + 1) % n]];
    m.face(q.map((v) => v.at), q[0].out, k === 0 || k === 4 ? C(0x3a4046) : tube, q.map((v) => v.out));
  }
  for (const e of [0, rings.length - 1]) m.face(rings[e].map((v) => v.at), [0, 0, -1], tube);
  m.surface = -1;
  // Rows of seats with two passengers each, the skipper at the console, arch and engines at the stern.
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    const z = 1.9 - i * 0.92;
    f.box(z, 0.5, 0.42, 0.45, 0.88, DARK, s * 0.52);
    f.person(s * 0.52, 0.42, z, 0, true, i % 3 === 1 ? 0x9c2430 : 0xd6dd2e, 0x23304a, [0x2b1f17, 0x6b4a2c, 0xa98a55][i % 3]);
  }
  f.cabin(-2.75, 0.7, 1, 0.45, 1.55, WHITE, DARK, 0.25, 0);
  // Windscreen, seen from both sides.
  for (const face of [-1, 1]) m.face([[-0.37, 1.5, -2.65], [0.37, 1.5, -2.65], [0.37, 1.95, -2.85], [-0.37, 1.95, -2.85]], [0, 0, face], GLASS[0]);
  f.person(0, 0.42, -3.35, 0, false, 0xd6dd2e, 0x23304a, 0x2b1f17);
  for (const s of [-1, 1]) m.beam([s * 1, 0.6, -h + 0.9], [s * 0.85, 2.3, -h + 0.6], 0.09, WHITE);
  m.beam([-0.87, 2.3, -h + 0.6], [0.87, 2.3, -h + 0.6], 0.1, WHITE);
  f.buoy(1.0, 1.35, -h + 0.75, 1, 0.32);
  for (const s of [-1, 1]) {
    aside(m, s * 0.36, () => f.cabin(-h + 0.1, 0.6, 0.42, 0.75, 1.4, C(0x23272b), C(0x23272b), 0.08, 0.1, true));
    f.box(-h + 0.12, 0.22, 0.16, -0.3, 0.75, C(0x3a4046), s * 0.36);
    f.box(-h + 0.3, 0.2, 0.3, 0.1, 0.4, C(0x3a4046), s * 0.36);
  }
}
