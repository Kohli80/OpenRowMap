import { PATH_STRIDE, type RouteMeta } from './routeFormat';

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

/** Path length over which the heading is averaged, so bends turn the boat smoothly. */
const HEADING_WINDOW = 30;

/** A route's path: maps rowed distance to a position and heading. */
export class RoutePath {
  readonly length: number;
  private readonly samples: number;
  private readonly spacing: number;

  constructor(
    private readonly data: Float32Array,
    spacing: number,
  ) {
    this.samples = data.length / PATH_STRIDE;
    if (this.samples < 2) throw new Error('Route path needs at least two samples');
    this.length = data[(this.samples - 1) * PATH_STRIDE + 2];
    this.spacing = spacing;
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

export interface LoadedRoute {
  meta: RouteMeta;
  path: RoutePath;
  /** Terrain heights in metres, row-major (z rows, x columns). */
  heights: Float32Array;
  water: { positions: Float32Array; indices: Uint32Array };
}

/** Builds a LoadedRoute from route.json and the three binary files. */
export function parseRoute(meta: RouteMeta, path: ArrayBuffer, terrain: ArrayBuffer, water: ArrayBuffer): LoadedRoute {
  if (meta.version !== 1) throw new Error(`Unsupported route format version ${meta.version}`);

  const pathData = new Float32Array(path);
  if (pathData.length !== meta.path.samples * PATH_STRIDE) throw new Error('path.bin does not match route.json');

  const raw = new Uint16Array(terrain);
  const { width, height, heightScale, heightOffset } = meta.terrain;
  if (raw.length !== width * height) throw new Error('terrain.bin does not match route.json');
  const heights = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) heights[i] = raw[i] * heightScale + heightOffset;

  const positionBytes = meta.water.vertexCount * 3 * 4;
  if (water.byteLength !== positionBytes + meta.water.indexCount * 4) throw new Error('water.bin does not match route.json');

  return {
    meta,
    path: new RoutePath(pathData, meta.path.spacing),
    heights,
    water: {
      positions: new Float32Array(water, 0, meta.water.vertexCount * 3),
      indices: new Uint32Array(water, positionBytes, meta.water.indexCount),
    },
  };
}

/** Loads a route from `<baseUrl>routes/<id>/`. */
export async function loadRoute(id: string, baseUrl = import.meta.env.BASE_URL): Promise<LoadedRoute> {
  const dir = `${baseUrl}routes/${id}/`;
  const get = async (file: string) => {
    const res = await fetch(dir + file);
    if (!res.ok) throw new Error(`Loading ${dir + file} failed: ${res.status}`);
    return res;
  };
  const meta: RouteMeta = await (await get('route.json')).json();
  const [path, terrain, water] = await Promise.all(
    [meta.path.file, meta.terrain.file, meta.water.file].map(async (f) => (await get(f)).arrayBuffer()),
  );
  return parseRoute(meta, path, terrain, water);
}
