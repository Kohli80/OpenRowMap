// EPSG:3035, ETRS89 Lambert azimuthal equal-area on GRS80 (add-realistic-vegetation V2).
// Formulas after Snyder, "Map Projections: A Working Manual" (1987), pp. 187-190.

const A = 6378137;
const F = 1 / 298.257222101;
const E2 = 2 * F - F * F;
const E = Math.sqrt(E2);
const PHI0 = (52 * Math.PI) / 180;
const LAM0 = (10 * Math.PI) / 180;
const FALSE_E = 4321000;
const FALSE_N = 3210000;

function q(phi: number): number {
  const s = Math.sin(phi);
  return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
}

const QP = q(Math.PI / 2);
const RQ = A * Math.sqrt(QP / 2);
const BETA0 = Math.asin(q(PHI0) / QP);
const D = (A * (Math.cos(PHI0) / Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2))) / (RQ * Math.cos(BETA0));

export interface LaeaPoint {
  /** Easting and northing in metres. */
  e: number;
  n: number;
}

/** Geographic (degrees) to EPSG:3035. */
export function toLaea(lat: number, lon: number): LaeaPoint {
  const beta = Math.asin(q((lat * Math.PI) / 180) / QP);
  const dl = (lon * Math.PI) / 180 - LAM0;
  const b = RQ * Math.sqrt(2 / (1 + Math.sin(BETA0) * Math.sin(beta) + Math.cos(BETA0) * Math.cos(beta) * Math.cos(dl)));
  return {
    e: FALSE_E + b * D * Math.cos(beta) * Math.sin(dl),
    n: FALSE_N + (b / D) * (Math.cos(BETA0) * Math.sin(beta) - Math.sin(BETA0) * Math.cos(beta) * Math.cos(dl)),
  };
}

/** EPSG:3035 to geographic (degrees). */
export function fromLaea(e: number, n: number): { lat: number; lon: number } {
  const x = e - FALSE_E;
  const y = n - FALSE_N;
  const rho = Math.hypot(x / D, D * y);
  if (rho < 1e-9) return { lat: (PHI0 * 180) / Math.PI, lon: (LAM0 * 180) / Math.PI };
  const ce = 2 * Math.asin(rho / (2 * RQ));
  const beta = Math.asin(Math.cos(ce) * Math.sin(BETA0) + (D * y * Math.sin(ce) * Math.cos(BETA0)) / rho);
  const lam = LAM0 + Math.atan2(x * Math.sin(ce), D * rho * Math.cos(BETA0) * Math.cos(ce) - D * D * y * Math.sin(BETA0) * Math.sin(ce));
  // Authalic to geodetic latitude (series).
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  const phi =
    beta +
    (E2 / 3 + (31 * e4) / 180 + (517 * e6) / 5040) * Math.sin(2 * beta) +
    ((23 * e4) / 360 + (251 * e6) / 3780) * Math.sin(4 * beta) +
    ((761 * e6) / 45360) * Math.sin(6 * beta);
  return { lat: (phi * 180) / Math.PI, lon: (lam * 180) / Math.PI };
}
