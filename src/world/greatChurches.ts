import * as THREE from 'three';
import { minAreaRect } from '../route/footprint';
import type { Landmark, Tower } from '../route/routeFormat';
import { Mesher, type Ring, type Vec3 } from './mesher';

// Own models of the two churches that mark the skyline of Linz, after photographs and the descriptions of their
// architecture: the neo-Gothic Mariendom (Vincenz Statz) and the baroque pilgrimage basilica on the Pöstlingberg.

const SLATE = new THREE.Color(0x6b6e6f);
const DARK = new THREE.Color(0x1d2022);
const BLACK_METAL = new THREE.Color(0x33363a);
const GOLD = new THREE.Color(0xc9a44a);
const CLOCK = new THREE.Color(0xece6d6);

/** Local axes at a point: u along (ux, uz), v across, y above `base`. */
export class Frame {
  constructor(readonly x: number, readonly z: number, readonly ux: number, readonly uz: number, readonly base: number) {}
  at(u: number, v: number, y: number): Vec3 {
    return [this.x + u * this.ux - v * this.uz, this.base + y, this.z + u * this.uz + v * this.ux];
  }
  /** Horizontal direction (u, v) in world axes. */
  dir(u: number, v: number, y = 0): Vec3 {
    return [u * this.ux - v * this.uz, y, u * this.uz + v * this.ux];
  }
  box(m: Mesher, u: number, v: number, length: number, width: number, y0: number, y1: number, color: THREE.Color): void {
    const [x, , z] = this.at(u, v, 0);
    m.box(x, z, this.ux, this.uz, length, width, this.base + y0, this.base + y1, color);
  }
  /** A pyramid with `sides` sides whose flat sides face along the axes. */
  spike(m: Mesher, u: number, v: number, r: number, y0: number, y1: number, sides: number, color: THREE.Color): void {
    const [x, , z] = this.at(u, v, 0);
    m.lathe(x, z, this.base + y0, [[0, r / Math.cos(Math.PI / sides)], [y1 - y0, 0]], sides, color, Math.atan2(this.uz, this.ux) + Math.PI / sides);
  }
}

/** The four sides of a square around a point: direction out of the side (u, v). */
const SIDES: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * An opening on a wall plane `out` metres from the centre (u, v) towards side (su, sv): `shift` along the wall,
 * half width w, from y0 to the top y1, with a round or pointed head, drawn just in front of the wall.
 */
export function opening(m: Mesher, f: Frame, u: number, v: number, [su, sv]: [number, number], out: number, shift: number, w: number, y0: number, y1: number, head: 'round' | 'pointed', color: THREE.Color): void {
  const P = (s: number, y: number): Vec3 => f.at(u + su * (out + 0.06) - sv * s, v + sv * (out + 0.06) + su * s, y);
  const rise = head === 'round' ? w : 1.9 * w;
  const shoulder = y1 - rise;
  const pts: Vec3[] = [P(shift - w, y0), P(shift + w, y0)];
  const N = 6;
  for (let i = 0; i <= N; i++) {
    const t = -1 + (2 * i) / N;
    pts.push(P(shift - t * w, shoulder + rise * (head === 'round' ? Math.sqrt(1 - t * t) : 1 - Math.abs(t) ** 1.7)));
  }
  m.face(pts, f.dir(su, sv), color);
}

/** Clock face with a dark ring and hands at ten past ten. */
export function clock(m: Mesher, f: Frame, u: number, v: number, [su, sv]: [number, number], out: number, y: number, r: number, face = CLOCK, rim = DARK): void {
  const P = (s: number, h: number, o: number): Vec3 => f.at(u + su * (out + o) - sv * s, v + sv * (out + o) + su * s, y + h);
  const disc = (radius: number, o: number, color: THREE.Color) =>
    m.face(Array.from({ length: 16 }, (_, i): Vec3 => P(Math.cos((i / 8) * Math.PI) * radius, Math.sin((i / 8) * Math.PI) * radius, o)), f.dir(su, sv), color);
  disc(r, 0.06, rim);
  disc(r * 0.86, 0.1, face);
  m.beam(P(0, 0, 0.15), P(-0.5 * r, 0.3 * r, 0.15), r * 0.09, rim);
  m.beam(P(0, 0, 0.15), P(0.62 * r, 0.42 * r, 0.15), r * 0.07, rim);
}

/** Gabled roof on a box: ridge along u from u0 to u1, half width w across; `hip0`/`hip1` slope the ends inwards. */
function ridge(m: Mesher, f: Frame, u0: number, u1: number, v: number, w: number, eave: number, top: number, roof: THREE.Color, wall: THREE.Color, hip0 = 0, hip1 = 0): void {
  for (const s of [-1, 1]) m.face([f.at(u0, v + s * w, eave), f.at(u1, v + s * w, eave), f.at(u1 - hip1, v, top), f.at(u0 + hip0, v, top)], f.dir(0, s, 1), roof);
  m.face([f.at(u0, v - w, eave), f.at(u0, v + w, eave), f.at(u0 + hip0, v, top)], f.dir(-1, 0, hip0 ? 1 : 0), hip0 ? roof : wall);
  m.face([f.at(u1, v - w, eave), f.at(u1, v + w, eave), f.at(u1 - hip1, v, top)], f.dir(1, 0, hip1 ? 1 : 0), hip1 ? roof : wall);
}

/** Square pier with a pinnacle on it. */
function pinnacle(m: Mesher, f: Frame, u: number, v: number, size: number, y0: number, y1: number, tip: number, color: THREE.Color): void {
  f.box(m, u, v, size, size, y0, y1, color);
  f.spike(m, u, v, size * 0.62, y1, tip, 4, color);
}

/**
 * The Mariendom: 130 m long, 60 m across the transept, tower 134.7 m. The spire takes about half of the tower.
 */
export function appendMariendom(m: Mesher, windows: Mesher, l: Landmark, t: Tower): void {
  const f = new Frame(t.x, t.z, t.ux, t.uz, l.base);
  const stone = new THREE.Color(l.color);
  const light = stone.clone().multiplyScalar(1.12);
  const shade = stone.clone().multiplyScalar(0.8);
  const H = t.height;

  // Tower: three stages that step back, clasped by buttresses that end in pinnacles.
  const h1 = 0.33 * H;
  const h2 = 0.505 * H;
  const s1 = t.size / 2;
  const s2 = s1 * 0.78;
  f.box(m, 0, 0, 2 * s1, 2 * s1, -1, h1, stone);
  f.box(m, 0, 0, 2 * s1 + 1, 2 * s1 + 1, h1 - 1, h1, light);
  f.box(m, 0, 0, 2 * s2, 2 * s2, h1, h2, stone);
  f.box(m, 0, 0, 2 * s2 + 0.9, 2 * s2 + 0.9, h2 - 0.9, h2, light);
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      // Lower buttresses in two steps, then slim turrets beside the belfry and at the foot of the spire.
      f.box(m, a * s1, b * s1, 4.4, 4.4, -1, h1 * 0.55, shade);
      pinnacle(m, f, a * s1, b * s1, 3.2, h1 * 0.55, h1 + 4, h1 + 14, light);
      pinnacle(m, f, a * s2, b * s2, 2.4, h1, h2 + 3, h2 + 15, light);
      pinnacle(m, f, a * s2 * 0.45, b * s2 * 1.02, 1.1, h2, h2 + 2.5, h2 + 8, light);
      pinnacle(m, f, a * s2 * 1.02, b * s2 * 0.45, 1.1, h2, h2 + 2.5, h2 + 8, light);
    }
  }
  for (const side of SIDES) {
    // Great window, a row of blind arches, the belfry's tall lancets under a steep gable with the clock.
    opening(m, f, 0, 0, side, s1, 0, 2.6, 12, h1 * 0.62, 'pointed', DARK);
    for (const s of [-3.9, -1.3, 1.3, 3.9]) opening(m, f, 0, 0, side, s1, s, 0.8, h1 * 0.69, h1 * 0.93, 'pointed', DARK);
    for (const s of [-2.2, 2.2]) opening(m, f, 0, 0, side, s2, s, 1.35, h1 + 2, h2 - 3.5, 'pointed', DARK);
    clock(m, f, 0, 0, side, s1, h1 * 0.655, 1.5);
  }
  // Spire: an octagon of stone with bands of open tracery between eight ribs, crowned by a finial and cross.
  const r0 = s2 * 0.86;
  const tip = H - 3;
  const radius = (y: number) => r0 * (1 - (y - h2) / (tip - h2)) + 0.25;
  const angle = Math.atan2(f.uz, f.ux) + Math.PI / 8;
  const bands = 9;
  for (let k = 0; k < bands; k++) {
    const [y0, y1] = [h2 + ((tip - h2) * k) / bands, h2 + ((tip - h2) * (k + 1)) / bands];
    const cut = y0 + (y1 - y0) * 0.72;
    m.lathe(f.x, f.z, f.base + y0, [[0, radius(y0)], [cut - y0, radius(cut)]], 8, k % 2 ? shade : stone, angle);
    m.lathe(f.x, f.z, f.base + cut, [[0, radius(cut) + 0.28], [y1 - cut, radius(y1) + 0.2]], 8, light, angle);
    for (let i = 0; i < 8; i++) {
      const a = angle + (i / 8) * 2 * Math.PI;
      const on = (y: number): Vec3 => [f.x + Math.cos(a) * radius(y), f.base + y, f.z + Math.sin(a) * radius(y)];
      m.beam(on(y0), on(y1), 0.5, light);
      // Slits of the tracery, in the middle of each face.
      const b = a + Math.PI / 8;
      const flat = Math.cos(Math.PI / 8);
      const p = (y: number, w: number): Vec3 => {
        const r = radius(y) * flat + 0.05;
        return [f.x + Math.cos(b) * r - Math.sin(b) * w, f.base + y, f.z + Math.sin(b) * r + Math.cos(b) * w];
      };
      const w = radius(cut) * 0.2;
      if (k < bands - 2) m.face([p(y0 + 0.8, -w), p(y0 + 0.8, w), p(cut - 0.9, w * 0.9), p(cut - 0.1, 0), p(cut - 0.9, -w * 0.9)], [Math.cos(b), 0.1, Math.sin(b)], DARK);
    }
  }
  f.spike(m, 0, 0, 0.8, tip, tip + 1.2, 8, light);
  m.beam(f.at(0, 0, tip), f.at(0, 0, H), 0.3, GOLD);
  m.beam(f.at(0, -0.9, H - 1.1), f.at(0, 0.9, H - 1.1), 0.3, GOLD);

  // The body, measured from the footprint: its length, the aisles and where the transept crosses.
  const local = l.rings[0].map(([x, z]) => [(x - f.x) * f.ux + (z - f.z) * f.uz, -(x - f.x) * f.uz + (z - f.z) * f.ux]);
  const end = Math.max(...local.map((p) => p[0]));
  const mid = (Math.max(...local.map((p) => p[1])) + Math.min(...local.map((p) => p[1]))) / 2;
  const reach = Math.max(...local.map((p) => Math.abs(p[1] - mid)));
  const arms = local.filter((p) => Math.abs(p[1] - mid) > reach * 0.88).map((p) => p[0]);
  const cross = (Math.min(...arms) + Math.max(...arms)) / 2;
  const aisle = 11.5;
  const eave = 22;
  const top = 35;
  const half = 7;
  // Aisles and chapels over the mapped outline.
  windows.walls(l.rings, l.base - 1, l.base + aisle, stone);
  m.cap(l.rings, l.base + aisle, SLATE);
  // Clerestory of nave and choir with an eastern hip, and the transept.
  const from = s1 - 1;
  const to = end - 9;
  const wallBox = (u: number, v: number, length: number, width: number) => {
    const c = (a: number, b: number): [number, number] => {
      const [x, , z] = f.at(u + (a * length) / 2, v + (b * width) / 2, 0);
      return [x, z];
    };
    const ring: Ring = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)];
    windows.walls([ring], l.base + aisle - 1, l.base + eave, stone);
  };
  wallBox((from + to) / 2, mid, to - from, 2 * half);
  ridge(m, f, from, to, mid, half + 0.4, eave, top, SLATE, stone, 0, 7);
  const arm = reach - 1;
  wallBox(cross, mid, 2 * half, 2 * arm);
  const g = new Frame(...(() => { const [x, , z] = f.at(cross, mid, 0); return [x, z] as const; })(), -f.uz, f.ux, f.base);
  ridge(m, g, -arm, arm, 0, half + 0.4, eave, top, SLATE, stone);
  for (const s of [-1, 1] as const) {
    opening(m, g, 0, 0, [s, 0], arm, 0, 2.6, aisle, eave + 3, 'pointed', DARK);
    for (const w of [-half, half]) pinnacle(m, g, s * arm, w, 2, 0, eave + 2, eave + 9, light);
  }
  // Ridge turret over the crossing.
  f.box(m, cross, mid, 2.6, 2.6, top - 2, top + 5, SLATE);
  f.spike(m, cross, mid, 1.7, top + 5, top + 19, 8, SLATE);
  // Buttresses with pinnacles outside the aisles, and flying buttresses up to the clerestory.
  for (let u = from + 7; u < to - 2; u += 7.4) {
    if (Math.abs(u - cross) < half + 3) continue;
    for (const s of [-1, 1]) {
      const out = mid + s * (half + 7.5);
      pinnacle(m, f, u, out, 1.7, 0, aisle + 4.5, aisle + 10.5, light);
      m.beam(f.at(u, out, aisle + 3), f.at(u, mid + s * half, eave - 2.5), 0.8, light);
    }
  }
}

/** The Pöstlingberg basilica: white and pale rose front with two towers, black bell stages and slim black helms. */
export function appendPoestling(m: Mesher, windows: Mesher, l: Landmark, t: Tower): void {
  const f = new Frame(t.x, t.z, t.ux, t.uz, l.base);
  const white = new THREE.Color(0xf4f1ea);
  const rose = new THREE.Color(0xecd6cd);
  const H = t.height;
  const eave = l.top - l.base;
  const S = t.size;
  const gap = (t.spacing ?? S * 1.6) / 2;

  windows.walls(l.rings, l.base - 2, l.top, white);
  m.cap(l.rings, l.top, BLACK_METAL);
  // Roof of the long arm and of the short transept, with a small lantern over the round central space.
  const r = minAreaRect(l.rings[0].flat());
  const length = 2 * r.halfLength;
  const [cu, cv] = [(r.cx - f.x) * f.ux + (r.cz - f.z) * f.uz, -(r.cx - f.x) * f.uz + (r.cz - f.z) * f.ux];
  const w = r.halfWidth * 0.72;
  ridge(m, f, S / 2, cu + length / 2 - 1, cv, w, eave, eave + 7, BLACK_METAL, white, 0, 5);
  const crossing = new Frame(...(() => { const [x, , z] = f.at(cu, cv, 0); return [x, z] as const; })(), -f.uz, f.ux, f.base);
  ridge(m, crossing, -r.halfWidth, r.halfWidth, 0, w * 0.8, eave, eave + 6, BLACK_METAL, white, 4, 4);

  // Front between the towers: bulging middle, gable, clock, portal and window.
  const front = -S / 2;
  f.box(m, 0, 0, S * 0.9, 2 * gap, -2, eave + 1, rose);
  f.box(m, -0.5, 0, S, 2 * gap - S, -2, eave - 0.6, white);
  f.box(m, -0.2, 0, S + 1.4, 2 * gap - S + 0.4, eave - 0.6, eave + 0.4, white);
  const gableTop = eave + 5;
  m.face([f.at(front - 0.6, -(gap - S / 2), eave + 0.4), f.at(front - 0.6, gap - S / 2, eave + 0.4), f.at(front - 0.6, 1.6, gableTop - 1), f.at(front - 0.6, 0, gableTop), f.at(front - 0.6, -1.6, gableTop - 1)], f.dir(-1, 0), white);
  clock(m, f, 0, 0, [-1, 0], S / 2 + 0.62, eave + 1.9, 1.2);
  opening(m, f, 0, 0, [-1, 0], S / 2 + 0.5, 0, 1.3, eave * 0.46, eave * 0.74, 'round', DARK);
  opening(m, f, 0, 0, [-1, 0], S / 2 + 0.5, 0, 1.3, 0, eave * 0.26, 'round', new THREE.Color(0x4a3628));

  const shaft = H * 0.56;
  for (const s of [-1, 1]) {
    const v = s * gap;
    f.box(m, 0, v, S, S, -2, shaft, rose);
    // White corner pilasters and cornices.
    for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(m, a * (S / 2 - 0.5), v + b * (S / 2 - 0.5), 1.5, 1.5, -2, shaft, white);
    for (const y of [eave * 0.52, eave - 0.6, shaft - 0.8]) f.box(m, 0, v, S + 1.1, S + 1.1, y, y + 0.8, white);
    for (const side of SIDES) {
      opening(m, f, 0, v, side, S / 2, 0, 0.75, eave + 1, shaft - 2, 'round', DARK);
      opening(m, f, 0, v, side, S / 2, 0, 0.6, eave * 0.62, eave * 0.8, 'round', DARK);
      // Pediment over each side of the shaft.
      const P = (a: number, y: number): Vec3 => f.at(side[0] * (S / 2 + 0.4) - side[1] * a, v + side[1] * (S / 2 + 0.4) + side[0] * a, y);
      m.face([P(-S / 2, shaft), P(S / 2, shaft), P(0, shaft + 1.7)], f.dir(...side), white);
    }
    // Black bell stage, open on all sides, with a curved cap, then the slim helm with its collar, ball and cross.
    const bell = shaft + H * 0.13;
    f.box(m, 0, v, S * 0.95, S * 0.95, shaft, shaft + 1, BLACK_METAL);
    f.box(m, 0, v, S * 0.74, S * 0.74, shaft + 1, bell, BLACK_METAL);
    f.box(m, 0, v, S * 0.98, S * 0.98, bell, bell + 0.5, BLACK_METAL);
    const pale = new THREE.Color(0x9fb2c2);
    for (const side of SIDES) for (const q of [-1, 1]) opening(m, f, 0, v, side, S * 0.37, q * S * 0.17, S * 0.1, shaft + 1.5, bell - 0.7, 'round', pale);
    const [x, , z] = f.at(0, v, 0);
    const y0 = bell + 0.5;
    const k = H - 1.6 - y0;
    const b = S * 0.48;
    m.lathe(x, z, f.base + y0, [[0, b], [0.07 * k, b * 0.98], [0.14 * k, b * 0.74], [0.2 * k, b * 0.6], [0.24 * k, b * 0.72], [0.28 * k, b * 0.5], [0.8 * k, b * 0.13], [0.84 * k, b * 0.26], [0.89 * k, b * 0.24], [0.93 * k, b * 0.06], [k, 0]], 8, BLACK_METAL, Math.atan2(f.uz, f.ux) + Math.PI / 8);
    m.lathe(x, z, f.base + H - 2, [[0, 0], [0.25, 0.35], [0.5, 0]], 8, GOLD);
    m.beam([x, f.base + H - 1.7, z], [x, f.base + H, z], 0.16, GOLD);
    m.beam(f.at(0, v - 0.55, H - 0.6), f.at(0, v + 0.55, H - 0.6), 0.16, GOLD);
  }
}
