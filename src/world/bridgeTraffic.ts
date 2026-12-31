import * as THREE from 'three';
import { bridgeUse, leadWidth, streetWidth, type BridgeUse } from '../route/bridgeUse';
import type { Crossing, Street } from '../route/routeFormat';
import { GLASS_SKY_GLSL, glassSkyUniforms } from './atmosphere';
import { pointOnLine, toLine } from './cyclists';
import { FINE_LAYER } from './fineDetail';
import { uploadFirst } from './upload';
import type { VehicleLights } from './shipLights';
import { Mesher, type Vec3 } from './mesher';
import { layStreet, type Lane3D } from './streets';
import { detailedModels, type Detailed } from './vehicleModels';

// Cars, buses, lorries, trains and people on the bridges (add-bridge-life). Everything runs by the clock alone, in
// lanes of one speed each, so nothing collides and nothing has to be stored.

export const VEHICLES = ['car', 'van', 'bus', 'doubleDecker', 'lorry', 'carriage', 'tram', 'walker'] as const;
export type Vehicle = (typeof VEHICLES)[number];

/** Length of each kind, metres. */
export const VEHICLE_LENGTH: Record<Vehicle, number> = { car: 4.4, van: 5.6, bus: 12, doubleDecker: 11, lorry: 15.5, carriage: 20, tram: 7.8, walker: 0.6 };
const CAPACITY: Record<Vehicle, number> = { car: 700, van: 200, bus: 60, doubleDecker: 90, lorry: 90, carriage: 130, tram: 60, walker: 320 };
/** Distance from the boat up to which each kind is drawn, metres; it fades away over the last part (FADE_SHARE). */
const RANGE: Record<Vehicle, number> = { car: 1000, van: 1100, bus: 1400, doubleDecker: 1400, lorry: 1400, carriage: 1600, tram: 1500, walker: 380 };
const FADE_SHARE = 0.15;
/** Up to this distance road vehicles are drawn in full detail, metres; there are at most NEAR_CAPACITY of each model. */
const NEAR = 190;
const NEAR_CAPACITY = 60;
const DETAILED: readonly Detailed[] = ['car', 'van', 'bus', 'doubleDecker', 'lorry'];
/** Colour of a London cab. */
const CAB = 0x111214;
/** At the ends of its way everything fades in and out over this length, metres. */
const FADE_IN = 45;
const FADE_IN_WALKER = 12;
/** Metres over which the lanes of a wide bridge draw together on the narrower road beyond it. */
const NARROWING = 45;
/** Spacing of the position table, metres. */
const SAMPLE = 4;

export interface Lane {
  /** Metres right of the centre line, seen from its start. */
  offset: number;
  /** m/s; negative: towards the start. */
  speed: number;
  /** Length after which the lane repeats; what is beyond the bridge is not drawn. */
  loop: number;
  items: Array<{ at: number; kind: Vehicle; color: number }>;
}

/** Joins the pieces of one bridge end to end, so traffic does not vanish at every joint. */
export function joinPieces(crossings: readonly Crossing[]): Crossing[] {
  const left = crossings.filter((c) => bridgeUse(c) !== 'none').map((c) => ({ ...c, points: [...c.points], heights: [...c.heights] }));
  const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
  const out: Crossing[] = [];
  while (left.length > 0) {
    const c = left.pop()!;
    for (let found = true; found; ) {
      found = false;
      for (let i = 0; i < left.length && !found; i++) {
        const o = left[i];
        if (o.name !== c.name || o.width !== c.width || bridgeUse(o) !== bridgeUse(c)) continue;
        for (const flip of [false, true]) {
          const p = flip ? [...o.points].reverse() : o.points;
          const h = flip ? [...o.heights].reverse() : o.heights;
          const way = flip && o.oneway ? (-o.oneway as 1 | -1) : o.oneway;
          if (way !== c.oneway) continue;
          const [before, after] = flip ? [o.after, o.before] : [o.before, o.after];
          if (near(c.points[c.points.length - 1], p[0])) {
            c.points.push(...p.slice(1));
            c.heights.push(...h.slice(1));
            c.after = after;
          } else if (near(p[p.length - 1], c.points[0])) {
            c.points.unshift(...p.slice(0, -1));
            c.heights.unshift(...h.slice(0, -1));
            c.before = before;
          } else continue;
          left.splice(i, 1);
          found = true;
          break;
        }
      }
    }
    out.push(c);
  }
  return out;
}

const PAINT = [0xdfe1e2, 0x1d2024, 0x8d9296, 0x4a4f55, 0xb9bdc0, 0x24446e, 0x8e1f22, 0xf2f2ee, 0x2f5a46, 0x6f6152];
/** Traffic of a city keeps left; true is London with its red buses and black cabs. */
export type City = boolean | 'left';

const CLOTHES = [0x2b3444, 0x8f2f2c, 0xd9d6cc, 0x3f6d8c, 0x55604a, 0xc9a24a, 0x1e1f22, 0x7a5a7c];

/**
 * Lanes of a way `length` metres long over a bridge. The same bridge always gets the same traffic. `oneway` is the
 * direction of all traffic, if there is only one.
 */
export function lanesOf(use: BridgeUse, width: number, length: number, seed: number, city: City, oneway?: 1 | -1): Lane[] {
  let s = (Math.abs(Math.round(seed * 1000)) % 2147483646) + 1;
  const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const lanes: Lane[] = [];
  const walkers = (offset: number, spacing: number) => {
    for (const dir of [-1, 1]) {
      const items: Lane['items'] = [];
      for (let at = random() * spacing; at < length + 20; at += 1 + random() * 2 * spacing) items.push({ at, kind: 'walker', color: CLOTHES[Math.floor(random() * CLOTHES.length)] });
      lanes.push({ offset: offset + dir * 0.45, speed: dir * (1.2 + random() * 0.3), loop: length + 25, items });
    }
  };
  const cityBus: Vehicle = city === true ? 'doubleDecker' : 'bus';
  if (use === 'foot') {
    walkers(0, city ? 6 : 28);
  } else if (use === 'road') {
    // Pavements outside, carriageways between them; the outer lane is the slower one. Cars keep left in Britain.
    const pave = width >= 14 ? 3 : 1;
    const per = Math.max(1, Math.min(city && width > 45 ? 4 : 2, Math.floor((width / 2 - pave) / 3.4)));
    const single = width < 10;
    for (const side of oneway ? [oneway] : single ? [1] : [-1, 1]) {
      for (let i = 0; i < per; i++) {
        const offset = single ? 0 : side * ((oneway ? 0 : 1.9) + i * 3.4);
        const outer = i === per - 1;
        const loop = length + 40 + random() * 60;
        const items: Lane['items'] = [];
        for (let at = 0; at < loop - 26; ) {
          const r = random();
          const kind: Vehicle = city ? (outer && r < 0.2 ? cityBus : r < 0.42 ? 'van' : r < 0.46 && outer ? 'lorry' : 'car') : outer && r < 0.13 ? 'lorry' : outer && r < 0.2 ? 'bus' : r < 0.32 ? 'van' : 'car';
          const color = kind === 'doubleDecker' ? 0xc4161c : kind === 'bus' ? 0xe9e4d2 : kind === 'van' ? 0xf0f0ec : city === true && kind === 'car' && r > 0.82 ? CAB : PAINT[Math.floor(random() * PAINT.length)];
          at += VEHICLE_LENGTH[kind] / 2;
          items.push({ at, kind, color });
          at += VEHICLE_LENGTH[kind] / 2 + 7 + random() * random() * 75;
        }
        const direction = oneway ?? (city ? -side : side);
        lanes.push({ offset, speed: direction * ((city ? 8 : 13) + (outer ? 0 : 1.5)), loop, items });
      }
    }
    if (width >= 14 && !oneway) for (const side of [-1, 1]) walkers(side * (width / 2 - 1.5), city ? 7 : 24);
  } else if (use === 'bus') {
    const items: Lane['items'] = [];
    for (let at = random() * 200; at < length; at += 160 + random() * 420) items.push({ at, kind: 'bus', color: 0xe9e4d2 });
    lanes.push({ offset: 0, speed: 11 * (oneway ?? 1), loop: length + 200, items });
  } else {
    const [kind, cars, pitch, speed, colors]: [Vehicle, number, number, number, number[]] = use === 'rail' ? ['carriage', 8, 20.6, 9, [0xe6e8ea, 0x3a5a45, 0x24304a]] : ['tram', 4, 8, 10, [0xf1efe8]];
    const tracks = use === 'tram' ? [0] : width >= 20 ? [-5.4, -1.8, 1.8, 5.4] : [-1.8, 1.8];
    tracks.forEach((offset, i) => {
      // One train on the way at a time per 700 m or so.
      const trains = Math.max(1, Math.round(length / 700));
      const loop = length + cars * pitch + 260 + random() * 420;
      const start = random() * (loop / trains - cars * pitch);
      const color = colors[i % colors.length];
      lanes.push({ offset, speed: (oneway ?? (i % 2 ? 1 : -1)) * (speed + random() * 2), loop, items: Array.from({ length: cars * trains }, (_, k) => ({ at: start + Math.floor(k / cars) * (loop / trains) + (k % cars) * pitch, kind, color })) });
    });
  }
  return lanes;
}

/** Usual traffic by rank of a street: mean gap between vehicles in a lane (metres) and speed (m/s), city and country. */
const STREET_TRAFFIC = {
  city: [[380, 7], [110, 8.5], [48, 9]],
  open: [[450, 8], [150, 12.5], [80, 19]],
} as const;

/** Lanes of a street on the bank: busy main roads with lorries and buses, a car now and then in side streets. */
export function streetLanes(s: Pick<Street, 'rank' | 'oneway' | 'lanes'>, length: number, seed: number, city: City): Lane[] {
  let state = (Math.abs(Math.round(seed * 1000)) % 2147483646) + 1;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const [gap, speed] = STREET_TRAFFIC[city ? 'city' : 'open'][s.rank];
  const width = streetWidth(s) - (s.rank === 2 ? 1 : 0);
  const count = Math.round(width / (s.rank === 2 ? 3.5 : 3));
  const pitch = width / count;
  const lanes: Lane[] = [];
  for (let i = 0; i < count; i++) {
    const offset = -width / 2 + (i + 0.5) * pitch;
    // The odd middle lane is for turning.
    if (!s.oneway && Math.abs(offset) < 0.1) continue;
    const direction = s.oneway ? 1 : Math.sign(offset) * (city ? -1 : 1);
    const loop = length + 60 + random() * gap * 2;
    const items: Lane['items'] = [];
    for (let at = random() * gap; at < loop - 24; ) {
      const r = random();
      const kind: Vehicle = s.rank === 0 ? (r < 0.15 ? 'van' : 'car') : r < 0.05 ? (city === true ? 'doubleDecker' : 'bus') : r < 0.12 ? 'lorry' : r < 0.26 ? 'van' : 'car';
      const color = kind === 'doubleDecker' ? 0xc4161c : kind === 'bus' ? 0xe9e4d2 : kind === 'van' ? 0xf0f0ec : city === true && kind === 'car' && r > 0.85 ? CAB : PAINT[Math.floor(random() * PAINT.length)];
      at += VEHICLE_LENGTH[kind] / 2;
      items.push({ at, kind, color });
      // Gaps vary a lot, as on real roads, but never fall below a safe one.
      at += VEHICLE_LENGTH[kind] / 2 + speed * 0.9 - Math.log(1 - 0.98 * random()) * (gap - speed * 0.9);
    }
    lanes.push({ offset, speed: direction * speed * (0.93 + 0.12 * random()), loop, items });
  }
  return lanes;
}

const C = (hex: number) => new THREE.Color(hex);
const BODY = C(0xffffff);
const GLASS = C(0x1a2229);
const TYRE = C(0x151617);

/** A body whose outline from the side is given as [z, y] points, front at +z; edges get narrower with height. */
function extruded(m: Mesher, outline: Array<[number, number]>, half: number, color: THREE.Color, lean = 0, base = 0): void {
  const w = (y: number) => half - lean * Math.max(0, y - base);
  for (const s of [-1, 1]) m.face(outline.map(([z, y]): Vec3 => [s * w(y), y, z]), [s, 0, 0], color);
  const [cz, cy] = [outline.reduce((a, p) => a + p[0], 0) / outline.length, outline.reduce((a, p) => a + p[1], 0) / outline.length];
  outline.forEach(([z0, y0], i) => {
    const [z1, y1] = outline[(i + 1) % outline.length];
    m.face([[-w(y0), y0, z0], [w(y0), y0, z0], [w(y1), y1, z1], [-w(y1), y1, z1]], [0, (y0 + y1) / 2 - cy, (z0 + z1) / 2 - cz], color);
  });
}

function wheels(m: Mesher, at: number[], half: number, r: number): void {
  for (const z of at) for (const s of [-1, 1]) {
    const n = 10;
    const p = (i: number, x: number): Vec3 => [s * x, r + r * Math.sin((i / n) * 2 * Math.PI), z + r * Math.cos((i / n) * 2 * Math.PI)];
    m.face(Array.from({ length: n }, (_, i) => p(i, half + 0.02)), [s, 0, 0], TYRE);
    m.face(Array.from({ length: n }, (_, i): Vec3 => { const q = p(i, half + 0.035); return [q[0], r + (q[1] - r) * 0.55, z + (q[2] - z) * 0.55]; }), [s, 0, 0], C(0x8d9296));
  }
}

/** Panes on both sides from z0 to z1. */
function sidePanes(m: Mesher, z0: number, z1: number, count: number, gap: number, half: number, y0: number, y1: number): void {
  const step = (z1 - z0) / count;
  for (const s of [-1, 1]) for (let i = 0; i < count; i++) {
    const [a, b, x] = [z0 + i * step + gap / 2, z0 + (i + 1) * step - gap / 2, s * (half + 0.02)];
    m.face([[x, y0, a], [x, y0, b], [x, y1, b], [x, y1, a]], [s, 0, 0], GLASS);
  }
}
function endPane(m: Mesher, z: number, dir: number, half: number, y0: number, y1: number, color = GLASS): void {
  m.face([[-half, y0, z + dir * 0.02], [half, y0, z + dir * 0.02], [half, y1, z + dir * 0.02], [-half, y1, z + dir * 0.02]], [0, 0, dir], color);
}

/** Simple model of a kind for the distance, front at +z, wheels on y = 0; white parts take the colour of the single vehicle. */
export function vehicleModel(kind: Vehicle): Mesher {
  const m = new Mesher();
  const L = VEHICLE_LENGTH[kind];
  const h = L / 2;
  const box = (z: number, length: number, width: number, y0: number, y1: number, color: THREE.Color, x = 0) => m.box(x, z, 0, 1, length, width, y0, y1, color);
  switch (kind) {
    case 'car':
      extruded(m, [[-h, 0.35], [h, 0.35], [h, 0.72], [h - 0.15, 0.82], [0.95, 0.95], [-h + 0.1, 0.98], [-h, 0.8]], 0.89, BODY);
      extruded(m, [[-1.95, 0.96], [1.05, 0.94], [0.35, 1.42], [-1.25, 1.44]], 0.83, GLASS, 0.28, 0.95);
      box(-0.45, 1.55, 1.36, 1.42, 1.47, BODY);
      for (const z of [-0.45, 0.45]) for (const s of [-1, 1]) m.beam([s * 0.85, 0.96, z - 0.1], [s * 0.71, 1.44, z - 0.15], 0.08, BODY);
      wheels(m, [-1.35, 1.35], 0.88, 0.32);
      for (const s of [-1, 1]) {
        box(h, 0.03, 0.34, 0.6, 0.74, C(0xf5f3e6), s * 0.62);
        box(-h, 0.03, 0.34, 0.68, 0.82, C(0xa01515), s * 0.62);
      }
      break;
    case 'van':
      extruded(m, [[-h, 0.4], [h, 0.4], [h, 1.05], [h - 0.75, 1.25], [h - 1.5, 2.3], [-h, 2.35]], 0.98, BODY);
      m.face([[-0.85, 1.3, h - 0.76], [0.85, 1.3, h - 0.76], [0.85, 2.2, h - 1.41], [-0.85, 2.2, h - 1.41]], [0, 0.6, 1], GLASS);
      sidePanes(m, h - 2.3, h - 1.35, 1, 0.1, 0.98, 1.35, 1.95);
      wheels(m, [-1.7, 1.75], 0.98, 0.36);
      break;
    case 'bus':
    case 'doubleDecker': {
      const top = kind === 'bus' ? 3.1 : 4.35;
      box(0, L, 2.5, 0.35, top, BODY);
      box(0, L - 0.5, 2.2, top, top + 0.06, C(0xd8d8d4));
      sidePanes(m, -h + 0.5, h - 0.4, 8, 0.14, 1.25, 1.2, 2.2 + (kind === 'bus' ? 0.35 : 0));
      if (kind === 'doubleDecker') sidePanes(m, -h + 0.3, h - 0.2, 8, 0.14, 1.25, 2.85, 3.8);
      for (const d of [-1, 1]) {
        endPane(m, d * h, d, 1.1, 1.1, 2.3);
        if (kind === 'doubleDecker') endPane(m, d * h, d, 1.1, 2.85, 3.8);
      }
      wheels(m, [-h + 2.6, h - 2.7], 1.25, 0.48);
      break;
    }
    case 'lorry':
      extruded(m, [[h - 2.3, 0.5], [h, 0.5], [h, 1.7], [h - 0.15, 3.2], [h - 0.5, 3.4], [h - 2.3, 3.4]], 1.22, BODY);
      endPane(m, h - 0.05, 1, 1.05, 1.85, 2.75);
      sidePanes(m, h - 1.6, h - 0.35, 1, 0.1, 1.22, 1.8, 2.7);
      box(-1.4, L - 2.9, 2.5, 1.1, 3.95, C(0xdedfdc));
      box(-1.4, L - 2.9, 1.1, 0.7, 1.1, C(0x2a2d30));
      wheels(m, [-h + 1.2, -h + 2.4, -h + 3.6, h - 3.4, h - 1.3], 1.2, 0.5);
      break;
    case 'carriage':
    case 'tram': {
      const [w, y0, y1] = kind === 'tram' ? [1.3, 0.3, 3.4] : [1.4, 1, 3.75];
      // Body with a curved roof.
      extruded(m, [[-h, y0], [h, y0], [h, y1 - 0.45], [-h, y1 - 0.45]], w, BODY);
      m.face([[w, y1 - 0.45, -h], [w, y1 - 0.45, h], [w * 0.6, y1, h], [w * 0.6, y1, -h]], [1, 1, 0], C(0xb9bcbd));
      m.face([[-w, y1 - 0.45, -h], [-w, y1 - 0.45, h], [-w * 0.6, y1, h], [-w * 0.6, y1, -h]], [-1, 1, 0], C(0xb9bcbd));
      m.face([[w * 0.6, y1, -h], [w * 0.6, y1, h], [-w * 0.6, y1, h], [-w * 0.6, y1, -h]], [0, 1, 0], C(0xa9acad));
      for (const d of [-1, 1]) m.face([[-w, y1 - 0.45, d * h], [w, y1 - 0.45, d * h], [w * 0.6, y1, d * h], [-w * 0.6, y1, d * h]], [0, 0, d], BODY);
      sidePanes(m, -h + 0.5, h - 0.5, kind === 'tram' ? 4 : 9, 0.35, w, y0 + 0.95, y1 - 0.75);
      for (const d of [-1, 1]) endPane(m, d * h, d, w * 0.75, y0 + 1, y1 - 0.65);
      // A coloured band under the windows, doors, bogies, the gangway.
      for (const s of [-1, 1]) {
        const x = s * (w + 0.015);
        m.face([[x, y0 + 0.1, -h], [x, y0 + 0.1, h], [x, y0 + 0.4, h], [x, y0 + 0.4, -h]], [s, 0, 0], C(kind === 'tram' ? 0xb52025 : 0xd23b2e));
      }
      box(0, L + 0.7, w * 1.2, y0 + 0.2, y1 - 0.5, C(0x2a2c2e));
      for (const z of [-h * 0.68, h * 0.68]) box(z, 2.6, w * 1.7, 0.1, y0, C(0x26282a));
      break;
    }
    case 'walker': {
      const [trousers, skin] = [C(0x5b5f68), C(0xe0b090)];
      for (const s of [-1, 1]) {
        m.beam([s * 0.09, 0.88, 0], [s * 0.1, 0.45, s * 0.16], 0.14, trousers);
        m.beam([s * 0.1, 0.45, s * 0.16], [s * 0.1, 0.02, s * 0.24], 0.11, trousers);
        m.beam([s * 0.22, 1.38, 0], [s * 0.25, 0.92, -s * 0.16], 0.09, BODY);
      }
      m.lathe(0, 0, 0.82, [[0, 0.16], [0.25, 0.15], [0.5, 0.2], [0.62, 0.1], [0.66, 0.05]], 7, BODY);
      m.lathe(0, 0, 1.48, [[0, 0.05], [0.07, 0.09], [0.16, 0.1], [0.22, 0.06]], 7, skin);
      m.lathe(0, -0.015, 1.6, [[0, 0.108], [0.08, 0.09], [0.13, 0]], 7, C(0x5a4030));
    }
  }
  return m;
}

/** x, z, height and direction (x, z) of a line every SAMPLE metres, one sample past its end: no searching while driving. */
export function sampleTrack(line: ReturnType<typeof toLine>, heights: readonly number[]): Float32Array {
  const n = Math.ceil(line.length / SAMPLE) + 1;
  const out = new Float32Array(n * 5);
  for (let k = 0, i = 1; k < n; k++) {
    const d = k * SAMPLE;
    while (i < line.at.length - 1 && d > line.at[i]) i++;
    const t = (d - line.at[i - 1]) / (line.at[i] - line.at[i - 1] || 1);
    const p = pointOnLine(line, Math.min(d, line.length));
    // The last sample may lie beyond the end; it continues the last piece.
    const over = Math.max(0, d - line.length);
    out.set([p.x + p.dx * over, p.z + p.dz * over, heights[i - 1] + (heights[i] - heights[i - 1]) * t, p.dx, p.dz], k * 5);
  }
  return out;
}

/** A vehicle and its shadow reach at most this far from its middle, metres. */
const VEHICLE_REACH = 25;

export interface BridgeTraffic {
  group: THREE.Group;
  /** Places the vehicles around (x, z); with `view` only those that the camera sees. */
  update(x: number, z: number, time: number, view?: THREE.Frustum): void;
}

/** The whole way of the traffic: over the bridge and on along the roads or tracks at both ends. */
export function wayOf(c: Crossing): { points: Array<[number, number]>; heights: number[]; from: number; to: number } {
  const [before, after] = [[...(c.before ?? [])].reverse(), c.after ?? []];
  const points = [...before.map(([x, z]): [number, number] => [x, z]), ...c.points, ...after.map(([x, z]): [number, number] => [x, z])];
  const { at } = toLine(points);
  return { points, heights: [...before.map((p) => p[2]), ...c.heights, ...after.map((p) => p[2])], from: at[before.length], to: at[before.length + c.points.length - 1] };
}

/** Asphalt over the bridges and on to where the road meets the ground. */
export function bridgeRoads(crossings: readonly Crossing[]): Lane3D[] {
  return joinPieces(crossings).flatMap((c) => {
    const use = bridgeUse(c);
    if (use !== 'road' && use !== 'bus') return [];
    const way = wayOf(c);
    const width = Math.min(leadWidth(c, use), c.width - 1.5);
    return [{ points: way.points, heights: way.heights.map((h) => h + 0.03), width, lanes: Math.max(1, Math.round(width / 3.9)) }];
  });
}

/**
 * Material of all traffic. Only the white parts of a model take the colour of the single vehicle, so rims, lamps and
 * plates keep theirs. Instances fade away in a fine pattern of dots, by their attribute `fade`; with `gloss` panes and
 * paint mirror the sky; with `lit` there is light behind the panes at night, as in buses and trams.
 */
export function trafficMaterial(gloss: boolean, lit = false): THREE.MeshPhongMaterial {
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: gloss ? 0x3a3f44 : 0x101010 });
  material.onBeforeCompile = (shader) => {
    if (gloss) Object.assign(shader.uniforms, glassSkyUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float fade;\nvarying float vFade;\nvarying float vShine;\nvarying vec3 vTrafficPos;')
      .replace('#include <color_vertex>', `vColor = vec4(min(color.r, min(color.g, color.b)) > 0.999 ? instanceColor.rgb : color, 1.0);
vShine = distance(color, vec3(${GLASS.r.toFixed(5)}, ${GLASS.g.toFixed(5)}, ${GLASS.b.toFixed(5)})) < 0.002 ? 1.0 : color.r > 0.999 ? 0.4 : 0.0;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = fade;\nvTrafficPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vFade;\nvarying float vShine;\nvarying vec3 vTrafficPos;${gloss ? GLASS_SKY_GLSL : ''}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n// Only while fading: at full strength not a single dot may be missing.\nif (vFade < 0.995 && vFade < fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) + 0.004) discard;');
    if (!gloss) return;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `if (vShine > 0.01) {
  vec3 worldN = normalize(vec3(vec4(normal, 0.0) * viewMatrix));
  vec3 toEye = normalize(cameraPosition - vTrafficPos);
  float f0 = vShine > 0.7 ? 0.12 : 0.03;
  float shine = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(toEye, worldN), 0.0, 1.0), 5.0) * min(1.0, vShine * 1.4);
  outgoingLight = mix(outgoingLight, glassSky(reflect(-toEye, worldN)), shine);${lit ? '\n  if (nightLight > 0.5 && vShine > 0.7) outgoingLight += vec3(0.8, 0.74, 0.6);' : ''}
}
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `traffic-${gloss}-${lit}`;
  return material;
}

/** `walks` are lines on the ground, such as an embankment, with people strolling along them at height `walkY`; `lights` are those of the vehicles at night. */
export function buildBridgeTraffic(crossings: readonly Crossing[], city: City, walks: Array<Array<[number, number]>> = [], walkY = 0, streets: readonly Street[] = [], lights?: VehicleLights): BridgeTraffic {
  const group = new THREE.Group();
  group.name = 'bridge traffic';
  const roads = joinPieces(crossings).map((c) => {
    const { points, heights, from, to } = wayOf(c);
    const line = toLine(points);
    const use = bridgeUse(c);
    return { line, heights, from, to, half: leadWidth(c, use) / 2 - 1, lanes: lanesOf(use, c.width, line.length, c.points[0][0] + c.points[0][1], city, c.oneway) };
  });
  for (const points of walks) {
    const line = toLine(points);
    if (line.length > 15) roads.push({ line, heights: points.map(() => walkY), from: 0, to: line.length, half: 9, lanes: lanesOf('foot', 3, line.length, points[0][0] - points[0][1], city || true).map((l) => ({ ...l, items: l.items.filter((_, i) => i % 2 === 0) })) });
  }
  for (const s of streets) {
    const { points, heights } = layStreet(s);
    const line = toLine(points);
    roads.push({ line, heights, from: 0, to: line.length, half: 20, lanes: streetLanes(s, line.length, points[0][0] * 3 + points[0][1], city) });
  }
  const box = roads.map(({ line }) => {
    const b = new THREE.Box2();
    for (const [x, z] of line.points) b.expandByPoint(new THREE.Vector2(x, z));
    return b;
  });
  const tracks = roads.map(({ line, heights }) => sampleTrack(line, heights));
  const [shiny, dull, inside] = [trafficMaterial(true), trafficMaterial(false), trafficMaterial(true, true)];
  if (lights) group.add(lights.points);
  const materialOf = (k: Vehicle) => (k === 'walker' ? dull : lights && (k === 'bus' || k === 'tram' || k === 'carriage') ? inside : shiny);
  const fleet = (kind: Vehicle, geometry: THREE.BufferGeometry, capacity: number, material = shiny) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = kind;
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('fade', fade);
    mesh.count = 0;
    mesh.frustumCulled = false;
    // Not in the water's mirror: small and high above it.
    mesh.layers.set(FINE_LAYER);
    mesh.setColorAt(0, new THREE.Color());
    group.add(mesh);
    return { mesh, fade, capacity, count: 0 };
  };
  const far = Object.fromEntries(VEHICLES.map((k) => [k, fleet(k, vehicleModel(k).geometry(), CAPACITY[k], materialOf(k))])) as Record<Vehicle, ReturnType<typeof fleet>>;
  const near: Partial<Record<Vehicle, Array<ReturnType<typeof fleet>>>> = Object.fromEntries(DETAILED.filter((k) => k !== (city === true ? 'bus' : 'doubleDecker')).map((k) => [k, detailedModels(k, city === true).map((m) => fleet(k, m.geometry(), NEAR_CAPACITY, materialOf(k)))]));
  const fleets = [...Object.values(far), ...Object.values(near).flat()];
  /** Close by the detailed model: cabs are cabs, other cars of three makes, always the same for the same car. */
  const fleetOf = (kind: Vehicle, paint: number, seed: number, distance: number) => {
    const models = distance < NEAR ? near[kind] : undefined;
    const choice = models && (models.length === 1 ? models[0] : paint === CAB && models.length > 3 ? models[3] : models[Math.floor(seed) % 3]);
    return choice && choice.count < choice.capacity ? choice : far[kind];
  };
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const [pos, size, here] = [new THREE.Vector3(), new THREE.Vector3(1, 1, 1), new THREE.Vector2()];
  const around = new THREE.Sphere(new THREE.Vector3(), VEHICLE_REACH);
  return {
    group,
    update(x, z, time, view) {
      for (const f of fleets) f.count = 0;
      lights?.start();
      here.set(x, z);
      roads.forEach(({ line, lanes, from, to, half }, r) => {
        const track = tracks[r];
        const away = box[r].distanceToPoint(here);
        for (const lane of lanes) {
          if (!lane.items.length || away > (lane.items[0].kind === 'walker' ? RANGE.walker : RANGE.carriage)) continue;
          for (const item of lane.items) {
            const d = (((item.at + lane.speed * time) % lane.loop) + lane.loop) % lane.loop;
            const inside = Math.min(d, line.length - d) - VEHICLE_LENGTH[item.kind] / 2;
            if (inside < 0) continue;
            // Place from the table: five numbers per sample.
            const e = Math.min(track.length / 5 - 2, Math.floor(d / SAMPLE)) * 5;
            const t = d / SAMPLE - e / 5;
            const px = track[e] + (track[e + 5] - track[e]) * t;
            const pz = track[e + 1] + (track[e + 6] - track[e + 1]) * t;
            const distance = Math.hypot(px - x, pz - z);
            const share = distance / RANGE[item.kind];
            if (share >= 1) continue;
            const y = track[e + 2] + (track[e + 7] - track[e + 2]) * t;
            around.center.set(px, y, pz);
            if (view && !view.intersectsSphere(around)) continue;
            const f = fleetOf(item.kind, item.color, item.at * 7, distance);
            if (f.count >= f.capacity) continue;
            // Direction turns evenly from sample to sample, so nothing jumps sideways at a kink of the road.
            const [tx, tz] = [track[e + 3] + (track[e + 8] - track[e + 3]) * t, track[e + 4] + (track[e + 9] - track[e + 4]) * t];
            const norm = Math.hypot(tx, tz) || 1;
            const [dx, dz] = [tx / norm, tz / norm];
            const s = Math.sign(lane.speed);
            euler.set(-Math.atan((track[e + 7] - track[e + 2]) / SAMPLE) * s, Math.atan2(dx * s, dz * s), 0);
            const fade = Math.min(1, inside / (item.kind === 'walker' ? FADE_IN_WALKER : FADE_IN), (1 - share) / FADE_SHARE);
            // Off the bridge the lanes keep to the road.
            const off = Math.min(1, Math.max(from - d, d - to, 0) / NARROWING);
            const offset = lane.offset + (Math.max(-half, Math.min(half, lane.offset)) - lane.offset) * off;
            matrix.compose(pos.set(px - dz * offset, y + 0.02 + (item.kind === 'walker' ? 0.03 * Math.abs(Math.sin(d * 4.4)) : 0), pz + dx * offset), quat.setFromEuler(euler), size);
            f.fade.setX(f.count, fade);
            f.mesh.setMatrixAt(f.count, matrix);
            f.mesh.setColorAt(f.count, color.set(item.color));
            f.count++;
            if (lights && item.kind !== 'walker' && item.kind !== 'carriage') lights.add(pos.x, y, pos.z, dx * s, dz * s, VEHICLE_LENGTH[item.kind] / 2, item.kind === 'car' ? 0.62 : 0.95, distance < 350, fade);
          }
        }
      });
      lights?.finish();
      for (const { mesh, fade, count } of fleets) {
        mesh.count = count;
        mesh.visible = mesh.count > 0;
        uploadFirst(mesh.instanceMatrix, count);
        uploadFirst(mesh.instanceColor, count);
        uploadFirst(fade, count);
      }
    },
  };
}
