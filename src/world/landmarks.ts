import earcut from 'earcut';
import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { minAreaRect, type Rect } from '../route/footprint';
import type { Landmark, Tower } from '../route/routeFormat';
import { addWallGrid } from './facade';
import { Frame, appendMariendom, appendPoestling, clock, opening } from './greatChurches';
import { Mesher, type Ring, type Vec3 } from './mesher';
import { SURFACE, addSurfaces } from './surfaces';

// Colours (add-linz-landmarks L5).
const GLASS = new THREE.Color(0x7f98a6);
const GLASS_DARK = new THREE.Color(0x4f6470);
const FRAME = new THREE.Color(0xc9ccc8);
const ROOF_TILE = new THREE.Color(0x9c6d60);
const ROOF_SLATE = new THREE.Color(0x646a6e);
const COPPER = new THREE.Color(0x7d9d90);
const GREEN_ROOF = new THREE.Color(0x6d8a4c);
const CONCRETE = new THREE.Color(0xbdb8ad);
const SHADOW = new THREE.Color(0x3a3d40);
const LOUVRE = new THREE.Color(0x2a2c2e);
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

/** Shaft height below the spire for a tower of total height `height` (L5). */
export function spireHeight(t: Pick<Tower, 'spire' | 'size' | 'height'>): number {
  const wanted = t.spire === 'needle' ? 2.6 * t.size : t.spire === 'onion' ? 2.0 * t.size : 1.0 * t.size;
  // Keep at least 1.5 x size of shaft.
  return Math.max(0, Math.min(wanted, t.height - 1.5 * t.size));
}

/** A church tower: square shaft, belfry, cornice and spire (L5). */
export function appendTower(m: Mesher, t: Tower, ground: number, wall: THREE.Color, detail: Mesher = m): void {
  const centres: Array<[number, number]> = t.twin
    ? [-1, 1].map((s): [number, number] => [t.x - (t.uz * s * (t.spacing ?? t.size * 1.4)) / 2, t.z + (t.ux * s * (t.spacing ?? t.size * 1.4)) / 2])
    : [[t.x, t.z]];
  const spire = spireHeight(t);
  const shaftTop = ground + t.height - spire;
  const belfry = Math.min(t.size * 1.2, (shaftTop - ground) * 0.25);
  const darker = wall.clone().multiplyScalar(0.82);
  const roofColor = t.spire === 'onion' ? COPPER : ROOF_SLATE;
  const angle = Math.atan2(t.uz, t.ux);
  for (const [x, z] of centres) {
    m.box(x, z, t.ux, t.uz, t.size, t.size, ground, shaftTop - belfry, wall);
    m.box(x, z, t.ux, t.uz, t.size * 0.98, t.size * 0.98, shaftTop - belfry, shaftTop, darker);
    const f = new Frame(x, z, t.ux, t.uz, ground);
    // Lighter corner strips and a string course under the belfry, on towers large enough to show them.
    const lighter = wall.clone().multiplyScalar(1.08);
    if (t.size > 4) {
      const strip = t.size * 0.13;
      for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(detail, a * (t.size - strip) * 0.51, b * (t.size - strip) * 0.51, strip, strip, 0, shaftTop - ground, lighter);
      detail.box(x, z, t.ux, t.uz, t.size * 1.07, t.size * 1.07, shaftTop - belfry - 0.45, shaftTop - belfry, lighter);
    }
    // On all four sides: the clock below the belfry, openings with louvres in it, slits further down.
    const clockY = shaftTop - ground - belfry - t.size * 0.45;
    const head = t.spire === 'needle' ? 'pointed' : 'round';
    for (const side of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
      clock(detail, f, 0, 0, side, t.size / 2, clockY, t.size * 0.22);
      for (const q of [-1, 1]) opening(detail, f, 0, 0, side, t.size * 0.49, q * t.size * 0.17, t.size * 0.105, clockY + t.size * 0.55, shaftTop - ground - belfry * 0.12, head, LOUVRE);
      for (const y of [0.35, 0.6]) if (clockY * y > 5) opening(detail, f, 0, 0, side, t.size / 2, 0, t.size * 0.055, clockY * y, clockY * y + t.size * 0.32, head, LOUVRE);
    }
    // Cornice: a slightly wider slab on top of the shaft.
    m.box(x, z, t.ux, t.uz, t.size * 1.12, t.size * 1.12, shaftTop, shaftTop + 0.6, wall);
    const base = shaftTop + 0.6;
    const half = (t.size * 1.12) / 2;
    if (spire <= 0) continue;
    if (t.spire === 'needle') {
      m.lathe(x, z, base, [[0, half * 1.05], [spire, 0]], 8, roofColor, angle + Math.PI / 8);
    } else if (t.spire === 'pyramid') {
      m.lathe(x, z, base, [[0, half * Math.SQRT2], [spire, 0]], 4, roofColor, angle + Math.PI / 4);
    } else {
      // Onion: bulb, neck, lantern and point, as fractions of the spire height and the half side.
      const profile: Array<[number, number]> = [
        [0, 0.95], [0.1, 1.08], [0.24, 1.12], [0.38, 0.85], [0.48, 0.3], [0.56, 0.28], [0.64, 0.5], [0.74, 0.45], [0.8, 0.12], [1, 0],
      ];
      m.lathe(x, z, base, profile.map(([h, r]) => [h * spire, r * half]), 16, roofColor, angle + Math.PI / 8, true);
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

/** Triangles of a roof over a free outline: always split above the first length, never below the second, metres. */
const ROOF_EDGE = [14, 2];
/** How far a roof edge may leave the true roof before it is split, metres. */
const ROOF_BEND = 0.3;

/**
 * Hipped roof over any outline, wings and courtyards included: it rises with the distance from the nearest edge at
 * `slope`, up to `rise`, so ridges form in the middle of each wing.
 */
export function wingRoof(m: Mesher, rings: Ring[], eave: number, rise: number, roof: THREE.Color, slope = 0.9): void {
  const flat: number[] = [];
  const holes: number[] = [];
  rings.forEach((ring, i) => {
    if (i > 0) holes.push(flat.length / 2);
    for (const [x, z] of ring) flat.push(x, z);
  });
  const edges = rings.flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const));
  const distance = (x: number, z: number): number => {
    let best = Infinity;
    for (const [[ax, az], [bx, bz]] of edges) {
      const [dx, dz] = [bx - ax, bz - az];
      const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - s * dx, z - az - s * dz));
    }
    return best;
  };
  const lift = ([x, z]: [number, number]): Vec3 => [x, eave + Math.min(rise, distance(x, z) * slope), z];
  const points = Array.from({ length: flat.length / 2 }, (_, i): [number, number] => [flat[i * 2], flat[i * 2 + 1]]);
  const length = (a: number, b: number): number => Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
  const key = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);
  /** Whether an edge is too long, or its roof line bends over a ridge or valley. */
  const bends = (a: number, b: number): boolean => {
    const l = length(a, b);
    if (l > ROOF_EDGE[0] || l < ROOF_EDGE[1]) return l > ROOF_EDGE[0];
    const [p, q] = [points[a], points[b]];
    const [y0, y1] = [lift(p)[1], lift(q)[1]];
    return [0.25, 0.5, 0.75].some((t) => Math.abs(lift([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])[1] - y0 - (y1 - y0) * t) > ROOF_BEND);
  };
  // Longest-edge refinement (Rivara): a triangle is always halved over its longest edge first. That ends, keeps the
  // triangles from getting thin, and both sides of an edge get the same middle point, so no gaps open.
  let tris: [number, number, number][] = [];
  const cut = earcut(flat, holes, 2);
  for (let i = 0; i < cut.length; i += 3) tris.push([cut[i], cut[i + 1], cut[i + 2]]);
  const known = new Map<string, boolean>();
  for (;;) {
    // Every triangle starts at its longest edge.
    tris = tris.map(([a, b, c]) => {
      const [ab, bc, ca] = [length(a, b), length(b, c), length(c, a)];
      return ab >= bc && ab >= ca ? [a, b, c] : bc >= ca ? [b, c, a] : [c, a, b];
    });
    const middle = new Map<string, number>();
    const halve = (a: number, b: number): void => {
      middle.set(key(a, b), points.length);
      points.push([(points[a][0] + points[b][0]) / 2, (points[a][1] + points[b][1]) / 2]);
    };
    for (const [a, b, c] of tris) {
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const k = key(p, q);
        if (!known.has(k)) known.set(k, bends(p, q));
        if (known.get(k) && !middle.has(k)) halve(p, q);
      }
    }
    if (middle.size === 0) break;
    for (let before = -1; before !== middle.size; ) {
      before = middle.size;
      for (const [a, b, c] of tris) if (!middle.has(key(a, b)) && (middle.has(key(b, c)) || middle.has(key(c, a)))) halve(a, b);
    }
    tris = tris.flatMap(([a, b, c]): [number, number, number][] => {
      const m0 = middle.get(key(a, b));
      if (m0 === undefined) return [[a, b, c]];
      const [m1, m2] = [middle.get(key(b, c)), middle.get(key(c, a))];
      return [
        ...(m1 === undefined ? [[m0, b, c]] : [[m0, b, m1], [m0, m1, c]]),
        ...(m2 === undefined ? [[m0, c, a]] : [[m0, c, m2], [m0, m2, a]]),
      ] as [number, number, number][];
    });
  }
  for (const [a, b, c] of tris) m.face([lift(points[a]), lift(points[b]), lift(points[c])], [0, 1, 0], roof);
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

function footprintFlat(l: Landmark): number[] {
  return l.rings[0].flat();
}

/** Appends one landmark's opaque and glass parts (L5). The AEC facade goes to `glow`, walls with windows to `windows`, church walls to `arches`. */
export function appendLandmark(l: Landmark, opaque: Mesher, glass: Mesher, glow: Mesher, windows: Mesher = opaque, arches: Mesher = opaque, detail: Mesher = opaque): void {
  const wall = new THREE.Color(l.color);
  const eave = l.top;
  switch (l.kind) {
    case 'church': {
      if (l.model && l.tower) {
        (l.model === 'mariendom' ? appendMariendom : appendPoestling)(opaque, arches, l, l.tower);
        return;
      }
      const r = minAreaRect(footprintFlat(l));
      arches.walls(l.rings, l.base, eave, wall);
      if (l.roofHeight > 0) gableRoof(opaque, r, eave, eave + l.roofHeight, ROOF_TILE, wall);
      else opaque.cap(l.rings, eave, CONCRETE);
      if (l.tower) appendTower(opaque, l.tower, l.base, wall, detail);
      return;
    }
    case 'stone': {
      windows.walls(l.rings, l.base, eave, wall);
      if (l.roofHeight > 0) wingRoof(opaque, l.rings, eave, l.roofHeight, ROOF_TILE);
      else opaque.cap(l.rings, eave, CONCRETE);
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
      // Glass prism whose roof slopes down along the long axis; the facade glows (L5).
      const r = minAreaRect(footprintFlat(l));
      const low = l.base + (eave - l.base) * 0.62;
      const ring = l.rings[0];
      const heightAt = (x: number, z: number) => {
        const u = (x - r.cx) * r.ux + (z - r.cz) * r.uz;
        return low + ((eave - low) * (u + r.halfLength)) / (2 * r.halfLength);
      };
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        // Facing: away from the rectangle centre.
        const mx = (ax + bx) / 2 - r.cx;
        const mz = (az + bz) / 2 - r.cz;
        let nx = (bz - az) / len;
        let nz = -(bx - ax) / len;
        if (nx * mx + nz * mz < 0) [nx, nz] = [-nx, -nz];
        glow.face([[ax, l.base, az], [bx, l.base, bz], [bx, heightAt(bx, bz), bz], [ax, heightAt(ax, az), az]], [nx, 0, nz], GLASS);
      }
      const P = (u: number, v: number): Vec3 => {
        const x = r.cx + u * r.ux - v * r.uz;
        const z = r.cz + u * r.uz + v * r.ux;
        return [x, heightAt(x, z) + 0.05, z];
      };
      opaque.face([P(-r.halfLength, -r.halfWidth), P(r.halfLength, -r.halfWidth), P(r.halfLength, r.halfWidth), P(-r.halfLength, r.halfWidth)], [0, 1, 0], GLASS_DARK);
      return;
    }
    case 'bruckner': {
      // The curved glass foyer around the great hall, whose walls rise set back above its roof.
      const foyer = l.base + (eave - l.base) * 0.66;
      glassWalls(glass, l.rings, l.base, foyer - 1);
      const middle = l.rings[0].reduce((s, [x, z]) => [s[0] + x / l.rings[0].length, s[1] + z / l.rings[0].length], [0, 0]);
      const scaled = (k: number): Ring => l.rings[0].map(([x, z]) => [middle[0] + (x - middle[0]) * k, middle[1] + (z - middle[1]) * k]);
      opaque.prism([scaled(1.015)], foyer - 1, foyer, METAL, CONCRETE, true);
      opaque.prism([scaled(0.68)], foyer, eave, FRAME, METAL);
      opaque.prism([scaled(0.7)], eave - 0.7, eave + 0.1, METAL, CONCRETE, true);
      return;
    }
    case 'rathaus': {
      // Stepped terraces with green roofs (L5): the full footprint, then shrinking rectangles.
      const steps = l.params?.steps ?? RATHAUS_STEPS;
      const inset = l.params?.inset ?? RATHAUS_INSET;
      const stepHeight = (eave - l.base) / steps;
      const r = minAreaRect(footprintFlat(l));
      windows.walls(l.rings, l.base, l.base + stepHeight, wall);
      opaque.cap(l.rings, l.base + stepHeight, GREEN_ROOF);
      for (let k = 1; k < steps; k++) {
        const hw = r.halfWidth - inset * k;
        const hl = r.halfLength - inset * k;
        if (hw < 4 || hl < 4) break;
        const ring = rectRing(r, hl, hw);
        const y0 = l.base + stepHeight * k;
        windows.walls([ring], y0, y0 + stepHeight, wall);
        opaque.cap([ring], y0 + stepHeight, GREEN_ROOF);
      }
      return;
    }
  }
}

/**
 * Builds all landmarks into five merged meshes: opaque (Lambert), walls with windows, church walls, glass (Phong with a sky
 * highlight) and the glowing AEC facade, whose colour changes slowly over time.
 */
export function buildLandmarks(route: LoadedRoute): Landmarks {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const kinds = ['opaque', 'glass', 'windows', 'arches', 'glow', 'detail'] as const;
  type Tile = Record<(typeof kinds)[number], Mesher>;
  const tiles = new Map<string, Tile>();
  for (const l of route.landmarks) {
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
