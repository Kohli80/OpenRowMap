import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import type { MooredShip, RouteMeta } from '../route/routeFormat';
import { FERRY_WATER, buildCableFerry, ferryCrossing, ferryLine } from './cableFerry';
import { pierPlaces } from './cityBridges';
import { Mesher } from './mesher';
import { CURRENT } from './ripples';
import { SURFACE, addSurfaces } from './surfaces';
import { lightPoints, navigationLights } from './shipLights';
import { LINER_LOOKS, appendCatamaran, appendCoaster, appendFerry, appendLiner, appendRib } from './fjordShips';
import { buildFlag, type Flag } from './shipFlag';
import { appendHarbourFerry } from './sydneyFerry';
import { STERN_FLAG, appendBarge, appendCruiser, appendMotorboat } from './shipModels';

// Ships on the river (improve-water-sky-and-life). Each kind keeps its own lane beside the rowing path, so
// ships never overlap the boat or each other. No bridge pier stands within PIER_CLEARANCE (25 m) of the
// path, so under bridges every lane moves inside that strip.

export type RiverShip = 'barge' | 'cruiser' | 'motorboat';
/** Kinds that only sail where the route asks for them (add-geirangerfjord-route). */
export type FjordShip = 'liner' | 'coaster' | 'ferry' | 'catamaran' | 'rib';
/** The green and cream ferry of Sydney, likewise (add-sydney-route). */
export type HarbourShip = 'harbourFerry';
export type ShipKind = RiverShip | FjordShip | HarbourShip;
export const SHIP_KINDS: readonly RiverShip[] = ['barge', 'cruiser', 'motorboat'];
export const FJORD_KINDS: readonly FjordShip[] = ['ferry', 'liner', 'catamaran', 'rib', 'coaster'];
export const HARBOUR_KINDS: readonly HarbourShip[] = ['harbourFerry'];
const NAMED_KINDS: ReadonlyArray<FjordShip | HarbourShip> = [...FJORD_KINDS, ...HARBOUR_KINDS];
/** Ships whose waves and shadows the water shows at the same time; more would make its shader slow to compile. */
export const SHIP_COUNT = 3;

export interface ShipType {
  length: number;
  beam: number;
  /** Speed over ground, m/s. */
  speed: number;
  /** 1 = along the route (upstream), -1 = against it. */
  dir: 1 | -1;
  /** Centre line beside the path in metres (negative = left of the direction of travel): open river and at bridges. */
  lane: number;
  bridgeLane: number;
  /** An open upper deck and a low wheelhouse, for bridges as low as those of the Thames. */
  low?: boolean;
  /** Seconds until the next one after it has gone, at least and at most. */
  pause: [number, number];
  /** Appears and disappears this many times further away than usual: large ships in clear air. */
  sight?: number;
}

export const FJORD_TYPES: Record<FjordShip, ShipType> = {
  ferry: { length: 75, beam: 12, speed: 6.4, dir: -1, lane: -75, bridgeLane: -75, pause: [120, 260], sight: 1.8 },
  liner: { length: 294, beam: 34, speed: 4.6, dir: -1, lane: -160, bridgeLane: -160, pause: [240, 420], sight: 2.2 },
  catamaran: { length: 46, beam: 12, speed: 8, dir: 1, lane: 62, bridgeLane: 62, pause: [90, 240], sight: 1.6 },
  rib: { length: 9, beam: 3.1, speed: 14, dir: 1, lane: 38, bridgeLane: 38, pause: [50, 160] },
  coaster: { length: 124, beam: 22, speed: 5.6, dir: 1, lane: 110, bridgeLane: 110, pause: [260, 480], sight: 2.2 },
};

export const HARBOUR_TYPES: Record<HarbourShip, ShipType> = {
  harbourFerry: { length: 26, beam: 9.6, speed: 5.6, dir: -1, lane: 44, bridgeLane: 44, pause: [40, 120] },
};

export const SHIP_TYPES: Record<RiverShip, ShipType> = {
  barge: { length: 80, beam: 9.5, speed: 4.5, dir: -1, lane: -38, bridgeLane: -15.5, pause: [60, 200] },
  cruiser: { length: 46, beam: 8, speed: 6, dir: 1, lane: 30, bridgeLane: 13, pause: [90, 260] },
  motorboat: { length: 7, beam: 2.4, speed: 8, dir: 1, lane: 46, bridgeLane: 20.5, pause: [60, 180] },
};

/** Oncoming ships appear this far ahead, overtaking ones this far behind (out of view), metres. */
const APPEAR_AHEAD = 2600;
const APPEAR_BEHIND = 160;
/** Ships are taken away this far behind the boat and this far ahead. */
const GONE_BEHIND = 170;
const GONE_AHEAD = 3000;
/** Ships wait this far before the end of the route, where the dam is. */
const END_MARGIN = 450;
/** Ships that have left the path are taken away this far from the boat, or nearer when they are behind it. */
const LEFT_FAR = 3000;
const LEFT_BEHIND = 600;
/** Along the route, metres: full bridge lane up to here from a bridge, open lane beyond the second value. */
const BRIDGE_NEAR = 110;
const BRIDGE_FAR = 420;

export interface ShipPose {
  kind: ShipKind;
  x: number;
  z: number;
  y: number;
  /** Unit direction of travel. */
  dirX: number;
  dirZ: number;
  heading: number;
  length: number;
  beam: number;
  /** Speed over ground and through the water, m/s. */
  speed: number;
  waterSpeed: number;
}

interface Slot {
  kind: ShipKind;
  /** Route distance, undefined while no ship is under way. */
  s: number | undefined;
  wait: number;
  speed: number;
}

/** Route distances at which bridges cross the path. */
export function bridgeDistances(route: Pick<LoadedRoute, 'path' | 'crossings'>): number[] {
  const out: number[] = [];
  const bridges = route.crossings.filter((c) => c.kind === 'bridge');
  let last = route.path.poseAt(0);
  for (let d = 10; d <= route.path.length; d += 10) {
    const p = route.path.poseAt(d);
    const side = (x: number, z: number) => (p.x - last.x) * (z - last.z) - (p.z - last.z) * (x - last.x);
    for (const b of bridges) {
      for (let i = 1; i < b.points.length; i++) {
        const [ax, az] = b.points[i - 1];
        const [bx, bz] = b.points[i];
        const across = (x: number, z: number) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
        if (side(ax, az) * side(bx, bz) <= 0 && across(last.x, last.z) * across(p.x, p.z) <= 0) out.push(d - 5);
      }
    }
    last = p;
  }
  return out;
}

/** Places where ships keep close to the path: bridges, and the line of a cable ferry, whose landings reach far into the river. */
export function narrows(route: Pick<LoadedRoute, 'path' | 'crossings' | 'meta'>): number[] {
  const ferry = ferryCrossing(route);
  return [...bridgeDistances(route), ...(ferry ? [ferry.at] : [])];
}

/** Spans narrower than this (half, metres) are for the boat alone; ships take the next one. */
const NARROW_SPAN = 24;
/** Within this distance from a bridge a ship keeps to its middle of the span, metres. */
const STRAIGHT = 30;

/** Middle of the next span to the right of the boat's, metres beside the path, for bridges with narrow arches. */
export function ownSpans(route: Pick<LoadedRoute, 'path' | 'crossings'>, bridges: readonly number[]): Array<number | undefined> {
  return bridges.map((at) => {
    const p = route.path.poseAt(at);
    for (const c of route.crossings) {
      const q = c.params;
      if (!q?.spans || q.w0 === undefined || q.w1 === undefined || c.style === 'bascule' || c.style === 'columns') continue;
      const [[ax, az], [bx, bz]] = [c.points[0], c.points[c.points.length - 1]];
      const len = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
      if (Math.abs((p.x - ax) * uz - (p.z - az) * ux) > 12) continue;
      const own = (p.x - ax) * ux + (p.z - az) * uz;
      const right = Math.sign(-p.dirZ * ux + p.dirX * uz);
      const ends = [q.w0, ...pierPlaces(q.w0, q.w1, q, q.spans, q.grow ?? (c.style === 'deckArch' ? 0.12 : 0)), q.w1];
      const i = ends.findIndex((e, k) => k > 0 && own < e);
      if (i < 1 || (ends[i] - ends[i - 1]) / 2 > NARROW_SPAN) continue;
      const [e0, e1] = [ends[i - 1 + right], ends[i + right]];
      if (e0 !== undefined && e1 !== undefined) return ((e0 + e1) / 2 - own) * right;
    }
    return undefined;
  });
}

/**
 * Lane of a ship kind at route distance s, narrowing smoothly before and after bridges. `spans` are the lanes of
 * upstream passenger ships at bridges where they have a span of their own.
 */
export function laneAt(kind: ShipKind, s: number, bridges: readonly number[], types: Partial<Record<ShipKind, ShipType>> = SHIP_TYPES, spans: ReadonlyArray<number | undefined> = []): number {
  const { lane, bridgeLane: usual } = types[kind] ?? defaultType(kind);
  let bridgeLane = usual;
  if (kind === 'cruiser' && spans.length > 0) {
    // From the span of the last bridge to that of the next one.
    let [before, after] = [-1, -1];
    bridges.forEach((b, i) => {
      if (b <= s && (before < 0 || b > bridges[before])) before = i;
      if (b > s && (after < 0 || b < bridges[after])) after = i;
    });
    const at = (i: number) => spans[i] ?? usual;
    if (before < 0 || after < 0) bridgeLane = at(Math.max(before, after));
    else {
      const gap = bridges[after] - bridges[before];
      const straight = Math.min(STRAIGHT, gap * 0.3);
      const f = Math.min(1, Math.max(0, (s - bridges[before] - straight) / (gap - 2 * straight)));
      bridgeLane = at(before) + (at(after) - at(before)) * f * f * (3 - 2 * f);
    }
  }
  const d = bridges.reduce((m, b) => Math.min(m, Math.abs(b - s)), Infinity);
  const t = Math.min(1, Math.max(0, (d - BRIDGE_NEAR) / (BRIDGE_FAR - BRIDGE_NEAR)));
  return bridgeLane + (lane - bridgeLane) * t * t * (3 - 2 * t);
}

const ALL_TYPES: Record<ShipKind, ShipType> = { ...FJORD_TYPES, ...HARBOUR_TYPES, ...SHIP_TYPES };
const defaultType = (kind: ShipKind): ShipType => ALL_TYPES[kind];

/** The ship types of a route: the river ships with the route's own lanes, without those set to null, and the others it names. */
export function routeShips(lanes: RouteMeta['ships']): Partial<Record<ShipKind, ShipType>> {
  const out: Partial<Record<ShipKind, ShipType>> = {};
  for (const kind of NAMED_KINDS) if (lanes?.[kind]) out[kind] = { ...ALL_TYPES[kind], ...lanes[kind] };
  for (const kind of SHIP_KINDS) {
    const own = lanes?.[kind];
    if (own !== null) out[kind] = { ...SHIP_TYPES[kind], ...own };
  }
  return out;
}

/** Decides which ships are under way near the boat and where. */
export class Traffic {
  private readonly slots: Slot[];
  private started = false;
  private readonly ways = new Map<ShipKind, { curve: THREE.CatmullRomCurve3; from: number; length: number }>();

  constructor(
    private readonly route: Pick<LoadedRoute, 'path'>,
    private readonly bridges: readonly number[],
    private readonly random: () => number = Math.random,
    private readonly types: Partial<Record<ShipKind, ShipType>> = SHIP_TYPES,
    private readonly spans: ReadonlyArray<number | undefined> = [],
    private readonly margin = END_MARGIN,
    private readonly leave?: RouteMeta['shipsLeave'],
  ) {
    this.slots = [...NAMED_KINDS, ...SHIP_KINDS].filter((kind) => types[kind]).map((kind) => ({ kind, s: undefined, wait: 0, speed: 0 }));
  }

  private get end(): number {
    return this.route.path.length - this.margin;
  }

  /** Whether a ship at s has left the path for the open water. */
  private left(kind: ShipKind, s: number): boolean {
    return this.leave !== undefined && this.types[kind]!.dir < 0 && s < this.leave.at;
  }

  private lanePlace(kind: ShipKind, s: number): [number, number] {
    const p = this.route.path.poseAt(s);
    const o = laneAt(kind, s, this.bridges, this.types, this.spans);
    // Right of the direction of travel is (-dirZ, dirX) with x east and z south.
    return [p.x - p.dirZ * o, p.z + p.dirX * o];
  }

  /** The way of a kind after it has left the path; it begins with a piece of its lane, so that the turn is smooth. */
  private wayOut(kind: ShipKind): { curve: THREE.CatmullRomCurve3; from: number; length: number } {
    let way = this.ways.get(kind);
    if (!way) {
      const { at, points } = this.leave!;
      const all = [this.lanePlace(kind, at + 80), this.lanePlace(kind, at), ...points].map(([x, z]) => new THREE.Vector3(x, 0, z));
      const curve = new THREE.CatmullRomCurve3(all);
      curve.arcLengthDivisions = 1000;
      const lengths = curve.getLengths();
      const from = lengths[Math.round(1000 / (all.length - 1))];
      way = { curve, from, length: lengths[1000] - from };
      this.ways.set(kind, way);
    }
    return way;
  }

  private place(kind: ShipKind, s: number): [number, number] {
    if (!this.left(kind, s)) return this.lanePlace(kind, s);
    const { curve, from, length } = this.wayOut(kind);
    const p = curve.getPointAt(Math.min(1, (from + this.leave!.at - s) / (from + length)));
    return [p.x, p.z];
  }

  /** Whether a ship that has left the path is out of sight. */
  private outOfSight(kind: ShipKind, s: number, boat: number, way: number): boolean {
    if (this.leave!.at - s > this.wayOut(kind).length - 15) return true;
    const b = this.route.path.poseAt(boat);
    const [x, z] = this.place(kind, s);
    const far = Math.hypot(x - b.x, z - b.z);
    // Well behind, not only beside it: the view may be turned to one side.
    const behind = ((x - b.x) * b.dirX + (z - b.z) * b.dirZ) * way < -0.3 * far;
    return far > (behind ? LEFT_BEHIND : LEFT_FAR);
  }

  /** `way`: 1 while the boat follows the route from its start, -1 while it rows it the other way round. */
  update(dt: number, boat: number, way: 1 | -1 = 1): ShipPose[] {
    if (!this.started) {
      this.started = true;
      // The first barge is already in sight, the others follow later.
      this.slots.forEach((slot, i) => (slot.wait = i * 45));
      const first = boat + 550 * way;
      if (this.slots.length && first > 0 && first < this.end) this.slots[0].s = first;
    }
    const out: ShipPose[] = [];
    for (const slot of this.slots) {
      const type = this.types[slot.kind]!;
      if (slot.s !== undefined) {
        // Upstream ships slow down before the dam and wait there.
        slot.speed = type.dir > 0 ? type.speed * Math.min(1, Math.max(0, (this.end - slot.s) / 150)) : type.speed;
        slot.s += type.dir * slot.speed * dt;
        const sight = type.sight ?? 1;
        const ahead = (slot.s - boat) * way;
        const gone = this.left(slot.kind, slot.s) ? this.outOfSight(slot.kind, slot.s, boat, way) : slot.s < 0 || slot.s > this.end || ahead < -GONE_BEHIND - type.length - 1500 * (sight - 1) || ahead > GONE_AHEAD * sight;
        if (gone) {
          slot.s = undefined;
          slot.wait = type.pause[0] + (type.pause[1] - type.pause[0]) * this.random();
        }
      } else {
        slot.wait -= dt;
        const sight = type.sight ?? 1;
        const at = boat + way * (type.dir === way ? -APPEAR_BEHIND - 600 * (sight - 1) - (sight > 1 ? type.length : 0) : APPEAR_AHEAD * sight);
        if (slot.wait <= 0 && at > 0 && at < this.end - 200 && !this.left(slot.kind, at)) {
          slot.s = at;
          slot.speed = type.speed;
        }
      }
      if (slot.s !== undefined) out.push(this.pose(slot.kind, slot.s, slot.speed));
    }
    return out;
  }

  private pose(kind: ShipKind, s: number, speed: number): ShipPose {
    const type = this.types[kind]!;
    const [x, z] = this.place(kind, s);
    const { y } = this.route.path.poseAt(s);
    const [ax, az] = this.place(kind, s - 12);
    const [bx, bz] = this.place(kind, s + 12);
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const dirX = ((bx - ax) / len) * type.dir;
    const dirZ = ((bz - az) / len) * type.dir;
    return { kind, x, z, y, dirX, dirZ, heading: Math.atan2(dirX, dirZ), length: type.length, beam: type.beam, speed, waterSpeed: speed > 0 ? Math.max(0, speed + type.dir * CURRENT) : 0 };
  }
}

/** Builds a ship model with the waterline at y = 0 and the bow at +z. */
export function shipModel(kind: ShipKind | 'explorer', low = false): Mesher {
  const m = new Mesher();
  if (kind === 'explorer') {
    appendLiner(m, MOORED.explorer.length, MOORED.explorer.beam, LINER_LOOKS.explorer);
    return m;
  }
  const { length, beam } = defaultType(kind);
  if (kind === 'cruiser') appendCruiser(m, length, beam, low);
  else ({ barge: appendBarge, motorboat: appendMotorboat, liner: appendLiner, coaster: appendCoaster, ferry: appendFerry, catamaran: appendCatamaran, rib: appendRib, harbourFerry: appendHarbourFerry })[kind](m, length, beam);
  return m;
}

/** How rusty and dented each kind is, 0 to 1. */
const WEAR: Record<ShipKind, number> = { barge: 1, cruiser: 0.25, motorboat: 0, liner: 0.12, coaster: 0.15, ferry: 0.25, catamaran: 0, rib: 0, harbourFerry: 0.1 };

/** Ships at anchor or at a pier: length and beam. */
const MOORED: Record<MooredShip['kind'], { length: number; beam: number }> = { liner: FJORD_TYPES.liner, coaster: FJORD_TYPES.coaster, ferry: FJORD_TYPES.ferry, catamaran: FJORD_TYPES.catamaran, rib: FJORD_TYPES.rib, harbourFerry: HARBOUR_TYPES.harbourFerry, motorboat: SHIP_TYPES.motorboat, explorer: { length: 262, beam: 32 } };
/** The water shows moored ships' shadows and hulls up to this distance, metres. */
const MOORED_RANGE = 900;

export interface Ships {
  group: THREE.Group;
  /** Moves the ships; returns those under way and moored ones nearby, for their wakes and shadows. */
  update(dt: number, boat: number, time: number, way: 1 | -1): readonly ShipPose[];
}

/** The cable ferry is drawn up to this far from its line, metres. */
const FERRY_RANGE = 2500;

/** With `lit` the ships have their lights for the night. */
export function buildShips(route: LoadedRoute, heightAt: (x: number, z: number) => number, lit = false): Ships {
  const group = new THREE.Group();
  group.name = 'ships';
  const types = routeShips(route.meta.ships);
  const meshes = new Map<ShipKind, THREE.Mesh>();
  const flags = new Map<ShipKind, Flag>();
  const models = new Map<ShipKind | 'explorer', THREE.Mesh>();
  const build = (kind: ShipKind | 'explorer') => {
    const known = models.get(kind)?.clone();
    if (known) {
      group.add(known);
      return known;
    }
    const like = kind === 'explorer' ? 'liner' : kind;
    const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 40, specular: 0x2a2d30 });
    addSurfaces(material, true, WEAR[like], lit);
    const mesh = new THREE.Mesh(shipModel(kind, types[like]?.low).geometry(false, SURFACE.steel, true), material);
    if (lit) mesh.add(lightPoints(navigationLights(mesh.geometry)));
    if (kind === 'barge' || kind === 'cruiser') {
      const flag = buildFlag(STERN_FLAG[kind](SHIP_TYPES[kind].length), material);
      flags.set(kind, flag);
      mesh.add(flag.mesh);
    }
    models.set(kind, mesh);
    group.add(mesh);
    return mesh;
  };
  for (const kind of [...NAMED_KINDS, ...SHIP_KINDS]) {
    if (!types[kind]) continue;
    const mesh = build(kind);
    mesh.visible = false;
    meshes.set(kind, mesh);
  }
  const still = (route.meta.moored ?? []).map((s): ShipPose => {
    const mesh = build(s.kind);
    mesh.visible = true;
    const heading = Math.PI - (s.bearing * Math.PI) / 180;
    const y = route.path.poseAt(route.path.length).y;
    mesh.position.set(s.x, y, s.z);
    mesh.rotation.y = heading;
    // Copies of a moored ship come with its fixed matrix, so work it out here.
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    return { kind: s.kind === 'explorer' ? 'liner' : s.kind, x: s.x, z: s.z, y, dirX: Math.sin(heading), dirZ: Math.cos(heading), heading, ...MOORED[s.kind], speed: 0, waterSpeed: 0 };
  });
  const bridges = narrows(route);
  const crossing = ferryCrossing(route);
  const ferryY = crossing ? route.path.poseAt(crossing.at).y : 0;
  const ferry = crossing && buildCableFerry(crossing, ferryY, heightAt, lit);
  if (ferry) group.add(ferry.group);
  const traffic = new Traffic(route, bridges, Math.random, types, ownSpans(route, bridges), route.meta.shipMargin, route.meta.shipsLeave);
  return {
    group,
    update(dt, boat, time, way) {
      const ships = traffic.update(dt, boat, way);
      for (const mesh of meshes.values()) mesh.visible = false;
      for (const s of ships) {
        const mesh = meshes.get(s.kind)!;
        mesh.visible = true;
        flags.get(s.kind)?.update(time);
        const small = s.kind === 'motorboat' || s.kind === 'rib';
        mesh.position.set(s.x, s.y + (small ? 0.05 * Math.sin(time * 2.7) : 0), s.z);
        mesh.rotation.set(small ? -0.05 + 0.015 * Math.sin(time * 2.3) : 0, s.heading, 0, 'YXZ');
      }
      if (ferry) {
        const passing = ships.map((s) => {
          const [, v] = ferryLine(s.x, s.z);
          const [, ahead] = ferryLine(s.x + s.dirX, s.z + s.dirZ);
          return { before: -v * Math.sign(ahead - v), speed: s.speed, length: s.length };
        });
        const gap = (crossing.at - boat) * way;
        const place = ferry.update(dt, gap, passing, Math.abs(gap) < FERRY_RANGE);
        if (Math.abs(gap) < MOORED_RANGE) ships.push({ kind: 'ferry', ...place, y: ferryY, heading: Math.atan2(place.dirX, place.dirZ), ...FERRY_WATER });
      }
      if (!still.length) return ships;
      const p = route.path.poseAt(boat);
      return [...still.filter((s) => Math.hypot(s.x - p.x, s.z - p.z) < MOORED_RANGE), ...ships];
    },
  };
}
