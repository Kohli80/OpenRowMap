import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedRoute } from '../route/route';
import { CITY_BRIDGE_STYLES, type Building, type Crossing } from '../route/routeFormat';
import { appendBridgeStructures } from './bridgeStyles';
import { appendCityBridge } from './cityBridges';
import { appendBuilding, emptyArrays } from './buildings';
import { Mesher } from './mesher';

const isCity = (c: Crossing) => (CITY_BRIDGE_STYLES as readonly (string | undefined)[]).includes(c.style);

const DECK_THICKNESS = 1.6;
const RAILING_HEIGHT = 1.1;
const RAILING_WIDTH = 0.25;
const PIER_SPACING = 60;
const PIER_LENGTH = 3;
/** No pier closer than this to the rowing path, so the boat never rows into one. */
export const PIER_CLEARANCE = 25;
/** Weir and dam lines reach this far below the water. */
const WALL_DEPTH = 4;

const CONCRETE = new THREE.Color(0xb8b4aa);
const RAILING = new THREE.Color(0x5d6266);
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

function colored(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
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
  for (const c of route.crossings) {
    const city = isCity(c);
    if (city) appendCityBridge(structures, c);
    if (c.style === 'columns') continue;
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
        const deck = boxAlong(ax, ha, az, bx, hb, bz, c.width, DECK_THICKNESS);
        if (deck) parts.push(colored(deck, CONCRETE));
        if (city) continue;
        // Railings on both edges.
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const ox = (-(bz - az) / len) * (c.width / 2 - RAILING_WIDTH / 2);
        const oz = ((bx - ax) / len) * (c.width / 2 - RAILING_WIDTH / 2);
        for (const s of [1, -1]) {
          const rail = boxAlong(ax + ox * s, ha + RAILING_HEIGHT, az + oz * s, bx + ox * s, hb + RAILING_HEIGHT, bz + oz * s, RAILING_WIDTH, RAILING_HEIGHT);
          if (rail) parts.push(colored(rail, RAILING));
        }
      } else {
        const wall = boxAlong(ax, ha, az, bx, hb, bz, c.width, ha - (c.waterLevel - WALL_DEPTH));
        if (wall) parts.push(colored(wall, DAM));
      }
    }
    if (c.kind === 'bridge' && !city) {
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
  appendBridgeStructures(structures, route.crossings.filter((c) => !isCity(c)), groundAt, (x, z) => distanceToPath(x, z) > PIER_CLEARANCE);
  if (structures.indices.length > 0) group.add(new THREE.Mesh(structures.geometry(), material));
  if (parts.length > 0) {
    const merged = mergeGeometries(parts);
    if (merged) group.add(new THREE.Mesh(merged, material));
  }
  if (dams.wallIndices.length > 0) {
    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(dams.wallPositions, 3));
    walls.setAttribute('normal', new THREE.Float32BufferAttribute(dams.wallNormals, 3));
    walls.setAttribute('color', new THREE.Float32BufferAttribute(dams.wallColors, 3));
    walls.setIndex(dams.wallIndices);
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(dams.roofPositions, 3));
    const n = dams.roofPositions.length / 3;
    top.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(n).fill([0, 1, 0]).flat(), 3));
    top.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill([DAM.r, DAM.g, DAM.b]).flat(), 3));
    top.setIndex(dams.roofIndices);
    group.add(new THREE.Mesh(walls, material), new THREE.Mesh(top, material));
  }
  return group;
}
