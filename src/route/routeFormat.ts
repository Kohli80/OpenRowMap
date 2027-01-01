// Route asset format, shared by the build script (tools/build-route) and the app.
// Keep this file free of imports so Node can load it directly from the build script.

/** Values per path sample in path.bin: x, z, cumulative distance, water level (all Float32). */
export const PATH_STRIDE = 4;

export interface RoutePoint {
  label: string;
  lat: number;
  lon: number;
}

/**
 * route.json. Coordinates are metres on a local plane around `origin`:
 * x = east, z = south, y = up (metres above sea level).
 */
export interface RouteMeta {
  version: number;
  id: string;
  name: string;
  /** Route length in metres along the path. */
  length: number;
  start: RoutePoint;
  end: RoutePoint;
  origin: { lat: number; lon: number };
  path: {
    file: string;
    /** Number of samples; each has PATH_STRIDE Float32 values. */
    samples: number;
    /** Spacing between samples in metres. */
    spacing: number;
  };
  terrain: {
    file: string;
    /** Grid vertices along x and z. Heights are Uint16, row-major (z rows, x columns). */
    width: number;
    height: number;
    cellSize: number;
    minX: number;
    minZ: number;
    /** height = value * heightScale + heightOffset */
    heightScale: number;
    heightOffset: number;
    minHeight: number;
    maxHeight: number;
  };
  water: {
    file: string;
    /** Float32 x, y, z per vertex, followed by Uint32 triangle indices. */
    vertexCount: number;
    indexCount: number;
  };
  /** Orthophoto imagery (design R1). */
  ortho: OrthoMeta;
  /** Building footprints; absent if the route has none. */
  /** `roofs` are roof colours in the order of the file, for routes whose aerial picture is too coarse to show roofs. */
  buildings?: { file: string; count: number; roofs?: number[] };
  /** Forest/wood mask; absent if the route has none. */
  vegetation?: VegetationMeta;
  /** Bridges, weirs and dams across the route water; absent if the route has none. */
  crossings?: { file: string };
  /** Landmark buildings and churches (add-linz-landmarks L4); absent if the route has none. */
  landmarks?: { file: string; count: number };
  /** Building parts with their own roof and surface, for detailed 3D models (add-london-test-route); absent if the route has none. */
  parts?: { file: string; count: number };
  /** Observation wheels, drawn with their own model. */
  wheels?: Wheel[];
  /** Clocks and the like on the walls of single buildings. */
  signs?: Sign[];
  /**
   * River banks: 'natural' (default) with stones and reeds, 'quay' with vertical walls up to `top` metres above sea level,
   * 'rock' for a fjord: bare rock at the water, mountains around and still water.
   */
  banks?: { kind: 'natural' } | { kind: 'quay'; top: number } | { kind: 'rock' };
  /** Waterfalls (add-geirangerfjord-route); absent if the route has none. */
  falls?: { file: string; count: number };
  /** Ships that lie still, at anchor or at a pier. */
  moored?: MooredShip[];
  /** Colours of the deep and the shallow water, replacing the defaults. */
  waterColors?: [deep: number, shallow: number];
  /** Lanes of the ships, replacing the defaults; null leaves a kind out. The last six kinds sail only where they are named. */
  ships?: Partial<Record<'barge' | 'cruiser' | 'motorboat' | 'liner' | 'coaster' | 'ferry' | 'catamaran' | 'rib' | 'harbourFerry', { lane: number; bridgeLane: number; dir?: 1 | -1; low?: boolean } | null>>;
  /** Ships turn back this far before the end of the route, metres, instead of the usual 450. */
  shipMargin?: number;
  /** Where the route begins in a bay: ships bound for its start leave the path at this distance and sail on along these points [x, z], out of sight. */
  shipsLeave?: { at: number; points: Array<[number, number]> };
  /** Cycle paths near the river as lines of [x, z] points; absent if the route has none. */
  cyclePaths?: { file: string; count: number };
  /** Streets along both banks (add-riverside-streets); absent if the route has none. */
  streets?: { file: string; count: number };
  /** Trees and shrubs from laser scan data, one file per chunk (add-realistic-vegetation V5); absent if the route has none. */
  trees?: TreesMeta;
  /** Buildings with a model of their own, which the parts do not contain. */
  models?: Array<'operaHouse' | 'museumShips' | 'barangaroo' | 'skyline'>;
  /** City traffic on the left; 'left' without the red buses and black cabs of London. */
  vehicles?: 'left';
  /** Compass direction of the sun, degrees, for places south of the equator; default SUN_AZIMUTH_DEG. */
  sunAzimuth?: number;
  attribution: string[];
}

/** A waterfall or a steep stream, from top to bottom. Its height follows from the terrain and the fall of the water. */
export interface Fall {
  name?: string;
  /** Metres. */
  width: number;
  points: Array<[number, number]>;
}

export interface MooredShip {
  /** 'explorer' is a second cruise ship in other colours. */
  kind: 'liner' | 'explorer' | 'coaster' | 'ferry' | 'catamaran' | 'rib' | 'motorboat' | 'harbourFerry';
  x: number;
  z: number;
  /** Compass direction of the bow. */
  bearing: number;
}

/** A clock face, or the openings in the shape of O, X and O on the OXO Tower, on a wall that looks along (nx, nz). */
export interface Sign {
  kind: 'clock' | 'oxo';
  /** Its middle on the wall, y in metres above sea level. */
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  radius: number;
}

/** An observation wheel standing on one side; (ux, uz) is the unit direction along its plane. */
export interface Wheel {
  x: number;
  z: number;
  ux: number;
  uz: number;
  /** Which side of the plane the legs stand on: 1 is right of (ux, uz) seen from above, -1 left. */
  land: 1 | -1;
  /** Metres above sea level. */
  ground: number;
  /** Height of the hub above the ground, radius of the rim, distance of the feet from the plane and from the middle. */
  hub: number;
  radius: number;
  reach: number;
  stance: number;
  capsules: number;
}

export const ROUTE_FORMAT_VERSION = 5;

export interface TreesMeta {
  /** File name pattern; `{row}` and `{col}` are replaced by the chunk indices. */
  pattern: string;
  /** Chunk edge in metres; chunks start at the terrain origin like the detail imagery. */
  size: number;
  /** Chunks that have a tree file, as [row, col]. */
  chunks: Array<[number, number]>;
  count: number;
  shrubs: number;
}

export interface TreeRecord {
  /** Local position of the apex (base for the runtime: it stands on the terrain). */
  x: number;
  z: number;
  height: number;
  crownRadius: number;
  /** Photo colour, 0-255. */
  r: number;
  g: number;
  b: number;
  conifer: boolean;
}

export interface ShrubRecord {
  x: number;
  z: number;
  height: number;
  radius: number;
  /** Photo luma under the shrub, 0-255. */
  shade: number;
}

const TREE_BYTES = 10;
const SHRUB_BYTES = 7;
/** Position step: 2 cm, so a uint16 covers 1,310 m (more than a 1,280 m chunk). */
const POS_STEP = 0.02;

export function treeFile(meta: TreesMeta, row: number, col: number): string {
  return meta.pattern.replace('{row}', String(row)).replace('{col}', String(col));
}

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const clampWord = (v: number) => Math.max(0, Math.min(65535, Math.round(v)));

/** Encodes one chunk; positions are stored relative to the chunk corner (x0, z0). */
export function encodeTreeChunk(trees: TreeRecord[], shrubs: ShrubRecord[], x0: number, z0: number): Uint8Array {
  const out = new Uint8Array(8 + trees.length * TREE_BYTES + shrubs.length * SHRUB_BYTES);
  const view = new DataView(out.buffer);
  view.setUint32(0, trees.length, true);
  view.setUint32(4, shrubs.length, true);
  let o = 8;
  for (const t of trees) {
    view.setUint16(o, clampWord((t.x - x0) / POS_STEP), true);
    view.setUint16(o + 2, clampWord((t.z - z0) / POS_STEP), true);
    out[o + 4] = clampByte(t.height / 0.25);
    out[o + 5] = clampByte(t.crownRadius / 0.05);
    out[o + 6] = clampByte(t.r);
    out[o + 7] = clampByte(t.g);
    out[o + 8] = clampByte(t.b);
    out[o + 9] = t.conifer ? 1 : 0;
    o += TREE_BYTES;
  }
  for (const s of shrubs) {
    view.setUint16(o, clampWord((s.x - x0) / POS_STEP), true);
    view.setUint16(o + 2, clampWord((s.z - z0) / POS_STEP), true);
    out[o + 4] = clampByte(s.height / 0.05);
    out[o + 5] = clampByte(s.radius / 0.05);
    out[o + 6] = clampByte(s.shade);
    o += SHRUB_BYTES;
  }
  return out;
}

export function decodeTreeChunk(data: Uint8Array, x0: number, z0: number): { trees: TreeRecord[]; shrubs: ShrubRecord[] } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.byteLength < 8) throw new Error('tree chunk too short');
  const nt = view.getUint32(0, true);
  const ns = view.getUint32(4, true);
  if (data.byteLength !== 8 + nt * TREE_BYTES + ns * SHRUB_BYTES) throw new Error('tree chunk size does not match its counts');
  const trees: TreeRecord[] = [];
  const shrubs: ShrubRecord[] = [];
  let o = 8;
  for (let i = 0; i < nt; i++, o += TREE_BYTES) {
    trees.push({
      x: x0 + view.getUint16(o, true) * POS_STEP,
      z: z0 + view.getUint16(o + 2, true) * POS_STEP,
      height: data[o + 4] * 0.25,
      crownRadius: data[o + 5] * 0.05,
      r: data[o + 6],
      g: data[o + 7],
      b: data[o + 8],
      conifer: data[o + 9] === 1,
    });
  }
  for (let i = 0; i < ns; i++, o += SHRUB_BYTES) {
    shrubs.push({
      x: x0 + view.getUint16(o, true) * POS_STEP,
      z: z0 + view.getUint16(o + 2, true) * POS_STEP,
      height: data[o + 4] * 0.05,
      radius: data[o + 5] * 0.05,
      shade: data[o + 6],
    });
  }
  return { trees, shrubs };
}

/**
 * Imagery on the local plane. The base image covers [minX, minX + sizeX] × [minZ, minZ + sizeZ];
 * detail images cover square chunks of `chunk.size` metres starting at the terrain origin.
 */
export interface OrthoMeta {
  minX: number;
  minZ: number;
  sizeX: number;
  sizeZ: number;
  base: { file: string; width: number; height: number };
  detail: {
    /** File name pattern; `{row}` and `{col}` are replaced by the chunk indices. */
    pattern: string;
    /** Chunk edge in metres (equal to the terrain chunk). */
    size: number;
    /** Pixels per image edge. */
    pixels: number;
    /** Chunks that have a detail image, as [row, col]. */
    chunks: Array<[number, number]>;
  };
}

/** 1 bit per cell, row-major (z rows, x columns), packed LSB first. */
export interface VegetationMeta {
  file: string;
  width: number;
  height: number;
  cellSize: number;
  minX: number;
  minZ: number;
}

/** True if the vegetation mask is set at the grid vertex nearest to (x, z). */
export function isVegetation(meta: VegetationMeta, bits: Uint8Array, x: number, z: number): boolean {
  const c = Math.round((x - meta.minX) / meta.cellSize);
  const r = Math.round((z - meta.minZ) / meta.cellSize);
  if (c < 0 || r < 0 || c >= meta.width || r >= meta.height) return false;
  const i = r * meta.width + c;
  return (bits[i >> 3] & (1 << (i & 7))) !== 0;
}

/** What a building is used for, as far as its look is concerned (add-realistic-buildings D1). */
export const BUILDING_KINDS = ['residential', 'house', 'commercial', 'industrial', 'small', 'religious', 'other'] as const;
export type BuildingKind = (typeof BUILDING_KINDS)[number];

export const ROOF_SHAPES = ['flat', 'gabled', 'hipped'] as const;
export type RoofShape = (typeof ROOF_SHAPES)[number];

/** One building in buildings.bin. Rings are open; the first is the outer ring. */
export interface Building {
  /** Bottom of the walls, below the lowest ground point. */
  base: number;
  /** Top of the building: the flat roof, or the ridge of a pitched roof. */
  top: number;
  kind: BuildingKind;
  /** Storeys up to the eaves, at least 1. */
  levels: number;
  roof: RoofShape;
  /** Height from eaves to ridge; 0 for a flat roof. */
  roofHeight: number;
  /** Wall colour as 0xRRGGBB. */
  color: number;
  rings: Array<Float32Array>;
  /** Colour of the roof; without it the aerial picture shows there. */
  roofColor?: number;
}

/** Floats per building before its rings: base, top, kind, levels, roof, roofHeight, color, ringCount. */
const BUILDING_HEADER = 8;

/**
 * buildings.bin: Float32 stream. For each building: base, top, kind code, levels, roof code,
 * roof height, colour (a 24-bit integer, exact in a Float32), ringCount, then for each ring:
 * pointCount followed by x, z pairs.
 */
export function encodeBuildings(buildings: Building[]): Float32Array {
  let n = 0;
  for (const b of buildings) n += BUILDING_HEADER + b.rings.reduce((s, r) => s + 1 + r.length, 0);
  const out = new Float32Array(n);
  let o = 0;
  for (const b of buildings) {
    out[o++] = b.base;
    out[o++] = b.top;
    out[o++] = BUILDING_KINDS.indexOf(b.kind);
    out[o++] = b.levels;
    out[o++] = ROOF_SHAPES.indexOf(b.roof);
    out[o++] = b.roofHeight;
    out[o++] = b.color;
    out[o++] = b.rings.length;
    for (const r of b.rings) {
      out[o++] = r.length / 2;
      out.set(r, o);
      o += r.length;
    }
  }
  return out;
}

export function decodeBuildings(data: Float32Array, count: number): Building[] {
  const out: Building[] = [];
  let o = 0;
  for (let i = 0; i < count; i++) {
    if (o + BUILDING_HEADER > data.length) throw new Error('buildings.bin is truncated');
    const base = data[o++];
    const top = data[o++];
    const kind = BUILDING_KINDS[data[o++]];
    const levels = data[o++];
    const roof = ROOF_SHAPES[data[o++]];
    const roofHeight = data[o++];
    const color = data[o++];
    const ringCount = data[o++];
    if (!kind || !roof) throw new Error('buildings.bin has an unknown building kind or roof shape');
    const rings: Float32Array[] = [];
    for (let r = 0; r < ringCount; r++) {
      const points = data[o++];
      if (o + points * 2 > data.length) throw new Error('buildings.bin is truncated');
      rings.push(data.subarray(o, o + points * 2));
      o += points * 2;
    }
    out.push({ base, top, kind, levels, roof, roofHeight, color, rings });
  }
  if (o !== data.length) throw new Error('buildings.bin does not match route.json');
  return out;
}

/** Roofs of building parts, after the OSM Simple 3D Buildings scheme. */
export const PART_ROOFS = ['flat', 'skillion', 'gabled', 'hipped', 'round', 'pyramidal', 'dome', 'mansard'] as const;
export type PartRoof = (typeof PART_ROOFS)[number];

/** Wall surfaces of building parts: bare, curtain wall, wall with windows, tall Gothic windows, classical pilasters. */
export const PART_SURFACES = ['plain', 'glass', 'windows', 'gothic', 'classic', 'palace', 'strata'] as const;
export type PartSurface = (typeof PART_SURFACES)[number];

/** One building part in parts.bin. Heights are metres above sea level. Rings are open; the first is the outer ring. */
export interface BuildingPart {
  bottom: number;
  /** Highest point, roof included. */
  top: number;
  roof: PartRoof;
  roofHeight: number;
  /**
   * Compass direction in degrees: for a skillion the way it slopes down, for gabled and round roofs the way across
   * the ridge. Negative: not given, the ridge then follows the longer side.
   */
  direction: number;
  surface: PartSurface;
  /** 0xRRGGBB. */
  wallColor: number;
  roofColor: number;
  rings: Array<Float32Array>;
}

const PART_HEADER = 9;

/** parts.bin: Float32 stream like buildings.bin, with the header fields in the order of `BuildingPart`. */
export function encodeParts(parts: BuildingPart[]): Float32Array {
  const out: number[] = [];
  for (const p of parts) {
    out.push(p.bottom, p.top, PART_ROOFS.indexOf(p.roof), p.roofHeight, p.direction, PART_SURFACES.indexOf(p.surface), p.wallColor, p.roofColor, p.rings.length);
    for (const r of p.rings) out.push(r.length / 2, ...r);
  }
  return new Float32Array(out);
}

export function decodeParts(data: Float32Array, count: number): BuildingPart[] {
  const out: BuildingPart[] = [];
  let o = 0;
  for (let i = 0; i < count; i++) {
    if (o + PART_HEADER > data.length) throw new Error('parts.bin is truncated');
    const [bottom, top, roofCode, roofHeight, direction, surfaceCode, wallColor, roofColor, ringCount] = data.subarray(o, o + PART_HEADER);
    o += PART_HEADER;
    const roof = PART_ROOFS[roofCode];
    const surface = PART_SURFACES[surfaceCode];
    if (!roof || !surface) throw new Error('parts.bin has an unknown roof or surface');
    const rings: Float32Array[] = [];
    for (let r = 0; r < ringCount; r++) {
      const n = data[o++] * 2;
      if (!(n >= 6) || o + n > data.length) throw new Error('parts.bin is truncated');
      rings.push(data.subarray(o, o + n));
      o += n;
    }
    out.push({ bottom, top, roof, roofHeight, direction, surface, wallColor, roofColor, rings });
  }
  if (o !== data.length) throw new Error('parts.bin does not match route.json');
  return out;
}

/** streets.json entry: a street near the river. */
export interface Street {
  points: Array<[number, number]>;
  /** 2: main road, 1: through street, 0: side street. */
  rank: 0 | 1 | 2;
  /** Traffic runs only along the points. */
  oneway?: true;
  /** Lanes of both directions together, where the map gives them. */
  lanes?: number;
  /** Heights of the asphalt at evenly spaced places from the first point to the last, metres above sea level (build-roads.ts). */
  heights: number[];
}

export type CrossingKind = 'bridge' | 'weir' | 'dam';

/** crossings.json entry; points are [x, z] on the local plane, across the water and onto the banks. */
export interface Crossing {
  kind: CrossingKind;
  name?: string;
  points: Array<[number, number]>;
  /** Deck or wall width in metres. */
  width: number;
  /** Height of the deck top or crest, metres above sea level, at each point. */
  heights: number[];
  /** Water level under the crossing. */
  waterLevel: number;
  /** The points form a closed outline (a dam mapped as an area), drawn as a solid up to the crest. */
  area?: boolean;
  /** Structure type from the landmark list (add-linz-landmarks L6); absent: plain slab. */
  style?: BridgeStyle;
  /** Crossings with the same group form one structure (one pylon, one set of arches). */
  group?: string;
  /** Style parameters, e.g. pylon height or number of arches. */
  params?: Record<string, number>;
  /** Known piers as [x, z, top, width, angle of the bridge's axis] (fix-voest-piers); absent: spread evenly. An empty list: none of its own. */
  piers?: Array<[number, number, number, number, number]>;
  /** What runs over it according to the map (none: a slip road that joins another bridge); absent: guessed from name and width. */
  traffic?: 'road' | 'rail' | 'tram' | 'bus' | 'foot' | 'none';
  /** Traffic runs only along the points (1) or only against them (-1). */
  oneway?: 1 | -1;
  /** The road or track beyond the first and the last point, from the bridge outwards as [x, z, height] (raise-bridges). */
  before?: Array<[number, number, number]>;
  after?: Array<[number, number, number]>;
}

/** Styles for the hand-written landmark list. */
export const BRIDGE_STYLES = ['girder', 'arch', 'cableStayed', 'suspension', 'weir'] as const;
/** Styles of city routes (add-london-test-route), see cityBridges.ts; they need the parameters of the city build. */
export const CITY_BRIDGE_STYLES = ['deckArch', 'beam', 'truss', 'ribbon', 'bascule', 'columns', 'harbourArch', 'swing'] as const;
export type BridgeStyle = (typeof BRIDGE_STYLES)[number] | (typeof CITY_BRIDGE_STYLES)[number];

export const LANDMARK_KINDS = ['church', 'lentos', 'aec', 'bruckner', 'rathaus', 'stone', 'bands', 'linzCastle', 'ottensheimCastle', 'quadrill'] as const;
export type LandmarkKind = (typeof LANDMARK_KINDS)[number];

/** 'helm' is a low bell with a lantern, 'flat' a parapet, 'battlement' a parapet with merlons. */
export const SPIRES = ['needle', 'pyramid', 'onion', 'helm', 'flat', 'battlement'] as const;
export type Spire = (typeof SPIRES)[number];

/** A church tower (add-linz-landmarks L3). Heights are above the tower's ground. */
export interface Tower {
  /** Centre of the tower (of the pair, for twin towers) on the local plane. */
  x: number;
  z: number;
  /** Unit vector along the church's long axis, pointing from the tower into the nave. */
  ux: number;
  uz: number;
  /** Side of the square shaft. */
  size: number;
  /** Height of the tip above the ground. */
  height: number;
  spire: Spire;
  /** Two towers side by side across the front, `spacing` metres apart (centre to centre). */
  twin?: boolean;
  spacing?: number;
  /** Sides of the shaft: 4 (default), 8 or more for a round one. */
  sides?: number;
  /** Colours of the shaft and the roof, replacing the wall colour and the default of the spire. */
  color?: number;
  roofColor?: number;
  /** Height of the spire, replacing the usual one for its size. */
  roofHeight?: number;
  /** No clocks, louvres and corner strips. */
  plain?: boolean;
}

export const CHURCH_MODELS = ['mariendom', 'poestling'] as const;
export type ChurchModel = (typeof CHURCH_MODELS)[number];

/** landmarks.json entry: a building drawn with its own model instead of the generic extrusion. */
export interface Landmark {
  kind: LandmarkKind;
  name?: string;
  /** Closed rings as [x, z] pairs; the first is the outer ring. */
  rings: Array<Array<[number, number]>>;
  /** Ground height (lowest corner) and wall top, metres above sea level. */
  base: number;
  top: number;
  /** Roof height above the wall top for pitched roofs; 0 = flat. */
  roofHeight: number;
  /** Wall colour, 24-bit RGB. */
  color: number;
  tower?: Tower;
  /** Further towers, also of buildings that are no churches (correct-landmarks). */
  towers?: Tower[];
  roofColor?: number;
  /** Ring of the high main block, if the outline also takes in decks and low wings. */
  main?: Array<[number, number]>;
  /** Church with a model of its own instead of nave and tower from the footprint. */
  model?: ChurchModel;
  params?: Record<string, number>;
}

/** Fills the detail image pattern for a chunk. */
export function detailFile(ortho: OrthoMeta, row: number, col: number): string {
  return ortho.detail.pattern.replace('{row}', String(row)).replace('{col}', String(col));
}
