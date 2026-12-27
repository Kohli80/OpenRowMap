// Bare-earth height model of Australia from laser scans, 5 m grid (Geoscience Australia, CC BY 4.0), from its coverage
// service in longitude and latitude. The free elevation tiles show the roofs of a city there instead of its ground.
import type { DemSampler } from './dem.ts';
import { fetchCached } from './fetchCached.ts';
import { readTiff } from './heightService.ts';

const SERVICE = 'https://services.ga.gov.au/gis/services/DEM_LiDAR_5m_2025/MapServer/WCSServer';
/** Pixel size, degrees: about 5 m from north to south. */
const STEP = 0.00005;
/** Largest edge of one request, pixels. */
const MAX_EDGE = 1000;
/** How far a place without a height looks for the nearest one, pixels. */
const REACH = 40;

/** Height sampler for the bounds. Water has no heights in the model: places there take those of the nearest shore, else 0. */
export async function loadAustralianHeights(cacheDir: string, bounds: { west: number; south: number; east: number; north: number }): Promise<DemSampler> {
  const west = Math.floor(bounds.west / STEP) - 3;
  const north = Math.ceil(bounds.north / STEP) + 3;
  const width = Math.ceil(bounds.east / STEP) + 3 - west;
  const height = north - Math.floor(bounds.south / STEP) + 3;
  const data = new Float32Array(width * height);
  const degrees = (n: number) => (n * STEP).toFixed(5);
  for (let y = 0; y < height; y += MAX_EDGE) {
    for (let x = 0; x < width; x += MAX_EDGE) {
      const [w, h] = [Math.min(MAX_EDGE, width - x), Math.min(MAX_EDGE, height - y)];
      const box = [west + x, north - y - h, west + x + w, north - y].map(degrees).join(',');
      const url = `${SERVICE}?service=WCS&version=1.0.0&request=GetCoverage&coverage=1&CRS=EPSG:4283&BBOX=${box}&WIDTH=${w}&HEIGHT=${h}&FORMAT=GeoTIFF`;
      const part = await readTiff(await fetchCached(cacheDir, url, undefined, (b) => b[0] === b[1] && (b[0] === 0x49 || b[0] === 0x4d)));
      if (part.width !== w || part.height !== h) throw new Error(`Height service sent ${part.width} x ${part.height} instead of ${w} x ${h}`);
      for (let r = 0; r < h; r++) data.set(part.data.subarray(r * w, r * w + w), (y + r) * width + x);
    }
  }
  const known = (v: number) => v > -50 && v < 3000;
  /** Nearest known height, ring by ring. */
  const at = (c: number, r: number): number => {
    for (let k = 0; k <= REACH; k++) {
      let best = Infinity;
      let found = 0;
      for (let dr = -k; dr <= k; dr++) {
        for (let dc = -k; dc <= k; dc += Math.abs(dr) === k ? 1 : Math.max(1, 2 * k)) {
          const [i, j] = [c + dc, r + dr];
          if (i < 0 || j < 0 || i >= width || j >= height) continue;
          const v = data[j * width + i];
          if (known(v) && dc * dc + dr * dr < best) [best, found] = [dc * dc + dr * dr, v];
        }
      }
      if (best < Infinity) return found;
    }
    return 0;
  };
  console.log(`  DEM: ${width} x ${height} heights from Geoscience Australia`);
  return {
    height(p) {
      const fx = p.lon / STEP - west - 0.5;
      const fy = north - p.lat / STEP - 0.5;
      const [c, r] = [Math.floor(fx), Math.floor(fy)];
      const [tx, ty] = [fx - c, fy - r];
      return (at(c, r) * (1 - tx) + at(c + 1, r) * tx) * (1 - ty) + (at(c, r + 1) * (1 - tx) + at(c + 1, r + 1) * tx) * ty;
    },
  };
}
