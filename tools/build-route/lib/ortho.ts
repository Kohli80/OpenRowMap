// Orthophoto imagery from basemap.at (CC BY 4.0), reprojected onto the local plane (design R1, R2).
import sharp from 'sharp';
import { fetchCached } from './fetchCached.ts';
import type { LonLat, Projection, Vec2 } from './geo.ts';

const TILE = 256;
/** Equivalent basemap.at hosts; {z}/{y}/{x} order as in the WMTS capabilities (TileRow before TileCol). */
const HOSTS = ['https://mapsneu.wien.gv.at', 'https://maps.wien.gv.at'];
const LAYER = '/basemap/bmaporthofoto30cm/normal/google3857';
const PARALLEL = 4;

/** Global Web Mercator pixel coordinates at a zoom level. */
export function lonLatToPixel(p: LonLat, zoom: number): { px: number; py: number } {
  const size = TILE * 2 ** zoom;
  const r = (p.lat * Math.PI) / 180;
  return {
    px: ((p.lon + 180) / 360) * size,
    py: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * size,
  };
}

export interface TileRange {
  zoom: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Tiles covering a local rectangle, with one pixel of margin for bilinear sampling. */
export function tileRange(proj: Projection, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, zoom: number): TileRange {
  const corners: Vec2[] = [
    { x: rect.minX, z: rect.minZ },
    { x: rect.maxX, z: rect.minZ },
    { x: rect.minX, z: rect.maxZ },
    { x: rect.maxX, z: rect.maxZ },
  ];
  const px = corners.map((c) => lonLatToPixel(proj.toLonLat(c), zoom));
  const minPx = Math.min(...px.map((p) => p.px)) - 1;
  const maxPx = Math.max(...px.map((p) => p.px)) + 1;
  const minPy = Math.min(...px.map((p) => p.py)) - 1;
  const maxPy = Math.max(...px.map((p) => p.py)) + 1;
  return {
    zoom,
    x0: Math.floor(minPx / TILE),
    x1: Math.floor(maxPx / TILE),
    y0: Math.floor(minPy / TILE),
    y1: Math.floor(maxPy / TILE),
  };
}

export function tileCount(r: TileRange): number {
  return (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
}

/** A stitched RGB mosaic of tiles. */
interface Mosaic {
  range: TileRange;
  width: number;
  height: number;
  rgb: Buffer;
}

async function runPool<T>(items: T[], worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
    while (next < items.length) await worker(items[next++]);
  });
  await Promise.all(lanes);
}

async function loadMosaic(cacheDir: string, range: TileRange): Promise<Mosaic> {
  const width = (range.x1 - range.x0 + 1) * TILE;
  const height = (range.y1 - range.y0 + 1) * TILE;
  const rgb = Buffer.alloc(width * height * 3);
  const tiles: Array<[number, number]> = [];
  for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) tiles.push([x, y]);
  await runPool(tiles, async ([x, y]) => {
    const path = `${LAYER}/${range.zoom}/${y}/${x}.jpeg`;
    const jpeg = await fetchCached(cacheDir, HOSTS.map((h) => h + path));
    const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== TILE || info.height !== TILE || info.channels !== 3) throw new Error(`Unexpected tile ${path}`);
    const ox = (x - range.x0) * TILE;
    const oy = (y - range.y0) * TILE;
    for (let row = 0; row < TILE; row++) {
      data.copy(rgb, ((oy + row) * width + ox) * 3, row * TILE * 3, (row + 1) * TILE * 3);
    }
  });
  return { range, width, height, rgb };
}

/**
 * Resamples a mosaic onto a local square or rectangle: output pixel (i, j) has its centre at
 * (minX + (i + 0.5) * mpp, minZ + (j + 0.5) * mpp).
 */
function resample(
  mosaic: Mosaic,
  proj: Projection,
  out: { minX: number; minZ: number; width: number; height: number; metresPerPixel: number },
): Buffer {
  const { range, width: mw, height: mh, rgb } = mosaic;
  const result = Buffer.alloc(out.width * out.height * 3);
  const offX = range.x0 * TILE;
  const offY = range.y0 * TILE;
  for (let j = 0; j < out.height; j++) {
    const z = out.minZ + (j + 0.5) * out.metresPerPixel;
    for (let i = 0; i < out.width; i++) {
      const x = out.minX + (i + 0.5) * out.metresPerPixel;
      const { px, py } = lonLatToPixel(proj.toLonLat({ x, z }), range.zoom);
      // Pixel centres are at +0.5.
      const fx = Math.min(mw - 1.001, Math.max(0, px - offX - 0.5));
      const fy = Math.min(mh - 1.001, Math.max(0, py - offY - 0.5));
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const a = (iy * mw + ix) * 3;
      const b = a + 3;
      const c = a + mw * 3;
      const d = c + 3;
      const o = (j * out.width + i) * 3;
      for (let k = 0; k < 3; k++) {
        const top = rgb[a + k] * (1 - tx) + rgb[b + k] * tx;
        const bottom = rgb[c + k] * (1 - tx) + rgb[d + k] * tx;
        result[o + k] = Math.round(top * (1 - ty) + bottom * ty);
      }
    }
  }
  return result;
}

export interface OrthoImage {
  rgb: Buffer;
  width: number;
  height: number;
}

/** Builds the image for a local rectangle at the given resolution from tiles at `zoom`. */
export async function orthoImage(
  cacheDir: string,
  proj: Projection,
  rect: { minX: number; minZ: number; width: number; height: number; metresPerPixel: number },
  zoom: number,
): Promise<OrthoImage> {
  const range = tileRange(
    proj,
    {
      minX: rect.minX,
      minZ: rect.minZ,
      maxX: rect.minX + rect.width * rect.metresPerPixel,
      maxZ: rect.minZ + rect.height * rect.metresPerPixel,
    },
    zoom,
  );
  const mosaic = await loadMosaic(cacheDir, range);
  return { rgb: resample(mosaic, proj, rect), width: rect.width, height: rect.height };
}

/** Quality at which AVIF comes as close to the original as the JPEG of quality 75 to 82 did, at two thirds of the size. */
export const PHOTO_QUALITY = 57;

export async function encodeAvif(img: OrthoImage): Promise<Buffer> {
  return sharp(img.rgb, { raw: { width: img.width, height: img.height, channels: 3 } })
    .avif({ quality: PHOTO_QUALITY, effort: 5, chromaSubsampling: '4:2:0' })
    .toBuffer();
}

export async function encodeJpeg(img: OrthoImage, quality: number): Promise<Buffer> {
  return sharp(img.rgb, { raw: { width: img.width, height: img.height, channels: 3 } })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();
}

/** Draws a 1-pixel polyline (local metres) onto an image, for debug overlays. */
export function drawPolyline(
  img: OrthoImage,
  rect: { minX: number; minZ: number; metresPerPixel: number },
  points: Vec2[],
  rgb: [number, number, number],
): void {
  for (let n = 1; n < points.length; n++) {
    const a = points[n - 1];
    const b = points[n];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (rect.metresPerPixel / 2)) + 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const i = Math.floor((a.x + (b.x - a.x) * t - rect.minX) / rect.metresPerPixel);
      const j = Math.floor((a.z + (b.z - a.z) * t - rect.minZ) / rect.metresPerPixel);
      if (i >= 0 && j >= 0 && i < img.width && j < img.height) img.rgb.set(rgb, (j * img.width + i) * 3);
    }
  }
}

/** Chunks (row, col) of `size` metres from the origin whose square lies within `radius` of any point. */
export function chunksNear(
  points: Vec2[],
  grid: { minX: number; minZ: number; rows: number; cols: number; size: number },
  radius: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const x0 = grid.minX + c * grid.size;
      const z0 = grid.minZ + r * grid.size;
      const near = points.some((p) => {
        const dx = Math.max(x0 - p.x, 0, p.x - (x0 + grid.size));
        const dz = Math.max(z0 - p.z, 0, p.z - (z0 + grid.size));
        return Math.hypot(dx, dz) <= radius;
      });
      if (near) out.push([r, c]);
    }
  }
  return out;
}
