import { PNG } from 'pngjs';
import { fetchCached } from './fetchCached.ts';
import type { LonLat } from './geo.ts';

// Terrain Tiles on AWS (Mapzen/Tilezen), Terrarium encoding. In Austria the source is DGM Österreich.
const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const TILE_SIZE = 256;

function lonToPixel(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * 2 ** zoom;
}

function latToPixel(lat: number, zoom: number): number {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE_SIZE * 2 ** zoom;
}

export interface DemSampler {
  /** Bilinear height in metres above sea level. */
  height(p: LonLat): number;
}

/** Downloads (or reads from cache) all tiles covering the bounds and returns a sampler. */
export async function loadTerrarium(
  cacheDir: string,
  zoom: number,
  bounds: { west: number; south: number; east: number; north: number },
): Promise<DemSampler> {
  const x0 = Math.floor(lonToPixel(bounds.west, zoom) / TILE_SIZE);
  const x1 = Math.floor(lonToPixel(bounds.east, zoom) / TILE_SIZE);
  const y0 = Math.floor(latToPixel(bounds.north, zoom) / TILE_SIZE);
  const y1 = Math.floor(latToPixel(bounds.south, zoom) / TILE_SIZE);

  const tiles = new Map<string, Float32Array>();
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const png = PNG.sync.read(await fetchCached(cacheDir, `${TILE_URL}/${zoom}/${tx}/${ty}.png`));
      const h = new Float32Array(TILE_SIZE * TILE_SIZE);
      for (let i = 0; i < h.length; i++) {
        const r = png.data[i * 4];
        const g = png.data[i * 4 + 1];
        const b = png.data[i * 4 + 2];
        h[i] = r * 256 + g + b / 256 - 32768;
      }
      tiles.set(`${tx}/${ty}`, h);
    }
  }
  console.log(`  DEM: ${tiles.size} tiles at zoom ${zoom}`);

  const pixel = (px: number, py: number): number => {
    const tx = Math.floor(px / TILE_SIZE);
    const ty = Math.floor(py / TILE_SIZE);
    const tile = tiles.get(`${tx}/${ty}`);
    if (!tile) throw new Error(`DEM tile ${zoom}/${tx}/${ty} not loaded`);
    return tile[(py - ty * TILE_SIZE) * TILE_SIZE + (px - tx * TILE_SIZE)];
  };

  return {
    height(p) {
      // Pixel centres are at +0.5.
      const fx = lonToPixel(p.lon, zoom) - 0.5;
      const fy = latToPixel(p.lat, zoom) - 0.5;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const top = pixel(ix, iy) * (1 - tx) + pixel(ix + 1, iy) * tx;
      const bottom = pixel(ix, iy + 1) * (1 - tx) + pixel(ix + 1, iy + 1) * tx;
      return top * (1 - ty) + bottom * ty;
    },
  };
}
