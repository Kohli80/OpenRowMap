import { fetchAsset, fetchBinary } from '../assets/assets';
import {
  PATH_STRIDE,
  ROUTE_FORMAT_VERSION,
  decodeBuildings,
  decodeParts,
  type Building,
  type BuildingPart,
  type Crossing,
  type Fall,
  type Landmark,
  type RouteMeta, type Street,
} from './routeFormat';
import { decodeSeen, type Seen } from './seen';

export interface Pose {
  /** Position on the local plane in metres (x east, z south). */
  x: number;
  z: number;
  /** Water surface height at this point, metres above sea level. */
  y: number;
  /** Unit direction of travel on the x/z plane. */
  dirX: number;
  dirZ: number;
  /** Rotation about the y axis that turns +z into the direction of travel (Three.js rotation.y). */
  heading: number;
}

/** Written by tools/build-seen. */
const SEEN_FILE = 'seen.bin';

/** Path length over which the heading is averaged, so bends turn the boat smoothly. */
const HEADING_WINDOW = 30;

/** A route's path: maps rowed distance to a position and heading. */
export class RoutePath {
  readonly length: number;
  private readonly samples: number;
  private readonly spacing: number;

  constructor(private readonly data: Float32Array) {
    this.samples = data.length / PATH_STRIDE;
    if (this.samples < 2) throw new Error('Route path needs at least two samples');
    this.length = data[(this.samples - 1) * PATH_STRIDE + 2];
    // Not the spacing in route.json: that is rounded, and some kilometres on the boat would stop and leap at each sample.
    this.spacing = this.length / (this.samples - 1);
  }

  /** Pose at `distance` metres from the start; clamped to the start and end of the route. */
  poseAt(distance: number): Pose {
    const d = Math.min(this.length, Math.max(0, distance));
    const [x, z, y] = this.pointAt(d);
    const [ax, az] = this.pointAt(Math.max(0, d - HEADING_WINDOW / 2));
    const [bx, bz] = this.pointAt(Math.min(this.length, d + HEADING_WINDOW / 2));
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const dirX = (bx - ax) / len;
    const dirZ = (bz - az) / len;
    return { x, z, y, dirX, dirZ, heading: Math.atan2(dirX, dirZ) };
  }

  /** Interpolated [x, z, waterLevel] at a distance within [0, length]. */
  private pointAt(d: number): [number, number, number] {
    // Samples are evenly spaced, so the segment index follows directly from the distance.
    const i = Math.min(this.samples - 2, Math.floor(d / this.spacing));
    const o = i * PATH_STRIDE;
    const p = this.data;
    const d0 = p[o + 2];
    const d1 = p[o + PATH_STRIDE + 2];
    const t = d1 > d0 ? Math.min(1, Math.max(0, (d - d0) / (d1 - d0))) : 0;
    return [
      p[o] + (p[o + PATH_STRIDE] - p[o]) * t,
      p[o + 1] + (p[o + PATH_STRIDE + 1] - p[o + 1]) * t,
      p[o + 3] + (p[o + PATH_STRIDE + 3] - p[o + 3]) * t,
    ];
  }
}

/** The same way from the other end: rowed distance counts from there. */
export function backwards(path: Pick<RoutePath, 'length' | 'poseAt'>): Pick<RoutePath, 'length' | 'poseAt'> {
  return {
    length: path.length,
    poseAt(distance) {
      const p = path.poseAt(path.length - distance);
      return { ...p, dirX: -p.dirX, dirZ: -p.dirZ, heading: Math.atan2(-p.dirX, -p.dirZ) };
    },
  };
}

export interface LoadedRoute {
  meta: RouteMeta;
  path: RoutePath;
  /** Terrain heights in metres, row-major (z rows, x columns). */
  heights: Float32Array;
  water: { positions: Float32Array; indices: Uint32Array };
  buildings: Building[];
  /** Detailed building parts; empty when the route has none. */
  parts: BuildingPart[];
  /** Vegetation mask, 1 bit per cell packed LSB first; empty when the route has none. */
  vegetation: Uint8Array;
  crossings: Crossing[];
  landmarks: Landmark[];
  /** Cycle paths near the river, for the cyclists. */
  cyclePaths: Array<Array<[number, number]>>;
  /** Streets along the banks; empty if the route has none. */
  streets: Street[];
  /** Waterfalls; empty if the route has none. */
  falls: Fall[];
  /** What can be seen from the river; without it everything is drawn. */
  seen?: Seen;
}

export interface RouteFiles {
  path: ArrayBuffer;
  terrain: ArrayBuffer;
  water: ArrayBuffer;
  buildings?: ArrayBuffer;
  parts?: ArrayBuffer;
  vegetation?: ArrayBuffer;
  crossings?: Crossing[];
  landmarks?: Landmark[];
  cyclePaths?: Array<Array<[number, number]>>;
  streets?: Street[];
  falls?: Fall[];
  seen?: ArrayBuffer;
}

/** Builds a LoadedRoute from route.json and its data files. */
export function parseRoute(meta: RouteMeta, files: RouteFiles): LoadedRoute {
  if (meta.version !== ROUTE_FORMAT_VERSION) {
    throw new Error(`Route format version ${meta.version} is not supported (expected ${ROUTE_FORMAT_VERSION}); rebuild the route`);
  }

  const pathData = new Float32Array(files.path);
  if (pathData.length !== meta.path.samples * PATH_STRIDE) throw new Error('path.bin does not match route.json');

  const raw = new Uint16Array(files.terrain);
  const { width, height, heightScale, heightOffset } = meta.terrain;
  if (raw.length !== width * height) throw new Error('terrain.bin does not match route.json');
  const heights = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) heights[i] = raw[i] * heightScale + heightOffset;

  const water = files.water;
  const positionBytes = meta.water.vertexCount * 3 * 4;
  if (water.byteLength !== positionBytes + meta.water.indexCount * 4) throw new Error('water.bin does not match route.json');

  let buildings: Building[] = [];
  if (meta.buildings) {
    if (!files.buildings) throw new Error('buildings.bin missing');
    buildings = decodeBuildings(new Float32Array(files.buildings), meta.buildings.count);
    meta.buildings.roofs?.forEach((c, i) => (buildings[i].roofColor = c));
  }

  let parts: BuildingPart[] = [];
  if (meta.parts) {
    if (!files.parts) throw new Error('parts.bin missing');
    parts = decodeParts(new Float32Array(files.parts), meta.parts.count);
  }

  let seen: Seen | undefined;
  if (files.seen) {
    const s = decodeSeen(files.seen);
    if (s.ground.length === (width - 1) * (height - 1) && s.houses.length === buildings.length) seen = s;
    else console.warn('seen.bin does not match the route; run tools/build-seen');
  }

  let vegetation = new Uint8Array(0);
  // The mask is only the fallback for routes without trees from the laser scan.
  if (meta.vegetation && (files.vegetation || !meta.trees)) {
    if (!files.vegetation) throw new Error('vegetation.bin missing');
    vegetation = new Uint8Array(files.vegetation);
    if (vegetation.length !== Math.ceil((meta.vegetation.width * meta.vegetation.height) / 8)) {
      throw new Error('vegetation.bin does not match route.json');
    }
  }

  return {
    meta,
    path: new RoutePath(pathData),
    heights,
    water: {
      positions: new Float32Array(water, 0, meta.water.vertexCount * 3),
      indices: new Uint32Array(water, positionBytes, meta.water.indexCount),
    },
    buildings,
    parts,
    vegetation,
    crossings: files.crossings ?? [],
    landmarks: files.landmarks ?? [],
    cyclePaths: files.cyclePaths ?? [],
    streets: files.streets ?? [],
    falls: files.falls ?? [],
    seen,
  };
}

/** Base URL of a route's directory, `<baseUrl>routes/<id>/`. */
export function routeDir(id: string, baseUrl = import.meta.env.BASE_URL): string {
  return `${baseUrl}routes/${id}/`;
}

/**
 * Loads a route from `<baseUrl>routes/<id>/`. Imagery is loaded separately by the world; `onMeta` is called as soon as
 * its file names are known.
 */
export async function loadRoute(id: string, onMeta?: (meta: RouteMeta) => void, baseUrl = import.meta.env.BASE_URL): Promise<LoadedRoute> {
  const dir = routeDir(id, baseUrl);
  const meta: RouteMeta = await (await fetchAsset(dir + 'route.json')).json();
  if (meta.version !== ROUTE_FORMAT_VERSION) {
    throw new Error(`Route format version ${meta.version} is not supported (expected ${ROUTE_FORMAT_VERSION}); rebuild the route`);
  }
  onMeta?.(meta);
  const bin = async (file: string | undefined) => (file ? fetchBinary(dir + file) : undefined);
  const json = async <T>(file: string | undefined) => (file ? ((await (await fetchAsset(dir + file)).json()) as T) : undefined);
  const [path, terrain, water, buildings, parts, vegetation, crossings, landmarks, cyclePaths, streets, falls, seen] = await Promise.all([
    bin(meta.path.file),
    bin(meta.terrain.file),
    bin(meta.water.file),
    bin(meta.buildings?.file),
    bin(meta.parts?.file),
    bin(meta.trees ? undefined : meta.vegetation?.file),
    json<Crossing[]>(meta.crossings?.file),
    json<Landmark[]>(meta.landmarks?.file),
    json<Array<Array<[number, number]>>>(meta.cyclePaths?.file),
    json<Street[]>(meta.streets?.file),
    json<Fall[]>(meta.falls?.file),
    // The ride goes on without it, only slower.
    fetchBinary(dir + SEEN_FILE).catch((err: unknown) => void console.warn(err)),
  ]);
  return parseRoute(meta, { path: path!, terrain: terrain!, water: water!, buildings, parts, vegetation, crossings, landmarks, cyclePaths, streets, falls, seen: seen ?? undefined });
}