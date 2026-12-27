import earcut from 'earcut';
import * as THREE from 'three';
import { minAreaRect } from '../route/footprint';
import type { Landmark, Tower } from '../route/routeFormat';
import { Mesher, insideRing, type Ring, type Vec3 } from './mesher';
import { clipStrip } from './parts';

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
  /** The walls of a box, for one whose top and bottom are hidden in others. */
  post(m: Mesher, u: number, v: number, length: number, width: number, y0: number, y1: number, color: THREE.Color): void {
    const c = (a: number, b: number): [number, number] => {
      const [x, , z] = this.at(u + (a * length) / 2, v + (b * width) / 2, 0);
      return [x, z];
    };
    m.walls([[c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)]], this.base + y0, this.base + y1, color);
  }
  /** A pyramid with `sides` sides whose flat sides face along the axes. */
  spike(m: Mesher, u: number, v: number, r: number, y0: number, y1: number, sides: number, color: THREE.Color): void {
    const [x, , z] = this.at(u, v, 0);
    m.lathe(x, z, this.base + y0, [[0, r / Math.cos(Math.PI / sides)], [y1 - y0, 0]], sides, color, Math.atan2(this.uz, this.ux) + Math.PI / sides);
  }
}

/** The four sides of a square around a point: direction out of the side (u, v). */
export const SIDES: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Points on a wall: metres along it and height. */
type Outline = Array<[number, number]>;

/** Something set into a wall: its outline and how it is filled; `at` gives the place of a point, metres in front of the wall. */
interface Inset {
  outline: Outline;
  fill(m: Mesher, at: (s: number, y: number, out?: number) => Vec3, facing: Vec3): void;
}

/** Outline of an opening with a round or pointed head of `steps` pieces. */
function arch(shift: number, w: number, y0: number, y1: number, head: 'round' | 'pointed', steps: number): Outline {
  const rise = head === 'round' ? w : 1.9 * w;
  const pts: Outline = [[shift - w, y0], [shift + w, y0]];
  for (let i = 0; i <= steps; i++) {
    const t = -1 + (2 * i) / steps;
    pts.push([shift - t * w, y1 - rise + rise * (head === 'round' ? Math.sqrt(1 - t * t) : 1 - Math.abs(t) ** 1.7)]);
  }
  return pts;
}

/** An opening for `panel`; see `opening` for the measures. */
export function inset(shift: number, w: number, y0: number, y1: number, head: 'round' | 'pointed', color: THREE.Color, steps = 4): Inset {
  const outline = arch(shift, w, y0, y1, head, steps);
  return { outline, fill: (m, at, facing) => m.face(outline.map(([s, y]) => at(s, y)), facing, color) };
}

/** A clock for `panel`: a dark ring round the face, and hands at ten past ten. */
export function clockInset(y: number, r: number, face = CLOCK, rim = DARK): Inset {
  const n = 12;
  const circle = (radius: number): Outline => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * radius, y + Math.sin((i / n) * 2 * Math.PI) * radius]);
  const [outer, inner] = [circle(r), circle(r * 0.86)];
  return {
    outline: outer,
    fill(m, at, facing) {
      const p = ([s, h]: [number, number]) => at(s, h);
      for (let i = 0; i < n; i++) m.face([p(outer[i]), p(outer[(i + 1) % n]), p(inner[(i + 1) % n]), p(inner[i])], facing, rim);
      m.face(inner.map(p), facing, face);
      for (const [a, b, w] of [[-0.5, 0.3, 0.05], [0.62, 0.42, 0.04]]) {
        const k = (w * r) / Math.hypot(a, b);
        m.face([at(-b * k, y + a * k, 0.1), at(b * k, y - a * k, 0.1), at(a * r + b * k, y + b * r - a * k, 0.1), at(a * r - b * k, y + b * r + a * k, 0.1)], facing, rim);
      }
    },
  };
}

/**
 * A piece of wall `out` metres from the centre (u, v) towards side (su, sv), with openings cut into it. Wall and
 * filling lie in one plane without overlap, so they do not flicker from any distance.
 */
export function panel(m: Mesher, f: Frame, u: number, v: number, [su, sv]: [number, number], out: number, outline: Outline, insets: Inset[], color: THREE.Color): void {
  const at = (s: number, y: number, front = 0): Vec3 => f.at(u + su * (out + front) - sv * s, v + sv * (out + front) + su * s, y);
  const facing = f.dir(su, sv);
  const points = [outline, ...insets.map((i) => i.outline)].flat();
  const holes: number[] = [];
  insets.reduce((n, i) => (holes.push(n), n + i.outline.length), outline.length);
  const tris = earcut(points.flat(), holes, 2);
  for (let t = 0; t < tris.length; t += 3) m.face([0, 1, 2].map((k) => at(...points[tris[t + k]])), facing, color);
  for (const i of insets) i.fill(m, at, facing);
}

/** Outline of an upright rectangle around the middle of a wall. */
export const upright = (half: number, y0: number, y1: number): Outline => [[-half, y0], [half, y0], [half, y1], [-half, y1]];

/**
 * An opening on a wall plane `out` metres from the centre (u, v) towards side (su, sv): `shift` along the wall,
 * half width w, from y0 to the top y1, with a round or pointed head, drawn just in front of the wall.
 */
export function opening(m: Mesher, f: Frame, u: number, v: number, [su, sv]: [number, number], out: number, shift: number, w: number, y0: number, y1: number, head: 'round' | 'pointed', color: THREE.Color): void {
  const pts = arch(shift, w, y0, y1, head, 6).map(([s, y]): Vec3 => f.at(u + su * (out + 0.06) - sv * s, v + sv * (out + 0.06) + su * s, y));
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

/**
 * Gabled roof on a box: ridge along u from u0 to u1, half width w across; `hip0`/`hip1` slope the ends inwards.
 * `over` is how far the eaves reach beyond the walls, closed from below.
 */
function ridge(m: Mesher, f: Frame, u0: number, u1: number, v: number, w: number, eave: number, top: number, roof: THREE.Color, wall: THREE.Color, hip0 = 0, hip1 = 0, over = 0): void {
  if (over > 0) for (const s of [-1, 1]) m.face([f.at(u0, v + s * w, eave), f.at(u1, v + s * w, eave), f.at(u1, v + s * (w - over), eave), f.at(u0, v + s * (w - over), eave)], [0, -1, 0], wall);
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
  f.box(m, 0, 0, 2 * s1 + 1.5, 2 * s1 + 1.5, h1 - 1, h1, light);
  f.box(m, 0, 0, 2 * s2 + 1.5, 2 * s2 + 1.5, h2 - 0.9, h2, light);
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      // Lower buttresses in two steps, then slim turrets beside the belfry and at the foot of the spire.
      f.post(m, a * s1, b * s1, 4.4, 4.4, -1, 11.5, stone);
      f.box(m, a * s1, b * s1, 4.4, 4.4, 11.5, h1 * 0.55, shade);
      pinnacle(m, f, a * s1, b * s1, 3.2, h1 * 0.55, h1 + 4, h1 + 14, light);
      pinnacle(m, f, a * s2, b * s2, 2.4, h1, h2 + 3, h2 + 15, light);
      pinnacle(m, f, a * s2 * 0.45, b * s2 * 1.02, 1.1, h2, h2 + 2.5, h2 + 8, light);
      pinnacle(m, f, a * s2 * 1.02, b * s2 * 0.45, 1.1, h2, h2 + 2.5, h2 + 8, light);
    }
  }
  for (const side of SIDES) {
    // Great window, a row of blind arches, the belfry's tall lancets under a steep gable with the clock.
    const row = [-3.9, -1.3, 1.3, 3.9].map((s) => inset(s, 0.8, h1 * 0.71, h1 * 0.93, 'pointed', DARK, 6));
    panel(m, f, 0, 0, side, s1, upright(s1, -1, h1 - 1), [inset(0, 2.6, 12, h1 * 0.61, 'pointed', DARK, 6), clockInset(h1 * 0.66, 1.5), ...row], stone);
    panel(m, f, 0, 0, side, s2, upright(s2, h1, h2 - 0.9), [-2.2, 2.2].map((s) => inset(s, 1.35, h1 + 2, h2 - 3.5, 'pointed', DARK, 6)), stone);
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
    m.lathe(f.x, f.z, f.base + cut, [[0, radius(cut)], [y1 - cut, radius(y1)]], 8, light, angle);
    for (let i = 0; i < 8; i++) {
      const a = angle + (i / 8) * 2 * Math.PI;
      const on = (y: number, turn = a): Vec3 => [f.x + Math.cos(turn) * radius(y), f.base + y, f.z + Math.sin(turn) * radius(y)];
      m.beam(on(y0), on(y1), 0.5, light, false);
      // Each face with a slit of the tracery in its middle.
      const b = a + Math.PI / 8;
      const out: Vec3 = [Math.cos(b), 0.1, Math.sin(b)];
      const next = a + Math.PI / 4;
      const p = (y: number, w: number): Vec3 => {
        const r = radius(y) * Math.cos(Math.PI / 8);
        return [f.x + Math.cos(b) * r - Math.sin(b) * w, f.base + y, f.z + Math.sin(b) * r + Math.cos(b) * w];
      };
      const w = radius(cut) * 0.2;
      const [low, high, tone] = [y0 + 0.8, cut - 0.9, k % 2 ? shade : stone];
      if (k >= bands - 2) {
        m.face([on(y0), on(y0, next), on(cut, next), on(cut)], out, tone);
        continue;
      }
      m.face([on(y0), on(y0, next), p(low, w), p(low, -w)], out, tone);
      m.face([on(y0), p(low, -w), p(high, -w * 0.9), on(cut)], out, tone);
      m.face([on(y0, next), p(low, w), p(high, w * 0.9), on(cut, next)], out, tone);
      m.face([on(cut), p(high, -w * 0.9), p(cut - 0.1, 0)], out, tone);
      m.face([on(cut, next), p(high, w * 0.9), p(cut - 0.1, 0)], out, tone);
      m.face([on(cut), on(cut, next), p(cut - 0.1, 0)], out, tone);
      m.face([p(low, -w), p(low, w), p(high, w * 0.9), p(cut - 0.1, 0), p(high, -w * 0.9)], out, DARK);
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
  ridge(m, f, from, to, mid, half + 0.4, eave, top, SLATE, stone, 0, 7, 0.4);
  const arm = reach - 1;
  /** Where a pier begins: on the roof of the aisles, or on the ground outside them. */
  const foot = (at: Vec3) => (insideRing(at[0], at[2], l.rings[0]) ? aisle - 0.5 : 0);
  const g = new Frame(...(() => { const [x, , z] = f.at(cross, mid, 0); return [x, z] as const; })(), -f.uz, f.ux, f.base);
  for (const s of [-1, 1] as const) {
    // Roof, side walls, and the front with its great window up into the gable.
    m.face([g.at(-arm, s * (half + 0.4), eave), g.at(arm, s * (half + 0.4), eave), g.at(arm, 0, top), g.at(-arm, 0, top)], g.dir(0, s, 1), SLATE);
    m.face([g.at(-arm, s * (half + 0.4), eave), g.at(arm, s * (half + 0.4), eave), g.at(arm, s * half, eave), g.at(-arm, s * half, eave)], [0, -1, 0], stone);
    windows.face([g.at(-arm, s * half, aisle - 1), g.at(arm, s * half, aisle - 1), g.at(arm, s * half, eave), g.at(-arm, s * half, eave)], g.dir(0, s), stone);
    panel(m, g, 0, 0, [s, 0], arm, [[-half, aisle - 1], [half, aisle - 1], [half, eave], [half + 0.4, eave], [0, top], [-half - 0.4, eave], [-half, eave]], [inset(0, 2.6, aisle + 0.5, eave + 3, 'pointed', DARK, 6)], stone);
    for (const w of [-half, half]) pinnacle(m, g, s * arm, w, 2, foot(g.at(s * arm, w, 0)), eave + 2, eave + 9, light);
  }
  // Ridge turret over the crossing.
  f.box(m, cross, mid, 2.6, 2.6, top - 2, top + 5, SLATE);
  f.spike(m, cross, mid, 1.7, top + 5, top + 19, 8, SLATE);
  // Buttresses with pinnacles outside the aisles, and flying buttresses up to the clerestory.
  for (let u = from + 7; u < to - 2; u += 7.4) {
    if (Math.abs(u - cross) < half + 3) continue;
    for (const s of [-1, 1]) {
      const out = mid + s * (half + 7.5);
      pinnacle(m, f, u, out, 1.7, foot(f.at(u, out, 0)), aisle + 4.5, aisle + 10.5, light);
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

  // The body begins behind the towers and the front between them.
  const along = f.x * f.ux + f.z * f.uz;
  const body = clipStrip(l.rings[0], f.ux, f.uz, along + S / 2, along + 1000);
  windows.walls([body], l.base - 2, l.top, white);
  m.cap([body], l.top, BLACK_METAL);
  // Roof of the long arm and of the short transept, with a small lantern over the round central space.
  const r = minAreaRect(l.rings[0].flat());
  const length = 2 * r.halfLength;
  const [cu, cv] = [(r.cx - f.x) * f.ux + (r.cz - f.z) * f.uz, -(r.cx - f.x) * f.uz + (r.cz - f.z) * f.ux];
  const w = r.halfWidth * 0.72;
  ridge(m, f, S / 2, cu + length / 2 - 1, cv, w, eave, eave + 7, BLACK_METAL, white, 0, 5);
  const crossing = new Frame(...(() => { const [x, , z] = f.at(cu, cv, 0); return [x, z] as const; })(), -f.uz, f.ux, f.base);
  ridge(m, crossing, -r.halfWidth, r.halfWidth, 0, w * 0.8, eave, eave + 6, BLACK_METAL, white, 4, 4);

  // Front between the towers: bulging middle, gable, clock, portal and window.
  const wide = gap - S / 2;
  const front: [number, number] = [-1, 0];
  const door = inset(0, 1.3, 0, eave * 0.26, 'round', new THREE.Color(0x4a3628), 6);
  panel(m, f, 0, 0, front, S / 2 + 0.5, upright(wide, -2, eave - 0.6), [door, inset(0, 1.3, eave * 0.46, eave * 0.74, 'round', DARK, 6)], white);
  f.box(m, -0.45, 0, S + 0.9, 2 * wide, eave - 0.6, eave + 0.4, white);
  // The gable, as thick as a wall.
  const [low, peak] = [eave + 0.4, eave + 5];
  const gable: Array<[number, number]> = [[-wide, low], [wide, low], [1.6, peak - 1], [0, peak], [-1.6, peak - 1]];
  panel(m, f, 0, 0, front, S / 2 + 0.6, gable, [clockInset(eave + 1.9, 1.2)], white);
  panel(m, f, 0, 0, [1, 0], -S / 2 + 0.2, gable, [], white);
  for (let i = 1; i < 5; i++) {
    const [[s0, h0], [s1, h1]] = [gable[i], gable[(i + 1) % 5]];
    m.face([f.at(-S / 2 - 0.6, s0, h0), f.at(-S / 2 - 0.6, s1, h1), f.at(-S / 2 + 0.2, s1, h1), f.at(-S / 2 + 0.2, s0, h0)], f.dir(0, h0 - h1, s0 - s1), white);
  }

  const shaft = H * 0.56;
  for (const s of [-1, 1]) {
    const v = s * gap;
    // White corner pilasters and cornices, with the rose walls between them.
    for (const a of [-1, 1]) for (const b of [-1, 1]) f.post(m, a * (S / 2 - 0.5), v + b * (S / 2 - 0.5), 1.5, 1.5, -2, shaft, white);
    const courses = [eave * 0.52, eave - 0.6, shaft - 0.8];
    for (const y of courses) f.box(m, 0, v, S + 1.1, S + 1.1, y, y + 0.8, white);
    const half = S / 2 - 1.25;
    for (const side of SIDES) {
      panel(m, f, 0, v, side, S / 2, upright(half, -2, courses[0]), [], rose);
      panel(m, f, 0, v, side, S / 2, upright(half, courses[0] + 0.8, courses[1]), [inset(0, 0.6, eave * 0.62, eave * 0.8, 'round', DARK)], rose);
      panel(m, f, 0, v, side, S / 2, upright(half, courses[1] + 0.8, courses[2]), [inset(0, 0.75, eave + 1, shaft - 2, 'round', DARK)], rose);
      // Pediment over each side of the shaft, with its roof up to the bell stage.
      const P = (a: number, y: number): Vec3 => f.at(side[0] * (S / 2 + 0.4) - side[1] * a, v + side[1] * (S / 2 + 0.4) + side[0] * a, y);
      const [left, right, top] = [P(-S / 2 - 0.4, shaft), P(S / 2 + 0.4, shaft), P(0, shaft + 1.7)];
      m.face([left, right, top], f.dir(...side), white);
      const centre = f.at(0, v, shaft + 1.7);
      m.face([left, top, centre], [0, 1, 0], BLACK_METAL);
      m.face([right, top, centre], [0, 1, 0], BLACK_METAL);
    }
    // Black bell stage, open on all sides, with a curved cap, then the slim helm with its collar, ball and cross.
    const bell = shaft + H * 0.13;
    f.box(m, 0, v, S * 0.98, S * 0.98, bell, bell + 0.5, BLACK_METAL);
    const pale = new THREE.Color(0x9fb2c2);
    for (const side of SIDES) panel(m, f, 0, v, side, S * 0.37, upright(S * 0.37, shaft + 1.7, bell), [-1, 1].map((q) => inset(q * S * 0.17, S * 0.1, shaft + 2, bell - 0.7, 'round', pale, 6)), BLACK_METAL);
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
