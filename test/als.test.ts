import { describe, expect, it } from 'vitest';
import { fromLaea, toLaea } from '../tools/build-route/lib/laea';
import { lzwDecode, undoFloatPredictor } from '../tools/build-route/lib/cog';

describe('EPSG:3035 (LAEA)', () => {
  it('matches the EPSG guidance example', () => {
    const p = toLaea(50, 5);
    expect(p.e).toBeCloseTo(3962799.45, 1);
    expect(p.n).toBeCloseTo(2999718.85, 1);
  });

  it('maps the projection centre to the false origin', () => {
    const p = toLaea(52, 10);
    expect(p.e).toBeCloseTo(4321000, 3);
    expect(p.n).toBeCloseTo(3210000, 3);
  });

  it('puts the route start in the BEV tile', () => {
    const p = toLaea(48.321202, 14.303256);
    expect(Math.abs(p.e - 4640072)).toBeLessThan(5);
    expect(Math.abs(p.n - 2810159)).toBeLessThan(5);
  });

  it('round-trips to within a millimetre', () => {
    for (const [lat, lon] of [[48.3, 14.2], [50, 5], [52, 10], [47.1, 16.9], [55, -3]]) {
      const p = toLaea(lat, lon);
      const g = fromLaea(p.e, p.n);
      const back = toLaea(g.lat, g.lon);
      expect(Math.hypot(back.e - p.e, back.n - p.n)).toBeLessThan(0.001);
      expect(g.lat).toBeCloseTo(lat, 8);
      expect(g.lon).toBeCloseTo(lon, 8);
    }
  });
});

/** TIFF LZW encoder (MSB first, early change) for round-trip tests. */
function lzwEncode(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  let codeLen = 9;
  const put = (code: number) => {
    acc = (acc << codeLen) | code;
    bits += codeLen;
    while (bits >= 8) {
      out.push((acc >>> (bits - 8)) & 0xff);
      bits -= 8;
      acc &= (1 << bits) - 1;
    }
  };
  let dict = new Map<string, number>();
  let next = 258;
  const reset = () => {
    dict = new Map();
    next = 258;
    codeLen = 9;
  };
  put(256);
  let w = '';
  for (const byte of data) {
    const wc = w + ',' + byte;
    if (w === '' ) {
      w = String(byte);
      continue;
    }
    if (dict.has(wc)) {
      w = wc;
      continue;
    }
    put(w.includes(',') ? dict.get(w)! : Number(w));
    dict.set(wc, next++);
    // As libtiff: widen once the next free code exceeds the current maximum; clear before 4095.
    if (next === 4094) {
      put(256);
      reset();
    } else if (next >= 1 << codeLen) codeLen++;
    w = String(byte);
  }
  if (w !== '') put(w.includes(',') ? dict.get(w)! : Number(w));
  put(257);
  if (bits > 0) out.push((acc << (8 - bits)) & 0xff);
  return new Uint8Array(out);
}

describe('COG decoding', () => {
  it('decodes LZW across code-width changes and dictionary resets', () => {
    const data = new Uint8Array(40000);
    let s = 7;
    for (let i = 0; i < data.length; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      data[i] = i % 3 === 0 ? (s >>> 24) & 0xff : (i >> 6) & 0xff;
    }
    const decoded = lzwDecode(lzwEncode(data), data.length);
    expect(decoded.length).toBe(data.length);
    expect(Array.from(decoded)).toEqual(Array.from(data));
  });

  it('undoes the floating-point predictor', () => {
    const w = 5;
    const h = 3;
    const values = new Float32Array(w * h).map((_, i) => 250 + i * 0.37 - (i % 4) * 2.5);
    const raw = new Uint8Array(values.buffer);
    // Forward predictor: per row, bytes regrouped most significant first, then differenced.
    const encoded = new Uint8Array(w * h * 4);
    for (let r = 0; r < h; r++) {
      const row = new Uint8Array(w * 4);
      for (let i = 0; i < w; i++) for (let k = 0; k < 4; k++) row[k * w + i] = raw[(r * w + i) * 4 + (3 - k)];
      for (let j = row.length - 1; j > 0; j--) row[j] = (row[j] - row[j - 1]) & 0xff;
      encoded.set(row, r * w * 4);
    }
    expect(Array.from(undoFloatPredictor(encoded, w, h))).toEqual(Array.from(values));
  });
});
