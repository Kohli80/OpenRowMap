// Forest and wood areas for the route asset (design R5).
import type { LonLat, Vec2 } from './geo.ts';
import { overpass, toPolygons, type BBox, type Polygon } from './osm.ts';
import { rasterise } from './water.ts';

export async function fetchVegetation(cacheDir: string, bbox: BBox, inside: (p: LonLat, ring: LonLat[]) => boolean): Promise<Polygon[]> {
  const b = bbox.join(',');
  const q =
    `[out:json][timeout:300];(` +
    `way["landuse"="forest"](${b});way["natural"~"^(wood|scrub)$"](${b});` +
    `relation["landuse"="forest"](${b});relation["natural"~"^(wood|scrub)$"](${b});` +
    `);out body geom;`;
  return toPolygons(await overpass(cacheDir, q), inside);
}

export interface MaskGrid {
  width: number;
  height: number;
  minX: number;
  minZ: number;
  cellSize: number;
}

/** Union of polygons (each with its holes) on the grid vertices; overlapping polygons do not cancel out. */
export function rasteriseUnion(polygons: Array<{ outer: Vec2[]; holes: Vec2[][] }>, grid: MaskGrid): Uint8Array {
  const mask = new Uint8Array(grid.width * grid.height);
  for (const p of polygons) {
    // Rasterise only the rows the polygon covers.
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const v of p.outer) {
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
    }
    const r0 = Math.max(0, Math.floor((minZ - grid.minZ) / grid.cellSize));
    const r1 = Math.min(grid.height - 1, Math.ceil((maxZ - grid.minZ) / grid.cellSize));
    if (r1 < r0) continue;
    const sub = { ...grid, minZ: grid.minZ + r0 * grid.cellSize, height: r1 - r0 + 1 };
    const part = rasterise([p.outer, ...p.holes], sub);
    const offset = r0 * grid.width;
    for (let i = 0; i < part.length; i++) if (part[i]) mask[offset + i] = 1;
  }
  return mask;
}

/** Packs a 0/1 mask into bits, LSB first. */
export function packBits(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(mask.length / 8));
  for (let i = 0; i < mask.length; i++) if (mask[i]) out[i >> 3] |= 1 << (i & 7);
  return out;
}
