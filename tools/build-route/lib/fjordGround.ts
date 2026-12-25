// Ground pictures for a fjord route (add-geirangerfjord-route). The aerial photos of Norway are not free, so the colour
// comes from a satellite picture with 10 m per pixel, and what is finer than that from the 1 m laser scan: crowns, ledges
// and gullies are given a plausible brightness, and that pattern is laid over the satellite colour without changing its
// mean over about 12 m.
import { sunDirection } from '../../../src/world/sun.ts';
import { boxBlur } from './occlusion.ts';

export const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Share of the light in the satellite picture that comes from the sky, on level ground. */
const SKY = 0.36;
const MAX_GAIN = 1.9;

/**
 * Light that the sun and the sky gave each point when the satellite passed, 1 on level open ground: slopes that face
 * away from the sun or lie in the shade of a mountain are dark in the picture and are brightened by its inverse.
 */
export function satelliteLight(heights: Float32Array, width: number, height: number, cell: number, azimuth: number, elevation: number): Float32Array {
  const [az, el] = [(azimuth * Math.PI) / 180, (elevation * Math.PI) / 180];
  const s = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: -Math.cos(az) * Math.cos(el) };
  const across = Math.hypot(s.x, s.z);
  const [dx, dz, rise] = [s.x / across, s.z / across, (s.y / across) * cell];
  const lit = new Float32Array(width * height);
  const top = heights.reduce((a, b) => Math.max(a, b), 0);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      let open = 1;
      let y = heights[r * width + c] + 2;
      for (let k = 1; ; k++) {
        y += rise;
        const [i, j] = [Math.round(c + dx * k), Math.round(r + dz * k)];
        if (y > top || i < 0 || j < 0 || i >= width || j >= height) break;
        if (heights[j * width + i] > y) {
          open = 0;
          break;
        }
      }
      lit[r * width + c] = open;
    }
  }
  const out = new Float32Array(width * height);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const [c0, c1, r0, r1] = [Math.max(0, c - 1), Math.min(width - 1, c + 1), Math.max(0, r - 1), Math.min(height - 1, r + 1)];
      const gx = (heights[r * width + c1] - heights[r * width + c0]) / ((c1 - c0) * cell);
      const gz = (heights[r1 * width + c] - heights[r0 * width + c]) / ((r1 - r0) * cell);
      const cos = Math.max(0, (s.y - gx * s.x - gz * s.z) / Math.hypot(1, gx, gz));
      let open = 0;
      let n = 0;
      for (let j = r0; j <= r1; j++) for (let i = c0; i <= c1; i++) (open += lit[j * width + i]), n++;
      out[r * width + c] = SKY + ((1 - SKY) * cos * open) / n / s.y;
    }
  }
  return out;
}

/** Leaves of birch and grass on a clear day, linear, with a luminance of 1: the satellite shows green too blue and too pure. */
const LEAF = [0.68, 1.12, 0.36];
const LUMA = [0.2126, 0.7152, 0.0722];

/** Linear colour with the light of the satellite's hour taken out, and in the tones of a photo from the ground. */
export function unlit(rgb: [number, number, number], light: number): [number, number, number] {
  const gain = Math.min(MAX_GAIN, Math.max(0.75, 1 / light));
  // Shaded slopes get blue light from the sky; that tint goes as well.
  const cool = Math.max(0, gain - 1) / (MAX_GAIN - 1);
  const c = rgb.map((v) => toLinear(v / 255) * gain);
  c[0] *= 1 + 0.12 * cool;
  c[2] *= 1 - 0.3 * cool;
  let y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
  const snow = Math.min(...rgb) > 205;
  const green = smooth(0.02, 0.22, (c[1] - Math.max(c[0], c[2])) / Math.max(1e-4, c[1]));
  for (let k = 0; k < 3; k++) c[k] += (LEAF[k] * y - c[k]) * green * 0.72;
  // Bright rock and lit meadows are pressed together, dark woods lifted a little.
  const dark = 0.012 * Math.exp(-y * 25);
  const to = (snow ? Math.min(0.75, y) : y < 0.1 ? y : 0.1 + 0.3 * (1 - Math.exp(-(y - 0.1) / 0.3))) + dark;
  y = to / Math.max(1e-4, y);
  return [c[0] * y, c[1] * y, c[2] * y];
}

/** Colours of the land carried out over the water, so that the shore has no dark seam where the picture mixes both. */
export function overWater(colour: Float32Array, wet: Uint8Array, width: number, height: number, reach: number): void {
  const known = new Uint8Array(width * height);
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
    let land = 1;
    for (let j = Math.max(0, r - 1); j <= Math.min(height - 1, r + 1) && land; j++) for (let i = Math.max(0, c - 1); i <= Math.min(width - 1, c + 1); i++) if (wet[j * width + i]) land = 0;
    known[r * width + c] = land;
  }
  for (let step = 0; step < reach; step++) {
    const fresh: number[] = [];
    for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
      const o = r * width + c;
      if (known[o]) continue;
      const sum = [0, 0, 0];
      let n = 0;
      for (let j = Math.max(0, r - 1); j <= Math.min(height - 1, r + 1); j++) for (let i = Math.max(0, c - 1); i <= Math.min(width - 1, c + 1); i++) {
        const k = j * width + i;
        if (known[k] !== 1) continue;
        for (let ch = 0; ch < 3; ch++) sum[ch] += colour[k * 3 + ch];
        n++;
      }
      if (!n) continue;
      for (let ch = 0; ch < 3; ch++) colour[o * 3 + ch] = sum[ch] / n;
      fresh.push(o);
    }
    for (const o of fresh) known[o] = 1;
  }
}

export interface FineGround {
  /** Factors for the three channels at each point of the 1 m grid. */
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  /** Steepness (rise per metre) of the ground, smoothed over 3 m. */
  slope: Float32Array;
}

function noise(x: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The pattern finer than the satellite picture, on a square 1 m grid. `green` is the greenness of the picture, 0 to 1. */
export function fineGround(ground: Float32Array, crowns: Float32Array, size: number, x0: number, z0: number, green: (c: number, r: number) => number): FineGround {
  const sun = sunDirection();
  const n = size * size;
  const [r, g, b, slope] = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const soft = boxBlur(boxBlur(ground, size, 3), size, 3);
  const wide = boxBlur(boxBlur(ground, size, 8), size, 8);
  const top = new Float32Array(n);
  for (let i = 0; i < n; i++) top[i] = ground[i] + crowns[i];
  const light = (h: Float32Array, c: number, q: number, step: number) => {
    const [a, d] = [Math.max(0, c - step), Math.min(size - 1, c + step)];
    const [e, f] = [Math.max(0, q - step), Math.min(size - 1, q + step)];
    const gx = (h[q * size + d] - h[q * size + a]) / (d - a);
    const gz = (h[f * size + c] - h[e * size + c]) / (f - e);
    return { steep: Math.hypot(gx, gz), light: 0.45 + 0.75 * Math.max(0, (sun.y - gx * sun.x - gz * sun.z) / Math.hypot(1, gx, gz)) };
  };
  for (let q = 0; q < size; q++) {
    for (let c = 0; c < size; c++) {
      const i = q * size + c;
      const own = light(ground, c, q, 1);
      const mean = light(soft, c, q, 3);
      slope[i] = mean.steep;
      const steep = smooth(0.75, 1.25, mean.steep);
      const grain = 0.86 + 0.28 * noise(x0 + c, z0 + q);
      // Gullies are dark and wet, edges pale and dry.
      const hollow = Math.max(-1, Math.min(1, (ground[i] - wide[i]) / (2 + 3 * mean.steep)));
      let [R, G, B] = [0, 0, 0];
      const crown = smooth(0.7, 2.2, crowns[i]);
      if (crown < 1) {
        const bare = Math.max(steep * 0.85, 1 - green(c, q));
        const tuft = 0.8 + 0.4 * noise((x0 + c) >> 2, (z0 + q) >> 2);
        const relief = (own.light / mean.light) * (1 + 0.35 * hollow) * grain;
        R = (0.075 + (0.25 - 0.075) * bare) * tuft * relief;
        G = (0.12 + (0.24 - 0.12) * bare) * tuft * relief;
        B = (0.032 + (0.215 - 0.032) * bare) * tuft * relief;
      }
      if (crown > 0) {
        const l = light(top, c, q, 1).light;
        const f = (0.45 + 0.75 * l) * grain * crown;
        R = R * (1 - crown) + 0.055 * f;
        G = G * (1 - crown) + 0.092 * f;
        B = B * (1 - crown) + 0.028 * f;
      }
      r[i] = R;
      g[i] = G;
      b[i] = B;
    }
  }
  for (const v of [r, g, b]) {
    const mean = boxBlur(boxBlur(v, size, 5), size, 5);
    for (let i = 0; i < n; i++) v[i] = Math.min(2.4, Math.max(0.3, v[i] / Math.max(1e-4, mean[i])));
  }
  return { r, g, b, slope };
}
