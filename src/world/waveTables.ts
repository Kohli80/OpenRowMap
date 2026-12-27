// Wave patterns of hulls and oar blades from linear water-wave theory, worked out beforehand by
// tools/build-waves and looked up by the water shader (design D1, D2). Linear waves add up without
// disturbing each other, so one table per hull and one for a splash cover everything in view.

const G = 9.81;

/** Texels of one table: along the course (or radius), and sideways (or time). */
export const TABLE_WIDTH = 256;
export const TABLE_HEIGHT = 96;
/** The tables widen towards the back at this rate, a little more than the 1 : 2.83 of the Kelvin wedge. */
export const WAKE_SPREAD = 0.4;

export interface Hull {
  length: number;
  beam: number;
  draft: number;
  /** Fullness: half-breadth is 1 - |2x / length|^fullness; 2 is a slender lens, 8 nearly a box. */
  fullness: number;
  /** Speed through the water, m/s. */
  speed: number;
  /** Length behind the bow covered by the table, m. */
  reach: number;
  /** Half the width of the table at the bow, m. */
  start: number;
  /** Shortest wave kept, m. */
  shortest: number;
}

/** Speeds through the water of the tables for the rowing boat: each SPEED_STEP faster than the one before. */
export const SCULL_SPEEDS = 8;
export const SCULL_SLOWEST = 2.3;
export const SPEED_STEP = 1.15;

const scull = (speed: number): Hull => ({ length: 8.2, beam: 0.29, draft: 0.11, fullness: 2.2, speed, reach: 40, start: 0.8, shortest: 0.42 });

export const HULLS: readonly Hull[] = [
  ...Array.from({ length: SCULL_SPEEDS }, (_, i) => scull(SCULL_SLOWEST * SPEED_STEP ** i)),
  { length: 80, beam: 9.5, draft: 2.4, fullness: 7, speed: 3.7, reach: 220, start: 9, shortest: 2.6 },
  { length: 46, beam: 8, draft: 1.4, fullness: 3.5, speed: 6.8, reach: 200, start: 7, shortest: 2.4 },
  { length: 7, beam: 2.4, draft: 0.4, fullness: 2.5, speed: 8.8, reach: 160, start: 3, shortest: 1.6 },
];
/** Table of each ship kind, after those of the rowing boat. */
export const SHIP_TABLES = {
  barge: SCULL_SPEEDS, cruiser: SCULL_SPEEDS + 1, motorboat: SCULL_SPEEDS + 2,
  // The ships of the fjord and the harbour use the table of the hull that is most like theirs.
  liner: SCULL_SPEEDS, coaster: SCULL_SPEEDS, ferry: SCULL_SPEEDS, catamaran: SCULL_SPEEDS + 1, rib: SCULL_SPEEDS + 2, harbourFerry: SCULL_SPEEDS + 1,
} as const;
export const RING_TABLE = HULLS.length;
export const TABLE_COUNT = HULLS.length + 1;

/** Radius of the patch of water a blade disturbs, m, and the reach of the ring table in space and time. */
export const RING_PATCH = 0.13;
export const RING_RADIUS = 6;
export const RING_TIME = 6;

/** Waves die down with distance; the tables hold them multiplied by this, so 8 bits are enough everywhere. */
export const wakeGain = (behindBow: number, reach: number) => Math.sqrt(1 + (20 * Math.max(0, behindBow)) / reach);
export const ringGain = (r: number) => Math.sqrt(1 + 4 * r);

/**
 * Two-dimensional slope of the waves behind a thin ship (Michell 1898, Havelock 1932), as pairs of slope along
 * the course (backwards) and sideways. Every strip of the hull is a source of waves in proportion to how fast
 * the hull widens there; the waves that stand still as seen from the ship have wave number k0 sec^2(theta).
 * Rows run sideways from the course line, texel centres at (i + 0.5) / n; a row's width grows with WAKE_SPREAD.
 */
export function wakeTable(hull: Hull, width = TABLE_WIDTH, height = TABLE_HEIGHT): Float32Array {
  const out = new Float32Array(width * height * 2);
  const k0 = G / (hull.speed * hull.speed);
  const kMax = (2 * Math.PI) / hull.shortest;
  // Integrate over t = tan(theta), with steps small enough for the phase at the far corner.
  const tMax = Math.sqrt(Math.max(0, (1.7 * kMax) / k0 - 1));
  const vMax = hull.start + WAKE_SPREAD * hull.reach;
  const dt = Math.min(0.02, 0.5 / (2 * k0 * tMax * vMax + k0 * hull.reach));
  const n = Math.ceil(tMax / dt);
  const du = hull.reach / width;
  const sub = Math.max(1, Math.ceil(du * kMax * 0.5), Math.ceil((du * 40) / hull.length));
  const step = du / sub;
  const kx = new Float64Array(n);
  const ky = new Float64Array(n);
  const weight = new Float64Array(n);
  const re = new Float64Array(n); // sum of the waves of all strips passed so far, at the current row
  const im = new Float64Array(n);
  const c = new Float64Array(n);
  const s = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const t = (j + 0.5) * dt;
    const sec = Math.sqrt(1 + t * t);
    const k = k0 * sec * sec;
    kx[j] = k0 * sec;
    ky[j] = k0 * t * sec;
    weight[j] = (4 / Math.PI) * (dt / sec) * (1 - Math.exp(-k * hull.draft)) * Math.exp(-((k / kMax) ** 4));
    // Eddies in the water wear out short waves first.
    const worn = Math.exp((-EDDY_VISCOSITY * hull.length * k * k * step) / hull.speed);
    c[j] = Math.cos(kx[j] * step) * worn;
    s[j] = Math.sin(kx[j] * step) * worn;
  }
  const half = hull.length / 2;
  for (let i = 0; i < width; i++) {
    for (let q = 0; q < sub; q++) {
      // From one row centre to the next; the first row starts half a texel behind the bow.
      const u = (i - 0.5) * du + (q + 0.5) * step;
      if (u < -0.5 * step) continue;
      let source = 0;
      if (u < hull.length) {
        const x = (u - half) / half;
        source = (-Math.sign(x) * hull.fullness * Math.abs(x) ** (hull.fullness - 1) * hull.beam) / hull.length;
        // The slow water along the hull hides the stern: its waves come out weaker.
        if (source < 0) source *= 0.6;
      }
      for (let j = 0; j < n; j++) {
        const a = re[j] + 0.5 * source * step;
        const b = im[j];
        re[j] = a * c[j] - b * s[j] + 0.5 * source * step;
        im[j] = a * s[j] + b * c[j];
      }
    }
    const reach = hull.start + WAKE_SPREAD * (i + 0.5) * du;
    const dv = reach / height;
    for (let j = 0; j < n; j++) {
      const along = -weight[j] * kx[j] * im[j];
      const across = -weight[j] * ky[j] * re[j];
      const cd = Math.cos(ky[j] * dv);
      const sd = Math.sin(ky[j] * dv);
      let cv = Math.cos(ky[j] * dv * 0.5);
      let sv = Math.sin(ky[j] * dv * 0.5);
      for (let m = 0; m < height; m++) {
        const o = (m * width + i) * 2;
        out[o] += along * cv;
        out[o + 1] += across * sv;
        const next = cv * cd - sv * sd;
        sv = sv * cd + cv * sd;
        cv = next;
      }
    }
  }
  return out;
}
/** Eddy viscosity per metre of hull, m^2/s: a scull hardly stirs the water, a barge does. */
const EDDY_VISCOSITY = 1e-4;

/** Bessel functions J0 and J1 by their integral, with enough points for arguments up to `z`. */
function bessel(z: number): [number, number] {
  const n = 12 + Math.ceil(Math.abs(z) * 0.75);
  let j0 = 0;
  let j1 = 0;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * (i + 0.5)) / n;
    j0 += Math.cos(z * Math.sin(a));
    j1 += Math.cos(a - z * Math.sin(a));
  }
  return [j0 / n, j1 / n];
}

/** Angular frequency of a deep-water wave with surface tension. */
export const waveFrequency = (k: number) => Math.sqrt(G * k + 7.4e-5 * k * k * k);

/**
 * Rings from a dent of radius RING_PATCH with a raised rim that is let go at time 0 (Cauchy-Poisson problem): pairs of
 * radial slope and height, for a dent as deep as RING_PATCH. Columns are radius, rows time.
 */
export function ringTable(width = TABLE_WIDTH, height = TABLE_HEIGHT): Float32Array {
  const out = new Float32Array(width * height * 2);
  const a = RING_PATCH;
  const dk = 0.12;
  const kEnd = 6.5 / a;
  for (let k = dk / 2; k < kEnd; k += dk) {
    // Transform of -a (1 - r^2/a^2) exp(-r^2/a^2), which moves no water in or out in total.
    const spectrum = -((a ** 5 * k * k) / 8) * Math.exp((-k * k * a * a) / 4) * k * dk;
    const w = waveFrequency(k);
    const time = Array.from({ length: height }, (_, m) => {
      const t = ((m + 0.5) / height) * RING_TIME;
      return Math.cos(w * t) * Math.exp(-2.5e-4 * k * k * t);
    });
    for (let i = 0; i < width; i++) {
      const [j0, j1] = bessel(k * ((i + 0.5) / width) * RING_RADIUS);
      for (let m = 0; m < height; m++) {
        out[(m * width + i) * 2] -= spectrum * k * j1 * time[m];
        out[(m * width + i) * 2 + 1] += spectrum * j0 * time[m];
      }
    }
  }
  return out;
}

export interface WaveTables {
  /** Largest value of each table and channel, which 255 stands for (128 is zero). */
  scales: Float32Array;
  /** TABLE_COUNT layers of TABLE_WIDTH x TABLE_HEIGHT pairs. */
  data: Uint8Array;
}

export function buildWaveTables(): WaveTables {
  const size = TABLE_WIDTH * TABLE_HEIGHT * 2;
  const scales = new Float32Array(TABLE_COUNT * 2);
  const data = new Uint8Array(TABLE_COUNT * size);
  for (let layer = 0; layer < TABLE_COUNT; layer++) {
    const hull = HULLS[layer];
    const table = hull ? wakeTable(hull) : ringTable();
    for (let i = 0; i < size; i++) {
      const x = (((i >> 1) % TABLE_WIDTH) + 0.5) / TABLE_WIDTH;
      table[i] *= hull ? wakeGain(x * hull.reach, hull.reach) : ringGain(x * RING_RADIUS);
    }
    for (let ch = 0; ch < 2; ch++) {
      // The few steepest texels, at the hull itself, are cut off.
      const sorted = table.filter((_, i) => i % 2 === ch).map(Math.abs).sort();
      const top = sorted[Math.floor(sorted.length * (hull ? 0.998 : 0.9995))];
      scales[layer * 2 + ch] = top;
      for (let i = ch; i < size; i += 2) data[layer * size + i] = 128 + Math.round(127 * Math.max(-1, Math.min(1, table[i] / top)));
    }
  }
  return { scales, data };
}

export function encodeWaves(tables: WaveTables): Uint8Array {
  const out = new Uint8Array(tables.scales.byteLength + tables.data.length);
  out.set(new Uint8Array(tables.scales.buffer), 0);
  out.set(tables.data, tables.scales.byteLength);
  return out;
}

export function decodeWaves(buffer: ArrayBuffer): WaveTables {
  const head = TABLE_COUNT * 8;
  if (buffer.byteLength !== head + TABLE_COUNT * TABLE_WIDTH * TABLE_HEIGHT * 2) throw new Error('waves.bin does not fit this version');
  return { scales: new Float32Array(buffer, 0, TABLE_COUNT * 2), data: new Uint8Array(buffer, head) };
}
