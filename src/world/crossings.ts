import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedRoute } from '../route/route';
import { CITY_BRIDGE_STYLES, type Building, type Crossing } from '../route/routeFormat';
import { bridgeUse, leadWidth } from '../route/bridgeUse';
import { appendBridgeStructures } from './bridgeStyles';
import { appendCityBridge } from './cityBridges';
import { appendBuilding, emptyArrays } from './buildings';
import { fineDetail } from './fineDetail';
import { Mesher, type Vec3 } from './mesher';
import { SURFACE, addSurfaces } from './surfaces';

const isCity = (c: Crossing) => (CITY_BRIDGE_STYLES as readonly (string | undefined)[]).includes(c.style);

const DECK_THICKNESS = 1.6;
const RAILING_HEIGHT = 1.1;
const RAILING_WIDTH = 0.12;
/** Metres between the posts of railings, and between the girders and the cross beams under a deck. */
const POST_SPACING = 2.5;
/** Railings and girders are drawn up to this far from the end of a bridge, metres. */
const DECK_DETAIL_RANGE = 500;
const GIRDER_SPACING = 3.2;
const CROSS_SPACING = 9;
const PIER_SPACING = 60;
const PIER_LENGTH = 3;
/** No pier closer than this to the rowing path, so the boat never rows into one. */
export const PIER_CLEARANCE = 25;
/** Weir and dam lines reach this far below the water. */
const WALL_DEPTH = 4;

const CONCRETE = new THREE.Color(0xb8b4aa);
const RAILING = new THREE.Color(0x5d6266);
const KERB = new THREE.Color(0xc7c3b8);
const DAM = new THREE.Color(0xa9a59b);

/** A box from a to b (centre line at the top surface heights ya, yb), `width` across, `depth` down. */
export function boxAlong(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  width: number,
  depth: number,
): THREE.BufferGeometry | null {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const length = dir.length();
  if (length < 0.01) return null;
  const box = new THREE.BoxGeometry(length, depth, width);
  // The width stays level: the shortest rotation from +x would roll boxes that slope towards -x.
  dir.normalize();
  const across = new THREE.Vector3(-dir.z, 0, dir.x);
  if (across.lengthSq() < 1e-9) across.set(0, 0, 1);
  across.normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, new THREE.Vector3().crossVectors(across, dir), across));
  const centre = new THREE.Vector3((ax + bx) / 2, (ay + by) / 2 - depth / 2, (az + bz) / 2);
  box.applyMatrix4(new THREE.Matrix4().compose(centre, q, new THREE.Vector3(1, 1, 1)));
  return box;
}

function colored(g: THREE.BufferGeometry, c: THREE.Color, surface: number = SURFACE.concrete): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(n).fill(surface), 1));
  geo.deleteAttribute('uv');
  return geo;
}

/** Pier positions along a bridge: every PIER_SPACING metres where the deck stands well above the ground. */
export function pierPositions(
  c: Crossing,
  groundAt: (x: number, z: number) => number,
  distanceToPath: (x: number, z: number) => number,
): Array<{ x: number; z: number; top: number; bottom: number; angle: number }> {
  const out: Array<{ x: number; z: number; top: number; bottom: number; angle: number }> = [];
  let along = 0;
  let next = PIER_SPACING / 2;
  for (let i = 1; i < c.points.length; i++) {
    const [ax, az] = c.points[i - 1];
    const [bx, bz] = c.points[i];
    const len = Math.hypot(bx - ax, bz - az);
    while (next <= along + len) {
      const t = (next - along) / len;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const top = c.heights[i - 1] + (c.heights[i] - c.heights[i - 1]) * t - DECK_THICKNESS;
      const ground = groundAt(x, z);
      if (top - ground > 2 && distanceToPath(x, z) > PIER_CLEARANCE) {
        out.push({ x, z, top, bottom: ground - 1, angle: Math.atan2(bz - az, bx - ax) });
      }
      next += PIER_SPACING;
    }
    along += len;
  }
  return out;
}

/**
 * What belongs to a straight piece of deck: an overhanging kerb, railings one can see through, and below the slab
 * girders with cross beams, which one looks at when rowing under the bridge.
 */
export function appendDeckDetails(m: Mesher, a: Vec3, b: Vec3, width: number): void {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const [ux, uz] = [dx / len, dz / len];
  const at = (t: number, v: number, up: number): Vec3 => [a[0] + ux * t - uz * v, a[1] + (dy * t) / len + up, a[2] + uz * t + ux * v];
  const half = width / 2;
  for (const s of [-1, 1]) {
    const v = s * (half + 0.1);
    m.beam(at(0, v, -0.05), at(len, v, -0.05), 0.42, KERB);
    const rail = s * (half - RAILING_WIDTH / 2);
    m.beam(at(0, rail, RAILING_HEIGHT), at(len, rail, RAILING_HEIGHT), RAILING_WIDTH, RAILING);
    for (const up of [0.35, 0.6, 0.85]) m.beam(at(0, rail, up), at(len, rail, up), 0.05, RAILING);
    const posts = Math.max(1, Math.round(len / POST_SPACING));
    for (let i = 0; i < posts; i++) m.beam(at((i / posts) * len, rail, 0), at((i / posts) * len, rail, RAILING_HEIGHT), 0.1, RAILING);
  }
  // Narrow footbridges are slabs only.
  if (width < 4.5) return;
  const ribs = Math.max(2, Math.round((width - 1.2) / GIRDER_SPACING) + 1);
  for (let i = 0; i < ribs; i++) {
    const v = -half + 0.6 + ((width - 1.2) * i) / (ribs - 1);
    m.beam(at(0, v, -DECK_THICKNESS - 0.3), at(len, v, -DECK_THICKNESS - 0.3), 0.7, GIRDER);
  }
  const cross = Math.floor(len / CROSS_SPACING);
  for (let i = 0; i <= cross; i++) m.beam(at(((i + 0.5) / (cross + 1)) * len, -half + 0.6, -DECK_THICKNESS - 0.15), at(((i + 0.5) / (cross + 1)) * len, half - 0.6, -DECK_THICKNESS - 0.15), 0.4, GIRDER);
}
const GIRDER = new THREE.Color(0xa8a398);

const BRICK = new THREE.Color(0x8a6350);
/** Roads beyond a bridge get a wall of earth or stone up to this height above the ground, higher ones stand on piers. */
const RAMP_HEIGHT = 3.5;

/** Ramps and viaducts that carry the road or track on from the ends of a bridge, where it is above the ground. */
export function leadParts(c: Crossing, groundAt: (x: number, z: number) => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const use = bridgeUse(c);
  const width = leadWidth(c, use);
  const add = (g: THREE.BufferGeometry | null, color: THREE.Color, surface?: number) => g && out.push(colored(g, color, surface));
  const last = c.points.length - 1;
  for (const [lead, end] of [[c.before, 0], [c.after, last]] as const) {
    let [ax, az, ah] = [...c.points[end], c.heights[end]];
    lead?.forEach(([x, z, h], i) => {
      const low = Math.min(groundAt(ax, az), groundAt(x, z));
      const above = Math.max(ah - groundAt(ax, az), h - groundAt(x, z));
      // Not in tunnels, whose road lies under the ground.
      if (above > 0.4 && Math.min(ah - groundAt(ax, az), h - groundAt(x, z)) > -2.5) {
        const solid = use === 'rail' || above < RAMP_HEIGHT;
        const color = use === 'rail' ? BRICK : CONCRETE;
        add(boxAlong(ax, ah, az, x, h, z, width, solid ? Math.max(ah, h) - low + 0.5 : DECK_THICKNESS), color, use === 'rail' ? SURFACE.brick : SURFACE.concrete);
        if (above > 1.2) {
          const len = Math.hypot(x - ax, z - az) || 1;
          const [nx, nz] = [(-(z - az) / len) * (width / 2 - 0.15), ((x - ax) / len) * (width / 2 - 0.15)];
          for (const s of [-1, 1]) add(boxAlong(ax + s * nx, ah + 0.9, az + s * nz, x + s * nx, h + 0.9, z + s * nz, 0.3, 0.9), color, use === 'rail' ? SURFACE.brick : SURFACE.concrete);
        }
        if (!solid && i % 2 === 1) add(boxAlong(x - 0.8, h - DECK_THICKNESS, z, x + 0.8, h - DECK_THICKNESS, z, Math.min(3, width * 0.6), h - DECK_THICKNESS - low + 1), CONCRETE);
      }
      [ax, az, ah] = [x, z, h];
    });
  }
  return out;
}

/** Bridges, weirs and dams across the river as simple solids (design R6). */
export function buildCrossings(route: LoadedRoute, groundAt: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'crossings';
  if (route.crossings.length === 0) return group;

  // Path points every 10 m, for the pier clearance.
  const path: Array<[number, number]> = [];
  for (let d = 0; d <= route.path.length; d += 10) {
    const p = route.path.poseAt(d);
    path.push([p.x, p.z]);
  }
  const distanceToPath = (x: number, z: number) => path.reduce((m, [px, pz]) => Math.min(m, Math.hypot(px - x, pz - z)), Infinity);

  const parts: THREE.BufferGeometry[] = [];
  const dams = emptyArrays();
  const structures = new Mesher();
  const cities = new Mesher();
  const details: Mesher[] = [];
  for (const c of route.crossings) {
    const city = isCity(c);
    if (city) appendCityBridge(cities, c);
    if (c.style === 'columns') continue;
    const detail = new Mesher();
    details.push(detail);
    if (c.area) {
      const dam: Building = {
        base: c.waterLevel - WALL_DEPTH,
        top: c.heights[0],
        kind: 'industrial',
        levels: 1,
        roof: 'flat',
        roofHeight: 0,
        color: DAM.getHex(),
        rings: [new Float32Array(c.points.flat())],
      };
      appendBuilding(dam, DAM, dams);
      continue;
    }
    for (let i = 1; i < c.points.length; i++) {
      const [ax, az] = c.points[i - 1];
      const [bx, bz] = c.points[i];
      const [ha, hb] = [c.heights[i - 1], c.heights[i]];
      if (c.kind === 'bridge') {
        const deck = boxAlong(ax, ha, az, bx, hb, bz, c.width, c.style === 'ribbon' ? 0.5 : DECK_THICKNESS);
        if (deck) parts.push(colored(deck, CONCRETE));
        if (city) continue;
        appendDeckDetails(detail, [ax, ha, az], [bx, hb, bz], c.width);
      } else {
        const wall = boxAlong(ax, ha, az, bx, hb, bz, c.width, ha - (c.waterLevel - WALL_DEPTH));
        if (wall) parts.push(colored(wall, DAM));
      }
    }
    parts.push(...leadParts(c, groundAt));
    for (const [x, z, top, width, angle] of c.piers ?? []) {
      const bottom = groundAt(x, z) - 1;
      const inRiver = bottom + 1 < c.waterLevel;
      // In the river a wider foot up to above the water.
      for (const [thick, wide, up] of [[2.6, width, top], ...(inRiver ? [[5, width + 3, c.waterLevel + 1.6]] : [])]) {
        const pier = new THREE.BoxGeometry(thick, up - bottom, wide);
        pier.rotateY(-angle).translate(x, (up + bottom) / 2, z);
        parts.push(colored(pier, CONCRETE));
      }
    }
    if (c.kind === 'bridge' && !city && !c.piers) {
      for (const p of pierPositions(c, groundAt, distanceToPath)) {
        // Styled bridges bring their own river piers, pylons or none (add-linz-landmarks L6); keep the land piers.
        if (c.style && groundAt(p.x, p.z) < c.waterLevel) continue;
        const pier = new THREE.BoxGeometry(PIER_LENGTH, p.top - p.bottom, c.width * 0.7);
        pier.applyMatrix4(
          new THREE.Matrix4().compose(
            new THREE.Vector3(p.x, (p.top + p.bottom) / 2, p.z),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -p.angle),
            new THREE.Vector3(1, 1, 1),
          ),
        );
        parts.push(colored(pier, CONCRETE));
      }
    }
  }

  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  addSurfaces(material);
  appendBridgeStructures(structures, route.crossings.filter((c) => !isCity(c)), groundAt, (x, z) => distanceToPath(x, z) > PIER_CLEARANCE);
  if (structures.indices.length > 0) group.add(new THREE.Mesh(structures.geometry(), material));
  for (const m of details) if (m.indices.length > 0) group.add(fineDetail(new THREE.Mesh(m.geometry(), material), DECK_DETAIL_RANGE));
  if (cities.indices.length > 0) group.add(new THREE.Mesh(cities.geometry(false, SURFACE.stone), material));
  if (parts.length > 0) {
    const merged = mergeGeometries(parts);
    if (merged) group.add(new THREE.Mesh(merged, material));
  }
  if (dams.wallIndices.length > 0) {
    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(dams.wallPositions, 3));
    walls.setAttribute('normal', new THREE.Float32BufferAttribute(dams.wallNormals, 3));
    walls.setAttribute('color', new THREE.Float32BufferAttribute(dams.wallColors, 3));
    walls.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(dams.wallPositions.length / 3).fill(SURFACE.concrete), 1));
    walls.setIndex(dams.wallIndices);
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(dams.roofPositions, 3));
    const n = dams.roofPositions.length / 3;
    top.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(n).fill([0, 1, 0]).flat(), 3));
    top.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill([DAM.r, DAM.g, DAM.b]).flat(), 3));
    top.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(n).fill(SURFACE.concrete), 1));
    top.setIndex(dams.roofIndices);
    group.add(new THREE.Mesh(walls, material), new THREE.Mesh(top, material));
  }
  return group;
}
