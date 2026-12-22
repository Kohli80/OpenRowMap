// Block reader for cloud-optimised (Big)TIFF rasters over HTTP range requests (add-realistic-vegetation V1).
// Supports what the BEV ALS files use: one float32 band, 512 x 512 tiles, LZW, floating-point predictor.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const USER_AGENT = 'OpenRowMap-route-build/0.1';

/** Fetches bytes [start, end) of a URL, cached on disk under `cacheDir`. */
export async function fetchRange(cacheDir: string, url: string, start: number, end: number): Promise<Uint8Array> {
  mkdirSync(cacheDir, { recursive: true });
  const key = createHash('sha1').update(`${url}#${start}-${end}`).digest('hex');
  const file = join(cacheDir, key);
  if (existsSync(file)) return new Uint8Array(readFileSync(file));
  let lastError = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}`, 'User-Agent': USER_AGENT } });
      if (res.status === 206) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length === end - start) {
          writeFileSync(file, bytes);
          return bytes;
        }
        lastError = `short read ${bytes.length} of ${end - start}`;
      } else lastError = `status ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw new Error(`Range request failed for ${url} [${start}, ${end}): ${lastError}`);
}

/** TIFF LZW (MSB first, early change), as used by libtiff and GDAL. */
export function lzwDecode(input: Uint8Array, expected: number): Uint8Array {
  const out = new Uint8Array(expected);
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const length = new Int32Array(4096);
  for (let i = 0; i < 256; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
    length[i] = 1;
  }
  let op = 0;
  let bitPos = 0;
  let codeLen = 9;
  let next = 258;
  let old = -1;
  const totalBits = input.length * 8;
  const write = (code: number) => {
    const len = length[code];
    let p = op + len - 1;
    let c = code;
    while (c >= 0) {
      if (p < expected) out[p] = suffix[c];
      p--;
      c = prefix[c];
    }
    op += len;
  };
  while (bitPos + codeLen <= totalBits) {
    // Read codeLen bits, most significant first.
    let code = 0;
    for (let k = 0; k < codeLen; k++) {
      const bit = (input[(bitPos + k) >> 3] >> (7 - ((bitPos + k) & 7))) & 1;
      code = (code << 1) | bit;
    }
    bitPos += codeLen;
    if (code === 257) break;
    if (code === 256) {
      codeLen = 9;
      next = 258;
      old = -1;
      continue;
    }
    if (old === -1) {
      write(code);
      old = code;
      continue;
    }
    if (code < next) {
      write(code);
      if (next < 4096) {
        prefix[next] = old;
        suffix[next] = first[code];
        first[next] = first[old];
        length[next] = length[old] + 1;
        next++;
      }
    } else {
      // KwKwK case: the code being defined right now.
      if (next < 4096) {
        prefix[next] = old;
        suffix[next] = first[old];
        first[next] = first[old];
        length[next] = length[old] + 1;
        next++;
      }
      write(next - 1);
    }
    old = code;
    if (next >= (1 << codeLen) - 1 && codeLen < 12) codeLen++;
    if (op >= expected) break;
  }
  return out;
}

/**
 * Undoes the TIFF floating-point predictor (3) for one tile of 32-bit samples: per row, byte-wise
 * horizontal differencing over the row, whose bytes are grouped by significance (most significant first).
 */
export function undoFloatPredictor(bytes: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  const view = new DataView(out.buffer);
  const rowBytes = width * 4;
  const tmp = new Uint8Array(rowBytes);
  for (let r = 0; r < height; r++) {
    const o = r * rowBytes;
    tmp[0] = bytes[o];
    for (let i = 1; i < rowBytes; i++) tmp[i] = (tmp[i - 1] + bytes[o + i]) & 0xff;
    for (let i = 0; i < width; i++) {
      const b0 = tmp[i];
      const b1 = tmp[width + i];
      const b2 = tmp[2 * width + i];
      const b3 = tmp[3 * width + i];
      view.setUint32((r * width + i) * 4, ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0, true);
    }
  }
  return out;
}

export interface CogInfo {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  compression: number;
  predictor: number;
  /** Upper-left corner of the upper-left pixel in map units, and pixel size. */
  originX: number;
  originY: number;
  pixelX: number;
  pixelY: number;
  noData: number;
  tileOffsets: number[];
  tileByteCounts: number[];
}

/** Parses the first IFD of a (Big)TIFF, fetching out-of-header arrays as needed. */
export async function readCogInfo(read: (start: number, end: number) => Promise<Uint8Array>): Promise<CogInfo> {
  const head = await read(0, 65536);
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const le = head[0] === 0x49;
  const u16 = (o: number) => dv.getUint16(o, le);
  const u32 = (o: number) => dv.getUint32(o, le);
  const u64 = (o: number) => Number(dv.getBigUint64(o, le));
  const big = u16(2) === 43;
  if (!big && u16(2) !== 42) throw new Error('not a TIFF file');
  const ifd = big ? u64(8) : u32(4);
  const count = big ? u64(ifd) : u16(ifd);
  const entrySize = big ? 20 : 12;
  const typeSize: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8 };
  const tags = new Map<number, { type: number; count: number; valueAt: number }>();
  for (let i = 0; i < count; i++) {
    const o = ifd + (big ? 8 : 2) + i * entrySize;
    const tag = u16(o);
    const type = u16(o + 2);
    const n = big ? u64(o + 4) : u32(o + 4);
    const inline = (typeSize[type] ?? 1) * n <= (big ? 8 : 4);
    const valueAt = inline ? o + (big ? 12 : 8) : big ? u64(o + 12) : u32(o + 8);
    tags.set(tag, { type, count: n, valueAt: inline ? -1 - (o + (big ? 12 : 8)) : valueAt });
  }
  // Reads a tag's values, from the header or with an extra range request.
  const values = async (tag: number): Promise<number[]> => {
    const t = tags.get(tag);
    if (!t) return [];
    const size = typeSize[t.type] ?? 1;
    let buf: DataView;
    let base: number;
    if (t.valueAt < 0) {
      buf = dv;
      base = -1 - t.valueAt;
    } else if (t.valueAt + size * t.count <= head.length) {
      buf = dv;
      base = t.valueAt;
    } else {
      const bytes = await read(t.valueAt, t.valueAt + size * t.count);
      buf = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      base = 0;
    }
    const out: number[] = [];
    for (let i = 0; i < t.count; i++) {
      const o = base + i * size;
      if (t.type === 3) out.push(buf.getUint16(o, le));
      else if (t.type === 4) out.push(buf.getUint32(o, le));
      else if (t.type === 16) out.push(Number(buf.getBigUint64(o, le)));
      else if (t.type === 12) out.push(buf.getFloat64(o, le));
      else out.push(buf.getUint8(o));
    }
    return out;
  };
  const one = async (tag: number, fallback: number) => (await values(tag))[0] ?? fallback;
  const [tie, scale, noDataChars] = await Promise.all([values(33922), values(33550), values(42113)]);
  const noData = Number(String.fromCharCode(...noDataChars.filter((c) => c !== 0)));
  return {
    width: await one(256, 0),
    height: await one(257, 0),
    tileWidth: await one(322, 0),
    tileHeight: await one(323, 0),
    compression: await one(259, 1),
    predictor: await one(317, 1),
    originX: tie[3] - tie[0] * scale[0],
    originY: tie[4] + tie[1] * scale[1],
    pixelX: scale[0],
    pixelY: scale[1],
    noData: Number.isFinite(noData) ? noData : -9999,
    tileOffsets: await values(324),
    tileByteCounts: await values(325),
  };
}

/** A float32 COG raster with block cache; `sample` reads map coordinates bilinearly. */
export class CogRaster {
  private readonly blocks = new Map<number, Promise<Float32Array | null>>();
  /** Blocks fetched (from the network or the disk cache), for progress output. */
  loaded = 0;

  readonly info: CogInfo;
  private readonly read: (start: number, end: number) => Promise<Uint8Array>;

  private constructor(info: CogInfo, read: (start: number, end: number) => Promise<Uint8Array>) {
    this.info = info;
    this.read = read;
  }

  static async open(cacheDir: string, url: string): Promise<CogRaster> {
    const read = (start: number, end: number) => fetchRange(cacheDir, url, start, end);
    const info = await readCogInfo(read);
    if (info.compression !== 5 && info.compression !== 1) throw new Error(`unsupported TIFF compression ${info.compression}`);
    return new CogRaster(info, read);
  }

  /** The block with the given index, decoded; null where the file has no data for it. */
  block(index: number): Promise<Float32Array | null> {
    let p = this.blocks.get(index);
    if (!p) {
      p = (async () => {
        const offset = this.info.tileOffsets[index];
        const size = this.info.tileByteCounts[index];
        if (!size) return null;
        const raw = await this.read(offset, offset + size);
        this.loaded++;
        const { tileWidth: w, tileHeight: h } = this.info;
        const bytes = this.info.compression === 5 ? lzwDecode(raw, w * h * 4) : raw;
        if (this.info.predictor === 3) return undoFloatPredictor(bytes, w, h);
        return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + w * h * 4));
      })();
      this.blocks.set(index, p);
    }
    return p;
  }

  /** Makes sure all blocks covering the map rectangle are loaded, `parallel` requests at a time. */
  async preload(minX: number, minY: number, maxX: number, maxY: number, parallel = 6): Promise<void> {
    const { tileWidth: w, tileHeight: h, width, height } = this.info;
    const across = Math.ceil(width / w);
    const c0 = Math.max(0, Math.floor((minX - this.info.originX) / this.info.pixelX / w));
    const c1 = Math.min(across - 1, Math.floor((maxX - this.info.originX) / this.info.pixelX / w));
    const r0 = Math.max(0, Math.floor((this.info.originY - maxY) / this.info.pixelY / h));
    const r1 = Math.min(Math.ceil(height / h) - 1, Math.floor((this.info.originY - minY) / this.info.pixelY / h));
    const queue: number[] = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) queue.push(r * across + c);
    const workers = Array.from({ length: parallel }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) await this.block(i);
    });
    await Promise.all(workers);
  }

  /** Drops decoded blocks from memory (the disk cache stays). */
  release(): void {
    this.blocks.clear();
  }

  /** Pixel value at integer pixel (col, row), or NaN for no data / unloaded blocks. */
  private pixelSync(col: number, row: number, loaded: Map<number, Float32Array | null>): number {
    const { tileWidth: w, tileHeight: h, width, height } = this.info;
    if (col < 0 || row < 0 || col >= width || row >= height) return NaN;
    const index = Math.floor(row / h) * Math.ceil(width / w) + Math.floor(col / w);
    const block = loaded.get(index);
    if (!block) return NaN;
    const v = block[(row % h) * w + (col % w)];
    return v === this.info.noData || v < -1000 ? NaN : v;
  }

  /** Resolved blocks so far, for synchronous sampling after `preload`. */
  async snapshot(): Promise<Map<number, Float32Array | null>> {
    const out = new Map<number, Float32Array | null>();
    for (const [k, p] of this.blocks) out.set(k, await p);
    return out;
  }

  /** Bilinear sample at map coordinates (pixel centres at half-pixel offsets); NaN if any corner has no data. */
  sampler(loaded: Map<number, Float32Array | null>): (x: number, y: number) => number {
    const { originX, originY, pixelX, pixelY } = this.info;
    return (x: number, y: number) => {
      const fc = (x - originX) / pixelX - 0.5;
      const fr = (originY - y) / pixelY - 0.5;
      const c = Math.floor(fc);
      const r = Math.floor(fr);
      const tx = fc - c;
      const ty = fr - r;
      const a = this.pixelSync(c, r, loaded);
      const b = this.pixelSync(c + 1, r, loaded);
      const d = this.pixelSync(c, r + 1, loaded);
      const e = this.pixelSync(c + 1, r + 1, loaded);
      return (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
    };
  }
}
