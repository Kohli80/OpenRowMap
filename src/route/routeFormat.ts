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
  buildings?: { file: string; count: number };
  /** Forest/wood mask; absent if the route has none. */
  vegetation?: VegetationMeta;
  /** Bridges, weirs and dams across the route water; absent if the route has none. */
  crossings?: { file: string };
  /** Landmark buildings and churches (add-linz-landmarks L4); absent if the route has none. */
  landmarks?: { file: string; count: number };
  attribution: string[];
}

export const ROUTE_FORMAT_VERSION = 4;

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
}

export const BRIDGE_STYLES = ['girder', 'arch', 'cableStayed', 'suspension', 'weir'] as const;
export type BridgeStyle = (typeof BRIDGE_STYLES)[number];

export const LANDMARK_KINDS = ['church', 'lentos', 'aec', 'bruckner', 'rathaus', 'stone'] as const;
export type LandmarkKind = (typeof LANDMARK_KINDS)[number];

export const SPIRES = ['needle', 'pyramid', 'onion'] as const;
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
}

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
  params?: Record<string, number>;
}

/** Fills the detail image pattern for a chunk. */
export function detailFile(ortho: OrthoMeta, row: number, col: number): string {
  return ortho.detail.pattern.replace('{row}', String(row)).replace('{col}', String(col));
}
