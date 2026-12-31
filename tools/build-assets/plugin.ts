// Publishes the files of public/ with a checksum in their name, and the binary ones packed without loss.
// Runs with `npm run build`; public/ itself stays as the build scripts wrote it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { applyFilter, packHeader, type Filter } from '../../src/assets/packFormat.ts';

/** Folders of public/ that the app loads through src/assets/assets.ts; public/_headers lets browsers keep them for good. */
const FOLDERS = ['models', 'routes', 'sounds', 'textures'];
/** Raise when the packing changes, so that the names change too. */
const PACK_VERSION = 1;

/** Smallest of all filters; `rows` are the widths of grids the file may hold. */
export function pack(raw: Uint8Array, rows: number[] = []): Uint8Array {
  const filters: Filter[] = [];
  for (const word of [1, 2, 4] as const) for (const stride of [0, 1, 2, 3, 4, 6, 7, 8, 10]) filters.push({ word, stride, row: 0 });
  for (const row of rows) filters.push({ word: 2, stride: 1, row });
  let best: { filter: Filter; data: Uint8Array; size: number } | undefined;
  for (const filter of filters) {
    const data = applyFilter(raw, filter);
    const size = deflateSync(data, { level: 4 }).length;
    if (!best || size < best.size) best = { filter, data, size };
  }
  return Buffer.concat([packHeader(best!.filter, raw.length), deflateSync(best!.data, { level: 9, memLevel: 9 })]);
}

function* filesIn(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* filesIn(path);
    else yield path;
  }
}

function publishedNames(publicDir: string): Record<string, string> {
  const names: Record<string, string> = {};
  for (const folder of FOLDERS) {
    if (!existsSync(join(publicDir, folder))) continue;
    for (const path of filesIn(join(publicDir, folder))) {
      const name = relative(publicDir, path).replaceAll('\\', '/');
      const hash = createHash('sha256').update(`${PACK_VERSION}`).update(readFileSync(path)).digest('hex').slice(0, 8);
      names[name] = name.replace(/(\.\w+)$/, `-${hash}$1`);
    }
  }
  return names;
}

export function publishAssets(): Plugin {
  let names: Record<string, string> = {};
  let outDir = '';
  return {
    name: 'publish-assets',
    apply: 'build',
    config(config) {
      names = publishedNames(join(config.root ?? process.cwd(), 'public'));
      return { define: { __ASSET_NAMES__: JSON.stringify(names) } };
    },
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      let before = 0;
      let after = 0;
      for (const [name, published] of Object.entries(names)) {
        const path = join(outDir, name);
        if (!existsSync(path)) continue; // a failed build
        if (name.endsWith('.bin')) {
          const raw = readFileSync(path);
          const packed = pack(raw, name.endsWith('/terrain.bin') ? [JSON.parse(readFileSync(join('public', dirname(name), 'route.json'), 'utf8')).terrain.width] : []);
          before += raw.length;
          after += packed.length;
          writeFileSync(path, packed);
        }
        renameSync(path, join(outDir, published));
      }
      if (before) console.log(`packed binary assets: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
    },
  };
}
