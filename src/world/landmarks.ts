import earcut from 'earcut';
import * as THREE from 'three';
import type { Steps } from '../breathe';
import type { LoadedRoute } from '../route/route';
import { minAreaRect, type Rect } from '../route/footprint';
import type { Landmark, Tower } from '../route/routeFormat';
import { addWallGrid } from './facade';
import { Frame, appendMariendom, appendPoestling, clock, opening } from './greatChurches';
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
/** Clocks, louvres and corner strips of church towers are drawn up to this distance, metres. */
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

/** A church tower: shaft, belfry, cornice and spire (L5). */
export function appendTower(m: Mesher, t: Tower, ground: number, churchWall: THREE.Color, detail: Mesher = m): void {
  const centres: Array<[number, number]> = t.twin
    ? [-1, 1].map((s): [number, number] => [t.x - (t.uz * s * (t.spacing ?? t.size * 1.4)) / 2, t.z + (t.ux * s * (t.spacing ?? t.size * 1.4)) / 2])
    : [[t.x, t.z]];
  const wall = t.color === undefined ? churchWall : new THREE.Color(t.color);
  const spire = spireHeight(t);
  const shaftTop = ground + t.height - spire;
  const belfry = Math.min(t.size * 1.2, (shaftTop - ground) * 0.25);
  const darker = wall.clone().multiplyScalar(0.92);
  const roofColor = t.roofColor !== undefined ? new THREE.Color(t.roofColor) : t.spire === 'onion' || t.spire === 'helm' ? COPPER : ROOF_SLATE;
  const angle = Math.atan2(t.uz, t.ux);
  const sides = t.sides ?? 4;
  const round = sides >= 12;
  /** A piece of the shaft, with a lid. */
  const block = (x: number, z: number, size: number, y0: number, y1: number, color: THREE.Color) => {
    if (sides === 4) m.box(x, z, t.ux, t.uz, size, size, y0, y1, color);
    else {
      const r = size / 2 / Math.cos(Math.PI / sides);
      m.lathe(x, z, y0, [[0, r], [y1 - y0, r]], sides, color, angle + Math.PI / sides, round);
      m.lathe(x, z, y1, [[0, r], [0.01, 0]], sides, color, angle + Math.PI / sides);
    }
  };
  for (const [x, z] of centres) {
    block(x, z, t.size, ground, shaftTop - belfry, wall);
    block(x, z, t.size * 0.98, shaftTop - belfry, shaftTop, t.plain ? wall : darker);
    if (t.spire === 'flat' && t.roofColor !== undefined) block(x, z, t.size * 1.06, shaftTop - 0.05, shaftTop + 0.7, roofColor);
    const f = new Frame(x, z, t.ux, t.uz, ground);
    // Lighter corner strips and a string course under the belfry, on towers large enough to show them.
    const lighter = wall.clone().multiplyScalar(1.08);
    if (t.size > 4 && !t.plain && sides === 4) {
      const strip = t.size * 0.13;
      for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(detail, a * (t.size - strip) * 0.51, b * (t.size - strip) * 0.51, strip, strip, 0, shaftTop - ground, lighter);
      detail.box(x, z, t.ux, t.uz, t.size * 1.07, t.size * 1.07, shaftTop - belfry - 0.45, shaftTop - belfry, lighter);
    }
    // On all four sides: the clock below the belfry, openings with louvres in it, slits further down.
    const clockY = shaftTop - ground - belfry - t.size * 0.45;
    const head = t.spire === 'needle' ? 'pointed' : 'round';
    for (const side of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
      if (!t.plain) {
        clock(detail, f, 0, 0, side, t.size / 2, clockY, t.size * 0.22);
        for (const q of [-1, 1]) opening(detail, f, 0, 0, side, t.size * 0.49, q * t.size * 0.17, t.size * 0.105, clockY + t.size * 0.55, shaftTop - ground - belfry * 0.12, head, LOUVRE);
      }
      if (t.plain && t.spire === 'flat') continue;
      for (const y of [0.35, 0.6]) if (clockY * y > 5) opening(detail, f, 0, 0, side, t.size / 2, 0, t.size * 0.055, clockY * y, clockY * y + t.size * 0.32, head, LOUVRE);
    }
    if (t.spire === 'flat' || t.spire === 'battlement') {
      // The shaft ends in its parapet; merlons stand on it with gaps as wide as they are.
      if (t.spire === 'flat') continue;
      const n = 2 * Math.max(2, Math.round(t.size / 3)) + 1;
      const w = (t.size * 1.04) / n;
      const at = (i: number) => (i - (n - 1) / 2) * w;
      for (let i = 0; i < n; i += 2) {
        for (const s of [0, n - 1]) {
          f.box(m, at(i), at(s), w, w, shaftTop - ground - 0.1, shaftTop - ground + 1.2, wall);
          if (i > 0 && i < n - 1) f.box(m, at(s), at(i), w, w, shaftTop - ground - 0.1, shaftTop - ground + 1.2, wall);
        }
      }
      continue;
    }
    // Cornice: a slightly wider slab on top of the shaft.
    block(x, z, t.size * 1.12, shaftTop, shaftTop + 0.6, wall);
    const base = shaftTop + 0.6;
    const half = (t.size * 1.12) / 2;
    if (spire <= 0) continue;
    if (t.spire === 'needle') {
      m.lathe(x, z, base, [[0, half * 1.05], [spire, 0]], Math.max(8, sides), roofColor, angle + Math.PI / 8, round);
    } else if (t.spire === 'pyramid') {
      m.lathe(x, z, base, [[0, half / Math.cos(Math.PI / sides)], [spire, 0]], sides, roofColor, angle + Math.PI / sides, round);
    } else {
      const { bulb, lantern, cap } = DOMES[t.spire];
      const scaled = (p: readonly (readonly [number, number])[]) => p.map(([h, r]): [number, number] => [h * spire, r * half]);
      m.lathe(x, z, base, scaled(bulb), 16, roofColor, angle + Math.PI / 8, true);
      const [l0, l1, r] = lantern;
      m.lathe(x, z, base, scaled([[l0, r], [l1, r]]), 8, LOUVRE, angle + Math.PI / 8);
      // Posts between the openings of the lantern.
      for (let k = 0; k < 8; k++) {
        const a = angle + (k * Math.PI) / 4 + Math.PI / 8;
        const [px, pz] = [x + Math.cos(a) * r * half, z + Math.sin(a) * r * half];
        detail.beam([px, base + l0 * spire, pz], [px, base + l1 * spire, pz], half * 0.12, roofColor);
      }
      m.lathe(x, z, base, scaled(cap), 12, roofColor, angle + Math.PI / 8, true);
    }
  }
}

/** Gabled roof over a rectangle, ridge along the long side, with gable triangles. */
function gableRoof(m: Mesher, r: Rect, eave: number, ridge: number, roof: THREE.Color, wall: THREE.Color): void {
  const P = (u: number, y: number, v: number): Vec3 => [r.cx + u * r.ux - v * r.uz, y, r.cz + u * r.uz + v * r.ux];
  const ol = r.halfLength + 0.4;
  const ow = r.halfWidth + 0.4;
  const low = ridge - ((ridge - eave) / r.halfWidth) * ow;
  for (const s of [1, -1]) {
    m.face([P(-ol, low, s * ow), P(ol, low, s * ow), P(ol, ridge, 0), P(-ol, ridge, 0)], [-r.uz * s, 1, r.ux * s], roof);
    m.face([P(s * r.halfLength, eave, -r.halfWidth), P(s * r.halfLength, eave, r.halfWidth), P(s * r.halfLength, ridge, 0)], [r.ux * s, 0, r.uz * s], wall);
  }
}

/** Rectangle corners as a ring, optionally shrunk. */
function rectRing(r: Rect, halfLength = r.halfLength, halfWidth = r.halfWidth, offsetU = 0): Ring {
  const c = (u: number, v: number): [number, number] => [r.cx + (u + offsetU) * r.ux - v * r.uz, r.cz + (u + offsetU) * r.uz + v * r.ux];
  return [c(-halfLength, -halfWidth), c(halfLength, -halfWidth), c(halfLength, halfWidth), c(-halfLength, halfWidth)];
}

/** Glass walls with a frame line at every storey (3.6 m), as thin frame bands between glass bands. */
function glassWalls(m: Mesher, rings: Ring[], y0: number, y1: number, glass = GLASS): void {
  const storey = 3.6;
  for (let y = y0; y < y1 - 0.01; y += storey) {
    const top = Math.min(y1, y + storey);
    m.walls(rings, y, Math.max(y, top - 0.35), glass);
    m.walls(rings, Math.max(y, top - 0.35), top, FRAME);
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

/** Appends one landmark's opaque and glass parts (L5). The AEC facade goes to `glow`, walls with windows to `windows`, church walls to `arches`. */
export function appendLandmark(l: Landmark, opaque: Mesher, glass: Mesher, glow: Mesher, windows: Mesher = opaque, arches: Mesher = opaque, detail: Mesher = opaque): void {
  const wall = new THREE.Color(l.color);
  const roof = l.roofColor === undefined ? undefined : new THREE.Color(l.roofColor);
  const eave = l.top;
  for (const t of l.towers ?? []) appendTower(opaque, t, l.base, wall, detail);
  switch (l.kind) {
    case 'church': {
      if (l.model && l.tower) {
        (l.model === 'mariendom' ? appendMariendom : appendPoestling)(opaque, arches, l, l.tower);
        return;
      }
      const r = minAreaRect(footprintFlat(l));
      arches.walls(l.rings, l.base, eave, wall);
      if (l.roofHeight > 0) gableRoof(opaque, r, eave, eave + l.roofHeight, roof ?? ROOF_TILE, wall);
      else opaque.cap(l.rings, eave, CONCRETE);
      if (l.tower) appendTower(opaque, l.tower, l.base, wall, detail);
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
      const endLength = (r.halfLength - third) / 2;
      for (const s of [-1, 1]) {
        const ring = rectRing(r, endLength, r.halfWidth, s * (third + endLength));
        glassWalls(glass, [ring], l.base, eave);
        opaque.cap([ring], eave, CONCRETE);
      }
      const middle = rectRing(r, third, r.halfWidth);
      glassWalls(glass, [middle], l.base + passage, eave);
      opaque.cap([middle], eave, CONCRETE);
      opaque.cap([middle], l.base + passage, SHADOW, false);
      // Inner faces of the end blocks inside the passage.
      for (const s of [-1, 1]) {
        const end = rectRing(r, 0.01, r.halfWidth, s * third);
        opaque.walls([end], l.base, l.base + passage, SHADOW);
      }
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
      glow.walls([ring], l.base, low, GLASS);
      ring.forEach(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length];
        const out: Vec3 = [(ax + bx) / 2 - r.cx, 0, (az + bz) / 2 - r.cz];
        glow.face([[ax, low, az], [bx, low, bz], [bx, heightAt(bx, bz), bz], [ax, heightAt(ax, az), az]], out, GLASS);
      });
      opaque.face(ring.map(([x, z]): Vec3 => [x, heightAt(x, z), z]), [0, 1, 0], METAL);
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
      glassWalls(glass, l.rings, l.base, foyer - 1);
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
  const kinds = ['opaque', 'glass', 'windows', 'arches', 'glow', 'detail'] as const;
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
    appendLandmark(l, t.opaque, t.glass, t.glow, t.windows, arches, t.detail);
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
  const materials = { opaque: plain, glass: glassMaterial, windows: windowMaterial, arches: archMaterial, glow: glowMaterial, detail: plain };
  let triangles = 0;
  const details: THREE.Mesh[] = [];
  for (const t of tiles.values()) {
    for (const kind of kinds) {
      yield;
      if (t[kind].indices.length === 0) continue;
      const mesh = new THREE.Mesh(t[kind].geometry(kind !== 'opaque' && kind !== 'detail', SURFACE.plaster), materials[kind]);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      triangles += t[kind].indices.length / 3;
      if (kind !== 'detail') continue;
      mesh.geometry.computeBoundingSphere();
      details.push(mesh);
    }
  }
  const hsl = new THREE.Color();
  return {
    group,
    triangles,
    update(time, x, z) {
      for (const mesh of details) {
        const { center, radius } = mesh.geometry.boundingSphere!;
        mesh.visible = Math.hypot(center.x - x, center.z - z) < radius + DETAIL_RANGE;
      }
      // Slow colour cycle, about one minute per turn, kept soft so it reads in daylight.
      hsl.setHSL((time / 60) % 1, 0.5, 0.03);
      glowMaterial.emissive.copy(hsl);
    },
  };
}
