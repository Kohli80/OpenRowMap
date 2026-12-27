import earcut from 'earcut';
import * as THREE from 'three';
import type { Steps } from '../breathe';
import type { LoadedRoute } from '../route/route';
import { minAreaRect, type Rect } from '../route/footprint';
import type { Landmark, Tower } from '../route/routeFormat';
import { addWallGrid } from './facade';
import { Frame, SIDES, appendMariendom, appendPoestling, clockInset, inset, opening, panel, upright } from './greatChurches';
import { Mesher, insideRing, type Ring, type Vec3 } from './mesher';
import { clipStrip } from './parts';
import { SURFACE, addSurfaces } from './surfaces';
import { wingRoof } from './wingRoof';

// Colours (add-linz-landmarks L5).
const GLASS = new THREE.Color(0x7f98a6);
const FRAME = new THREE.Color(0xc9ccc8);
const ROOF_TILE = new THREE.Color(0x9c6d60);
const ROOF_SLATE = new THREE.Color(0x646a6e);
const COPPER = new THREE.Color(0x74867d);
const GREEN_ROOF = new THREE.Color(0x707c5e);
const CONCRETE = new THREE.Color(0xbdb8ad);
const SHADOW = new THREE.Color(0x3a3d40);
const LOUVRE = new THREE.Color(0x2a2c2e);
const TURQUOISE = new THREE.Color(0x3f9a9a);
const TURQUOISE_GLASS = new THREE.Color(0x5f9ea2);
const METAL = new THREE.Color(0x8d9498);

/** Lentos: height of the open passage under the middle part. */
const LENTOS_PASSAGE = 8;
/** Neues Rathaus: number of terrace steps and inset per step. */
const RATHAUS_STEPS = 4;
const RATHAUS_INSET = 7;

/** Edge of the tiles the landmarks are merged by, metres, so tiles out of view are skipped. */
const TILE = 1500;
/** Clocks, louvres and corner strips of church towers are drawn up to this distance, metres; beyond it plain walls. */
const DETAIL_RANGE = 1500;

export interface Landmarks {
  group: THREE.Group;
  /** Animates the LED facade of the Ars Electronica Center, and draws fine details only near the viewer at (x, z). */
  update(time: number, x: number, z: number): void;
  /** Triangle count, for the debug overlay and the budget. */
  triangles: number;
}

/** Height of the spire on a tower of total height `height` (L5). */
export function spireHeight(t: Pick<Tower, 'spire' | 'size' | 'height' | 'roofHeight'>): number {
  const wanted = t.roofHeight ?? { needle: 2.6, pyramid: 1, onion: 2.3, helm: 1.9, flat: 0, battlement: 0 }[t.spire] * t.size;
  // Keep at least 1.5 x size of shaft.
  return Math.max(0, Math.min(wanted, t.height - 1.5 * t.size));
}

/**
 * Domes with a lantern: outlines as fractions of the spire height and the half side. The bulb carries an open
 * lantern, shown dark, that carries a small cap and a thin tip.
 */
const DOMES = {
  onion: {
    bulb: [[0, 1.02], [0.03, 0.86], [0.08, 0.92], [0.14, 0.96], [0.2, 0.9], [0.27, 0.66], [0.33, 0.44], [0.36, 0.46]],
    lantern: [0.36, 0.52, 0.32],
    cap: [[0.52, 0.46], [0.54, 0.38], [0.58, 0.43], [0.63, 0.34], [0.68, 0.14], [0.74, 0.07], [1, 0]],
  },
  helm: {
    bulb: [[0, 1.05], [0.06, 1.02], [0.2, 0.93], [0.34, 0.78], [0.44, 0.58], [0.47, 0.6]],
    lantern: [0.47, 0.62, 0.42],
    cap: [[0.62, 0.56], [0.67, 0.48], [0.75, 0.3], [0.8, 0.09], [1, 0]],
  },
} as const;

/** An even polygon around a point, as a ring. */
const circle = (x: number, z: number, r: number, n: number, angle: number): Ring =>
  Array.from({ length: n }, (_, i) => [x + Math.cos(angle + (i / n) * Math.PI * 2) * r, z + Math.sin(angle + (i / n) * Math.PI * 2) * r]);

/**
 * A church tower: shaft, belfry, cornice and spire (L5). Walls with openings go to `detail`; `far` gets the same walls
 * without them, to be drawn instead of `detail` from far away. The corner strips begin `strips` metres above the ground.
 */
export function appendTower(m: Mesher, t: Tower, ground: number, churchWall: THREE.Color, detail: Mesher = m, far?: Mesher, strips = 0, ridge = 0): void {
  const wall = t.color === undefined ? churchWall : new THREE.Color(t.color);
  const spire = spireHeight(t);
  const top = t.height - spire;
  const shaftTop = ground + top;
  const belfry = Math.min(t.size * 1.2, top * 0.25);
  // Turrets thinner than this carry no clock or louvres.
  const plain = t.plain || t.size < 2;
  const darker = plain ? wall : wall.clone().multiplyScalar(0.92);
  const lighter = wall.clone().multiplyScalar(1.08);
  const roofColor = towerRoof(t);
  const angle = Math.atan2(t.uz, t.ux);
  const sides = t.sides ?? 4;
  const round = sides >= 12;
  const head = t.spire === 'needle' ? 'pointed' : 'round';
  /** A closed piece of the tower. */
  const block = (x: number, z: number, size: number, y0: number, y1: number, color: THREE.Color) => {
    if (sides === 4) return m.box(x, z, t.ux, t.uz, size, size, y0, y1, color);
    const r = size / 2 / Math.cos(Math.PI / sides);
    m.lathe(x, z, y0, [[0, r], [y1 - y0, r]], sides, color, angle + Math.PI / sides, round);
    const ring = circle(x, z, r, sides, angle + Math.PI / sides);
    m.cap([ring], y1, color);
    if (y0 > ground) m.cap([ring], y0, color, false);
  };
  // Below the belfry: the clock, and slits further down.
  const clockY = top - belfry - t.size * 0.45;
  const slits = [0.35, 0.6].map((k) => clockY * k).filter((y) => y > 5 && y + t.size * 0.32 < clockY - t.size * 0.24);
  for (const [x, z] of towerCentres(t)) {
    const f = new Frame(x, z, t.ux, t.uz, ground);
    if (sides !== 4 || (t.plain && t.spire === 'flat')) {
      const cover = t.spire === 'flat' && t.roofColor !== undefined;
      block(x, z, t.size, ground, cover ? shaftTop - 0.05 : shaftTop, wall);
      if (cover) block(x, z, t.size * 1.06, shaftTop - 0.05, shaftTop + 0.7, roofColor);
      if (t.spire === 'flat') continue;
      for (const side of SIDES) for (const y of slits) opening(detail, f, 0, 0, side, t.size / 2, 0, t.size * 0.055, y, y + t.size * 0.32, head, LOUVRE);
    } else {
      const half = t.size / 2;
      const split = top - belfry;
      const low = slits.map((y) => inset(0, t.size * 0.055, y, y + t.size * 0.32, head, LOUVRE, 2));
      if (plain) for (const side of SIDES) panel(detail, f, 0, 0, side, half, upright(half, 0, top), low, wall);
      else {
        // Lighter corner strips and a string course under the belfry, on towers large enough to show them.
        const course = t.size > 4 ? 0.45 : 0;
        const inner = course ? half - t.size * 0.13 : half;
        const from = course ? Math.max(0, Math.min(strips, clockY - t.size * 0.24)) : 0;
        // No clock that the roof would cut in half.
        if (clockY - t.size * 0.24 > ridge) low.push(clockInset(clockY, t.size * 0.22));
        const louvres = [-1, 1].map((q) => inset(q * t.size * 0.17, t.size * 0.105, clockY + t.size * 0.55, top - belfry * 0.12, head, LOUVRE));
        // Below the strips the body of the church stands before the wall, so slits would not show.
        const above = low.filter((i) => i.outline[0][1] > from);
        for (const side of SIDES) {
          if (from > 0) panel(detail, f, 0, 0, side, half, upright(half, 0, from), [], wall);
          panel(detail, f, 0, 0, side, half, upright(inner, from, split - course), above, wall);
          panel(detail, f, 0, 0, side, half, upright(inner, split, top), louvres, darker);
          if (course) for (const s of [-1, 1]) panel(detail, f, 0, 0, side, half, [[s * inner, from], [s * half, from], [s * half, top], [s * inner, top]], [], lighter);
        }
        if (course) f.box(detail, 0, 0, t.size * 1.07, t.size * 1.07, split - course, split, lighter);
      }
      const square = circle(x, z, half * Math.SQRT2, 4, angle + Math.PI / 4);
      if (t.spire === 'flat' || t.spire === 'battlement') m.cap([square], shaftTop, wall);
      far?.walls([square], ground, shaftTop - belfry, wall);
      far?.walls([square], shaftTop - belfry, shaftTop, darker);
      if (t.spire === 'flat') continue;
    }
    if (t.spire === 'battlement') {
      // The shaft ends in its parapet; merlons stand on it with gaps as wide as they are.
      const n = 2 * Math.max(2, Math.round(t.size / 3)) + 1;
      const w = (t.size * 1.04) / n;
      const at = (i: number) => (i - (n - 1) / 2) * w;
      for (let i = 0; i < n; i += 2) {
        for (const s of [0, n - 1]) {
          f.box(m, at(i), at(s), w, w, top - 0.1, top + 1.2, wall);
          if (i > 0 && i < n - 1) f.box(m, at(s), at(i), w, w, top - 0.1, top + 1.2, wall);
        }
      }
      continue;
    }
    // Cornice: a slightly wider slab on top of the shaft.
    block(x, z, t.size * 1.12, shaftTop, shaftTop + 0.6, wall);
    if (spire > 0) appendSpire(m, detail, t, x, z, shaftTop + 0.6, spire);
  }
}

const towerRoof = (t: Tower): THREE.Color => (t.roofColor !== undefined ? new THREE.Color(t.roofColor) : t.spire === 'onion' || t.spire === 'helm' ? COPPER : ROOF_SLATE);

/** The spire of a tower, from the height `base`. */
function appendSpire(m: Mesher, detail: Mesher, t: Tower, x: number, z: number, base: number, spire: number): void {
  const color = towerRoof(t);
  const angle = Math.atan2(t.uz, t.ux);
  const sides = t.sides ?? 4;
  const half = (t.size * 1.12) / 2;
  if (t.spire === 'needle') {
    const n = Math.max(8, sides);
    m.lathe(x, z, base, [[0, half * 1.05], [spire, 0]], n, color, angle + Math.PI / 8, sides >= 12);
    // Round towers have a cornice narrower than the spire.
    if (sides > 4) m.cap([circle(x, z, half * 1.05, n, angle + Math.PI / 8)], base, color, false);
  } else if (t.spire === 'pyramid') {
    m.lathe(x, z, base, [[0, half / Math.cos(Math.PI / sides)], [spire, 0]], sides, color, angle + Math.PI / sides, sides >= 12);
  } else if (t.spire === 'onion' || t.spire === 'helm') {
    const { bulb, lantern, cap } = DOMES[t.spire];
    const scaled = (p: readonly (readonly [number, number])[]) => p.map(([h, r]): [number, number] => [h * spire, r * half]);
    const turn = angle + Math.PI / 8;
    m.lathe(x, z, base, scaled(bulb), 16, color, turn, true);
    const [l0, l1, r] = lantern;
    // Floor and ceiling of the lantern.
    m.cap([circle(x, z, bulb[bulb.length - 1][1] * half, 16, turn)], base + l0 * spire, color);
    m.cap([circle(x, z, cap[0][1] * half, 12, turn)], base + l1 * spire, color, false);
    m.lathe(x, z, base, scaled([[l0, r], [l1, r]]), 8, LOUVRE, turn);
    // Posts between the openings of the lantern.
    for (const [px, pz] of circle(x, z, r * half, 8, turn)) detail.beam([px, base + l0 * spire, pz], [px, base + l1 * spire, pz], half * 0.12, color, false);
    m.lathe(x, z, base, scaled(cap), 12, color, turn, true);
  }
}

/**
 * Roofs of churches reach this far beyond the walls, and their outline leaves out steps in the wall smaller than the second figure,
 * metres. They go straight on over recesses and between buttresses up to the third figure deep; only larger wings have their own edge.
 */
const [EAVES, STEP, RECESS] = [0.4, 0.25, 4.5];

/** The outline without recesses and small steps, moved outwards by `by` metres. */
function eavesOutline(ring: Ring, by: number): Ring {
  const pts = ring.filter((p, i) => Math.hypot(p[0] - ring[(i + 1) % ring.length][0], p[1] - ring[(i + 1) % ring.length][1]) > 1e-3);
  /** How far a corner stands from the line between its neighbours. */
  const off = (i: number): number => {
    const [a, p, b] = [pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dz);
    return l < 1e-3 ? 0 : Math.abs(dx * (p[1] - a[1]) - dz * (p[0] - a[0])) / l;
  };
  const turn = Math.sign(pts.reduce((s, [x, z], i) => s + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * z, 0));
  /** Whether the wall bends inwards at a corner. */
  const hollow = (i: number): boolean => {
    const [a, p, b] = [pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]];
    return ((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) * turn < 0;
  };
  while (pts.length > 4) {
    let least = -1;
    for (let i = 0; i < pts.length; i++) if (hollow(i) && (least < 0 || off(i) < off(least))) least = i;
    if (least < 0 || off(least) > RECESS) break;
    pts.splice(least, 1);
  }
  while (pts.length > 4) {
    let least = 0;
    for (let i = 1; i < pts.length; i++) if (off(i) < off(least)) least = i;
    if (off(least) > STEP) break;
    pts.splice(least, 1);
  }
  const area = pts.reduce((s, [x, z], i) => s + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * z, 0);
  const normals = pts.map(([x, z], i): [number, number] => {
    const [bx, bz] = pts[(i + 1) % pts.length];
    const l = (Math.hypot(bx - x, bz - z) || 1) * Math.sign(area);
    return [(bz - z) / l, (x - bx) / l];
  });
  return pts.map(([x, z], i) => {
    const [a, b] = [normals[(i + pts.length - 1) % pts.length], normals[i]];
    // Sharp corners do not run out into long points.
    const k = by / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
}

/** Gabled roof with its ridge along the long side of `r`, cut to the outline of the walls, which reach up to it. */
function gableRoof(m: Mesher, outline: Ring, r: Rect, eave: number, ridge: number, roof: THREE.Color, wall: THREE.Color): void {
  const [nx, nz] = [-r.uz, r.ux];
  const middle = r.cx * nx + r.cz * nz;
  const slope = (ridge - eave) / r.halfWidth;
  const at = ([x, z]: [number, number]): Vec3 => [x, ridge - slope * Math.abs(x * nx + z * nz - middle), z];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-3) return;
    const [ha, hb] = [at(a), at(b)];
    const pts: Vec3[] = [[a[0], eave, a[1]], [b[0], eave, b[1]]];
    if (hb[1] > eave + 0.01) pts.push(hb);
    const [da, db] = [a, b].map(([x, z]) => x * nx + z * nz - middle);
    if (da * db < 0) pts.push(at([a[0] + ((b[0] - a[0]) * da) / (da - db), a[1] + ((b[1] - a[1]) * da) / (da - db)]));
    if (ha[1] > eave + 0.01) pts.push(ha);
    if (pts.length < 3) return;
    let [ox, oz] = [(b[1] - a[1]) / len, (a[0] - b[0]) / len];
    if (insideRing((a[0] + b[0]) / 2 + ox * 0.05, (a[1] + b[1]) / 2 + oz * 0.05, outline)) [ox, oz] = [-ox, -oz];
    m.face(pts, [ox, 0, oz], wall);
  });
  // The roof, closed from below because it reaches beyond the walls.
  for (const t of triangles(eavesOutline(outline, EAVES))) {
    for (const [lo, hi] of [[middle - 1e4, middle], [middle, middle + 1e4]]) {
      const piece = clipStrip(t, nx, nz, lo, hi);
      if (piece.length < 3) continue;
      const pts = piece.map(at);
      m.face(pts, [0, 1, 0], roof);
      m.face(pts, [0, -1, 0], roof);
    }
  }
}

/**
 * The tower of a church of which only size and height are guessed: its spire has to begin above the ridge. Large ones get
 * a shorter spire and stand behind the gable instead of in it, small ones become a `turret` on the ridge, and those lower than the roof are left out.
 */
function guessedTower(l: Landmark, t: Tower): { tower?: Tower; turret?: Tower } {
  const ridge = l.top - l.base + l.roofHeight;
  const foot = t.height - spireHeight(t) + 0.6;
  if (l.roofHeight <= 0 || foot > ridge) return { tower: t };
  if (t.height < ridge + 1) return {};
  const spire = t.height - ridge - 0.6 * t.size;
  return t.size > 4 && spire > t.size ? { tower: { ...t, x: t.x + t.ux * 1.5, z: t.z + t.uz * 1.5, roofHeight: spire } } : { turret: t };
}

/** The spire of a tower alone, moved onto the ridge of the roof over `r`. */
function appendTurret(m: Mesher, detail: Mesher, t: Tower, r: Rect, ground: number): void {
  const reach = Math.max(0, r.halfLength - t.size * 0.7);
  const u = Math.max(-reach, Math.min(reach, (t.x - r.cx) * r.ux + (t.z - r.cz) * r.uz));
  const spire = spireHeight(t);
  appendSpire(m, detail, t, r.cx + u * r.ux, r.cz + u * r.uz, ground + t.height - spire + 0.6, spire);
}

/** Rectangle corners as a ring, optionally shrunk. */
function rectRing(r: Rect, halfLength = r.halfLength, halfWidth = r.halfWidth, offsetU = 0): Ring {
  const c = (u: number, v: number): [number, number] => [r.cx + (u + offsetU) * r.ux - v * r.uz, r.cz + (u + offsetU) * r.uz + v * r.ux];
  return [c(-halfLength, -halfWidth), c(halfLength, -halfWidth), c(halfLength, halfWidth), c(-halfLength, halfWidth)];
}

/** Glass walls have a frame line at every storey (3.6 m): thin frame bands between glass bands. */
function glassBands(y0: number, y1: number, band: (y0: number, y1: number, color: THREE.Color) => void): void {
  const storey = 3.6;
  for (let y = y0; y < y1 - 0.01; y += storey) {
    const top = Math.min(y1, y + storey);
    const line = Math.max(y, top - 0.35);
    if (line > y) band(y, line, GLASS);
    band(line, top, FRAME);
  }
}

/** Splits a simple ring into triangles. */
function triangles(ring: Ring): Array<[Ring[number], Ring[number], Ring[number]]> {
  const t = earcut(ring.flat());
  return Array.from({ length: t.length / 3 }, (_, i) => [ring[t[i * 3]], ring[t[i * 3 + 1]], ring[t[i * 3 + 2]]]);
}

function footprintFlat(l: Landmark): number[] {
  return l.rings[0].flat();
}

/** Centres of a tower, or of both of a pair. */
function towerCentres(t: Tower): Array<[number, number]> {
  if (!t.twin) return [[t.x, t.z]];
  const half = (t.spacing ?? t.size * 1.4) / 2;
  return [-1, 1].map((s) => [t.x - t.uz * s * half, t.z + t.ux * s * half]);
}

/** The outline of a church without what its towers cover, so that no wall of it stands right before or behind one of theirs. */
function bodyOutline(l: Landmark, towers: Tower[]): Ring {
  let ring = l.rings[0];
  for (const t of towers) {
    if ((t.sides ?? 4) !== 4) continue;
    const reach = t.size * 0.65 + 0.3;
    for (const [x, z] of towerCentres(t)) {
      const covered = ring.map(([px, pz]) => Math.max(Math.abs((px - x) * t.ux + (pz - z) * t.uz), Math.abs((pz - z) * t.ux - (px - x) * t.uz)) < reach);
      const n = ring.length;
      // The first and the last of the corners in a row that the tower covers stay.
      const left = ring.filter((_, i) => !(covered[i] && covered[(i + 1) % n] && covered[(i + n - 1) % n]));
      if (left.length > 3) ring = left;
    }
  }
  return ring;
}

/** Height up to which the body of a church hides the walls of a tower that stands in it, metres above the ground. */
function bodyHeight(l: Landmark, body: Ring, t: Tower): number {
  const [[x, z]] = towerCentres(t);
  if (!insideRing(x, z, eavesOutline(body, EAVES))) return 0;
  const r = minAreaRect(footprintFlat(l));
  const aside = Math.abs((z - r.cz) * r.ux - (x - r.cx) * r.uz);
  return l.top - l.base + l.roofHeight * (1 - Math.max(0, aside - t.size / 2) / r.halfWidth);
}

/** Appends one landmark's opaque and glass parts (L5). The AEC facade goes to `glow`, walls with windows to `windows`, church walls to `arches`. */
export function appendLandmark(l: Landmark, opaque: Mesher, glass: Mesher, glow: Mesher, windows: Mesher = opaque, arches: Mesher = opaque, detail: Mesher = opaque, far?: Mesher): void {
  const wall = new THREE.Color(l.color);
  const roof = l.roofColor === undefined ? undefined : new THREE.Color(l.roofColor);
  const eave = l.top;
  const church = l.kind === 'church' && !l.model;
  const guessed = church && l.tower ? guessedTower(l, l.tower) : {};
  const towers = [...(l.towers ?? []), ...(guessed.tower ? [guessed.tower] : [])];
  const body = church ? bodyOutline(l, towers) : l.rings[0];
  for (const t of towers) appendTower(opaque, t, l.base, wall, detail, far, church ? bodyHeight(l, body, t) : 0, t === guessed.tower ? l.top - l.base + l.roofHeight : 0);
  switch (l.kind) {
    case 'church': {
      if (l.model && l.tower) {
        (l.model === 'mariendom' ? appendMariendom : appendPoestling)(opaque, arches, l, l.tower);
        return;
      }
      const r = minAreaRect(footprintFlat(l));
      arches.walls([body], l.base, eave, wall);
      if (l.roofHeight > 0) gableRoof(opaque, body, r, eave, eave + l.roofHeight, roof ?? ROOF_TILE, wall);
      else opaque.cap([body], eave, CONCRETE);
      if (guessed.turret) appendTurret(opaque, detail, guessed.turret, r, l.base);
      return;
    }
    case 'stone': {
      windows.walls(l.rings, l.base, eave, wall);
      if (l.roofHeight > 0) wingRoof(opaque, l.rings, eave, l.roofHeight, roof ?? ROOF_TILE);
      else opaque.cap(l.rings, eave, roof ?? CONCRETE);
      return;
    }
    case 'bands': {
      // Behrens' factory: storeys of a white band under a band of windows with turquoise frames.
      const storeys = l.params?.storeys ?? 6;
      const h = (eave - l.base) / storeys;
      for (let k = 0; k < storeys; k++) {
        const y = l.base + k * h;
        opaque.walls(l.rings, y, y + h * 0.42, wall);
        opaque.walls(l.rings, y + h * 0.42, y + h * 0.48, TURQUOISE);
        glass.walls(l.rings, y + h * 0.48, y + h * 0.9, TURQUOISE_GLASS);
        opaque.walls(l.rings, y + h * 0.9, y + h, wall);
      }
      opaque.cap(l.rings, eave, roof ?? CONCRETE);
      return;
    }
    case 'lentos': {
      // A long glass box; the middle third is lifted to leave the passage (L5).
      const r = minAreaRect(footprintFlat(l));
      const passage = Math.min(l.params?.passage ?? LENTOS_PASSAGE, (eave - l.base) * 0.6);
      const third = r.halfLength / 3;
      const f = new Frame(r.cx, r.cz, r.ux, r.uz, l.base);
      /** A wall across or along the building between two corners. */
      const wallOf = (a: [number, number], b: [number, number], facing: Vec3, y0: number) =>
        glassBands(l.base + y0, eave, (lo, hi, color) => glass.face([f.at(...a, lo - l.base), f.at(...b, lo - l.base), f.at(...b, hi - l.base), f.at(...a, hi - l.base)], facing, color));
      const [hl, hw] = [r.halfLength, r.halfWidth];
      for (const s of [-1, 1]) {
        wallOf([s * hl, -hw], [s * hl, hw], f.dir(s, 0), 0);
        for (const e of [-1, 1]) wallOf([e * third, s * hw], [e * hl, s * hw], f.dir(0, s), 0);
        wallOf([-third, s * hw], [third, s * hw], f.dir(0, s), passage);
        // Inner faces of the end blocks inside the passage.
        opaque.face([f.at(s * third, -hw, 0), f.at(s * third, hw, 0), f.at(s * third, hw, passage), f.at(s * third, -hw, passage)], f.dir(-s, 0), SHADOW);
      }
      opaque.cap([rectRing(r)], eave, CONCRETE);
      opaque.cap([rectRing(r, third, hw)], l.base + passage, SHADOW, false);
      return;
    }
    case 'aec': {
      // A glass cube whose roof slopes down along the long axis; the facade glows (L5). The rest of the outline is
      // the walk-on deck, which rises to the low second building at its far end.
      const ring: Ring = l.main ?? l.rings[0];
      const r = minAreaRect(ring.flat());
      const low = eave - (l.params?.slope ?? 2);
      const heightAt = (x: number, z: number) => {
        const u = (x - r.cx) * r.ux + (z - r.cz) * r.uz;
        return low + ((eave - low) * (u + r.halfLength)) / (2 * r.halfLength);
      };
      ring.forEach(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length];
        let out: Vec3 = [bz - az, 0, ax - bx];
        const len = Math.hypot(out[0], out[2]);
        if (len < 1e-3) return;
        if (insideRing((ax + bx) / 2 + (out[0] / len) * 0.05, (az + bz) / 2 + (out[2] / len) * 0.05, ring)) out = [-out[0], 0, -out[2]];
        glow.face([[ax, l.base, az], [bx, l.base, bz], [bx, heightAt(bx, bz), bz], [ax, heightAt(ax, az), az]], out, GLASS);
      });
      for (const t of triangles(ring)) opaque.face(t.map(([x, z]): Vec3 => [x, heightAt(x, z), z]), [0, 1, 0], METAL);
      if (!l.main) return;
      const deck = minAreaRect(footprintFlat(l));
      const along = (x: number, z: number) => (x - deck.cx) * deck.ux + (z - deck.cz) * deck.uz;
      // Away from the cube.
      const s = along(r.cx, r.cz) > 0 ? -1 : 1;
      const rise = l.params?.deck ?? 8;
      const [from, to] = [(l.params?.from ?? 0) * deck.halfLength, (l.params?.to ?? 0.7) * deck.halfLength];
      const deckAt = (x: number, z: number) => l.base + 0.6 + rise * Math.min(1, Math.max(0, (s * along(x, z) - from) / (to - from)));
      // Split where the slope begins and ends.
      const [nx, nz] = [s * deck.ux, s * deck.uz];
      const offset = deck.cx * nx + deck.cz * nz;
      const cuts = [-Infinity, from, to, Infinity].map((d) => d + offset);
      for (let k = 1; k < cuts.length; k++) {
        const strip = clipStrip(l.rings[0], nx, nz, Math.max(cuts[k - 1], -1e6), Math.min(cuts[k], 1e6));
        if (strip.length < 3) continue;
        for (const [a, b, c] of triangles(strip)) opaque.face([a, b, c].map(([x, z]): Vec3 => [x, deckAt(x, z), z]), [0, 1, 0], CONCRETE);
        strip.forEach(([ax, az], i) => {
          const [bx, bz] = strip[(i + 1) % strip.length];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 1e-3) return;
          let [ox, oz] = [(bz - az) / len, -(bx - ax) / len];
          if (insideRing((ax + bx) / 2 + ox * 0.05, (az + bz) / 2 + oz * 0.05, strip)) [ox, oz] = [-ox, -oz];
          // Edges inside the outline are cuts, not walls.
          if (insideRing((ax + bx) / 2 + ox * 0.05, (az + bz) / 2 + oz * 0.05, l.rings[0])) return;
          glass.face([[ax, l.base, az], [bx, l.base, bz], [bx, deckAt(bx, bz), bz], [ax, deckAt(ax, az), az]], [ox, 0, oz], GLASS);
        });
      }
      return;
    }
    case 'bruckner': {
      // The curved glass foyer around the great hall, whose walls rise set back above its roof.
      const foyer = l.base + (eave - l.base) * 0.73;
      glassBands(l.base, foyer - 1, (y0, y1, color) => glass.walls(l.rings, y0, y1, color));
      const middle = l.rings[0].reduce((s, [x, z]) => [s[0] + x / l.rings[0].length, s[1] + z / l.rings[0].length], [0, 0]);
      const scaled = (k: number): Ring => l.rings[0].map(([x, z]) => [middle[0] + (x - middle[0]) * k, middle[1] + (z - middle[1]) * k]);
      opaque.prism([scaled(1.015)], foyer - 1, foyer, METAL, CONCRETE, true);
      opaque.prism([scaled(0.68)], foyer, eave, FRAME, METAL);
      opaque.prism([scaled(0.7)], eave - 0.7, eave + 0.1, METAL, CONCRETE, true);
      return;
    }
    case 'rathaus': {
      // Stepped terraces with green roofs (L5) around a courtyard; low wings cover the rest of the outline.
      const steps = l.params?.steps ?? RATHAUS_STEPS;
      const inset = l.params?.inset ?? RATHAUS_INSET;
      const outer: Ring = l.main ?? l.rings[0];
      const r = minAreaRect(outer.flat());
      const court = l.main ? l.rings.slice(1).filter(([p]) => insideRing(p[0], p[1], outer)) : [];
      const low = l.base + (l.params?.low ?? 9);
      if (l.main) {
        windows.walls(l.rings, l.base, low, wall);
        opaque.cap([l.rings[0], ...l.rings.slice(1).filter((h) => !court.includes(h))], low, GREEN_ROOF);
      }
      // The first storeys up to `first` of the height are upright, then the terraces begin.
      const first = l.main ? low - l.base + (eave - low) * 0.6 : (eave - l.base) / steps;
      const stepHeight = (eave - l.base - first) / (steps - 1);
      for (let k = 0; k < steps; k++) {
        const [hw, hl] = [r.halfWidth - inset * k, r.halfLength - inset * k];
        if (hw < 4 || hl < 4) break;
        const ring = k === 0 ? outer : rectRing(r, hl, hw);
        const y0 = k === 0 ? (l.main ? low : l.base) : l.base + first + stepHeight * (k - 1);
        const y1 = l.base + first + stepHeight * k;
        windows.walls([ring, ...court], y0, y1, wall);
        opaque.cap([ring, ...court], y1, GREEN_ROOF);
      }
      return;
    }
  }
}

/**
 * Builds all landmarks into five merged meshes: opaque (Lambert), walls with windows, church walls, glass (Phong with a sky
 * highlight) and the glowing AEC facade, whose colour changes slowly over time.
 */
export function* buildLandmarks(route: LoadedRoute): Steps<Landmarks> {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const kinds = ['opaque', 'glass', 'windows', 'arches', 'glow', 'detail', 'far'] as const;
  type Tile = Record<(typeof kinds)[number], Mesher>;
  const tiles = new Map<string, Tile>();
  for (const l of route.landmarks) {
    yield;
    const [x, z] = l.rings[0][0];
    const key = `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = Object.fromEntries(kinds.map((k) => [k, new Mesher()])) as Tile));
    const { arches } = t;
    const from = arches.vertexCount;
    appendLandmark(l, t.opaque, t.glass, t.glow, t.windows, arches, t.detail, t.far);
    if (arches.vertexCount === from) continue;
    // The church pattern measures heights from 0 at the ground to 1 at the eaves.
    const heights = arches.positions.filter((_, i) => i % 3 === 1 && i >= from * 3);
    const [lo, hi] = [Math.max(l.base, Math.min(...heights)), Math.max(...heights)];
    for (let v = from; v < arches.vertexCount; v++) arches.grid[v * 2 + 1] = (arches.grid[v * 2 + 1] - lo) / (hi - lo);
  }

  const glowMaterial = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x667788, emissive: 0x000000 });
  const glassMaterial = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x8899aa });
  const windowMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  addWallGrid(glowMaterial, 'glass');
  addWallGrid(glassMaterial, 'glass');
  addWallGrid(windowMaterial, 'windows');
  const archMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  addWallGrid(archMaterial, 'church');
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const m of [windowMaterial, archMaterial, plain]) addSurfaces(m);
  const materials = { opaque: plain, glass: glassMaterial, windows: windowMaterial, arches: archMaterial, glow: glowMaterial, detail: plain, far: plain };
  let triangles = 0;
  /** What is drawn near and far, per tile of each tile. */
  const details: Array<{ near: THREE.Mesh; far?: THREE.Mesh }> = [];
  for (const t of tiles.values()) {
    for (const kind of kinds) {
      yield;
      if (t[kind].indices.length === 0) continue;
      const mesh = new THREE.Mesh(t[kind].geometry(kind !== 'opaque' && kind !== 'detail' && kind !== 'far', SURFACE.plaster), materials[kind]);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      if (kind === 'far') {
        mesh.visible = false;
        details[details.length - 1].far = mesh;
        continue;
      }
      triangles += t[kind].indices.length / 3;
      if (kind === 'detail') details.push({ near: mesh });
    }
  }
  const hsl = new THREE.Color();
  return {
    group,
    triangles,
    update(time, x, z) {
      for (const { near, far } of details) {
        const { center, radius } = near.geometry.boundingSphere!;
        near.visible = Math.hypot(center.x - x, center.z - z) < radius + DETAIL_RANGE;
        if (far) far.visible = !near.visible;
      }
      // Slow colour cycle, about one minute per turn, kept soft so it reads in daylight.
      hsl.setHSL((time / 60) % 1, 0.5, 0.03);
      glowMaterial.emissive.copy(hsl);
    },
  };
}
