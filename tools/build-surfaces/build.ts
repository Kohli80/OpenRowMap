// Packs photo-scanned surfaces from Poly Haven (CC0) into public/textures/surfaces.avif: one square per surface, below
// each other. Red and green hold the normal map, blue the brightness relative to the mean of the surface (128 = mean),
// so the app keeps its own wall colours and takes only relief and grain from the photo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { SURFACE_PIXELS, SURFACES } from '../../src/world/surfaceList.ts';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, 'cache');
mkdirSync(cache, { recursive: true });

async function map(asset: string, kind: 'diff' | 'nor_gl'): Promise<Buffer> {
  const file = `${asset}_${kind}_1k.jpg`;
  const path = join(cache, file);
  if (!existsSync(path)) {
    const res = await fetch(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${asset}/${file}`);
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(path);
}

const N = SURFACE_PIXELS;
const out = Buffer.alloc(N * N * SURFACES.length * 3);
for (const [layer, s] of SURFACES.entries()) {
  const [diff, normal] = await Promise.all([map(s.asset, 'diff'), map(s.asset, 'nor_gl')]);
  const grey = await sharp(diff).resize(N, N).greyscale().raw().toBuffer();
  // The slow changes over the picture would show as a repeating pattern from afar: take most of them out.
  const slow = await sharp(await sharp(Buffer.concat([grey]), { raw: { width: N, height: N, channels: 1 } }).png().toBuffer()).blur(N / 10).greyscale().raw().toBuffer();
  const rgb = await sharp(normal).resize(N, N).removeAlpha().raw().toBuffer();
  const mean = grey.reduce((a, v) => a + v, 0) / grey.length;
  for (let i = 0; i < N * N; i++) {
    const o = (layer * N * N + i) * 3;
    for (const ch of [0, 1]) out[o + ch] = Math.max(0, Math.min(255, Math.round(128 + (rgb[i * 3 + ch] - 128) * (s.contrast ?? 1))));
    const even = grey[i] - 0.75 * (slow[i] - mean);
    out[o + 2] = Math.max(0, Math.min(255, Math.round(128 + (even / mean - 1) * 128 * (s.contrast ?? 1))));
  }
}
const target = join(here, '../../public/textures/surfaces.avif');
mkdirSync(dirname(target), { recursive: true });
// Full colour resolution, because the colours are the relief.
const picture = await sharp(out, { raw: { width: N, height: N * SURFACES.length, channels: 3 } }).avif({ quality: 65, effort: 5, chromaSubsampling: '4:4:4' }).toBuffer();
writeFileSync(target, picture);
console.log(`${target}: ${picture.length} bytes, ${SURFACES.length} surfaces`);
