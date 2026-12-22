// River current and the disturbances the oars leave in the water (design R11, R12).

/** Downstream current in m/s. */
export const CURRENT = 0.8;
/** Ripple sources kept at once: four strokes of two blades at catch and finish. */
export const RIPPLE_COUNT = 16;
/** Seconds a puddle (finish) stays visible; a splash (catch) half as long. */
export const RIPPLE_LIFE = 6;
export const SPLASH_LIFE = 3;
/** Speed at which a finish throws the water back, m/s, and how fast that fades, s. */
export const PUSH_SPEED = 0.4;
export const PUSH_TAU = 1.5;

/** Current at a boat with route heading `heading` (the route runs upstream): downstream, along the river. */
export function flowAt(heading: number): [number, number] {
  return [-Math.sin(heading) * CURRENT, -Math.cos(heading) * CURRENT];
}

/**
 * Speed of the boat through the water for the wake: its speed over the route plus the current
 * it rows against. At rest the boat stays put on the river and makes no wake.
 */
export function wakeSpeed(groundSpeed: number): number {
  return groundSpeed + CURRENT * Math.min(1, Math.max(0, groundSpeed));
}

export type RippleKind = 'catch' | 'finish';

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
 * Ring buffer of splash and puddle sources. Each frame the sources drift with the current and the
 * fading push, so the shader gets their present centres and never integrates over time.
 */
export class RippleField {
  private readonly sources: RippleSource[] = [];
  private next = 0;
  private count = 0;

  add(source: Omit<RippleSource, 'seed'>): void {
    const s: RippleSource = { ...source, seed: (this.count++ * 0.618034) % 1 };
    if (this.sources.length < RIPPLE_COUNT) this.sources.push(s);
    else this.sources[this.next] = s;
    this.next = (this.next + 1) % RIPPLE_COUNT;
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

  /** Sources still visible at `time`: puddles younger than RIPPLE_LIFE, splashes younger than SPLASH_LIFE. */
  live(time: number): RippleSource[] {
    return this.sources.filter((s) => time - s.start >= 0 && time - s.start < (s.kind === 'finish' ? RIPPLE_LIFE : SPLASH_LIFE));
  }
}
