// True colour pictures of Sentinel-2 (Copernicus, free and open), 10 m per pixel, from the cloud-optimised files on AWS.
import { inflateSync } from 'node:zlib';
import { fetchRange, readCogInfo, type CogInfo } from './cog.ts';
import { toUtm } from './utm.ts';
import type { LonLat } from './geo.ts';

export interface SatelliteScene {
  /** Files of neighbouring tiles from one pass, the preferred one first. */
  urls: string[];
  zone: number;
  /** Where the sun stood, degrees from north and above the horizon. */
  sunAzimuth: number;
  sunElevation: number;
}

/** Loads what the points need and returns a sampler for the colour as shown on screen, 0 to 255 per channel. */
export async function loadSatellite(cacheDir: string, scene: SatelliteScene, corners: LonLat[]): Promise<(p: LonLat) => [number, number, number]> {
  const at = corners.map((p) => toUtm(p, scene.zone));
  const box = { e0: Math.min(...at.map((p) => p.e)) - 60, e1: Math.max(...at.map((p) => p.e)) + 60, n0: Math.min(...at.map((p) => p.n)) - 60, n1: Math.max(...at.map((p) => p.n)) + 60 };
  const files: Array<{ info: CogInfo; tiles: Map<number, Buffer> }> = [];
  for (const url of scene.urls) {
    const read = (a: number, b: number) => fetchRange(cacheDir, url, a, b);
    const info = await readCogInfo(read);
    if (info.compression !== 8 || info.predictor !== 2) throw new Error('unexpected coding of the satellite picture');
    const { tileWidth: tw, tileHeight: th } = info;
    const across = Math.ceil(info.width / tw);
    const tiles = new Map<number, Buffer>();
    const span = (a: number, b: number, size: number, count: number) => [Math.max(0, Math.floor(a / size)), Math.min(count - 1, Math.floor(b / size))];
    const [c0, c1] = span((box.e0 - info.originX) / info.pixelX, (box.e1 - info.originX) / info.pixelX, tw, across);
    const [r0, r1] = span((info.originY - box.n1) / info.pixelY, (info.originY - box.n0) / info.pixelY, th, Math.ceil(info.height / th));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * across + c;
        const px = inflateSync(await read(info.tileOffsets[i], info.tileOffsets[i] + info.tileByteCounts[i]));
        for (let y = 0; y < th; y++) for (let k = y * tw * 3 + 3; k < (y + 1) * tw * 3; k++) px[k] = (px[k] + px[k - 3]) & 255;
        tiles.set(i, px);
      }
    }
    files.push({ info, tiles });
  }
  /** Colour from one file, or undefined where it has none. */
  const from = ({ info, tiles }: (typeof files)[number], e: number, n: number): [number, number, number] | undefined => {
    const fx = (e - info.originX) / info.pixelX - 0.5;
    const fy = (info.originY - n) / info.pixelY - 0.5;
    const [x, y] = [Math.floor(fx), Math.floor(fy)];
    if (x < 0 || y < 0 || x + 1 >= info.width || y + 1 >= info.height) return undefined;
    const across = Math.ceil(info.width / info.tileWidth);
    const out: [number, number, number] = [0, 0, 0];
    for (const [dx, dy, w] of [[0, 0, (1 - fx + x) * (1 - fy + y)], [1, 0, (fx - x) * (1 - fy + y)], [0, 1, (1 - fx + x) * (fy - y)], [1, 1, (fx - x) * (fy - y)]]) {
      const [px, py] = [x + dx, y + dy];
      const tile = tiles.get(Math.floor(py / info.tileHeight) * across + Math.floor(px / info.tileWidth));
      const o = ((py % info.tileHeight) * info.tileWidth + (px % info.tileWidth)) * 3;
      if (!tile || tile[o] + tile[o + 1] + tile[o + 2] === 0) return undefined;
      for (let k = 0; k < 3; k++) out[k] += tile[o + k] * w;
    }
    return out;
  };
  // The tiles are freed from haze one by one and differ in tone; the others are fitted to the first where they overlap.
  const fits = files.map((f, i) => {
    const pairs: Array<[[number, number, number], [number, number, number]]> = [];
    if (i > 0) for (let e = box.e0; e < box.e1; e += 90) for (let n = box.n0; n < box.n1; n += 90) {
      const [a, b] = [from(files[0], e, n), from(f, e, n)];
      if (a && b) pairs.push([a, b]);
    }
    return [0, 1, 2].map((k) => {
      if (pairs.length < 500) return { gain: 1, offset: 0 };
      const at = (j: 0 | 1, q: number) => pairs.map((p) => p[j][k]).sort((x, y) => x - y)[Math.floor(q * (pairs.length - 1))];
      const gain = (at(0, 0.85) - at(0, 0.2)) / Math.max(1, at(1, 0.85) - at(1, 0.2));
      return { gain, offset: at(0, 0.2) - gain * at(1, 0.2) };
    });
  });
  return (p) => {
    const { e, n } = toUtm(p, scene.zone);
    for (const [i, f] of files.entries()) {
      const c = from(f, e, n);
      if (c) return c.map((v, k) => Math.min(255, Math.max(0, v * fits[i][k].gain + fits[i][k].offset))) as [number, number, number];
    }
    return [70, 80, 60];
  };
}
