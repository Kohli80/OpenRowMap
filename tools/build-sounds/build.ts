// Makes public/sounds/ from the list in src/sound/soundList.ts (add-sounds, D2): cuts the recordings, blends the ends
// of loops, evens out the loudness, makes the engines and encodes everything as mono MP3. Needs ffmpeg, in the PATH or
// named by the environment variable FFMPEG. Downloads are kept in cache/.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOP_MARGIN, RECORDINGS, SOUNDS, isLoop, soundFile, type Engine, type SoundEntry, type SoundId } from '../../src/sound/soundList.ts';

const RATE = 44_100;
const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, 'cache');
const target = join(here, '../../public');
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
/** Loudness of loops (mean) and single sounds (loudest tenth of a second), and the highest peak, dB. */
const LOOP_DB = -22;
const SINGLE_DB = -14;
const PEAK_DB = -1.5;
/** The ends of a loop are blended over this many seconds. */
const BLEND = 1;

const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));
const gain = (d: number) => 10 ** (d / 20);
const rms = (x: Float32Array, from = 0, to = x.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] ** 2;
  return Math.sqrt(s / (to - from));
};
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

async function original(url: string): Promise<string> {
  const path = join(cache, basename(url));
  if (!existsSync(path)) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok || !res.headers.get('content-type')?.startsWith('audio/')) throw new Error(`${url}: ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return path;
}

function decode(path: string, from: number, length: number, above = 20): Float32Array {
  // Cut after filtering, so that the filter has settled.
  const filter = `highpass=f=${above},highpass=f=${above},atrim=${from}:${from + length},asetpts=PTS-STARTPTS`;
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', path, '-af', filter, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

/** Where a sound really begins: the first hundredth of a second within 14 dB of its loudest one. */
function attack(x: Float32Array): number {
  const w = RATE / 100;
  const levels: number[] = [];
  for (let i = 0; i + w <= x.length; i += w) levels.push(db(rms(x, i, i + w)));
  const most = Math.max(...levels.slice(0, 70));
  return Math.max(0, (levels.findIndex((l) => l > most - 14) - 1) * w);
}

function single(x: Float32Array, seconds: number): Float32Array {
  const start = attack(x);
  const out = x.slice(start, start + Math.round(seconds * RATE));
  const rise = 0.004 * RATE;
  const fall = 0.4 * out.length;
  for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, i / rise) * Math.min(1, (out.length - 1 - i) / fall) ** 1.5;
  let loudest = 0;
  for (let i = 0; i + 4410 <= out.length; i += 1102) loudest = Math.max(loudest, rms(out, i, i + 4410));
  const g = Math.min(gain(SINGLE_DB) / loudest, gain(PEAK_DB) / peak(out));
  return out.map((v) => v * g);
}

/** Evens out slow swells, then blends what follows the piece into its beginning; the sum of two unlike noises keeps its loudness with a root. */
function loop(x: Float32Array, seconds: number): Float32Array {
  const n = Math.round(seconds * RATE);
  const b = x.length - n;
  const out = x.slice(0, n);
  for (let i = 0; i < b; i++) out[i] = x[i] * Math.sqrt(i / b) + x[n + i] * Math.sqrt(1 - i / b);
  return out;
}

/** Random numbers that are the same in every run. */
function chance(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each explosion lets hull and exhaust ring; written in a circle, so the loop has no joint. */
function engine({ beats, tones, wash }: Engine, seconds: number): Float32Array {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  const random = chance(Math.round(beats * 1000));
  const count = Math.round(beats * seconds);
  // Six cylinders, none quite like the other.
  const cylinders = Array.from({ length: 6 }, () => 0.75 + 0.5 * random());
  for (let k = 0; k < count; k++) {
    const start = Math.round(((k + 0.12 * (random() - 0.5)) / count) * n);
    const strength = cylinders[k % 6] * (0.9 + 0.2 * random());
    for (const [i, tone] of tones.entries()) {
      const f = tone * (1 + 0.01 * (random() - 0.5));
      const fade = 5 / f;
      const a = strength / (1 + 0.55 * i);
      for (let j = 0; j < fade * 5 * RATE; j++) {
        const t = j / RATE;
        out[(start + j + n) % n] += a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / fade) * Math.min(1, t * 900);
      }
    }
  }
  const level = rms(out);
  // The water at the stern: soft noise, twice round so that the filter meets its own beginning.
  const noise = Float32Array.from({ length: n }, () => random() * 2 - 1);
  let low = 0;
  let lower = 0;
  const rush = new Float32Array(n);
  for (let i = 0; i < 2 * n; i++) {
    low += (noise[i % n] - low) * 0.12;
    lower += (low - lower) * 0.02;
    rush[i % n] = low - lower;
  }
  const g = (wash * level) / rms(rush);
  for (let i = 0; i < n; i++) out[i] += rush[i] * g * (1 + 0.25 * Math.sin((2 * Math.PI * 3 * i) / n));
  return out;
}

/** Refuses a loop whose joint one would hear: a leap of the level or of the wave itself. */
function checkLoop(id: string, x: Float32Array): void {
  const w = Math.round(0.25 * RATE);
  const step = Math.abs(db(rms(x, 0, w)) - db(rms(x, x.length - w)));
  let usual = 0;
  for (let i = 1; i < x.length; i++) usual = Math.max(usual, Math.abs(x[i] - x[i - 1]));
  if (step > 5) throw new Error(`${id}: the level leaps by ${step.toFixed(1)} dB at the joint`);
  if (Math.abs(x[0] - x[x.length - 1]) > usual) throw new Error(`${id}: click at the joint`);
}

mkdirSync(cache, { recursive: true });
mkdirSync(join(target, 'sounds'), { recursive: true });
let total = 0;
for (const [id, entry] of Object.entries(SOUNDS) as Array<[SoundId, SoundEntry]>) {
  let x: Float32Array;
  if (typeof entry.from === 'object') x = engine(entry.from, entry.length);
  else {
    const path = await original(RECORDINGS[entry.from].file);
    const extra = isLoop(id) ? BLEND : 1;
    const piece = decode(path, entry.at ?? 0, entry.length + extra, entry.above);
    x = isLoop(id) ? loop(piece, entry.length) : single(piece, entry.length);
  }
  if (isLoop(id)) {
    // Single hard drops would keep the whole rain quiet: round them off.
    const most = 4 * rms(x);
    x = x.map((v) => most * Math.tanh(v / most));
    const g = Math.min(gain(LOOP_DB) / rms(x), gain(PEAK_DB) / peak(x));
    x = x.map((v) => v * g);
    checkLoop(id, x);
    const m = Math.round(LOOP_MARGIN * RATE);
    const wide = new Float32Array(x.length + 2 * m);
    for (let i = 0; i < wide.length; i++) wide[i] = x[(i - m + x.length) % x.length];
    x = wide;
  }
  if (peak(x) > gain(PEAK_DB) + 1e-4) throw new Error(`${id} is too loud`);
  const file = join(target, soundFile(id));
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-c:a', 'libmp3lame', '-b:a', '64k', file], { input: Buffer.from(x.buffer) });
  const size = readFileSync(file).length;
  total += size;
  console.log(`${id.padEnd(13)} ${(x.length / RATE).toFixed(2).padStart(6)} s  mean ${db(rms(x)).toFixed(1)} dB  peak ${db(peak(x)).toFixed(1)} dB  ${(size / 1000).toFixed(0)} kB`);
}
for (const f of readdirSync(join(target, 'sounds'))) if (!(f.replace('.mp3', '') in SOUNDS)) rmSync(join(target, 'sounds', f));
console.log(`${(total / 1000).toFixed(0)} kB together`);
if (total > 1e6) throw new Error('more than 1 MB');
