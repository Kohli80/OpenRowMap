// All models made in code, for the check in test/models.test.ts and the pictures of `npm run check:models`.
// A new model needs an entry here; the test fails while a function that draws with a Mesher is not reached from here.
import { appendSign } from '../../src/world/signs';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { RoutePath, parseRoute, type LoadedRoute, type RouteFiles } from '../../src/route/route';
import type { Building, BuildingPart, Crossing, Landmark, RouteMeta } from '../../src/route/routeFormat';
import { INTERNATIONAL_TOWERS, appendCrownSydney, appendInternationalTower } from '../../src/world/barangaroo';
import { appendAuroraPlace, appendChifleyTower, appendSydneyTower } from '../../src/world/skyline';
import { MUSEUM_SHIPS } from '../../src/world/museumShips';
import { belfastModel, isBelfast } from '../../src/world/belfast';
import { ferryModel, ferryPlace, landingsModel } from '../../src/world/cableFerry';
import { buildBoat } from '../../src/world/boat';
import { appendBuilding, emptyArrays, wallPaint } from '../../src/world/buildings';
import { buildCrossings } from '../../src/world/crossings';
import { appendLampPost } from '../../src/world/lamps';
import { appendLandmark } from '../../src/world/landmarks';
import { findLofts } from '../../src/world/loft';
import { Mesher } from '../../src/world/mesher';
import { buildParts } from '../../src/world/parts';
import { appendRoofDetails } from '../../src/world/roofDetails';
import { decodeRower } from '../../src/world/rowerFormat';
import { SHADE_LAYER } from '../../src/world/shade';
import { STERN_FLAG } from '../../src/world/shipModels';
import { buildFlag } from '../../src/world/shipFlag';
import { SIGHTS } from '../../src/world/sights';
import { FJORD_KINDS, FJORD_TYPES, HARBOUR_KINDS, HARBOUR_TYPES, SHIP_KINDS, SHIP_TYPES, shipModel, type ShipKind } from '../../src/world/traffic';
import { detailedModels } from '../../src/world/vehicleModels';
import { isWalkieTalkie } from '../../src/world/walkieTalkie';
import { appendWallDetails } from '../../src/world/wallDetails';
import { buildWheels } from '../../src/world/wheel';
import type { Model, Solid } from './inspect';

export const FAMILIES = ['ship', 'landmark', 'city', 'house', 'bridge', 'vehicle'] as const;
export interface Entry {
  name: string;
  family: (typeof FAMILIES)[number];
  build(): Model;
}

const bytes = (file: string): ArrayBuffer => {
  const b = readFileSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const routes = new Map<string, LoadedRoute>();
/** A route as the app loads it, from the files on the disk. */
export function routeFromDisk(id: string): LoadedRoute {
  const known = routes.get(id);
  if (known) return known;
  const dir = `public/routes/${id}`;
  const json = (file?: string) => (file ? JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) : undefined);
  const meta: RouteMeta = json('route.json');
  const data = (file?: string) => (file ? bytes(`${dir}/${file}`) : undefined);
  const files: RouteFiles = {
    path: data(meta.path.file)!,
    terrain: data(meta.terrain.file)!,
    water: data(meta.water.file)!,
    buildings: data(meta.buildings?.file),
    parts: data(meta.parts?.file),
    vegetation: data(meta.vegetation?.file),
    crossings: json(meta.crossings?.file),
    landmarks: json(meta.landmarks?.file),
  };
  const route = parseRoute(meta, files);
  routes.set(id, route);
  return route;
}

function groundOf(route: LoadedRoute): (x: number, z: number) => number {
  const t = route.meta.terrain;
  return (x, z) => {
    const c = Math.min(t.width - 1, Math.max(0, Math.round((x - t.minX) / t.cellSize)));
    const r = Math.min(t.height - 1, Math.max(0, Math.round((z - t.minZ) / t.cellSize)));
    return route.heights[r * t.width + c];
  };
}

const paths = new Map<RoutePath, Array<[number, number]>>();
function fromPath(route: LoadedRoute, x: number, z: number): number {
  let points = paths.get(route.path);
  if (!points) {
    points = [];
    for (let d = 0; d <= route.path.length; d += 25) {
      const p = route.path.poseAt(d);
      points.push([p.x, p.z]);
    }
    paths.set(route.path, points);
  }
  return points.reduce((m, [px, pz]) => Math.min(m, Math.hypot(px - x, pz - z)), Infinity);
}

/** All meshes of an object with their places worked in; faces drawn from both sides are there twice. */
export function solidsOf(object: THREE.Object3D): Solid[] {
  object.updateMatrixWorld(true);
  const out: Solid[] = [];
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.layers.mask === 1 << SHADE_LAYER) return;
    const g = o.geometry as THREE.BufferGeometry;
    const position = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const color = g.getAttribute('color');
    const place = o.matrixWorld;
    const turn = new THREE.Matrix3().getNormalMatrix(place);
    const v = new THREE.Vector3();
    const s = { positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] };
    for (let i = 0; i < position.count; i++) {
      s.positions.push(...v.fromBufferAttribute(position, i).applyMatrix4(place).toArray());
      s.normals.push(...v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray());
      s.colors.push(...(color ? [color.getX(i), color.getY(i), color.getZ(i)] : [0.6, 0.6, 0.6]));
    }
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: position.count }, (_, i) => i);
    for (const i of index) s.indices.push(i);
    out.push(s);
    if ((o.material as THREE.Material).side !== THREE.DoubleSide) return;
    const back: number[] = [];
    for (let i = 0; i < index.length; i += 3) back.push(index[i], index[i + 2], index[i + 1]);
    out.push({ ...s, normals: s.normals.map((n) => -n), indices: back });
  });
  return out;
}

function ships(): Entry[] {
  // As close as the lanes bring them.
  const near = (kind: ShipKind | 'explorer') => {
    if (kind === 'explorer') return 150;
    const t = { ...SHIP_TYPES, ...FJORD_TYPES, ...HARBOUR_TYPES }[kind];
    return Math.min(Math.abs(t.lane), Math.abs(t.bridgeLane)) - t.beam / 2 - 1;
  };
  const ship = (name: string, meshes: () => Solid[], from: number): Entry => ({ name, family: 'ship', build: () => ({ name, meshes: meshes(), ground: 0, from, level: true }) });
  return [
    ...[...SHIP_KINDS, ...FJORD_KINDS, ...HARBOUR_KINDS, 'explorer' as const].map((kind) =>
      ship(kind, () => {
        const m: Solid[] = [shipModel(kind)];
        if (kind === 'barge' || kind === 'cruiser') {
          const flag = buildFlag(STERN_FLAG[kind](SHIP_TYPES[kind].length), new THREE.MeshBasicMaterial());
          flag.update(1);
          m.push(...solidsOf(flag.mesh));
        }
        return m;
      }, near(kind)),
    ),
    ship('cruiser for low bridges', () => [shipModel('cruiser', true)], near('cruiser')),
    ship('Ottensheim ferry', () => [ferryModel()], 25),
    { name: 'Ottensheim ferry landings', family: 'ship', build: () => {
      const route = routeFromDisk('linz-ottensheim');
      const at = groundOf(route);
      const ground = (u: number, v: number) => at(...ferryPlace(u, v));
      return { name: 'Ottensheim ferry landings', meshes: [landingsModel(ground, 252.6)], ground: 0, from: 25, land: (u: number, v: number) => ground(u, v) - 252.6 };
    } },
    ship('HMS Belfast', () => [belfastModel()], 40),
    ...MUSEUM_SHIPS.map((s) => ship(s.name, () => [s.model()], 40)),
    ship('rowing boat', () => solidsOf(buildBoat(decodeRower(bytes('public/models/rower.bin'))).group), 3),
  ];
}

const middle = (ring: ArrayLike<number>): [number, number] => {
  let [x, z] = [0, 0];
  for (let i = 0; i < ring.length; i += 2) [x, z] = [x + ring[i], z + ring[i + 1]];
  return [(x * 2) / ring.length, (z * 2) / ring.length];
};

function landmarks(id: string): Entry[] {
  const route = routeFromDisk(id);
  return route.landmarks.map((l: Landmark, i): Entry => {
    const name = `${i} ${l.name ?? l.kind}`;
    return {
      name,
      family: 'landmark',
      build() {
        const m = Array.from({ length: 6 }, () => new Mesher());
        appendLandmark(l, m[0], m[1], m[2], m[3], m[4], m[5]);
        return { name, meshes: m, ground: l.base, from: Math.max(20, fromPath(route, ...middle(l.rings[0].flat()))) };
      },
    };
  });
}

/** Extent of a part: from x, z to x, z. */
const extent = (p: BuildingPart) => {
  let e = [Infinity, Infinity, -Infinity, -Infinity];
  const r = p.rings[0];
  for (let i = 0; i < r.length; i += 2) e = [Math.min(e[0], r[i]), Math.min(e[1], r[i + 1]), Math.max(e[2], r[i]), Math.max(e[3], r[i + 1])];
  return e;
};

/** Parts of the map that make one building: those that touch each other, starting at a place; a neighbour cut off by `reach` would hang free. */
function around(parts: readonly BuildingPart[], x: number, z: number, reach: number): BuildingPart[] {
  const near = parts.map((p) => ({ p, e: extent(p) })).filter(({ e }) => e[0] > x - reach && e[2] < x + reach && e[1] > z - reach && e[3] < z + reach);
  const found = near.filter(({ e }) => e[0] <= x + 3 && e[2] >= x - 3 && e[1] <= z + 3 && e[3] >= z - 3);
  const rest = new Set(near.filter((n) => !found.includes(n)));
  for (let i = 0; i < found.length; i++) {
    const a = found[i].e;
    for (const n of rest) {
      if (n.e[0] > a[2] + 0.1 || n.e[2] < a[0] - 0.1 || n.e[1] > a[3] + 0.1 || n.e[3] < a[1] - 0.1) continue;
      found.push(n);
      rest.delete(n);
    }
  }
  return found.map((n) => n.p);
}

/** Where the parts come out of the ground or the water; many of them begin below it. */
function footOf(route: LoadedRoute, parts: readonly BuildingPart[]): number {
  const land = groundOf(route);
  let [foot, low] = [Infinity, Infinity];
  for (const p of parts) {
    foot = Math.min(foot, p.bottom);
    for (let i = 0; i < p.rings[0].length; i += 2) low = Math.min(low, land(p.rings[0][i], p.rings[0][i + 1]));
  }
  return Math.max(foot, low, route.path.poseAt(0).y);
}

function draw(steps: ReturnType<typeof buildParts>): THREE.Group {
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value.group;
  }
}

/** The clocks and letters on buildings of London, each on a piece of wall. */
function signs(): Entry[] {
  return (['clock', 'oxo'] as const).map((kind): Entry => {
    const name = `sign ${kind}`;
    return {
      name,
      family: 'city',
      build: () => {
        const m = new Mesher();
        const s = routeFromDisk('london-thames').meta.signs!.find((q) => q.kind === kind)!;
        appendSign(m, s);
        m.box(s.x - s.nx * 0.5, s.z - s.nz * 0.5, s.nx, s.nz, 1, 8 * s.radius, s.y - 5 * s.radius, s.y + 5 * s.radius, new THREE.Color(0xb0a890));
        return { name, meshes: solidsOf(new THREE.Mesh(m.geometry())), ground: s.y - 5 * s.radius, from: 100 };
      },
    };
  });
}

/** Buildings of London put together from the map that stand out; of the others some of every shape are checked, see `partShapes`. */
const PLACES: Array<[string, number, number, number]> = [
  ...SIGHTS['london-thames'].filter((s) => s.name !== 'London Eye' && s.name !== 'HMS Belfast').map((s): [string, number, number, number] => [s.name, s.x, s.z, s.name === '22 Bishopsgate' ? 60 : 90]),
  ['20 Fenchurch Street', 1140.65, -754.15, 45],
  ['30 St Mary Axe', 1362.8, -1110.4, 45],
];

function city(): Entry[] {
  const london = routeFromDisk('london-thames');
  const fjord = routeFromDisk('geirangerfjord');
  const model = (name: string, route: LoadedRoute, parts: BuildingPart[]): Model => ({
    name,
    meshes: solidsOf(draw(buildParts({ parts }))),
    ground: footOf(route, parts),
    land: groundOf(route),
    from: Math.max(20, parts.reduce((d, p) => Math.min(d, fromPath(route, ...middle(p.rings[0]))), Infinity)),
  });
  const out: Entry[] = PLACES.map(([name, x, z, reach]) => ({ name, family: 'city', build: () => model(name, london, around(london.parts, x, z, reach)) }));
  out.push({ name: 'London Eye', family: 'city', build: () => ({ name: 'London Eye', meshes: solidsOf(buildWheels(london)!), ground: london.meta.wheels![0].ground, from: 60 }) });
  out.push({ name: 'Sydney Opera House', family: 'city', build: () => ({ name: 'Sydney Opera House', meshes: solidsOf(draw(buildParts({ parts: routeFromDisk('sydney-harbour').parts.slice(0, 0), meta: { models: ['operaHouse'] } }))), ground: 3, from: 95 }) });
  const tower = (name: string, append: (glass: Mesher, plain: Mesher, windows: Mesher) => void, from = 90) =>
    out.push({ name, family: 'city', build: () => {
      const [glass, plain, windows] = [new Mesher(), new Mesher(), new Mesher()];
      append(glass, plain, windows);
      return { name, meshes: [glass, plain, windows], ground: 3, from };
    } });
  for (const t of INTERNATIONAL_TOWERS) tower(t.name, (glass, plain) => appendInternationalTower(t, glass, plain));
  tower('Crown Sydney', appendCrownSydney);
  tower('Sydney Tower', (_, plain) => appendSydneyTower(plain), 700);
  tower('Chifley Tower', (glass, plain, windows) => appendChifleyTower(glass, windows, plain), 500);
  tower('Aurora Place', appendAuroraPlace, 450);
  // The village at the end of the fjord, house by house.
  const left = new Set(fjord.parts);
  let n = 0;
  while (left.size) {
    const [first] = left;
    const [x, z] = middle(first.rings[0]);
    const parts = [...new Set([first, ...around([...left], x, z, 150)])];
    for (const p of parts) left.delete(p);
    const name = `Geiranger ${n++}`;
    if (parts.length > 2) out.push({ name, family: 'city', build: () => model(name, fjord, parts) });
  }
  return out;
}

/** Parts of London on their own: some of every shape of roof and kind of wall. */
function partShapes(): Entry[] {
  const london = routeFromDisk('london-thames');
  const count = new Map<string, number>();
  const out: Entry[] = findLofts(london.parts.filter((p) => !isBelfast(p) && !isWalkieTalkie(p)))
    .filter((_, i) => i % 6 === 0)
    .map((l, i) => {
      const name = `tower of slices ${i}`;
      const parts = [...l.parts, ...l.fillers];
      return { name, family: 'city', build: () => ({ name, meshes: solidsOf(draw(buildParts({ parts }))), ground: Math.min(...parts.map((p) => p.bottom)), from: Math.max(20, fromPath(london, ...middle(l.parts[0].rings[0]))) }) };
    });
  for (const [i, p] of london.parts.entries()) {
    const key = `${p.roof} ${p.surface}${p.rings.length > 1 ? ' with a yard' : ''}`;
    const n = count.get(key) ?? 0;
    const name = `part ${i}, ${key}`;
    if (n >= 3 || p.top - p.bottom < 2 || isBelfast(p) || isWalkieTalkie(p)) continue;
    count.set(key, n + 1);
    out.push({ name, family: 'city', build: () => ({ name, meshes: solidsOf(draw(buildParts({ parts: [p] }))), ground: p.bottom, from: Math.max(20, fromPath(london, ...middle(p.rings[0]))) }) });
  }
  return out;
}

export function houseModel(name: string, b: Building, route: LoadedRoute): Model {
  const a = emptyArrays();
  appendBuilding(b, wallPaint(b), a);
  const details = new Mesher();
  appendRoofDetails(b, details, wallPaint(b));
  appendWallDetails(b, details, wallPaint(b), () => 0);
  const roof = new THREE.Color(0x8a4b3a);
  return {
    name,
    meshes: [
      { positions: a.wallPositions, normals: a.wallNormals, colors: a.wallColors, indices: a.wallIndices },
      { positions: a.roofPositions, normals: a.roofNormals, colors: a.roofPositions.map((_, i) => [roof.r, roof.g, roof.b][i % 3]), indices: a.roofIndices },
      details,
    ],
    ground: b.base,
    from: Math.max(20, fromPath(route, ...middle(b.rings[0]))),
  };
}

/** Houses near the river: of each route some of every shape of roof and use. */
function houses(): Entry[] {
  const out: Entry[] = [];
  for (const id of ['linz-ottensheim', 'london-thames', 'geirangerfjord']) {
    const route = routeFromDisk(id);
    const count = new Map<string, number>();
    for (const [i, b] of route.buildings.entries()) {
      const key = `${b.roof} ${b.kind}${b.rings.length > 1 ? ' with a yard' : ''}`;
      const n = count.get(key) ?? 0;
      if (n >= 4 || fromPath(route, ...middle(b.rings[0])) > 220) continue;
      count.set(key, n + 1);
      const name = `${id.split('-')[0]} house ${i}, ${key}`;
      out.push({ name, family: 'house', build: () => houseModel(name, b, route) });
    }
  }
  return out;
}

function bridges(id: string): Entry[] {
  const route = routeFromDisk(id);
  const groups = new Map<string, Crossing[]>();
  route.crossings.forEach((c, i) => {
    const key = c.group && c.style ? c.group : c.name && c.style ? c.name : String(i);
    groups.set(key, [...(groups.get(key) ?? []), c]);
  });
  return [...groups].map(([key, crossings]): Entry => {
    const known = crossings.find((c) => c.name)?.name;
    const name = `${id.split('-')[0]} bridge ${known ?? ''} ${key === known ? '' : key}`.replace(/ +/g, ' ').trim();
    return { name, family: 'bridge', build: () => ({ name, meshes: solidsOf(buildCrossings({ ...route, crossings }, groundOf(route))), ground: crossings[0].waterLevel, land: groundOf(route), from: 5, below: crossings.some((c) => c.kind === 'bridge') }) };
  });
}

/** Styles that no route uses at the moment, on a straight bridge over a river 200 m wide. */
function spareBridges(): Entry[] {
  const points = Array.from({ length: 31 }, (_, i): [number, number] => [i * 10 - 150, 0]);
  return [0, 1].map((mast): Entry => {
    const name = `spare bridge, cables from ${mast ? 'a mast' : 'pylons'}`;
    const c: Crossing = { kind: 'bridge', name, style: 'cableStayed', params: { pylon: 60, cables: 8, mast }, points, heights: points.map(() => 12), width: 16, waterLevel: 0 };
    const ground = (x: number) => (Math.abs(x) < 100 ? -4 : 3);
    const route = { ...routeFromDisk('linz-ottensheim'), crossings: [c] };
    return { name, family: 'bridge', build: () => ({ name, meshes: solidsOf(buildCrossings(route, ground)), ground: 0, from: 5, below: true }) };
  });
}

function vehicles(): Entry[] {
  return (['car', 'van', 'bus', 'doubleDecker', 'lorry'] as const).flatMap((kind) =>
    [false, true].flatMap((london) =>
      detailedModels(kind, london).map((m, i): Entry => {
        const name = `${kind} ${i} ${london ? 'London' : 'Linz'}`;
        return { name, family: 'vehicle', build: () => ({ name, meshes: [m], ground: 0, from: 20, level: true }) };
      }),
    ),
  );
}

/** Posts of street lamps with one and two arms (add-night-mode). */
function lampPosts(): Entry[] {
  return ([1, 2] as const).map((arms): Entry => {
    const name = `lamp post, ${arms === 1 ? 'one arm' : 'two arms'}`;
    return { name, family: 'bridge', build: () => {
      const m = new Mesher();
      appendLampPost(m, [0, -0.2, 0], 7.5, 1, 0, arms === 1 ? 1.6 : 0.9, arms);
      return { name, meshes: solidsOf(new THREE.Mesh(m.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }))), ground: 0, from: 4 };
    } };
  });
}

export function catalogue(): Entry[] {
  return [...ships(), ...landmarks('linz-ottensheim'), ...city(), ...signs(), ...partShapes(), ...houses(), ...bridges('linz-ottensheim'), ...bridges('london-thames'), ...bridges('sydney-harbour'), ...spareBridges(), ...lampPosts(), ...vehicles()];
}
