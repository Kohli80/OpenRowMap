// Ground picture for a city route, drawn from map data (add-london-test-route): there is no aerial photo
// of London with a free licence. Seen from the river it only shows between the buildings.
import sharp from 'sharp';
import type { Vec2 } from './geo.ts';
import type { OrthoImage } from './ortho.ts';

export interface GroundShape {
  /** Rings of an area, or one line if `width` is given. */
  rings: Vec2[][];
  color: string;
  width?: number;
  /** Drawn in this order, low first. */
  layer: number;
}

export interface GroundRect {
  minX: number;
  minZ: number;
  width: number;
  height: number;
  metresPerPixel: number;
}

export async function drawGround(shapes: GroundShape[], rect: GroundRect, background = '#8f8b83'): Promise<OrthoImage> {
  const { minX, minZ, width, height, metresPerPixel: mpp } = rect;
  const maxX = minX + width * mpp;
  const maxZ = minZ + height * mpp;
  const items = shapes
    .filter((s) => {
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const p of s.rings[0]) {
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        z0 = Math.min(z0, p.z);
        z1 = Math.max(z1, p.z);
      }
      const pad = s.width ?? 0;
      return x1 + pad > minX && x0 - pad < maxX && z1 + pad > minZ && z0 - pad < maxZ;
    })
    .sort((a, b) => a.layer - b.layer);
  const path = (s: GroundShape) =>
    s.rings.map((r) => `M${r.map((p) => `${((p.x - minX) / mpp).toFixed(1)} ${((p.z - minZ) / mpp).toFixed(1)}`).join('L')}${s.width ? '' : 'Z'}`).join('');
  const body = items
    .map((s) =>
      s.width
        ? `<path d="${path(s)}" fill="none" stroke="${s.color}" stroke-width="${(s.width / mpp).toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>`
        : `<path d="${path(s)}" fill="${s.color}" fill-rule="evenodd"/>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${background}"/>${body}</svg>`;
  const { data } = await sharp(Buffer.from(svg), { unlimited: true }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  // Grain at two scales, so large areas do not look painted.
  const rgb = Buffer.from(data);
  const hash = (x: number, z: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const x = Math.floor(minX / mpp) + i;
      const z = Math.floor(minZ / mpp) + j;
      const f = 1 + (hash(x, z) - 0.5) * 0.13 + (hash(x >> 3, z >> 3) - 0.5) * 0.08;
      const o = (j * width + i) * 3;
      for (let k = 0; k < 3; k++) rgb[o + k] = Math.min(255, rgb[o + k] * f);
    }
  }
  return { rgb, width, height };
}
