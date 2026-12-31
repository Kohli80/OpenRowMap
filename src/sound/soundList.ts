// Every sound of the app (add-sounds, D1, D2): where it comes from, which piece of it is used, and how it is played.
// `npm run build:sounds` makes public/sounds/ from this list; the page of sources and the tests read it too.

export interface Recording {
  title: string;
  /** Page on which the licence stands. */
  page: string;
  /** The file itself, for the build. */
  file: string;
  by: string;
  licence: 'CC0 1.0';
}

const sardin = (id: string, title: string, slug: string, type: string, by = 'Joseph Sardin'): Recording => ({
  title: `BigSoundBank: ${title}`,
  page: `https://bigsoundbank.com/${slug}-s${id}.html`,
  file: `https://bigsoundbank.com/UPLOAD/${type}/${id}.${type}`,
  by,
  licence: 'CC0 1.0',
});

/** Licence of each read on its page on 31 December 2026: "CC0 (public domain): Free and royalty-free". */
export const RECORDINGS = {
  rowing: sardin('1513', 'Rowing Quickly', 'rowing-quickly', 'flac'),
  rowingSlowly: sardin('1514', 'Rowing slowly', 'rowing-slowly', 'flac'),
  waves: sardin('0265', 'Beach: Small Waves', 'beach-small-waves', 'ogg', 'DenisChardonnet'),
  brook: sardin('0864', 'Brooklet', 'brooklet', 'flac'),
  rain: sardin('1290', 'Rain on Puddle', 'rain-on-puddle', 'flac'),
  gulls: sardin('2573', 'Gulls on the Harbor', 'gulls-on-the-harbor', 'flac'),
  shipHorn: sardin('0262', 'Ocean Liner Horn #2', 'horn-of-a-ship-2', 'ogg', 'DenisChardonnet'),
  linerHorn: sardin('3507', 'Ocean Liner Horn #3', 'ocean-liner-horn-3', 'flac', 'Le tiroir du fond'),
} as const satisfies Record<string, Recording>;

/** An engine made in code, as no free recording was found: explosions per second, tones of hull and exhaust in Hz, share of rushing water. */
export interface Engine {
  beats: number;
  tones: readonly number[];
  wash: number;
}

export interface SoundEntry {
  from: keyof typeof RECORDINGS | Engine;
  /** Second at which the piece begins; for single sounds the build looks for the very beginning from there on. */
  at?: number;
  /** Length in seconds. */
  length: number;
  /** Loops are blended at their ends and even in loudness; single sounds fade out. */
  loop?: boolean;
  /** Everything below is taken out, Hz: rumble of the place of recording. */
  above?: number;
}

export const SOUNDS = {
  'water-calm': { from: 'waves', at: 12, length: 14, loop: true, above: 120 },
  'water-fast': { from: 'brook', at: 20, length: 10, loop: true, above: 120 },
  rain: { from: 'rain', at: 10, length: 12, loop: true, above: 200 },
  'catch-1': { from: 'rowing', at: 4.6, length: 0.95, above: 120 },
  'catch-2': { from: 'rowing', at: 7.08, length: 0.95, above: 120 },
  'catch-3': { from: 'rowing', at: 17.1, length: 0.95, above: 120 },
  'catch-4': { from: 'rowing', at: 24.48, length: 0.95, above: 120 },
  'finish-1': { from: 'rowingSlowly', at: 0.08, length: 1.3, above: 150 },
  'finish-2': { from: 'rowingSlowly', at: 5.58, length: 1.3, above: 150 },
  'finish-3': { from: 'rowingSlowly', at: 30.92, length: 1.3, above: 150 },
  'gull-1': { from: 'gulls', at: 15.42, length: 0.6, above: 900 },
  'gull-2': { from: 'gulls', at: 26.46, length: 0.6, above: 900 },
  'gull-3': { from: 'gulls', at: 39.02, length: 0.6, above: 900 },
  'gull-4': { from: 'gulls', at: 110.34, length: 0.7, above: 900 },
  'gull-5': { from: 'gulls', at: 111.42, length: 0.7, above: 900 },
  'horn-ship': { from: 'shipHorn', at: 0, length: 5, above: 60 },
  'horn-liner': { from: 'linerHorn', at: 0, length: 4.4, above: 40 },
  'engine-large': { from: { beats: 21, tones: [58, 116, 215, 390], wash: 0.35 }, length: 8, loop: true },
  'engine-ferry': { from: { beats: 43, tones: [86, 172, 330, 640], wash: 0.5 }, length: 8, loop: true },
  'engine-motor': { from: { beats: 92, tones: [184, 368, 820, 1650], wash: 0.4 }, length: 8, loop: true },
} as const satisfies Record<string, SoundEntry>;

export type SoundId = keyof typeof SOUNDS;
export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];
export const isLoop = (id: SoundId): boolean => 'loop' in SOUNDS[id];
export const variants = (kind: 'catch' | 'finish' | 'gull'): SoundId[] => SOUND_IDS.filter((id) => id.startsWith(`${kind}-`));

/** MP3 adds silence at both ends, so a loop has this much of its other end in front and behind, seconds. */
export const LOOP_MARGIN = 0.15;
export const soundFile = (id: SoundId): string => `sounds/${id}.mp3`;
