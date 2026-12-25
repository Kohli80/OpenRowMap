import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import type { RouteMeta } from '../route/routeFormat';
import { Mesher } from './mesher';
import { CURRENT } from './ripples';
import { SURFACE, addSurfaces } from './surfaces';
import { appendBarge, appendCruiser, appendMotorboat } from './shipModels';

// Ships on the river (improve-water-sky-and-life). Each kind keeps its own lane beside the rowing path, so
// ships never overlap the boat or each other. No bridge pier stands within PIER_CLEARANCE (25 m) of the
// path, so under bridges every lane moves inside that strip.

export type ShipKind = 'barge' | 'cruiser' | 'motorboat';
export const SHIP_KINDS: readonly ShipKind[] = ['barge', 'cruiser', 'motorboat'];
export const SHIP_COUNT = SHIP_KINDS.length;

export interface ShipType {
  length: number;
  beam: number;
  /** Speed over ground, m/s. */
  speed: number;
  /** 1 = upstream like the boat, -1 = towards it. */
  dir: 1 | -1;
  /** Centre line beside the path in metres (negative = left of the direction of travel): open river and at bridges. */
  lane: number;
  bridgeLane: number;
  /** Seconds until the next one after it has gone, at least and at most. */
  pause: [number, number];
}

export const SHIP_TYPES: Record<ShipKind, ShipType> = {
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

/** Lane of a ship kind at route distance s, narrowing smoothly before and after bridges. */
export function laneAt(kind: ShipKind, s: number, bridges: readonly number[], types: Partial<Record<ShipKind, ShipType>> = SHIP_TYPES): number {
  const { lane, bridgeLane } = types[kind] ?? SHIP_TYPES[kind];
  const d = bridges.reduce((m, b) => Math.min(m, Math.abs(b - s)), Infinity);
  const t = Math.min(1, Math.max(0, (d - BRIDGE_NEAR) / (BRIDGE_FAR - BRIDGE_NEAR)));
  return bridgeLane + (lane - bridgeLane) * t * t * (3 - 2 * t);
}

/** The ship types of a route: the defaults with the route's own lanes; kinds set to null are left out. */
export function routeShips(lanes: RouteMeta['ships']): Partial<Record<ShipKind, ShipType>> {
  const out: Partial<Record<ShipKind, ShipType>> = {};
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

  constructor(
    private readonly route: Pick<LoadedRoute, 'path'>,
    private readonly bridges: readonly number[],
    private readonly random: () => number = Math.random,
    private readonly types: Partial<Record<ShipKind, ShipType>> = SHIP_TYPES,
  ) {
    this.slots = SHIP_KINDS.filter((kind) => types[kind]).map((kind) => ({ kind, s: undefined, wait: 0, speed: 0 }));
  }

  private get end(): number {
    return this.route.path.length - END_MARGIN;
  }

  update(dt: number, boat: number): ShipPose[] {
    if (!this.started) {
      this.started = true;
      // The first barge is already in sight, the others follow later.
      this.slots.forEach((slot, i) => (slot.wait = i * 45));
      if (this.slots.length && boat + 550 < this.end) this.slots[0].s = boat + 550;
    }
    const out: ShipPose[] = [];
    for (const slot of this.slots) {
      const type = this.types[slot.kind]!;
      if (slot.s !== undefined) {
        // Upstream ships slow down before the dam and wait there.
        slot.speed = type.dir > 0 ? type.speed * Math.min(1, Math.max(0, (this.end - slot.s) / 150)) : type.speed;
        slot.s += type.dir * slot.speed * dt;
        if (slot.s < 0 || slot.s < boat - GONE_BEHIND || slot.s > boat + GONE_AHEAD) {
          slot.s = undefined;
          slot.wait = type.pause[0] + (type.pause[1] - type.pause[0]) * this.random();
        }
      } else {
        slot.wait -= dt;
        const at = type.dir > 0 ? boat - APPEAR_BEHIND : boat + APPEAR_AHEAD;
        if (slot.wait <= 0 && at > 0 && at < this.end - 200) {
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
    const at = (d: number): [number, number, number] => {
      const p = this.route.path.poseAt(d);
      const o = laneAt(kind, d, this.bridges, this.types);
      // Right of the direction of travel is (-dirZ, dirX) with x east and z south.
      return [p.x - p.dirZ * o, p.z + p.dirX * o, p.y];
    };
    const [x, z, y] = at(s);
    const [ax, az] = at(s - 12);
    const [bx, bz] = at(s + 12);
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const dirX = ((bx - ax) / len) * type.dir;
    const dirZ = ((bz - az) / len) * type.dir;
    return { kind, x, z, y, dirX, dirZ, heading: Math.atan2(dirX, dirZ), length: type.length, beam: type.beam, speed, waterSpeed: speed > 0 ? Math.max(0, speed + type.dir * CURRENT) : 0 };
  }
}

/** Builds a ship model with the waterline at y = 0 and the bow at +z. */
export function shipModel(kind: ShipKind): Mesher {
  const m = new Mesher();
  const { length, beam } = SHIP_TYPES[kind];
  ({ barge: appendBarge, cruiser: appendCruiser, motorboat: appendMotorboat })[kind](m, length, beam);
  return m;
}

/** How rusty and dented each kind is, 0 to 1. */
const WEAR: Record<ShipKind, number> = { barge: 1, cruiser: 0.25, motorboat: 0 };

export interface Ships {
  group: THREE.Group;
  /** Moves the ships; returns those under way, for their wakes. */
  update(dt: number, boat: number, time: number): readonly ShipPose[];
}

export function buildShips(route: LoadedRoute): Ships {
  const group = new THREE.Group();
  group.name = 'ships';
  const meshes = new Map<ShipKind, THREE.Mesh>();
  for (const kind of SHIP_KINDS) {
    const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 40, specular: 0x2a2d30 });
    addSurfaces(material, true, WEAR[kind]);
    const mesh = new THREE.Mesh(shipModel(kind).geometry(false, SURFACE.steel, true), material);
    mesh.visible = false;
    meshes.set(kind, mesh);
    group.add(mesh);
  }
  const traffic = new Traffic(route, bridgeDistances(route), Math.random, routeShips(route.meta.ships));
  return {
    group,
    update(dt, boat, time) {
      const ships = traffic.update(dt, boat);
      for (const mesh of meshes.values()) mesh.visible = false;
      for (const s of ships) {
        const mesh = meshes.get(s.kind)!;
        mesh.visible = true;
        const small = s.kind === 'motorboat';
        mesh.position.set(s.x, s.y + (small ? 0.05 * Math.sin(time * 2.7) : 0), s.z);
        mesh.rotation.set(small ? -0.05 + 0.015 * Math.sin(time * 2.3) : 0, s.heading, 0, 'YXZ');
      }
      return ships;
    },
  };
}
