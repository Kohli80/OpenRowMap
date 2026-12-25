import * as THREE from 'three';
import { Mesher, type Ring, type Vec3 } from './mesher';

// Models of the ships on the river, after photographs of motor barges, excursion ships and sport boats: waterline at
// y = 0, bow at +z. All parts of a ship are merged, so each ship is one draw call.

const C = (hex: number) => new THREE.Color(hex);
const WHITE = C(0xeceae4);
const GLASS = C(0x1f2a33);
const STEEL = C(0xb9bebe);
const DARK = C(0x26292c);

/** Shape of a hull along its length; t runs from 0 at the stern to 1 at the bow. */
interface Hull {
  length: number;
  beam: number;
  /** Deck edge above the water. */
  deck: (t: number) => number;
  /** Lengths of the narrowing stern and bow as shares of the ship. */
  stern: number;
  bow: number;
  /** Width of the flat stern and of the stem as shares of the beam. */
  transom: number;
  stem: number;
  /** Roundness of the bow from above: 1 is a straight wedge, 2 an ellipse. */
  round: number;
  /** How much narrower the bow is at the water than at the deck, 0 to 1. */
  flare: number;
  /** Colour bands from below the water up: share of the height at which each ends, and its colour. */
  bands: Array<[number, THREE.Color]>;
}

const ease = (x: number, power: number) => Math.max(0, 1 - Math.max(0, x) ** power) ** (1 / power);

/** Half width at the deck. */
function halfBeam(h: Hull, t: number): number {
  const s = t < h.stern ? h.transom + (1 - h.transom) * ease(1 - t / h.stern, 2.2) : t > 1 - h.bow ? h.stem + (1 - h.stem) * ease((t - 1 + h.bow) / h.bow, h.round) : 1;
  return (h.beam / 2) * s;
}

/** Stations along the hull, closer together at the ends, where it curves. */
const STATIONS = [0, 0.01, 0.025, 0.05, 0.08, 0.12, 0.18, 0.3, 0.5, 0.7, 0.78, 0.84, 0.88, 0.91, 0.94, 0.96, 0.975, 0.988, 0.996, 1];

function appendHull(m: Mesher, h: Hull, deckColor: THREE.Color): void {
  const z = (t: number, up: number) => (t - 0.5) * h.length - (t > 0.9 ? ((t - 0.9) / 0.1) * h.length * 0.022 * h.flare * (1 - up) : 0);
  const point = (side: number, t: number, up: number): Vec3 => {
    const bow = Math.max(0, (t - 1 + h.bow) / h.bow);
    const half = halfBeam(h, t) * (1 - h.flare * bow * (1 - up) ** 1.4) * (up < 0.2 ? 0.985 : 1);
    return [side * half, -0.6 + (h.deck(t) + 0.6) * up, z(t, up)];
  };
  const normal = (side: number, t: number, up: number): Vec3 => {
    const [a, b] = [point(side, Math.max(0, t - 0.004), up), point(side, Math.min(1, t + 0.004), up)];
    const [c, d] = [point(side, t, Math.max(0, up - 0.05)), point(side, t, Math.min(1, up + 0.05))];
    const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).cross(new THREE.Vector3(...d).sub(new THREE.Vector3(...c))).normalize();
    if (n.x * side < 0) n.negate();
    return [n.x, n.y, n.z];
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i + 1 < STATIONS.length; i++) {
      const [t0, t1] = [STATIONS[i], STATIONS[i + 1]];
      let low = 0;
      for (const [high, color] of h.bands) {
        const corners: Array<[number, number]> = [[t0, low], [t1, low], [t1, high], [t0, high]];
        const normals = corners.map(([t, up]) => normal(side, t, up));
        m.face(corners.map(([t, up]) => point(side, t, up)), normals[0], color, normals);
        low = high;
      }
    }
  }
  // Flat stern, stem and deck.
  let low = 0;
  for (const [high, color] of h.bands) {
    m.face([point(-1, 0, low), point(1, 0, low), point(1, 0, high), point(-1, 0, high)], [0, 0, -1], color);
    m.face([point(-1, 1, low), point(1, 1, low), point(1, 1, high), point(-1, 1, high)], [0, 0, 1], color);
    low = high;
  }
  for (let i = 0; i + 1 < STATIONS.length; i++) {
    const [t0, t1] = [STATIONS[i], STATIONS[i + 1]];
    m.face([point(-1, t0, 1), point(1, t0, 1), point(1, t1, 1), point(-1, t1, 1)], [0, 1, 0], deckColor);
  }
}

/** Parts placed by their middle along the ship. */
class Fitter {
  constructor(readonly m: Mesher) {}
  box(z: number, length: number, width: number, y0: number, y1: number, color: THREE.Color, x = 0): void {
    this.m.box(x, z, 0, 1, length, width, y0, y1, color);
  }
  /** A cabin with rounded corners and slightly leaning ends: `rake` metres at the front and back. */
  cabin(z: number, length: number, width: number, y0: number, y1: number, color: THREE.Color, roof: THREE.Color, front = 0, back = 0): void {
    const ring = (f: number, b: number): Ring => {
      const [w, r] = [width / 2, Math.min(0.5, width * 0.12)];
      const [zb, zf] = [z - length / 2 + b, z + length / 2 - f];
      return [[w - r, zb], [w, zb + r], [w, zf - r], [w - r, zf], [r - w, zf], [-w, zf - r], [-w, zb + r], [r - w, zb]];
    };
    const [low, high] = [ring(0, 0), ring(front, back)];
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length;
      const out: Vec3 = [(low[i][0] + low[j][0]) / 2, 0, (low[i][1] + low[j][1]) / 2 - z];
      this.m.face([[low[i][0], y0, low[i][1]], [low[j][0], y0, low[j][1]], [high[j][0], y1, high[j][1]], [high[i][0], y1, high[i][1]]], out, color);
    }
    this.m.cap([high], y1, roof);
  }
  /** Rows of panes on both sides of a cabin `width` wide. */
  panes(z0: number, z1: number, count: number, gap: number, width: number, y0: number, y1: number): void {
    const step = (z1 - z0) / count;
    for (const s of [-1, 1]) for (let i = 0; i < count; i++) {
      const [a, b] = [z0 + i * step + gap / 2, z0 + (i + 1) * step - gap / 2];
      const x = s * (width / 2 + 0.025);
      this.m.face([[x, y0, a], [x, y0, b], [x, y1, b], [x, y1, a]], [s, 0, 0], GLASS);
    }
  }
  /** Panes across the front (dir 1) or back (-1) of a cabin; `rake` leans them back over their height. */
  front(z: number, dir: number, width: number, count: number, y0: number, y1: number, rake = 0): void {
    const step = width / count;
    for (let i = 0; i < count; i++) {
      const [a, b] = [-width / 2 + i * step + 0.06, -width / 2 + (i + 1) * step - 0.06];
      const [z0, z1] = [z + dir * 0.03, z + dir * (0.03 - rake)];
      this.m.face([[a, y0, z0], [b, y0, z0], [b, y1, z1], [a, y1, z1]], [0, 0, dir], GLASS);
    }
  }
  /** Railing along points on a deck: posts and two rails. */
  rail(points: Array<[number, number, number]>, height: number, spacing: number, color = STEEL): void {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      for (const h of [height, height * 0.55]) this.m.beam([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.05, color);
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / spacing));
      for (let k = 0; k <= n; k++) {
        const at = (c: number) => a[c] + ((b[c] - a[c]) * k) / n;
        this.m.beam([at(0), at(1), at(2)], [at(0), at(1) + height, at(2)], 0.05, color);
      }
    }
  }
  pole(x: number, z: number, y0: number, y1: number, r: number, color: THREE.Color): void {
    this.m.lathe(x, z, y0, [[0, r], [y1 - y0, r], [y1 - y0 + 0.001, 0]], 8, color, 0, true);
  }
  /** Flag of Austria on a leaning staff at the stern. */
  flag(z: number, y: number, size: number): void {
    this.m.beam([0, y, z], [0, y + 2.6 * size, z - 0.6 * size], 0.06, WHITE);
    for (const [k, c] of [C(0xb8242a), WHITE, C(0xb8242a)].entries()) {
      const [top, bottom] = [y + (2.5 - k * 0.3) * size, y + (2.2 - k * 0.3) * size];
      for (const s of [-1, 1]) this.m.face([[s * 0.01, bottom, z - 0.6 * size], [s * 0.01, bottom - 0.12, z - 2 * size], [s * 0.01, top - 0.12, z - 2 * size], [s * 0.01, top, z - 0.6 * size]], [s, 0, 0], c);
    }
  }
}

/** Motor barge: long hold under low hatch covers, house and wheelhouse aft, car and dinghy on the roof. */
export function appendBarge(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const hull: Hull = {
    length: L, beam: B, stern: 0.07, bow: 0.1, transom: 0.55, stem: 0.12, round: 2.2, flare: 0.45,
    deck: (t) => 1.35 + (t > 0.88 ? 1.1 * ((t - 0.88) / 0.12) ** 1.3 : t < 0.2 ? 0.55 * ((0.2 - t) / 0.2) ** 0.7 : 0),
    bands: [[0.42, C(0x6d2b24)], [0.86, C(0x1f2d3b)], [1, WHITE]],
  };
  appendHull(m, hull, C(0x6f4a3e));
  const h = L / 2;
  // Coaming and hatch covers: panels with a low ridge, some pushed over their neighbours.
  const [z0, z1] = [-h + L * 0.21, h - L * 0.11];
  const [wide, n] = [B * 0.8, 12];
  f.box((z0 + z1) / 2, z1 - z0, wide, 1.3, 2.15, C(0x8c9490));
  for (let i = 0; i < n; i++) {
    const [a, b] = [z0 + ((z1 - z0) * i) / n + 0.06, z0 + ((z1 - z0) * (i + 1)) / n - 0.06];
    const y = 2.15 + (i % 5 === 2 ? 0.28 : 0);
    const c = C([0xb4bab6, 0xa9b0ac, 0xbcc1bd][i % 3]);
    const w = wide / 2 + 0.08;
    for (const s of [-1, 1]) {
      m.face([[s * w, y, a], [s * w, y, b], [s * w, y + 0.16, b], [s * w, y + 0.16, a]], [s, 0, 0], c);
      m.face([[s * w, y + 0.16, a], [s * w, y + 0.16, b], [0, y + 0.42, b], [0, y + 0.42, a]], [s * 0.1, 1, 0], c);
    }
    for (const [z, d] of [[a, -1], [b, 1]]) m.face([[-w, y, z], [w, y, z], [w, y + 0.16, z], [0, y + 0.42, z], [-w, y + 0.16, z]], [0, 0, d], c);
  }
  // Side decks: rails, bollards.
  for (const s of [-1, 1]) {
    f.rail([[s * B * 0.485, 1.35, z0], [s * B * 0.485, 1.35, z1]], 0.9, 4.5);
    for (const t of [0.24, 0.5, 0.76, 0.9]) for (const d of [-0.3, 0.3]) f.pole(s * (halfBeam(hull, t) - 0.35), (t - 0.5) * L + d, hull.deck(t), hull.deck(t) + 0.45, 0.13, DARK);
  }
  // House aft with a coloured roof, the wheelhouse on it with a visor all around.
  const [house, roof] = [-h + L * 0.105, C(0x35558c)];
  f.cabin(house, 11.5, B * 0.82, 1.5, 4, WHITE, roof);
  f.panes(house - 4.8, house + 4.8, 6, 0.75, B * 0.82, 2.65, 3.45);
  f.front(house - 5.75, -1, B * 0.6, 4, 2.65, 3.45);
  const bridge = house + 2.9;
  f.cabin(bridge, 3.9, B * 0.5, 4, 6.35, WHITE, WHITE, 0.25, 0.1);
  f.panes(bridge - 1.75, bridge + 1.6, 3, 0.14, B * 0.5, 4.95, 6.05);
  f.front(bridge + 1.88, 1, B * 0.42, 4, 4.95, 6.05, 0.12);
  f.front(bridge - 1.92, -1, B * 0.42, 3, 4.95, 6.05, -0.05);
  f.cabin(bridge, 4.7, B * 0.58, 6.35, 6.52, STEEL, WHITE);
  f.pole(0, bridge - 0.9, 6.5, 8.7, 0.07, WHITE);
  f.box(bridge - 0.9, 0.14, 1.9, 7.5, 7.65, WHITE);
  m.beam([-0.8, 8.2, bridge - 0.9], [0.8, 8.2, bridge - 0.9], 0.07, WHITE);
  f.pole(1.6, house - 3.6, 4, 5.3, 0.22, DARK);
  // Dinghy on its rack, the skipper's car in front of the house.
  appendHull(shifted(m, -2.2, 4.25, house - 3), { length: 3.6, beam: 1.5, stern: 0.1, bow: 0.5, transom: 0.8, stem: 0.05, round: 1.6, flare: 0.3, deck: () => 0.1, bands: [[1, WHITE]] }, C(0x9aa7ad));
  f.rail([[-B * 0.36, 4, house - 5.4], [B * 0.36, 4, house - 5.4]], 0.95, 1.4);
  for (const s of [-1, 1]) f.rail([[s * B * 0.38, 4, house - 5.4], [s * B * 0.38, 4, house + 0.8]], 0.95, 1.5);
  const car = z0 + 2.6;
  f.cabin(car, 4.2, 1.75, 2.75, 3.4, C(0x7c1f22), C(0x7c1f22), 0.1, 0.1);
  f.cabin(car - 0.2, 2.3, 1.55, 3.4, 3.95, GLASS, C(0x7c1f22), 0.6, 0.35);
  for (const s of [-1, 1]) for (const d of [-1.3, 1.3]) f.box(car + d, 0.6, 0.2, 2.55, 3.1, DARK, s * 0.8);
  // Foredeck: windlass, anchors, crane mast with lights.
  const front = h - L * 0.045;
  f.box(front, 1, 1.9, 1.9, 2.7, C(0x4a5a52));
  for (const s of [-1, 1]) {
    f.pole(s * 1.1, front, 1.9, 2.9, 0.28, DARK);
    m.beam([s * B * 0.29, 1.4, h - L * 0.03], [s * B * 0.31, 0.5, h - L * 0.032], 0.3, DARK);
    m.beam([s * B * 0.22, 0.6, h - L * 0.024], [s * B * 0.38, 0.6, h - L * 0.042], 0.26, DARK);
  }
  f.pole(0, front - 2.4, 1.9, 6.4, 0.09, WHITE);
  m.beam([0, 2.6, front - 2.4], [0, 5, front - 5.8], 0.12, WHITE);
  m.beam([0, 6.2, front - 2.4], [0, 5, front - 5.8], 0.04, STEEL);
  f.flag(-h + 0.6, 1.9, 1.1);
}

/** Excursion ship: two decks with large panes, a sun deck with awning, wheelhouse at the front. */
export function appendCruiser(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const hull: Hull = {
    length: L, beam: B, stern: 0.08, bow: 0.24, transom: 0.72, stem: 0.03, round: 1.7, flare: 0.65,
    deck: (t) => 1.25 + (t > 0.7 ? 0.95 * ((t - 0.7) / 0.3) ** 1.6 : 0),
    bands: [[0.38, C(0x7a2a26)], [0.62, C(0x1d4066)], [0.68, C(0xd8b65a)], [1, WHITE]],
  };
  appendHull(m, hull, C(0xa98f6c));
  const h = L / 2;
  const main = -h + L * 0.44;
  const [mainL, mainW] = [L * 0.74, B * 0.86];
  f.cabin(main, mainL, mainW, 1.25, 3.85, WHITE, C(0xb79d78), 1.4, 0);
  f.panes(main - mainL / 2 + 1, main + mainL / 2 - 2.4, 13, 0.28, mainW, 1.95, 3.35);
  f.front(main + mainL / 2 - 0.4, 1, mainW * 0.78, 5, 1.95, 3.35, 0.75);
  f.front(main - mainL / 2, -1, mainW * 0.7, 4, 1.6, 3.4);
  // A coloured line below the upper deck, whose floor reaches over the panes.
  f.cabin(main, mainL - 1, mainW + 0.5, 3.85, 4.03, C(0x1d4066), C(0xb79d78));
  const up = main - 1.8;
  const [upL, upW] = [L * 0.54, B * 0.76];
  f.cabin(up, upL, upW, 4.03, 6.15, WHITE, WHITE, 0.8, 0);
  f.panes(up - upL / 2 + 0.8, up + upL / 2 - 1.4, 10, 0.28, upW, 4.6, 5.7);
  f.front(up + upL / 2 - 0.22, 1, upW * 0.78, 4, 4.6, 5.7, 0.42);
  f.cabin(up, upL + 0.8, upW + 0.6, 6.15, 6.3, WHITE, C(0xb79d78));
  // Wheelhouse in front of the upper saloon, with wings of the roof.
  const bridge = up + upL / 2 + 1.9;
  f.cabin(bridge, 2.9, B * 0.42, 4.03, 6.35, WHITE, WHITE, 0.5, 0);
  f.panes(bridge - 1.2, bridge + 0.9, 2, 0.16, B * 0.42, 5, 6.05);
  f.front(bridge + 1.32, 1, B * 0.35, 3, 5, 6.05, 0.26);
  f.cabin(bridge, 3.5, B * 0.5, 6.35, 6.5, WHITE, WHITE);
  f.pole(0, bridge - 0.5, 6.5, 8.9, 0.07, WHITE);
  f.box(bridge - 0.5, 0.16, 1.7, 7.4, 7.55, WHITE);
  f.box(bridge - 0.5, 0.1, 2.4, 8.3, 8.38, WHITE);
  // Sun deck: railing, awning on posts, benches, funnel.
  const [a, b] = [up - upL / 2, up + upL / 2];
  const w = upW / 2 + 0.15;
  f.rail([[w, 6.3, b], [w, 6.3, a], [-w, 6.3, a], [-w, 6.3, b], [w, 6.3, b]], 1.05, 1.9);
  const shade = a + upL * 0.27;
  for (const s of [-1, 1]) for (const d of [-0.22, 0, 0.22]) f.pole(s * (w - 0.35), shade + d * upL, 6.3, 8.35, 0.045, WHITE);
  for (const s of [-1, 1]) m.face([[s * w, 8.3, shade - upL * 0.24], [s * w, 8.3, shade + upL * 0.24], [0, 8.75, shade + upL * 0.24], [0, 8.75, shade - upL * 0.24]], [s * 0.1, 1, 0], C(0xe7dfce));
  m.face([[-w, 8.28, shade - upL * 0.24], [w, 8.28, shade - upL * 0.24], [w, 8.28, shade + upL * 0.24], [-w, 8.28, shade + upL * 0.24]], [0, -1, 0], C(0xb8b2a4));
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
    f.box(a + 1.5 + i * 3, 0.5, 1.7, 6.68, 6.75, C(0x8a5f3c), s * 1.6);
    f.box(a + 1.28 + i * 3, 0.06, 1.7, 6.75, 7.15, C(0x8a5f3c), s * 1.6);
  }
  f.cabin(b - 3.2, 1.5, 1.1, 6.3, 7.9, C(0x1d4066), DARK, 0, 0.4);
  // Open foredeck with railing, lifebuoys, flag.
  const edge = (t: number, s: number): [number, number, number] => [s * (halfBeam(hull, t) - 0.12), hull.deck(t), (t - 0.5) * L];
  for (const s of [-1, 1]) f.rail([0.8, 0.86, 0.91, 0.95, 0.98, 0.995].map((t) => edge(t, s)), 1, 1.3);
  for (const s of [-1, 1]) for (const z of [a + 4, b - 5]) {
    const x = s * (w + 0.08);
    const disc = Array.from({ length: 12 }, (_, i): Vec3 => [x, 6.85 + 0.36 * Math.sin((i / 6) * Math.PI), z + 0.36 * Math.cos((i / 6) * Math.PI)]);
    m.face(disc, [s, 0, 0], C(0xd8542a));
    m.face(disc.map(([, y, dz]): Vec3 => [x + s * 0.02, 6.85 + (y - 6.85) * 0.5, z + (dz - z) * 0.5]), [s, 0, 0], WHITE);
  }
  f.flag(-h + 0.5, 1.4, 1.1);
}

/** Sport boat: flared white hull with a blue line, raked windscreen, seats, outboard engine, two people. */
export function appendMotorboat(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const h = L / 2;
  const hull: Hull = {
    length: L - 0.5, beam: B, stern: 0.04, bow: 0.55, transom: 0.86, stem: 0.03, round: 1.45, flare: 0.72,
    deck: (t) => 0.72 + 0.32 * Math.max(0, (t - 0.35) / 0.65) ** 1.3,
    bands: [[0.5, C(0xf0efe9)], [0.74, C(0xf0efe9)], [0.84, C(0x1c3f66)], [1, C(0xf0efe9)]],
  };
  appendHull(shifted(m, 0, 0, 0.25), hull, C(0xf0efe9));
  // Cockpit floor and coaming, foredeck hatch.
  f.box(-0.9, 3.3, B * 0.68, 0.72, 0.76, C(0x9b7650));
  for (const s of [-1, 1]) f.box(-0.9, 3.4, 0.14, 0.72, 0.98, C(0xf0efe9), s * B * 0.37);
  f.box(1.75, 0.55, 0.6, 0.9, 0.98, GLASS);
  // Windscreen in three panes with a metal frame.
  const [y0, y1] = [0.98, 1.5];
  const [w0, w1] = [B * 0.38, B * 0.31];
  const [z0, z1] = [0.95, 0.4];
  for (const d of [1, -1]) {
    m.face([[-w0 * 0.75, y0, z0], [w0 * 0.75, y0, z0], [w1 * 0.75, y1, z1], [-w1 * 0.75, y1, z1]], [0, 0.5 * d, d], GLASS);
    for (const s of [-1, 1]) m.face([[s * w0 * 0.75, y0, z0], [s * w0, y0, z0 - 1.05], [s * w1, y1, z1 - 0.7], [s * w1 * 0.75, y1, z1]], [s * d, 0.4 * d, 0.3 * d], GLASS);
  }
  m.beam([-w1 * 0.75, y1, z1], [w1 * 0.75, y1, z1], 0.045, STEEL);
  for (const s of [-1, 1]) {
    m.beam([s * w1 * 0.75, y1, z1], [s * w1, y1, z1 - 0.7], 0.045, STEEL);
    m.beam([s * w0 * 0.75, y0, z0], [s * w1 * 0.75, y1, z1], 0.045, STEEL);
  }
  // Seats, dashboard, bench; the people on the front seats.
  const cream = C(0xddd2bd);
  f.box(0.2, 0.3, B * 0.62, 0.76, 1.08, DARK);
  for (const s of [-1, 1]) {
    f.box(-0.65, 0.5, 0.52, 0.76, 1.08, cream, s * 0.45);
    f.box(-0.93, 0.12, 0.52, 1.08, 1.55, cream, s * 0.45);
    const shirt = C(s > 0 ? 0x35506e : 0xc9c2b2);
    m.lathe(s * 0.45, -0.7, 1.08, [[0, 0.17], [0.2, 0.16], [0.42, 0.2], [0.52, 0.13], [0.56, 0.055], [0.64, 0.05]], 10, shirt, 0, true);
    m.lathe(s * 0.45, -0.68, 1.66, [[0, 0.03], [0.05, 0.085], [0.13, 0.1], [0.19, 0.085]], 10, C(0xd2a07c), 0, true);
    m.lathe(s * 0.45, -0.7, 1.82, [[0, 0.108], [0.06, 0.1], [0.12, 0]], 10, C(s > 0 ? 0x3a2a1e : 0x8a5a34), 0, true);
    m.beam([s * 0.45 + 0.19, 1.42, -0.7], [s * 0.45 + 0.17, 1.2, -0.42], 0.085, shirt);
    m.beam([s * 0.45 - 0.19, 1.42, -0.7], [s * 0.45 - 0.17, 1.2, -0.42], 0.085, shirt);
    m.beam([s * 0.45 + 0.17, 1.2, -0.42], [s * 0.45 + 0.08, 1.24, -0.12], 0.07, C(0xd2a07c));
    m.beam([s * 0.45 - 0.17, 1.2, -0.42], [s * 0.45 - 0.08, 1.24, -0.12], 0.07, C(0xd2a07c));
  }
  f.box(-2.3, 0.55, B * 0.62, 0.76, 1.1, cream);
  f.box(-2.6, 0.12, B * 0.62, 1.1, 1.42, cream);
  // Outboard engine, rail on the bow, cleats.
  f.cabin(-h + 0.22, 0.62, 0.42, 0.75, 1.32, C(0x23272b), C(0x23272b), 0.08, 0.12);
  f.box(-h + 0.25, 0.22, 0.16, -0.3, 0.75, C(0x3a4046));
  const edge = (t: number, s: number): [number, number, number] => [s * (halfBeam(hull, t) - 0.08), hull.deck(t), 0.25 + (t - 0.5) * hull.length];
  for (const s of [-1, 1]) {
    const pts = [0.66, 0.78, 0.88, 0.96, 0.99].map((t) => edge(t, s));
    for (let i = 0; i + 1 < pts.length; i++) m.beam([pts[i][0], pts[i][1] + 0.26, pts[i][2]], [pts[i + 1][0], pts[i + 1][1] + 0.26, pts[i + 1][2]], 0.03, STEEL);
    for (const p of pts) m.beam(p, [p[0], p[1] + 0.26, p[2]], 0.03, STEEL);
  }
}

/** The same mesher with everything moved by (x, y, z). */
function shifted(m: Mesher, x: number, y: number, z: number): Mesher {
  return new Proxy(m, {
    get(target, name) {
      if (name === 'face') return (pts: Vec3[], ...rest: [Vec3, THREE.Color, Vec3[]?]) => target.face(pts.map((p): Vec3 => [p[0] + x, p[1] + y, p[2] + z]), ...rest);
      const v = Reflect.get(target, name) as unknown;
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
