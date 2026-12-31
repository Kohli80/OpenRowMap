import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedRoute } from '../route/route';
import { CITY_BRIDGE_STYLES, type Building, type Crossing } from '../route/routeFormat';
import { bridgeUse, leadWidth } from '../route/bridgeUse';
import { LitBridges, buildLitBridges } from './bridgeLight';
import { appendBridgeStructures } from './bridgeStyles';
import { appendCityBridge } from './cityBridges';
import { appendBuilding, emptyArrays } from './buildings';
import { fineDetail } from './fineDetail';
import type { Lamps } from './lamps';
import { Mesher, type Vec3 } from './mesher';
import { SURFACE, addSurfaces } from './surfaces';
import { SYDNEY_STYLES, appendSydneyBridge } from './sydneyBridges';

const isCity = (c: Crossing) => (CITY_BRIDGE_STYLES as readonly (string | undefined)[]).includes(c.style);

const DECK_THICKNESS = 1.6;
const RAILING_HEIGHT = 1.1;
const RAILING_WIDTH = 0.12;
/** Metres between the posts of railings, and between the girders and the cross beams under a deck. */
const POST_SPACING = 2.5;
/** Kerbs and girders reach this far past the ends of the slab, so that their ends do not flicker with its end, metres. */
const PAST_END = 0.03;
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

type Flat = [x: number, z: number];

const direction = (a: Flat, b: Flat): Flat => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
};

/** Slant of the joint where direction u turns to w, so that both pieces end in the same line: metres along per metre across. */
function mitre(u: Flat, w: Flat): number {
  const dot = u[0] * w[0] + u[1] * w[1];
  return dot < 0 ? 0 : (u[0] * w[1] - u[1] * w[0]) / (1 + dot);
}

interface PieceEnds {
  /** Slants of the joints at a and b, as from mitre(). */
  from?: number;
  to?: number;
  /** Closed ends; not needed where the next piece goes on. */
  capFrom?: boolean;
  capTo?: boolean;
}

/** A straight piece of a road or wall from a to b with its top there, `shift` metres beside the line. */
function appendPiece(m: Mesher, a: Vec3, b: Vec3, width: number, depth: number, color: THREE.Color, { from = 0, to = 0, capFrom = true, capTo = true }: PieceEnds = {}, shift = 0): void {
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (len < 0.01) return;
  const [ux, uz] = [(b[0] - a[0]) / len, (b[2] - a[2]) / len];
  // Short pieces must not turn over at the inner side of a bend.
  const slant = (s: number, v: number) => Math.max(-len / 2, Math.min(len / 2, s * v));
  const start = (v: number, down: number): Vec3 => [a[0] - uz * v + ux * slant(from, v), a[1] - down, a[2] + ux * v + uz * slant(from, v)];
  const end = (v: number, down: number): Vec3 => [b[0] - uz * v - ux * slant(to, v), b[1] - down, b[2] + ux * v - uz * slant(to, v)];
  const [l, r] = [shift - width / 2, shift + width / 2];
  m.face([start(l, 0), end(l, 0), end(r, 0), start(r, 0)], [0, 1, 0], color);
  m.face([start(l, depth), end(l, depth), end(r, depth), start(r, depth)], [0, -1, 0], color);
  m.face([start(l, 0), end(l, 0), end(l, depth), start(l, depth)], [uz, 0, -ux], color);
  m.face([start(r, 0), end(r, 0), end(r, depth), start(r, depth)], [-uz, 0, ux], color);
  if (capFrom) m.face([start(l, 0), start(r, 0), start(r, depth), start(l, depth)], [-ux, 0, -uz], color);
  if (capTo) m.face([end(l, 0), end(r, 0), end(r, depth), end(l, depth)], [ux, 0, uz], color);
}

/** Direction in which the road goes on beyond the first or last point of a deck, if another deck joins there. */
function goesOn(c: Crossing, end: number, decks: Crossing[]): Flat | undefined {
  const p = c.points[end];
  const out = direction(c.points[end === 0 ? 1 : end - 1], p);
  let best: { width: number; dot: number; way: Flat } | undefined;
  for (const o of decks) {
    if (o === c) continue;
    const last = o.points.length - 1;
    for (const [near, next] of [[0, 1], [last, last - 1]]) {
      if (Math.hypot(o.points[near][0] - p[0], o.points[near][1] - p[1]) > 0.2) continue;
      const way = direction(o.points[near], o.points[next]);
      const dot = way[0] * out[0] + way[1] * out[1];
      const width = Math.min(o.width, c.width);
      if (dot > 0.3 && (!best || width > best.width || (width === best.width && dot > best.dot))) best = { width, dot, way };
    }
  }
  return best?.way;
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
 * girders with cross beams, which one looks at when rowing under the bridge. `from` and `to` are the slants of the
 * joints at a and b; no railing where `covered` says that another deck goes on beside.
 */
export function appendDeckDetails(m: Mesher, a: Vec3, b: Vec3, width: number, from = 0, to = 0, covered: (x: number, y: number, z: number) => boolean = () => false): void {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const [ux, uz] = [dx / len, dz / len];
  const at = (t: number, v: number, up: number): Vec3 => [a[0] + ux * t - uz * v, a[1] + (dy * t) / len + up, a[2] + uz * t + ux * v];
  const slant = (s: number, v: number) => Math.max(-len / 2, Math.min(len / 2, s * v));
  const half = width / 2;
  for (const s of [-1, 1]) {
    const v = s * (half + 0.1);
    const rail = s * (half - RAILING_WIDTH / 2);
    const posts = Math.max(1, Math.round(len / POST_SPACING));
    // Between the joints, measured at the railing.
    const [t0, t1] = [slant(from, rail), len - slant(to, rail)];
    const place = (i: number) => t0 + ((t1 - t0) * i) / posts;
    const open = Array.from({ length: posts }, (_, i) => {
      const [x, y, z] = at(place(i + 0.5), rail, 0);
      return !covered(x, y, z);
    });
    for (let i = 0; i < posts; ) {
      if (!open[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < posts && open[j]) j++;
      const [p, q] = [place(i), place(j)];
      m.beam(at(p - PAST_END, v, -0.05), at(q + PAST_END, v, -0.05), 0.42, KERB);
      m.beam(at(p, rail, RAILING_HEIGHT), at(q, rail, RAILING_HEIGHT), RAILING_WIDTH, RAILING);
      for (const up of [0.35, 0.6, 0.85]) m.beam(at(p, rail, up), at(q, rail, up), 0.05, RAILING);
      // A post also where the railing ends before the piece does.
      for (let k = i; k < j + (j < posts ? 1 : 0); k++) m.beam(at(place(k), rail, 0), at(place(k), rail, RAILING_HEIGHT), 0.1, RAILING);
      i = j;
    }
  }
  // Narrow footbridges are slabs only.
  if (width < 4.5) return;
  const ribs = Math.max(2, Math.round((width - 1.2) / GIRDER_SPACING) + 1);
  for (let i = 0; i < ribs; i++) {
    const v = -half + 0.6 + ((width - 1.2) * i) / (ribs - 1);
    m.beam(at(slant(from, v) - PAST_END, v, -DECK_THICKNESS - 0.3), at(len - slant(to, v) + PAST_END, v, -DECK_THICKNESS - 0.3), 0.7, GIRDER);
  }
  const cross = Math.floor(len / CROSS_SPACING);
  for (let i = 0; i <= cross; i++) m.beam(at(((i + 0.5) / (cross + 1)) * len, -half + 0.6, -DECK_THICKNESS - 0.15), at(((i + 0.5) / (cross + 1)) * len, half - 0.6, -DECK_THICKNESS - 0.15), 0.4, GIRDER);
}
const GIRDER = new THREE.Color(0xa8a398);

const BRICK = new THREE.Color(0x8a6350);
/** Roads beyond a bridge get a wall of earth or stone up to this height above the ground, higher ones stand on piers. */
const RAMP_HEIGHT = 3.5;

type Leads = [before: Line | undefined, after: Line | undefined];

/** Shorter pieces are too narrow for the slanted joints of a wide road, which would then gape at the outer side, metres. */
const SHORTEST_PIECE = 3;

function thinned(line: Array<[x: number, z: number, y: number]>, width: number): Line {
  const kept: typeof line = [];
  line.forEach((p, i) => {
    const last = kept[kept.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < SHORTEST_PIECE) {
      // Both ends stay where they are.
      if (i < line.length - 1 || kept.length === 1) return;
      kept.pop();
    }
    kept.push(p);
  });
  if (kept.length === 1) kept.push(line[line.length - 1]);
  return { points: kept.map(([x, z]) => [x, z]), heights: kept.map((p) => p[2]), width };
}

/** The roads that go on from both ends of a bridge, each beginning at the deck. */
function leadLines(c: Crossing): Leads {
  const width = leadWidth(c, bridgeUse(c));
  const line = (lead: Crossing['before'], end: number): Line | undefined =>
    lead?.length ? thinned([[...c.points[end], c.heights[end]], ...lead], width) : undefined;
  return [line(c.before, 0), line(c.after, c.points.length - 1)];
}

/** Ramps and viaducts that carry the road or track on from the ends of a bridge, where it is above the ground. */
export function appendLeads(m: Mesher, c: Crossing, leads: Leads, groundAt: (x: number, z: number) => number, covered: (c: Line, x: number, y: number, z: number) => boolean): void {
  const use = bridgeUse(c);
  const width = leadWidth(c, use);
  const last = c.points.length - 1;
  const [color, surface] = use === 'rail' ? [BRICK, SURFACE.brick] : [CONCRETE, SURFACE.concrete];
  for (const [lead, end] of [[leads[0], 0], [leads[1], last]] as const) {
    if (!lead) continue;
    const points = lead.points.map(([x, z], i): Vec3 => [x, lead.heights[i], z]);
    const ways = points.slice(1).map((p, i) => direction([points[i][0], points[i][2]], [p[0], p[2]]));
    const out = direction(c.points[end === 0 ? 1 : last - 1], c.points[end]);
    // The deck ends square, the first piece takes the whole turn.
    const turn = Math.max(-1, Math.min(1, 2 * mitre(out, ways[0])));
    for (let i = 0; i < ways.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const [ga, gb] = [groundAt(a[0], a[2]), groundAt(b[0], b[2])];
      const low = Math.min(ga, gb);
      const above = Math.max(a[1] - ga, b[1] - gb);
      // Not in tunnels, whose road lies under the ground.
      if (above <= 0.4 || Math.min(a[1] - ga, b[1] - gb) <= -2.5) continue;
      const solid = use === 'rail' || above < RAMP_HEIGHT;
      const joints = { from: i ? mitre(ways[i - 1], ways[i]) : turn, to: i + 1 < ways.length ? mitre(ways[i], ways[i + 1]) : 0 };
      m.surface = surface;
      appendPiece(m, a, b, width, solid ? Math.max(a[1], b[1]) - low + 0.5 : DECK_THICKNESS, color, joints);
      if (above > 1.2) {
        const [pa, pb]: [Vec3, Vec3] = [[a[0], a[1] + 0.9, a[2]], [b[0], b[1] + 0.9, b[2]]];
        for (const s of [-1, 1]) {
          const v = s * (width / 2 - 0.15);
          if (covered(lead, (a[0] + b[0]) / 2 - ways[i][1] * v, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 + ways[i][0] * v)) continue;
          appendPiece(m, pa, pb, 0.3, 0.9, color, joints, v);
        }
      }
      if (!solid && i % 2 === 1) {
        m.surface = SURFACE.concrete;
        m.box(b[0], b[2], ways[i][0], ways[i][1], 1.6, Math.min(3, width * 0.6), low - 1, b[1] - DECK_THICKNESS + 0.1, CONCRETE);
      }
    }
  }
}

type Line = Pick<Crossing, 'points' | 'heights' | 'width'>;

/** Nearest place on the line of a bridge: distance from it, deck height there, and metres past the end of the line. */
function nearest(c: Line, x: number, z: number): { distance: number; height: number; past: number } {
  let best = { distance: Infinity, height: 0, past: 0 };
  for (let i = 1; i < c.points.length; i++) {
    const [ax, az] = c.points[i - 1];
    const [dx, dz] = [c.points[i][0] - ax, c.points[i][1] - az];
    const along = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
    const t = Math.max(0, Math.min(1, along));
    const past = (i === 1 && along < 0) || (i === c.points.length - 1 && along > 1) ? Math.abs(along - t) * Math.hypot(dx, dz) : 0;
    const distance = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (distance < best.distance) best = { distance, height: c.heights[i - 1] + (c.heights[i] - c.heights[i - 1]) * t, past };
  }
  return best;
}

const deckHeight = (c: Crossing, x: number, z: number): number => nearest(c, x, z).height;

/** Tells whether a point at the edge of the road `c` lies on another one at the same level. */
function coveredBy(decks: Line[]): (c: Line, x: number, y: number, z: number) => boolean {
  const boxes = decks.map((d) => {
    const [xs, zs] = [d.points.map((p) => p[0]), d.points.map((p) => p[1])];
    return { d, x0: Math.min(...xs) - d.width, x1: Math.max(...xs) + d.width, z0: Math.min(...zs) - d.width, z1: Math.max(...zs) + d.width };
  });
  return (c, x, y, z) =>
    boxes.some(({ d, x0, x1, z0, z1 }) => {
      if (d === c || x < x0 || x > x1 || z < z0 || z > z1) return false;
      const n = nearest(d, x, z);
      return n.past < 0.1 && n.distance < d.width / 2 - 0.5 && Math.abs(n.height - y) < 0.8;
    });
}

/** Bridges, weirs and dams across the river as simple solids (design R6). */
export function buildCrossings(route: LoadedRoute, groundAt: (x: number, z: number) => number, lamps?: Lamps): THREE.Group {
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

  const decks = route.crossings.filter((c) => c.kind === 'bridge' && !c.area && c.style !== 'columns');
  const leads = new Map(route.crossings.map((c) => [c, c.area ? ([undefined, undefined] as Leads) : leadLines(c)]));
  const covered = coveredBy([...decks, ...[...leads.values()].flat().filter((l) => l !== undefined)]);
  const parts: THREE.BufferGeometry[] = [];
  const solids = new Mesher();
  const dams = emptyArrays();
  const structures = new Mesher();
  const cities = new Mesher();
  const details: Mesher[] = [];
  for (const c of route.crossings) {
    const city = isCity(c);
    if (city) (SYDNEY_STYLES.includes(c.style) ? appendSydneyBridge : appendCityBridge)(cities, c);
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
    const last = c.points.length - 1;
    const ways = c.points.slice(1).map((p, i) => direction(c.points[i], p));
    const back = goesOn(c, 0, decks);
    const on = goesOn(c, last, decks);
    for (let i = 1; i < c.points.length; i++) {
      const [ax, az] = c.points[i - 1];
      const [bx, bz] = c.points[i];
      const [ha, hb] = [c.heights[i - 1], c.heights[i]];
      if (c.kind === 'bridge') {
        const way = ways[i - 1];
        const before: Flat | undefined = i > 1 ? ways[i - 2] : back && [-back[0], -back[1]];
        const after = i < last ? ways[i] : on;
        const [from, to] = [before ? mitre(before, way) : 0, after ? mitre(way, after) : 0];
        solids.surface = SURFACE.concrete;
        appendPiece(solids, [ax, ha, az], [bx, hb, bz], c.width, c.style === 'ribbon' ? 0.5 : DECK_THICKNESS, CONCRETE, { from, to, capFrom: i === 1, capTo: i === last });
        if (city) continue;
        appendDeckDetails(detail, [ax, ha, az], [bx, hb, bz], c.width, from, to, (x, y, z) => covered(c, x, y, z));
      } else {
        const wall = boxAlong(ax, ha, az, bx, hb, bz, c.width, ha - (c.waterLevel - WALL_DEPTH));
        if (wall) parts.push(colored(wall, DAM));
      }
    }
    appendLeads(solids, c, leads.get(c)!, groundAt, covered);
    for (const [x, z, high, width, angle] of c.piers ?? []) {
      // Up to the slab, also where the deck lies higher than the pier was measured.
      const top = city ? high : Math.max(high, deckHeight(c, x, z) - DECK_THICKNESS);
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
  const lit = new LitBridges(lamps, (x, y, z) => decks.some((d) => {
    const n = nearest(d, x, z);
    return n.past < 0.1 && n.distance < d.width / 2 + 2 && Math.abs(n.height - y) < 3;
  }));
  appendBridgeStructures(structures, route.crossings.filter((c) => !isCity(c)), groundAt, (x, z) => distanceToPath(x, z) > PIER_CLEARANCE, lit);
  if (structures.indices.length > 0) group.add(new THREE.Mesh(structures.geometry(), material));
  for (const mesh of buildLitBridges(lit)) group.add(mesh);
  for (const m of details) if (m.indices.length > 0) group.add(fineDetail(new THREE.Mesh(m.geometry(), material), DECK_DETAIL_RANGE));
  if (cities.indices.length > 0) group.add(new THREE.Mesh(cities.geometry(false, SURFACE.stone), material));
  if (solids.indices.length > 0) parts.push(solids.geometry().toNonIndexed());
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
