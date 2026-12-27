// Checks the models made in code and draws them from all sides.
//   npm run check:models -- <part of a name or family …> [--out=folder] [--shard=1/4] [--no-pictures]
// Pictures: magenta = one looks through a hole, cyan = part hangs free, yellow = two colours flicker.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const out = args.find((a) => a.startsWith('--out='))?.slice(6) ?? 'node_modules/.cache/models';
const [part, shards] = (args.find((a) => a.startsWith('--shard='))?.slice(8) ?? '1/1').split('/').map(Number);
const wanted = args.filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase());
if (!wanted.length) {
  console.error('Which model? npm run check:models -- "<name>"; all of them: npm run test:models');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { catalogue } = (await server.ssrLoadModule('/tools/check-models/catalogue.ts')) as typeof import('./catalogue.ts');
  const { inspect, portrait } = (await server.ssrLoadModule('/tools/check-models/inspect.ts')) as typeof import('./inspect.ts');
  let bad = 0;
  const entries = catalogue().filter((e) => wanted.some((w) => e.name.toLowerCase().includes(w) || e.family === w));
  for (const [i, e] of entries.entries()) {
    if (i % shards !== part - 1) continue;
    const model = e.build();
    const start = performance.now();
    const faults = inspect(model);
    const took = ((performance.now() - start) / 1000).toFixed(1);
    const counts = [...new Set(faults.map((f) => f.kind))].map((k) => `${faults.filter((f) => f.kind === k).length} ${k}`);
    console.log(`${e.family}: ${e.name}: ${counts.join(', ') || 'sound'}; ${model.meshes.reduce((n, m) => n + m.indices.length / 3, 0)} triangles, ${took} s`);
    if (faults.length) bad++;
    const shown = new Map<string, number>();
    for (const f of faults) {
      const n = shown.get(f.kind) ?? 0;
      shown.set(f.kind, n + 1);
      if (n < 12) console.log(`  ${f.kind} at ${f.at.map((v) => v.toFixed(2)).join(', ')}  ${f.size.toFixed(3)}  ${f.colour}  ${f.note}`);
    }
    if (args.includes('--no-pictures')) continue;
    // Eight views on one sheet.
    const [w, h] = [900, 600];
    const views: Array<[number, number]> = [[40, 12], [140, 12], [220, 12], [320, 12], [90, 5], [0, 5], [180, 5], model.below ? [60, -25] : [30, 60]];
    const tiles = await Promise.all(
      views.map(async ([around, above], i) => {
        const p = portrait(model, around, above, 1400);
        const input = await sharp(p.rgb, { raw: { width: p.width, height: p.height, channels: 3 } }).resize(w - 8, h - 8, { fit: 'contain', background: '#c8c8c8' }).png().toBuffer();
        return { input, left: (i % 2) * w + 4, top: Math.floor(i / 2) * h + 4 };
      }),
    );
    const file = join(out, `${e.family} ${e.name}`.replace(/[^\p{L}\d]+/gu, '-') + '.png');
    await sharp({ create: { width: w * 2, height: h * 4, channels: 3, background: '#ffffff' } }).composite(tiles).png().toFile(file);
  }
  console.log(`${bad} models with faults${args.includes('--no-pictures') ? '' : `; pictures in ${out}`}`);
} finally {
  await server.close();
}
