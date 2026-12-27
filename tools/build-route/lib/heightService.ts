// Height models of the Norwegian mapping authority (Kartverket, CC BY 4.0) from its coverage service, 1 m grid in
// EPSG:25833. Answers are kept on disk with 16 bits per value, because the raw ones are three times as large.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { readCogInfo } from './cog.ts';
import { toUtm } from './utm.ts';
import type { LonLat, Vec2 } from './geo.ts';

const SERVICE = { dtm: 'https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833', dom: 'https://wcs.geonorge.no/skwms1/wcs.hoyde-dom-nhm-25833' };
const COVERAGE = { dtm: 'nhm_dtm_topo_25833', dom: 'nhm_dom_topo_25833' };
const USER_AGENT = 'OpenRowMap-route-build/0.1';
/** Largest edge of one request, pixels. */
const MAX_EDGE = 2000;
const NONE = 65535;

export interface HeightWindow {
  /** North-west corner of the north-west pixel, metres in EPSG:25833, and the pixel size. */
  e0: number;
  n1: number;
  step: number;
  width: number;
  height: number;
  data: Float32Array;
}

/** Reads an uncompressed float32 TIFF with tiles. */
export async function readTiff(bytes: Uint8Array): Promise<{ width: number; height: number; data: Float32Array }> {
  const info = await readCogInfo(async (a, b) => bytes.subarray(a, Math.min(b, bytes.length)));
  if (info.compression !== 1) throw new Error(`unexpected TIFF compression ${info.compression}`);
  const { width, height, tileWidth: tw, tileHeight: th } = info;
  const data = new Float32Array(width * height);
  const across = Math.ceil(width / tw);
  info.tileOffsets.forEach((offset, i) => {
    const tile = new Float32Array(bytes.buffer.slice(bytes.byteOffset + offset, bytes.byteOffset + offset + tw * th * 4));
    const x0 = (i % across) * tw;
    const y0 = Math.floor(i / across) * th;
    for (let r = 0; r < Math.min(th, height - y0); r++) data.set(tile.subarray(r * tw, r * tw + Math.min(tw, width - x0)), (y0 + r) * width + x0);
  });
  return { width, height, data };
}

async function download(url: string): Promise<Uint8Array> {
  let last = '';
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (res.ok && (bytes[0] === 0x49 || bytes[0] === 0x4d) && bytes[0] === bytes[1]) return bytes;
      last = `status ${res.status}: ${Buffer.from(bytes.subarray(0, 200)).toString('utf8')}`;
    } catch (err) {
      last = String(err);
    }
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
  throw new Error(`Height service failed: ${last}`);
}

/** One request, at most MAX_EDGE pixels wide and high; heights without data are NaN. */
async function fetchPart(cacheDir: string, model: 'dtm' | 'dom', e0: number, n1: number, width: number, height: number, step: number): Promise<Float32Array> {
  mkdirSync(cacheDir, { recursive: true });
  const box = [e0, n1 - height * step, e0 + width * step, n1].join(',');
  const file = join(cacheDir, createHash('sha1').update(`${model} ${box} ${step}`).digest('hex'));
  const out = new Float32Array(width * height);
  if (existsSync(file)) {
    const packed = inflateSync(readFileSync(file));
    const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
    const [low, scale] = [view.getFloat64(0, true), view.getFloat64(8, true)];
    let v = 0;
    for (let i = 0; i < out.length; i++) {
      v = (v + packed[16 + i] + packed[16 + out.length + i] * 256) & 65535;
      out[i] = v === NONE ? NaN : low + v * scale;
    }
    return out;
  }
  const url = `${SERVICE[model]}?service=WCS&version=1.0.0&request=GetCoverage&coverage=${COVERAGE[model]}&crs=EPSG:25833&bbox=${box}&width=${width}&height=${height}&format=GeoTIFF`;
  const tiff = await readTiff(await download(url));
  if (tiff.width !== width || tiff.height !== height) throw new Error(`Height service sent ${tiff.width} x ${tiff.height} instead of ${width} x ${height}`);
  const valid = (h: number) => h > -500 && h < 3000;
  let low = Infinity;
  let high = -Infinity;
  for (const h of tiff.data) if (valid(h)) [low, high] = [Math.min(low, h), Math.max(high, h)];
  if (!(low <= high)) [low, high] = [0, 1];
  const scale = Math.max(0.01, (high - low) / 65000);
  const packed = Buffer.alloc(16 + out.length * 2);
  packed.writeDoubleLE(low, 0);
  packed.writeDoubleLE(scale, 8);
  let before = 0;
  tiff.data.forEach((h, i) => {
    const v = valid(h) ? Math.round((h - low) / scale) : NONE;
    const d = (v - before) & 65535;
    before = v;
    packed[16 + i] = d & 255;
    packed[16 + out.length + i] = d >> 8;
    out[i] = v === NONE ? NaN : low + v * scale;
  });
  writeFileSync(file, deflateSync(packed, { level: 6 }));
  return out;
}

/** Heights for the local rectangle, which lies askew in the grid of the service. */
export async function heightWindow(cacheDir: string, model: 'dtm' | 'dom', toLonLat: (p: Vec2) => LonLat, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, step: number): Promise<HeightWindow> {
  const corners = [[rect.minX, rect.minZ], [rect.maxX, rect.minZ], [rect.minX, rect.maxZ], [rect.maxX, rect.maxZ]].map(([x, z]) => toUtm(toLonLat({ x, z }), 33));
  const pad = 3 * step;
  const e0 = Math.floor((Math.min(...corners.map((c) => c.e)) - pad) / step) * step;
  const n1 = Math.ceil((Math.max(...corners.map((c) => c.n)) + pad) / step) * step;
  const width = Math.ceil((Math.max(...corners.map((c) => c.e)) + pad - e0) / step);
  const height = Math.ceil((n1 - Math.min(...corners.map((c) => c.n)) + pad) / step);
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y += MAX_EDGE) {
    for (let x = 0; x < width; x += MAX_EDGE) {
      const [w, h] = [Math.min(MAX_EDGE, width - x), Math.min(MAX_EDGE, height - y)];
      const part = await fetchPart(cacheDir, model, e0 + x * step, n1 - y * step, w, h, step);
      for (let r = 0; r < h; r++) data.set(part.subarray(r * w, r * w + w), (y + r) * width + x);
    }
  }
  return { e0, n1, step, width, height, data };
}

/** Spacing of the points whose position in EPSG:25833 is worked out exactly; those between are interpolated. */
const LATTICE = 40;

/** Bilinear heights on the local grid (minX + c * step, minZ + r * step). */
export function toLocalGrid(w: HeightWindow, toLonLat: (p: Vec2) => LonLat, grid: { minX: number; minZ: number; cols: number; rows: number; step: number }): Float32Array {
  const { cols, rows, step } = grid;
  const out = new Float32Array(cols * rows);
  const n = Math.ceil((cols - 1) / LATTICE) + 1;
  const row = (r: number) => Array.from({ length: n }, (_, i) => toUtm(toLonLat({ x: grid.minX + i * LATTICE * step, z: grid.minZ + r * step }), 33));
  let above = row(0);
  for (let r0 = 0; r0 < rows; r0 += LATTICE) {
    const below = row(r0 + LATTICE);
    for (let r = r0; r < Math.min(rows, r0 + LATTICE); r++) {
      const t = (r - r0) / LATTICE;
      for (let i = 0; i < Math.max(1, n - 1); i++) {
        const j = Math.min(n - 1, i + 1);
        const [ea, eb] = [above[i].e + (below[i].e - above[i].e) * t, above[j].e + (below[j].e - above[j].e) * t];
        const [na, nb] = [above[i].n + (below[i].n - above[i].n) * t, above[j].n + (below[j].n - above[j].n) * t];
        for (let c = i * LATTICE; c < Math.min(cols, (i + 1) * LATTICE + (i === n - 2 ? 1 : 0)); c++) {
          const u = (c - i * LATTICE) / LATTICE;
          const fc = (ea + (eb - ea) * u - w.e0) / w.step - 0.5;
          const fr = (w.n1 - (na + (nb - na) * u)) / w.step - 0.5;
          const x = Math.min(w.width - 2, Math.max(0, Math.floor(fc)));
          const y = Math.min(w.height - 2, Math.max(0, Math.floor(fr)));
          const [tx, ty] = [fc - x, fr - y];
          const k = y * w.width + x;
          out[r * cols + c] = (w.data[k] * (1 - tx) + w.data[k + 1] * tx) * (1 - ty) + (w.data[k + w.width] * (1 - tx) + w.data[k + w.width + 1] * tx) * ty;
        }
      }
    }
    above = below;
  }
  return out;
}
