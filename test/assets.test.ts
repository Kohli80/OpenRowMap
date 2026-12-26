import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assetUrl } from '../src/assets/assets';
import { applyFilter, undoFilter, unpack } from '../src/assets/packFormat';
import { detailFile, treeFile, type RouteMeta } from '../src/route/routeFormat';
import { pack } from '../tools/build-assets/plugin';

const bufferOf = (b: Uint8Array) => new Uint8Array(b).buffer;
const same = (a: ArrayBuffer, b: Uint8Array) => Buffer.compare(Buffer.from(a), b) === 0;

describe('packed assets', () => {
  it('undoes every filter exactly, also for odd lengths and overflowing differences', () => {
    const raw = Uint8Array.from({ length: 1003 }, (_, i) => (i * i * 31 + (i % 7) * 97) & 255);
    for (const word of [1, 2, 4] as const) {
      for (const stride of [0, 1, 3, 10]) {
        for (const row of [0, 17]) expect(same(undoFilter(applyFilter(raw, { word, stride, row }), { word, stride, row }), raw)).toBe(true);
      }
    }
  });

  const routes = readdirSync('public/routes');
  const files = ['models/rower.bin', 'models/waves.bin', 'textures/trees.bin', ...routes.flatMap((r) => ['path', 'water', 'terrain', 'buildings'].map((f) => `routes/${r}/${f}.bin`))];
  it.each(files)('%s comes back byte for byte and smaller', async (file) => {
    const raw = readFileSync(`public/${file}`);
    const rows = file.endsWith('terrain.bin') ? [JSON.parse(readFileSync(`public/${file.replace('terrain.bin', 'route.json')}`, 'utf8')).terrain.width] : [];
    const packed = pack(raw, rows);
    expect(packed.length).toBeLessThan(raw.length * 0.6);
    expect(same(await unpack(bufferOf(packed)), raw)).toBe(true);
  }, 120_000);

  it('passes files through that are not packed', async () => {
    const raw = readFileSync('public/routes/linz-ottensheim/path.bin');
    expect(same(await unpack(bufferOf(raw)), raw)).toBe(true);
    expect((await unpack(new ArrayBuffer(3))).byteLength).toBe(3);
  });

  it('rejects a damaged file', async () => {
    const packed = pack(new Uint8Array(5000).fill(7));
    packed[8] ^= 1;
    await expect(unpack(bufferOf(packed))).rejects.toThrow();
  });

  it('uses the published name where there is one', () => {
    const names = { 'models/waves.bin': 'models/waves-12345678.bin' };
    expect(assetUrl('./models/waves.bin', './', names)).toBe('./models/waves-12345678.bin');
    expect(assetUrl('./models/other.bin', './', names)).toBe('./models/other.bin');
  });

  it.each(routes)('%s has every picture and tree file it names', (route) => {
    const meta: RouteMeta = JSON.parse(readFileSync(`public/routes/${route}/route.json`, 'utf8'));
    const named = [meta.ortho.base.file, ...meta.ortho.detail.chunks.map(([r, c]) => detailFile(meta.ortho, r, c)), ...(meta.trees?.chunks ?? []).map(([r, c]) => treeFile(meta.trees!, r, c))];
    expect(named.filter((f) => !existsSync(`public/routes/${route}/${f}`))).toEqual([]);
  });
});
