import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { BUOY_TOP, PILE_TOP, animalMaterial, beaverGeometry, buoyGeometry, cormorantGeometry, dogGeometry, duckGeometry, heronGeometry, pilesGeometry, sealGeometry, walkerGeometry } from './animalModels';
import { shoreSegments } from './bank';
import { placeSwans, waterWidth } from './birds';
import { pointOnLine, toLine } from './cyclists';
import { FINE_LAYER } from './fineDetail';
import { bridgeDistances, laneAt, ownSpans, routeShips, type ShipKind, type ShipPose } from './traffic';

// Ducks, herons, cormorants, dogs with their people, and now and then a beaver or a seal (add-animals). Their places
// follow from the route alone, so every ride has the same ones.

type Way = Pick<LoadedRoute, 'path' | 'water' | 'crossings' | 'meta'>;

/** Metres of river per family of ducks, per perch and per heron. */
const DUCK_STEP = 430;
const PERCH_STEP = 520;
const HERON_STEP = 620;
/** Nothing swims nearer to the rowing path than this, metres; the oars reach 3 m. */
export const NEAREST = 13;
/** Room between an animal and the side of a passing ship, metres. */
const SHIP_ROOM = 4;
/** The weir at the end of the Danube route is no place to swim. */
const END_MARGIN = 500;
/** Range in which each kind is drawn, metres. */
const RANGE = { duck: 260, heron: 420, perch: 700, dog: 330 };
/** A little larger than life, so they show on a small screen. */
const SIZE = { duck: 1.25, heron: 1.2, cormorant: 1.2 };

const frac = (v: number) => v - Math.floor(v);
const hash = (n: number) => frac(Math.sin(n * 91.7 + 4.3) * 24634.6345);

/** Tells whether something at route distance d and `offset` metres to the right of the path is never in a ship's way. */
export function shipFree(route: Pick<LoadedRoute, 'path' | 'crossings' | 'meta'>): (d: number, offset: number, room?: number) => boolean {
  const types = routeShips(route.meta.ships);
  const bridges = bridgeDistances(route);
  const spans = ownSpans(route, bridges);
  return (d, offset, room = SHIP_ROOM) => {
    if (Math.abs(offset) < NEAREST || bridges.some((b) => Math.abs(b - d) < 40)) return false;
    for (const kind of Object.keys(types) as ShipKind[]) for (const near of [-25, 0, 25]) {
      if (Math.abs(laneAt(kind, d + near, bridges, types, spans) - offset) < types[kind]!.beam / 2 + room) return false;
    }
    return true;
  };
}

/** Free places on the water, the first of `offsets` that suits, moved along the route if need be. */
function findPlace(route: Way, segments: Float32Array, free: ReturnType<typeof shipFree>, from: number, to: number, offsets: number[], room: number) {
  for (let d = from; d < to; d += 30) for (const offset of offsets) {
    if (!free(d, offset, room)) continue;
    const p = route.path.poseAt(d);
    const side = Math.sign(offset);
    if (waterWidth(segments, p.x, p.z, -p.dirZ * side, p.dirX * side) < Math.abs(offset) + 8) continue;
    return { d, offset, x: p.x - p.dirZ * offset, z: p.z + p.dirX * offset, y: p.y, heading: p.heading };
  }
  return undefined;
}

export interface Placed {
  x: number;
  z: number;
  y: number;
  /** Where it looks or which way the river runs. */
  heading: number;
  seed: number;
  /** Route distance and metres to the right of the path. */
  d: number;
  offset: number;
}

/** Families of ducks: near the rowing path where no ship passes, else outside the lanes. */
export function placeDucks(route: Way): Placed[] {
  const segments = shoreSegments(route.water.positions, route.water.indices);
  const free = shipFree(route);
  const swans = placeSwans(route);
  const out: Placed[] = [];
  for (let g = 0; (g + 1) * DUCK_STEP < route.path.length - END_MARGIN; g++) {
    const seed = hash(g + 0.2);
    const side = hash(g + 0.7) < 0.5 ? -1 : 1;
    const near = NEAREST + 6 + 5 * hash(g + 0.4);
    const far = 58 + 10 * seed;
    const at = findPlace(route, segments, free, (g + 0.15 + 0.4 * seed) * DUCK_STEP, (g + 0.95) * DUCK_STEP, [side * near, -side * near, side * far, -side * far], 8);
    if (at && !swans.some((s) => Math.hypot(s.x - at.x, s.z - at.z) < 14)) out.push({ ...at, heading: seed * 6.28, seed });
  }
  return out;
}

/** Buoys or mooring piles outside the ships' lanes. */
export function placePerches(route: Way): Placed[] {
  const segments = shoreSegments(route.water.positions, route.water.indices);
  const free = shipFree(route);
  const city = route.meta.banks?.kind === 'quay';
  if (route.meta.banks?.kind === 'rock') return [];
  const out: Placed[] = [];
  for (let g = 0; (g + 1) * PERCH_STEP < route.path.length - END_MARGIN; g++) {
    const side = g % 2 ? 1 : -1;
    // On the Thames no ships pass on the left, so piles stand nearer there.
    const offsets = city ? [side * 30, side * 42, side * 54, -side * 30, -side * 42] : [side * 51, side * 54, -side * 51, -side * 54];
    const at = findPlace(route, segments, free, (g + 0.2 + 0.4 * hash(g + 0.1)) * PERCH_STEP, (g + 0.95) * PERCH_STEP, offsets, 2);
    if (at) out.push({ ...at, seed: hash(g + 0.6) });
  }
  return out;
}

/** Herons at the water's edge, in each stretch where the bank comes nearest to the boat. */
export function placeHerons(route: Way): Placed[] {
  const segments = shoreSegments(route.water.positions, route.water.indices);
  const bridges = bridgeDistances(route);
  const out: Placed[] = [];
  for (let g = 0; (g + 1) * HERON_STEP < route.path.length; g++) {
    let best: (Placed & { away: number }) | undefined;
    for (let d = (g + 0.1) * HERON_STEP; d < (g + 0.9) * HERON_STEP; d += 25) {
      if (bridges.some((b) => Math.abs(b - d) < 60)) continue;
      const p = route.path.poseAt(d);
      for (const side of [-1, 1]) {
        const [rx, rz] = [-p.dirZ * side, p.dirX * side];
        const away = waterWidth(segments, p.x, p.z, rx, rz) - 0.8;
        if (!Number.isFinite(away) || (best && away >= best.away)) continue;
        // Along the bank, looking a little towards the river.
        const seed = hash(g + side * 0.3);
        best = { away, d, offset: side * away, x: p.x + rx * away, z: p.z + rz * away, y: p.y, heading: Math.atan2(p.dirX * (seed < 0.5 ? 1 : -1) - rx * 0.5, p.dirZ * (seed < 0.5 ? 1 : -1) - rz * 0.5), seed };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

/** Where the rare guest can be met: beavers beyond the town, seals in the lower part of the Thames. */
export function placeGuests(route: Way): Placed[] {
  const city = route.meta.banks?.kind === 'quay';
  const fjord = route.meta.banks?.kind === 'rock';
  const segments = shoreSegments(route.water.positions, route.water.indices);
  const free = shipFree(route);
  const out: Placed[] = [];
  for (const [i, share] of (fjord ? [0.12, 0.31, 0.52, 0.7, 0.88] : city ? [0.36, 0.77] : [0.36, 0.6, 0.86]).entries()) {
    const at = findPlace(route, segments, free, share * route.path.length, share * route.path.length + 600, [-15, 15, -17, 17, -20, 20], 3);
    if (at) out.push({ ...at, seed: hash(i + 0.8) });
  }
  return out;
}

const COATS = [0x6b4a2c, 0x2a2624, 0xc9a469, 0xe6dfd0, 0x8a5a30, 0x4c4a4a];
const JACKETS = [0x2f4a6b, 0xa33b32, 0x3d5a40, 0xd2a03c, 0x2b2d33, 0x7a4a72];
const WALK = 1.25;

export interface Animals {
  group: THREE.Group;
  /** Boat position and direction, ships under way; `splash` makes a ring in the water. */
  update(x: number, z: number, dirX: number, dirZ: number, dt: number, time: number, ships: readonly ShipPose[], splash: (x: number, z: number, strength: number) => void): void;
}

/** `walks` are lines on the ground for people with dogs. */
export function buildAnimals(route: LoadedRoute, walks: Array<Array<[number, number]>>, groundAt: (x: number, z: number) => number): Animals {
  const group = new THREE.Group();
  group.name = 'animals';
  const city = route.meta.banks?.kind === 'quay';
  // Seals live in the sea: in the tidal Thames and in the fjord.
  const seals = city || route.meta.banks?.kind === 'rock';
  const clock = { value: 0 };
  const herd = (geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, { fine = false, coloured = false } = {}) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, capacity));
    const phase = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity)), 1);
    geometry.setAttribute('phase', phase);
    mesh.count = 0;
    mesh.frustumCulled = false;
    if (fine) mesh.layers.set(FINE_LAYER);
    // From the start, because colours need another shader (warmUp.ts).
    if (coloured) mesh.setColorAt(0, new THREE.Color());
    group.add(mesh);
    return {
      put(matrix: THREE.Matrix4, seed: number, color?: THREE.Color) {
        if (mesh.count >= capacity) return;
        const n = mesh.count++;
        mesh.setMatrixAt(n, matrix);
        phase.setX(n, seed);
        if (color) mesh.setColorAt(n, color);
      },
      start: () => void (mesh.count = 0),
      done() {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = phase.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      },
    };
  };

  const dabbling = animalMaterial(clock, 0.9, 0.86);
  const hunting = animalMaterial(clock, 0.42, 0.97);
  const sitting = animalMaterial(clock, 1.1);
  const trotting = animalMaterial(clock, 9.5);
  const walking = animalMaterial(clock, 5.4);
  const swimming = animalMaterial(clock, 3);
  const ducks = placeDucks(route);
  const perches = placePerches(route);
  const herons = city ? [] : placeHerons(route);
  const guests = placeGuests(route).map((g) => ({ ...g, up: 0, out: false, swum: 0, ring: 0 }));
  const strolls = walks.map(toLine).filter((l) => l.length > 60).flatMap((line, k) => {
    const n = Math.max(1, Math.round(line.length / 260));
    return Array.from({ length: n }, (_, i) => ({ line, seed: hash(k * 13 + i + 0.9), start: ((i + hash(k * 7 + i)) * line.length) / n }));
  });
  const drake = herd(duckGeometry('drake'), dabbling, 12);
  const hen = herd(duckGeometry('hen'), dabbling, 12);
  const duckling = herd(duckGeometry('duckling'), dabbling, 60);
  const heron = herd(heronGeometry(), hunting, 8);
  const perched = herd(cormorantGeometry(false), sitting, 10);
  const drying = herd(cormorantGeometry(true), sitting, 10);
  const perch = herd(city ? pilesGeometry() : buoyGeometry(), sitting, 10, { coloured: !city });
  const dog = herd(dogGeometry(), trotting, 16, { fine: true, coloured: true });
  const walker = herd(walkerGeometry(), walking, 16, { fine: true, coloured: true });
  const guest = herd(seals ? sealGeometry() : beaverGeometry(), swimming, 1);
  const all = [drake, hen, duckling, heron, perched, drying, perch, dog, walker, guest];

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const [pos, scale, color] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const set = (x: number, y: number, z: number, heading: number, size = 1, pitch = 0, roll = 0) => matrix.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(pitch, heading, roll)), scale.setScalar(size));

  return {
    group,
    update(x, z, dirX, dirZ, dt, time, ships, splash) {
      clock.value = time % 3600;
      for (const h of all) h.start();
      const within = (p: { x: number; z: number }, range: number) => Math.hypot(p.x - x, p.z - z) < range;

      for (const g of ducks) {
        if (!within(g, RANGE.duck)) continue;
        // The family swims in a circle, the ducklings in a row behind the hen.
        const swim = (r: number, lag: number, size: number, seed: number, to: typeof hen) => {
          const a = g.heading - (time * 0.24) / r + lag / r;
          to.put(set(g.x + Math.cos(a) * r, g.y + 0.012 * Math.sin(time * 2.1 + seed * 30), g.z - Math.sin(a) * r, a, size * SIZE.duck, 0.03 * Math.sin(time * 1.9 + seed * 17), 0.05 * Math.sin(time * 2.3 + seed * 11)), seed);
        };
        swim(2.6, 0, 0.95, g.seed, hen);
        swim(4.2, 1 + 3 * g.seed, 1, frac(g.seed + 0.4), drake);
        const young = 3 + Math.floor(g.seed * 3.99);
        for (let k = 0; k < young; k++) swim(2.6 + 0.12 * Math.sin(k * 2.2), 0.75 + 0.42 * k, 0.46, frac(g.seed + k * 0.23), duckling);
      }

      for (const h of herons) if (within(h, RANGE.heron)) heron.put(set(h.x, h.y - 0.02, h.z, h.heading, SIZE.heron), h.seed);

      for (const p of perches) {
        if (!within(p, RANGE.perch)) continue;
        const [roll, pitch] = city ? [0, 0] : [0.05 * Math.sin(time * 0.9 + p.seed * 20), 0.05 * Math.sin(time * 1.1 + p.seed * 9)];
        // Seen going upstream, the river's right bank is on the left: red there, green on the other side.
        perch.put(set(p.x, p.y, p.z, p.heading, 1, pitch, roll), p.seed, city ? undefined : color.set(p.offset < 0 ? 0x9c2b24 : 0x2b6647));
        const top = city ? PILE_TOP : BUOY_TOP;
        const sit = (dx: number, dz: number, seed: number) => {
          // Offset and height turn with the perch.
          const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
          const [lx, lz] = [dx - top * Math.sin(roll), dz + top * Math.sin(pitch)];
          (seed < 0.5 ? drying : perched).put(set(p.x + lx * c + lz * s, p.y + top - 0.01, p.z - lx * s + lz * c, p.heading + seed * 6.28, SIZE.cormorant), seed);
        };
        if (!city) sit(0, 0, p.seed);
        else {
          sit(0, 0.3, p.seed);
          if (p.seed > 0.35) sit(0.3, -0.2, frac(p.seed + 0.5));
        }
      }

      for (const s of strolls) {
        // To the end of the way and back again.
        const lap = (s.start + WALK * time) % (2 * s.line.length);
        const back = lap > s.line.length;
        const d = back ? 2 * s.line.length - lap : lap;
        const p = pointOnLine(s.line, d);
        if (!within(p, RANGE.dog)) continue;
        const sign = back ? -1 : 1;
        const [ux, uz] = [p.dx * sign, p.dz * sign];
        // On the right edge of the way, clear of the cyclists; the dog walks ahead on the far side.
        const [px, pz] = [p.x - uz * 1.7, p.z + ux * 1.7];
        const heading = Math.atan2(ux, uz);
        walker.put(set(px, groundAt(px, pz) + 0.03, pz, heading, 0.95 + 0.1 * s.seed), s.seed, color.set(JACKETS[Math.floor(s.seed * JACKETS.length)]));
        // The lead starts 0.44 m to the dog's left and 1.36 m behind it, at the walker's right hand.
        const [gx, gz] = [px + ux * 1.64 - uz * 0.68, pz + uz * 1.64 + ux * 0.68];
        const y = groundAt(gx, gz);
        dog.put(set(gx, y + 0.02, gz, heading, 1, -Math.atan(groundAt(gx + ux * 0.5, gz + uz * 0.5) - y) * 2 * 0.5), frac(s.seed * 7), color.set(COATS[Math.floor(frac(s.seed * 5) * COATS.length)]));
      }

      for (const g of guests) {
        const [gx, gz] = [g.x + dirX * g.swum, g.z + dirZ * g.swum];
        const ahead = (gx - x) * dirX + (gz - z) * dirZ;
        const near = Math.hypot(gx - x, gz - z);
        const shy = ships.some((s) => Math.hypot(s.x - gx, s.z - gz) < 45);
        // It shows itself ahead of the boat and dives when that gets close; the curious seal comes up again behind it.
        const wanted = near < 90 && !shy && (ahead > 9 || (seals && ahead < -14 && ahead > -45));
        if (wanted !== g.out) {
          g.out = wanted;
          // A beaver slaps the water with its tail as it dives.
          if (near < 40) for (const k of wanted ? [0] : [0, 1, 2]) splash(gx - dirX * 0.4 * k, gz - dirZ * 0.4 * k, wanted ? 0.35 : 0.8);
        }
        g.up += ((wanted ? 1 : 0) - g.up) * (1 - Math.exp(-dt * 5));
        if (near > 200) g.swum = 0;
        if (g.up < 0.03) continue;
        if (!seals && wanted) g.swum = Math.min(25, g.swum + 0.55 * dt);
        g.ring += dt;
        if (near < 35 && g.ring > 0.9) {
          g.ring = 0;
          splash(gx, gz, 0.16);
        }
        const bob = 0.02 * Math.sin(time * 1.6 + g.seed * 9);
        // The seal watches the boat, the beaver swims upstream beside it.
        const heading = seals ? Math.atan2(x - gx, z - gz) + 0.35 * Math.sin(time * 0.5) : Math.atan2(dirX, dirZ) + 0.12 * Math.sin(time * 0.4);
        // High enough for the waves not to wash over its back.
        guest.put(set(gx, g.y + (seals ? 0.14 : 0.12) - 0.7 * (1 - g.up) + bob, gz, heading, 1.25, seals ? 0 : 0.5 * (1 - g.up)), 0);
      }
      for (const h of all) h.done();
    },
  };
}
