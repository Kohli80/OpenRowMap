export interface LonLat {
  lon: number;
  lat: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

const EARTH_RADIUS = 6378137;
const DEG = Math.PI / 180;

export interface Projection {
  origin: LonLat;
  toLocal(p: LonLat): Vec2;
  toLonLat(p: Vec2): LonLat;
}

/**
 * Local tangent plane around `origin` (design D6): x east, z south, in metres.
 * Equirectangular; over ~15 km the error is far below a metre per kilometre.
 */
export function makeProjection(origin: LonLat): Projection {
  const k = DEG * EARTH_RADIUS;
  const cos = Math.cos(origin.lat * DEG);
  return {
    origin,
    toLocal: (p) => ({ x: (p.lon - origin.lon) * k * cos, z: -(p.lat - origin.lat) * k }),
    toLonLat: (p) => ({ lon: origin.lon + p.x / (k * cos), lat: origin.lat - p.z / k }),
  };
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Even-odd point-in-polygon test for a ring (closed or open). */
export function pointInRing(p: Vec2, ring: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
