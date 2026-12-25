// Lossless packing of the binary assets for the published build (tools/build-assets). Hosts send .bin files
// uncompressed, and plain compression finds little in numbers, so neighbouring values are subtracted from each other
// and the bytes sorted by significance before compressing. Kept free of imports, because Node loads it as well.

/** "ORPK"; no unpacked file starts with it. */
const MAGIC = 0x4b50524f;
export const PACK_HEADER = 12;

export interface Filter {
  /** Bytes per value. */
  word: 1 | 2 | 4;
  /** Values back to the one subtracted; 0 for none. */
  stride: number;
  /** Values per row of a grid, which is then predicted from the left, the upper and the upper left value; 0 for none. */
  row: number;
}

const wordsOf = (buffer: ArrayBuffer, word: 1 | 2 | 4, n: number) =>
  word === 1 ? new Uint8Array(buffer, 0, n) : word === 2 ? new Uint16Array(buffer, 0, n) : new Uint32Array(buffer, 0, n);

/** Differences, sorted into byte planes. */
export function applyFilter(raw: Uint8Array, { word, stride, row }: Filter): Uint8Array {
  const n = Math.floor(raw.length / word);
  // Copied with the constructor: slice() of a Node Buffer would share its memory.
  const v = wordsOf(new Uint8Array(raw).buffer, word, n);
  const out = new Uint8Array(raw);
  for (let i = 0; i < n; i++) {
    const left = stride && i >= stride ? v[i - stride] : 0;
    const up = row && i >= row ? v[i - row] : 0;
    const corner = row && i >= row + stride ? v[i - row - stride] : 0;
    const d = v[i] - left - up + corner;
    for (let p = 0; p < word; p++) out[p * n + i] = d >> (8 * p);
  }
  return out;
}

export function undoFilter(data: Uint8Array, { word, stride, row }: Filter): ArrayBuffer {
  const n = Math.floor(data.length / word);
  const out = new Uint8Array(data);
  const v = wordsOf(out.buffer, word, n);
  for (let i = 0; i < n; i++) {
    let d = data[i];
    for (let p = 1; p < word; p++) d |= data[p * n + i] << (8 * p);
    const left = stride && i >= stride ? v[i - stride] : 0;
    const up = row && i >= row ? v[i - row] : 0;
    const corner = row && i >= row + stride ? v[i - row - stride] : 0;
    v[i] = d + left + up - corner;
  }
  return out.buffer;
}

/** Header: magic, word, stride, row (Uint16), length of the unpacked file (Uint32). */
export function packHeader({ word, stride, row }: Filter, length: number): Uint8Array {
  const view = new DataView(new ArrayBuffer(PACK_HEADER));
  view.setUint32(0, MAGIC, true);
  view.setUint8(4, word);
  view.setUint8(5, stride);
  view.setUint16(6, row, true);
  view.setUint32(8, length, true);
  return new Uint8Array(view.buffer);
}

/** The unpacked file; files that are not packed, as on the development server, come back as they are. */
export async function unpack(file: ArrayBuffer): Promise<ArrayBuffer> {
  if (file.byteLength < PACK_HEADER) return file;
  const view = new DataView(file);
  if (view.getUint32(0, true) !== MAGIC) return file;
  const filter: Filter = { word: view.getUint8(4) as Filter['word'], stride: view.getUint8(5), row: view.getUint16(6, true) };
  const stream = new Blob([new Uint8Array(file, PACK_HEADER)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  if (data.length !== view.getUint32(8, true)) throw new Error('packed file is damaged');
  return undoFilter(data, filter);
}
