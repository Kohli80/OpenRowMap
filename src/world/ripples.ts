// River current and the disturbances the oars leave in the water (design R11, R12).

/** Downstream current in m/s; a fjord has none, see `setCurrent`. */
export let CURRENT = 0.8;
export function setCurrent(speed: number): void {
  CURRENT = speed;
}
/** Ripple sources kept at once: the puddles of five strokes, the splashes of three and the drips of one or two. */
export const RIPPLE_COUNT = 40;
/** Seconds until the foam of a puddle (finish) and of a splash (catch) has faded away. */
export const RIPPLE_LIFE = 14;
export const SPLASH_LIFE = 7;
/** Drops falling off a lifted blade: drips per blade and recovery, seconds between them and how long a ring shows. */
export const DRIPS = 3;
export const DRIP_INTERVAL = 0.16;
export const DRIP_LIFE = 1.8;
const LIFE = { catch: SPLASH_LIFE, finish: RIPPLE_LIFE, drip: DRIP_LIFE };
/** Speed at which a finish throws the water back, m/s, and how fast that fades, s. */
export const PUSH_SPEED = 0.4;
export const PUSH_TAU = 1.5;

/** Current at a place with route heading `heading` (the route runs upstream): downstream, along the river. */
export function flowAt(heading: number): [number, number] {
  return [-Math.sin(heading) * CURRENT, -Math.cos(heading) * CURRENT];
}

/**
 * Speed of the boat through the water for the wake: its speed over the route plus the current
 * it rows against, or less the one it rows with. At rest the boat stays put on the river and makes no wake.
 */
export function wakeSpeed(groundSpeed: number, withCurrent = false): number {
  return Math.max(0, groundSpeed + (withCurrent ? -CURRENT : CURRENT) * Math.min(1, Math.max(0, groundSpeed)));
}

export type RippleKind = 'catch' | 'finish' | 'drip';

export interface RippleSource {
  kind: RippleKind;
  /** Current centre on the local plane. */
  x: number;
  z: number;
  /** Time it formed, in world seconds. */
  start: number;
  strength: number;
  /** Unit vector along the oar shaft, for the line between the two swirls of a puddle. */
  shaftX: number;
  shaftZ: number;
  /** Initial velocity of the water the blade threw back, m/s. */
  pushX: number;
  pushZ: number;
  /** Per-source value in [0, 1) that makes each one look a little different. */
  seed: number;
}

/**
 * Splash and puddle sources; new ones take the place of those that are over. Each frame the sources drift with the current and the
 * fading push, so the shader gets their present centres and never integrates over time.
 */
export class RippleField {
  private readonly sources: RippleSource[] = [];
  private count = 0;

  add(source: Omit<RippleSource, 'seed'>): void {
    const s: RippleSource = { ...source, seed: (this.count++ * 0.618034) % 1 };
    // How much of its life each source has behind it: the first to go is the one that shows least.
    const used = (o: RippleSource) => (s.start - o.start) / LIFE[o.kind];
    let i = this.sources.findIndex((o) => used(o) >= 1);
    if (i < 0 && this.sources.length >= RIPPLE_COUNT) i = this.sources.reduce((best, o, k) => (used(o) > used(this.sources[best]) ? k : best), 0);
    if (i < 0) this.sources.push(s);
    else this.sources[i] = s;
  }

  /** Moves the live sources by one step of `dt` seconds ending at `time`, with the current (flowX, flowZ). */
  update(time: number, dt: number, flowX: number, flowZ: number): void {
    for (const s of this.sources) {
      const age = time - s.start;
      if (age > RIPPLE_LIFE || age < 0) continue;
      const push = Math.exp(-age / PUSH_TAU);
      s.x += (flowX + s.pushX * push) * dt;
      s.z += (flowZ + s.pushZ * push) * dt;
    }
  }

  /** Sources still visible at `time`: those younger than the life of their kind. */
  live(time: number): RippleSource[] {
    return this.sources.filter((s) => time - s.start >= 0 && time - s.start < LIFE[s.kind]);
  }
}
