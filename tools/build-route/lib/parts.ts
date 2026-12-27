// Building parts after the OSM Simple 3D Buildings scheme (add-london-test-route).
import { minAreaRect } from '../../../src/route/footprint.ts';
import { PART_ROOFS, type BuildingPart, type PartRoof, type PartSurface } from '../../../src/route/routeFormat.ts';
import { parseColour, parseMetres } from './buildings.ts';
import type { Vec2 } from './geo.ts';

/** Metres per storey in a city centre with many offices. */
export const CITY_LEVEL = 3.4;

/** Terraced concrete buildings: parts higher than this are plain, metres. */
const STRATA_TOP = 24;

const MATERIALS: Record<string, number> = {
  glass: 0x86a0b0, stone: 0xcbc1aa, sandstone: 0xd0b98a, limestone: 0xd8d0bc, brick: 0x887269, concrete: 0xb5b1a8, plaster: 0xe2dccf,
  wood: 0x8a6a48, timber_framed: 0xe6dcc6, timber_framing: 0xe6dcc6, metal: 0xa8adb0, steel: 0xa8adb0, iron: 0x6f7274, copper: 0x7f9a8d, masonry: 0xbfb49c,
};
const ROOF_MATERIALS: Record<string, number> = {
  slate: 0x596068, tile: 0x8d5b45, roof_tiles: 0x8d5b45, copper: 0x84a093, metal: 0x9aa1a5, lead: 0x868c90, glass: 0x7f98a6, concrete: 0xa5a29a,
  stone: 0xbdb39d, gold: 0xd9b24a, gravel: 0x9d978a, tar_paper: 0x5d5d5b, thatch: 0x9a835a, wood: 0x8a6a48, zinc: 0x90989c, grass: 0x6d8a4c,
};
/** CSS colour words as mappers mean them on buildings: "brown" is brick, not pure CSS brown. */
const WORDS: Record<string, number> = {
  brown: 0x8b6a50, lightbrown: 0xb39878, darkbrown: 0x5e4636, white: 0xe8e6df, black: 0x33363a, red: 0x9c5444, green: 0x5d7f6a, blue: 0x5a7f9c, gold: 0xd9b24a, yellow: 0xd8bf7a,
};

export function cityColour(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const c = WORDS[value.trim().toLowerCase().replace(/[\s_-]/g, '')] ?? parseColour(value);
  return c === undefined ? undefined : weathered(c);
}

/** Tagged colours are often purer than real walls; the light and tone mapping would push them further. */
export function weathered(c: number): number {
  const rgb = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const grey = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
  return rgb.reduce((out, v) => (out << 8) | Math.round((grey + (v - grey) * 0.65) * 0.86 + 34), 0);
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** A `roof:direction` value in degrees, from a number or a compass point. */
export function parseDirection(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const i = COMPASS.indexOf(value.trim().toUpperCase());
  if (i >= 0) return i * 22.5;
  const n = Number(value);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : undefined;
}

const ROOF_ALIASES: Record<string, PartRoof> = {
  cone: 'pyramidal', onion: 'dome', gambrel: 'gabled', 'half-hipped': 'gabled', saltbox: 'gabled', quadruple_saltbox: 'pyramidal', shed: 'skillion', barrel: 'round',
};

export interface PartContext {
  /** Tags of the building the part belongs to; colours, materials and levels are inherited from it. */
  parent: Record<string, string>;
  /** Ground height, metres above sea level. */
  ground: number;
  /** Where walls starting at the ground end below it, metres above sea level; default 1.5 m under the ground. */
  footing?: number;
  /** How large walls look: 'auto' chooses windows or glass, the others are forced for the whole building. */
  look: 'auto' | 'plain' | 'gothic' | 'classic' | 'palace' | 'strata';
}

/** Total height above the ground, from the height or the levels, or undefined. */
export function taggedHeight(tags: Record<string, string>): number | undefined {
  const h = parseMetres(tags.height);
  if (h !== undefined) return h;
  const levels = parseMetres(tags['building:levels']);
  if (levels === undefined) return undefined;
  return levels * CITY_LEVEL + (parseMetres(tags['roof:height']) ?? (parseMetres(tags['roof:levels']) ?? 0) * 2.8);
}

/** Turns the tags and rings of a part into a drawable part, or undefined if nothing of it is above ground. */
export function makePart(tags: Record<string, string>, rings: Vec2[][], c: PartContext): BuildingPart | undefined {
  const height = taggedHeight(tags) ?? taggedHeight(c.parent) ?? 12;
  const minHeight = parseMetres(tags.min_height) ?? (parseMetres(tags['building:min_level']) ?? 0) * CITY_LEVEL;
  if (height - minHeight < 0.05) return undefined;
  const flat = rings[0].flatMap((p) => [p.x, p.z]);
  const rect = minAreaRect(flat);
  const shape = tags['roof:shape'] ?? 'flat';
  let roof: PartRoof = ROOF_ALIASES[shape] ?? ((PART_ROOFS as readonly string[]).includes(shape) ? (shape as PartRoof) : 'flat');
  let roofHeight = 0;
  let direction = -1;
  if (roof !== 'flat') {
    const half = roof === 'skillion' ? rect.halfWidth * 0.5 : roof === 'gabled' || roof === 'hipped' || roof === 'mansard' ? Math.min(6, rect.halfWidth * 0.7) : rect.halfWidth;
    const levels = parseMetres(tags['roof:levels']);
    roofHeight = Math.min(height - minHeight, parseMetres(tags['roof:height']) ?? (levels !== undefined ? levels * 2.8 : half));
    direction = parseDirection(tags['roof:direction']) ?? -1;
    if (direction < 0 && (roof === 'gabled' || roof === 'round')) {
      // The ridge follows the longer side, or the shorter one with roof:orientation=across.
      let [nx, nz] = [-rect.uz, rect.ux];
      if (tags['roof:orientation'] === 'across') [nx, nz] = [rect.ux, rect.uz];
      direction = ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360;
    }
    if (roofHeight < 0.05) roof = 'flat';
  }
  const material = tags['building:material'] ?? (tags['building:colour'] ? undefined : c.parent['building:material']);
  const wall = cityColour(tags['building:colour']) ?? (material ? MATERIALS[material.split(';')[0]] : undefined) ?? cityColour(c.parent['building:colour']) ?? 0xcfc8b8;
  const roofColor =
    cityColour(tags['roof:colour']) ?? ROOF_MATERIALS[tags['roof:material'] ?? ''] ?? (material === 'glass' ? 0x7f98a6 : roof === 'flat' ? 0xa8a59c : 0x6a7075);
  let longest = 0;
  rings[0].forEach((p, i) => {
    const q = rings[0][(i + 1) % rings[0].length];
    longest = Math.max(longest, Math.hypot(p.x - q.x, p.z - q.z));
  });
  const wallHeight = height - minHeight - roofHeight;
  let surface: PartSurface = 'plain';
  if (c.look !== 'plain' && tags.window !== 'no') {
    const big = wallHeight >= 4.5 && longest >= 4;
    if (material === 'glass') surface = 'glass';
    else if (c.look === 'gothic') surface = wallHeight >= 6 && longest >= 3.4 ? 'gothic' : 'plain';
    else if (c.look === 'palace') surface = wallHeight >= 9 && longest >= 3.8 ? 'palace' : 'plain';
    // The high towers over a stage have no windows.
    else if (c.look === 'strata') surface = wallHeight >= 4 && height <= STRATA_TOP && longest >= 4 ? 'strata' : 'plain';
    else if (c.look === 'classic') surface = wallHeight >= 14 && longest >= 5.5 ? 'classic' : 'plain';
    else if (big) surface = 'windows';
  }
  const round = (v: number, f: number) => Math.round(v * f) / f;
  return {
    bottom: round(minHeight > 0 ? c.ground + minHeight : (c.footing ?? c.ground - 1.5), 100),
    top: round(c.ground + height, 100),
    roof,
    roofHeight: round(roofHeight, 100),
    direction: round(direction, 10),
    surface,
    wallColor: wall,
    roofColor,
    rings: rings.map((r) => new Float32Array(r.flatMap((p) => [round(p.x, 100), round(p.z, 100)]))),
  };
}

const SHIPS = new Set(['ship', 'boat', 'houseboat']);
export const afloat = (tags: Record<string, string>): boolean => SHIPS.has(tags.building) || tags.man_made === 'ship';

/** Moored ships and pontoons, which are mapped as bare outlines: a hull with a deckhouse, or a low pier with a roof. */
export function floating(tags: Record<string, string>, rings: Vec2[][], water: number): BuildingPart[] {
  const r = minAreaRect(rings[0].flatMap((p) => [p.x, p.z]));
  const ship = afloat(tags);
  const scale = Math.min(1, r.halfLength / 30);
  const shrunk = (along: number, across: number): Vec2[][] => [
    rings[0].map((p) => {
      const [dx, dz] = [p.x - r.cx, p.z - r.cz];
      const u = (dx * r.ux + dz * r.uz) * along;
      const v = (-dx * r.uz + dz * r.ux) * across;
      return { x: r.cx + u * r.ux - v * r.uz, z: r.cz + u * r.uz + v * r.ux };
    }),
  ];
  const part = (outline: Vec2[][], from: number, to: number, wall: string, roof: string): BuildingPart | undefined =>
    makePart({ height: String(to), min_height: String(from), 'building:colour': wall, 'roof:colour': roof, window: to - from > 2 && from > 1 ? 'yes' : 'no' }, outline, { parent: {}, ground: water, look: 'auto', footing: water - 1.5 });
  const list = ship
    ? [
        part(rings, 0, 1 + 1.8 * scale, tags['building:colour'] ?? '#3a4046', '#a08c70'),
        part(shrunk(0.66, 0.68), 1 + 1.8 * scale, 2.6 + 3.4 * scale, '#e6e4dc', '#c9c8c2'),
        ...(r.halfLength > 15 ? [part(shrunk(0.3, 0.5), 6, 8.4, '#e6e4dc', '#b9bab6'), part(shrunk(0.06, 0.28), 8.4, 11.5, '#c9a24a', '#3a4046')] : []),
      ]
    : [part(rings, 0, 1, '#7d8184', '#9b9a94'), part(shrunk(0.8, 0.7), 1, 3.8, '#aab2b6', '#d5d8d8')];
  return list.filter((p) => p !== undefined);
}

/** Plates on the four walls of a tower, such as the dials of a clock. */
export interface Plates {
  /** The middle of the tower on the local plane, x east and z south, and how far around it the parts are looked for. */
  middle: [x: number, z: number];
  within: number;
  /** Direction that one of the walls faces. */
  facing: [x: number, z: number];
  /** Parts that stand higher than this above the sea, metres. */
  above: number;
  /** Which parts, by colour of the wall and shape of the roof, are moved outwards by how many metres. */
  move: Array<{ color: string; roof?: PartRoof; out: number }>;
}

/** Moves thin plates away from each other, so that each lies clearly in front of the one behind it. Changes the parts. */
export function movePlates(parts: BuildingPart[], { middle, within, facing: [fx, fz], above, move }: Plates): void {
  const walls = [[fx, fz], [-fz, fx], [-fx, -fz], [fz, -fx]];
  for (const p of parts) {
    if (p.bottom < above) continue;
    const r = p.rings[0];
    let [x, z] = [-middle[0], -middle[1]];
    for (let i = 0; i < r.length; i += 2) [x, z] = [x + (r[i] * 2) / r.length, z + (r[i + 1] * 2) / r.length];
    if (Math.hypot(x, z) > within) continue;
    const m = move.find((q) => parseInt(q.color.slice(1), 16) === p.wallColor && (!q.roof || q.roof === p.roof));
    if (!m) continue;
    const [nx, nz] = walls.reduce((a, b) => (b[0] * x + b[1] * z > a[0] * x + a[1] * z ? b : a));
    p.rings = p.rings.map((ring) => ring.map((v, i) => Math.round((v + (i % 2 ? nz : nx) * m.out) * 100) / 100));
  }
}
