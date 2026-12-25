// Geographic coordinates (WGS 84 / ETRS89) to UTM, after Krüger's series as given by Karney (2011) up to n^4.
// Good to a few centimetres even 8 degrees from the central meridian, where the Norwegian height data lies in zone 33.
import type { LonLat } from './geo.ts';

const A = 6378137;
const F = 1 / 298.257222101;
const N = F / (2 - F);
const E = Math.sqrt(F * (2 - F));
const K0 = 0.9996;
const RADIUS = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [
  N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3 + (41 / 180) * N ** 4,
  (13 / 48) * N ** 2 - (3 / 5) * N ** 3 + (557 / 1440) * N ** 4,
  (61 / 240) * N ** 3 - (103 / 140) * N ** 4,
  (49561 / 161280) * N ** 4,
];

export interface EastNorth {
  e: number;
  n: number;
}

/** Easting and northing in the UTM zone (northern hemisphere). */
export function toUtm(p: LonLat, zone: number): EastNorth {
  const rad = Math.PI / 180;
  const lat = p.lat * rad;
  const lon = (p.lon - (zone * 6 - 183)) * rad;
  const s = Math.sin(lat);
  const t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
  const xi = Math.atan2(t, Math.cos(lon));
  const eta = Math.asinh(Math.sin(lon) / Math.hypot(t, Math.cos(lon)));
  let [x, y] = [eta, xi];
  ALPHA.forEach((a, i) => {
    const k = 2 * (i + 1);
    y += a * Math.sin(k * xi) * Math.cosh(k * eta);
    x += a * Math.cos(k * xi) * Math.sinh(k * eta);
  });
  return { e: 500000 + K0 * RADIUS * x, n: K0 * RADIUS * y };
}
