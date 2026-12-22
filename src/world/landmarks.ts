import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { minAreaRect, type Rect } from '../route/footprint';
import type { Landmark, Tower } from '../route/routeFormat';
import { addWallGrid } from './facade';
import { Mesher, type Ring, type Vec3 } from './mesher';

// Colours (add-linz-landmarks L5).
const GLASS = new THREE.Color(0x7f98a6);
const GLASS_DARK = new THREE.Color(0x4f6470);
const FRAME = new THREE.Color(0xc9ccc8);
const ROOF_TILE = new THREE.Color(0x7d5444);
const ROOF_SLATE = new THREE.Color(0x4c5359);
const COPPER = new THREE.Color(0x5f8c78);
const GREEN_ROOF = new THREE.Color(0x6d8a4c);
const CONCRETE = new THREE.Color(0xbdb8ad);
const SHADOW = new THREE.Color(0x3a3d40);
const CLOCK = new THREE.Color(0xe8dcc0);

/** Lentos: height of the open passage under the middle part. */
const LENTOS_PASSAGE = 8;
/** Neues Rathaus: number of terrace steps and inset per step. */
const RATHAUS_STEPS = 4;
const RATHAUS_INSET = 7;

export interface Landmarks {
  group: THREE.Group;
  /** Animates the LED facade of the Ars Electronica Center. */
  update(time: number): void;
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
export function appendTower(m: Mesher, t: Tower, ground: number, wall: THREE.Color): void {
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
    // Clock faces on all four sides, just below the belfry.
    const clockY = shaftTop - belfry - t.size * 0.45;
    for (const [dx, dz] of [[t.ux, t.uz], [-t.ux, -t.uz], [-t.uz, t.ux], [t.uz, -t.ux]]) {
      const cx = x + (dx * t.size) / 2 + dx * 0.05;
      const cz = z + (dz * t.size) / 2 + dz * 0.05;
      const r = t.size * 0.22;
      const px = -dz;
      const pz = dx;
      m.face(
        [
          [cx - px * r, clockY - r, cz - pz * r],
          [cx + px * r, clockY - r, cz + pz * r],
          [cx + px * r, clockY + r, cz + pz * r],
          [cx - px * r, clockY + r, cz - pz * r],
        ],
        [dx, 0, dz],
        CLOCK,
      );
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
      m.lathe(x, z, base, profile.map(([h, r]) => [h * spire, r * half]), 8, roofColor, angle + Math.PI / 8);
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

/** Hipped roof over a rectangle. */
function hipRoof(m: Mesher, r: Rect, eave: number, top: number, roof: THREE.Color): void {
  const P = (u: number, y: number, v: number): Vec3 => [r.cx + u * r.ux - v * r.uz, y, r.cz + u * r.uz + v * r.ux];
  const ol = r.halfLength + 0.4;
  const ow = r.halfWidth + 0.4;
  const ridge = Math.max(0, r.halfLength - r.halfWidth);
  for (const s of [1, -1]) {
    m.face([P(-ol, eave, s * ow), P(ol, eave, s * ow), P(ridge, top, 0), P(-ridge, top, 0)], [-r.uz * s, 1, r.ux * s], roof);
    m.face([P(s * ol, eave, -ow), P(s * ol, eave, ow), P(s * ridge, top, 0)], [r.ux * s, 1, r.uz * s], roof);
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

function footprintFlat(l: Landmark): number[] {
  return l.rings[0].flat();
}

/** Appends one landmark's opaque and glass parts (L5). The AEC facade goes to `glow`, walls with windows to `windows`. */
export function appendLandmark(l: Landmark, opaque: Mesher, glass: Mesher, glow: Mesher, windows: Mesher = opaque): void {
  const wall = new THREE.Color(l.color);
  const eave = l.top;
  switch (l.kind) {
    case 'church': {
      const r = minAreaRect(footprintFlat(l));
      opaque.walls(l.rings, l.base, eave, wall);
      if (l.roofHeight > 0) gableRoof(opaque, r, eave, eave + l.roofHeight, ROOF_TILE, wall);
      else opaque.cap(l.rings, eave, CONCRETE);
      if (l.tower) appendTower(opaque, l.tower, l.base, wall);
      return;
    }
    case 'stone': {
      const r = minAreaRect(footprintFlat(l));
      windows.walls(l.rings, l.base, eave, wall);
      if (l.roofHeight > 0) {
        opaque.cap(l.rings, eave, ROOF_TILE.clone().multiplyScalar(0.8));
        hipRoof(opaque, r, eave, eave + l.roofHeight, ROOF_TILE);
      } else opaque.cap(l.rings, eave, CONCRETE);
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
      glassWalls(glass, l.rings, l.base, eave);
      opaque.cap(l.rings, eave, CONCRETE);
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
 * Builds all landmarks into four merged meshes: opaque (Lambert), walls with windows, glass (Phong with a sky
 * highlight) and the glowing AEC facade, whose colour changes slowly over time.
 */
export function buildLandmarks(route: LoadedRoute): Landmarks {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const opaque = new Mesher();
  const glass = new Mesher();
  const glow = new Mesher();
  const windows = new Mesher();
  for (const l of route.landmarks) appendLandmark(l, opaque, glass, glow, windows);

  const glowMaterial = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x667788, emissive: 0x000000 });
  const glassMaterial = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x8899aa });
  const windowMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  addWallGrid(glowMaterial, 'glass');
  addWallGrid(glassMaterial, 'glass');
  addWallGrid(windowMaterial, 'windows');
  const parts: Array<[Mesher, THREE.Material]> = [
    [opaque, new THREE.MeshLambertMaterial({ vertexColors: true })],
    [glass, glassMaterial],
    [windows, windowMaterial],
    [glow, glowMaterial],
  ];
  let triangles = 0;
  for (const [m, material] of parts) {
    if (m.indices.length === 0) continue;
    const mesh = new THREE.Mesh(m.geometry(), material);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    triangles += m.indices.length / 3;
  }
  const hsl = new THREE.Color();
  return {
    group,
    triangles,
    update(time) {
      // Slow colour cycle, about one minute per turn, kept soft so it reads in daylight.
      hsl.setHSL((time / 60) % 1, 0.5, 0.03);
      glowMaterial.emissive.copy(hsl);
    },
  };
}
