import type { ShipKind } from '../world/traffic';
import { variants, type SoundId } from './soundList';

// What is to be heard, worked out from what is to be seen (add-sounds, D3 to D5). Knows nothing of Web Audio.

export const SOUND_KINDS = ['all', 'surroundings', 'off'] as const;
/** Everything, everything but the strokes, or nothing. */
export type SoundKind = (typeof SOUND_KINDS)[number];
export const isSoundKind = (v: unknown): v is SoundKind => (SOUND_KINDS as readonly unknown[]).includes(v);

export interface HeardShip {
  kind: ShipKind;
  x: number;
  z: number;
  /** Over ground, m/s; 0 when moored, and for the cable ferry, which the current drives. */
  speed: number;
  length: number;
}

/** What the world tells of its last frame. */
export interface Heard {
  /** The blades have entered or left the water. */
  catch: boolean;
  finish: boolean;
  /** Speed of the boat through the water, m/s. */
  speed: number;
  boat: { x: number; z: number };
  /** Place of the camera and its direction to the right, level. */
  ear: { x: number; z: number; rightX: number; rightZ: number };
  gulls: { x: number; z: number };
  ships: readonly HeardShip[];
  /** A bridge keeps the rain off. */
  covered: boolean;
}

export interface Scene {
  kind: SoundKind;
  /** A ride is open; else all is silent. */
  riding: boolean;
  /** The ride stands still: no strokes. */
  still: boolean;
  rain: boolean;
  night: boolean;
}

/** Volume 0 to 1, side -1 (left) to 1, speed of playing. */
export interface Tone {
  volume: number;
  side: number;
  rate: number;
}
export interface Shot extends Tone {
  id: SoundId;
  /** Seconds from now. */
  after: number;
}
export interface Mix {
  /** Sounds that run all the time; what is missing is silent. */
  loops: Partial<Record<SoundId, Tone>>;
  shots: Shot[];
}

/** Never quite in one ear: that is unpleasant with headphones. */
const MOST_SIDE = 0.7;
/** From stroke to stroke, and from splash to splash, ms of real time: a fast simulation must not rattle. */
const STROKE_GAP = 500;
const SPLASH_GAP = 250;
/** Rain that is left under a bridge. */
const COVERED = 0.3;
/** A horn sounds only between these distances, m, and a ship counts as gone beyond the last one. */
export const HORN_NEAR = 120;
export const HORN_FAR = 400;
const GONE = 500;
const HORN_GAP = 20_000;

interface Voice {
  engine: SoundId;
  rate: number;
  /** Loud up to this distance, silent from that one on, m. */
  near: number;
  limit: number;
  volume: number;
  horn?: SoundId;
}
const VOICES: Record<ShipKind, Voice> = {
  barge: { engine: 'engine-large', rate: 1, near: 45, limit: 300, volume: 0.6, horn: 'horn-ship' },
  coaster: { engine: 'engine-large', rate: 0.88, near: 70, limit: 450, volume: 0.6, horn: 'horn-ship' },
  liner: { engine: 'engine-large', rate: 0.7, near: 110, limit: 600, volume: 0.6, horn: 'horn-liner' },
  cruiser: { engine: 'engine-ferry', rate: 1.05, near: 35, limit: 280, volume: 0.42, horn: 'horn-ship' },
  ferry: { engine: 'engine-ferry', rate: 0.85, near: 60, limit: 400, volume: 0.5, horn: 'horn-ship' },
  harbourFerry: { engine: 'engine-ferry', rate: 1.15, near: 35, limit: 260, volume: 0.42 },
  catamaran: { engine: 'engine-ferry', rate: 1.3, near: 45, limit: 350, volume: 0.5 },
  motorboat: { engine: 'engine-motor', rate: 1, near: 22, limit: 200, volume: 0.38 },
  rib: { engine: 'engine-motor', rate: 1.2, near: 25, limit: 260, volume: 0.42 },
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Falls with the square of the distance and ends softly at the limit. */
export function loudness(distance: number, near: number, limit: number): number {
  if (distance >= limit) return 0;
  const fade = clamp((limit - distance) / (0.4 * limit), 0, 1);
  return (near / Math.max(near, distance)) ** 2 * fade;
}

/** Side on which a place lies in the picture. */
export function sideOf(ear: Heard['ear'], x: number, z: number): number {
  const [dx, dz] = [x - ear.x, z - ear.z];
  return (MOST_SIDE * (dx * ear.rightX + dz * ear.rightZ)) / Math.max(5, Math.hypot(dx, dz));
}

export class Mixer {
  private lastStroke = -Infinity;
  private lastSplash = -Infinity;
  private strokeHeard = false;
  private readonly lastVariant: Partial<Record<string, SoundId>> = {};
  private nextGull: number | undefined;
  private lastHorn = -Infinity;
  /** For each ship nearby the distance at which it sounds its horn; 0 when it has, or will not. */
  private readonly horns = new Map<ShipKind, number>();

  constructor(private readonly random: () => number = Math.random) {}

  /** `now`: real time in ms. */
  mix(heard: Heard, scene: Scene, now: number): Mix {
    const out: Mix = { loops: {}, shots: [] };
    if (!scene.riding || scene.kind === 'off') {
      this.nextGull = undefined;
      return out;
    }
    this.water(heard, out);
    if (scene.rain) out.loops.rain = { volume: 0.5 * (heard.covered ? COVERED : 1), side: 0, rate: 1 };
    if (scene.kind === 'all' && !scene.still) this.strokes(heard, out, now);
    if (!scene.night) this.gulls(heard, out, now);
    this.ships(heard, out, now);
    return out;
  }

  private water({ speed }: Heard, { loops }: Mix): void {
    const share = clamp(speed / 4.5, 0, 1.3);
    loops['water-calm'] = { volume: 0.2 - 0.08 * Math.min(1, share), side: 0, rate: 1 };
    loops['water-fast'] = { volume: 0.26 * share ** 1.5, side: 0, rate: 0.88 + 0.14 * share };
  }

  /** One of the variants, never the same twice running, each time a little different. */
  private pick(kind: 'catch' | 'finish' | 'gull'): { id: SoundId; vary: number } {
    const all = variants(kind).filter((id) => id !== this.lastVariant[kind]);
    const id = all[Math.min(all.length - 1, Math.floor(this.random() * all.length))];
    this.lastVariant[kind] = id;
    return { id, vary: this.random() * 2 - 1 };
  }

  private strokes(heard: Heard, { shots }: Mix, now: number): void {
    const splash = (kind: 'catch' | 'finish', volume: number) => {
      const { id, vary } = this.pick(kind);
      shots.push({ id, volume: volume * (1 + 0.15 * vary), side: 0, rate: 1 + 0.07 * (this.random() * 2 - 1), after: 0 });
      this.lastSplash = now;
    };
    if (heard.catch) {
      this.strokeHeard = now - this.lastStroke >= STROKE_GAP && now - this.lastSplash >= SPLASH_GAP;
      if (this.strokeHeard) {
        this.lastStroke = now;
        splash('catch', 0.3);
      }
    }
    // The finish belongs to its catch: alone it would sound like a stroke of its own.
    if (heard.finish && this.strokeHeard && now - this.lastSplash >= SPLASH_GAP) splash('finish', 0.2);
  }

  private gulls({ gulls, ear }: Heard, { shots }: Mix, now: number): void {
    if (this.nextGull === undefined) this.nextGull = now + 2000 + 5000 * this.random();
    if (now < this.nextGull) return;
    const distance = Math.hypot(gulls.x - ear.x, gulls.z - ear.z);
    const volume = 0.3 * loudness(distance, 60, 400);
    const calls = 1 + Math.floor(this.random() ** 2 * 3.5);
    let after = 0;
    for (let i = 0; i < calls && volume > 0.01; i++) {
      const { id, vary } = this.pick('gull');
      shots.push({ id, volume: volume * (1 + 0.3 * vary), side: sideOf(ear, gulls.x, gulls.z), rate: 0.95 + 0.1 * this.random(), after });
      after += 0.55 + 0.5 * this.random();
    }
    this.nextGull = now + 5000 + 14_000 * this.random();
  }

  private ships({ ships, boat, ear }: Heard, { loops, shots }: Mix, now: number): void {
    const here = new Set<ShipKind>();
    for (const s of ships) {
      if (s.speed <= 0) continue;
      const voice = VOICES[s.kind];
      const distance = Math.hypot(s.x - boat.x, s.z - boat.z);
      const side = sideOf(ear, s.x, s.z);
      const volume = voice.volume * loudness(Math.max(0, distance - s.length / 4), voice.near, voice.limit);
      // One engine of each sort at a time, the loudest.
      if (volume > (loops[voice.engine]?.volume ?? 0)) loops[voice.engine] = { volume, side, rate: voice.rate };
      if (!voice.horn || distance > GONE) continue;
      here.add(s.kind);
      if (!this.horns.has(s.kind)) this.horns.set(s.kind, this.random() < 0.6 ? 170 + 200 * this.random() : 0);
      const wanted = this.horns.get(s.kind)!;
      if (distance > wanted) continue;
      this.horns.set(s.kind, 0);
      if (distance < HORN_NEAR || distance > HORN_FAR || now - this.lastHorn < HORN_GAP) continue;
      this.lastHorn = now;
      shots.push({ id: voice.horn, volume: 0.3 * clamp(1.3 - distance / HORN_FAR, 0.3, 1), side, rate: s.kind === 'barge' || s.kind === 'coaster' ? 0.85 : 1, after: 0 });
    }
    for (const kind of this.horns.keys()) if (!here.has(kind)) this.horns.delete(kind);
  }
}
