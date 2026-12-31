import { encodeRowerData } from './ftmsEncoder';
import { parseRowerData } from './ftmsParser';
import { Emitter, type ConnectionState, type RowerSource } from './rowerSource';
import type { RowerMetrics } from './types';

export interface SimModelOptions {
  /** Average stroke rate while rowing, strokes per minute. Default 24. */
  strokeRate?: number;
  /** Average pace while rowing, seconds per 500 m. Default 130 (2:10). */
  pace?: number;
  /** Seconds of rowing before each pause. 0 = never pause. Default 240. */
  rowSeconds?: number;
  /** Length of each pause in seconds. Default 20. */
  pauseSeconds?: number;
  /** Seed for the random variation, for reproducible runs. */
  seed?: number;
}

/** Small deterministic PRNG (mulberry32), returns values in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SUBSTEP = 0.1; // seconds per integration step
const ROW_RESPONSE = 2; // s: boat speed time constant while rowing
const GLIDE_DECAY = 1.5; // s: boat speed time constant when strokes stop (water rower coasting)
const REST_PULSE = 72; // beats per minute before the start
const PULSE_PER_WATT = 0.45; // about 143 at 2:10 /500 m
const PULSE_RESPONSE = 35; // s: how slowly the heart follows the work
const STOP_SPEED = 0.2; // m/s: below this while gliding, the boat counts as stopped

/** Concept2-style power from speed: P = 2.80 * v^3. */
const watts = (speed: number) => 2.8 * speed ** 3;

/**
 * Physical-ish model of a rowing session on a water rower.
 * Rows with slowly wandering stroke rate and pace, pauses periodically, and
 * glides to a stop in pauses. Pace and power are 0 while the boat is stopped.
 * The made-up pulse follows the power slowly, up and down.
 */
export class SimRowerModel {
  private readonly baseRate: number;
  private readonly basePace: number;
  private readonly rowSeconds: number;
  private readonly pauseSeconds: number;
  private readonly random: () => number;

  private time = 0;
  private distance = 0;
  private strokes = 0;
  private catchAt: number | undefined;
  private elapsed = 0;
  private speed = 0;
  private rateOffset = 0;
  private paceOffset = 0;
  private pulse = REST_PULSE;

  constructor(options: SimModelOptions = {}) {
    this.baseRate = options.strokeRate ?? 24;
    this.basePace = options.pace ?? 130;
    this.rowSeconds = options.rowSeconds ?? 240;
    this.pauseSeconds = options.pauseSeconds ?? 20;
    this.random = mulberry32(options.seed ?? Date.now());
  }

  get isRowing(): boolean {
    if (this.rowSeconds <= 0 || this.pauseSeconds <= 0) return true;
    return this.time % (this.rowSeconds + this.pauseSeconds) < this.rowSeconds;
  }

  /** Seconds of the simulation at which the last stroke began, to check what the app makes of its count. */
  get lastCatch(): number | undefined {
    return this.catchAt;
  }

  /** Advances the simulation by `seconds` and returns the full current metrics. */
  step(seconds: number): RowerMetrics {
    let remaining = seconds;
    while (remaining > 1e-9) {
      const dt = Math.min(SUBSTEP, remaining);
      this.substep(dt);
      remaining -= dt;
    }
    return this.metrics();
  }

  private substep(dt: number): void {
    const rowing = this.isRowing;
    if (rowing) {
      // Bounded random walk: rate within +-2 spm, pace within +-6 s, faster rate -> faster pace.
      this.rateOffset = clamp(this.rateOffset + (this.random() - 0.5) * 0.3, -2, 2);
      this.paceOffset = clamp(this.paceOffset + (this.random() - 0.5) * 0.8, -6, 6);
      const pace = this.basePace + this.paceOffset - this.rateOffset * 2;
      const target = 500 / pace;
      this.speed += (target - this.speed) * (1 - Math.exp(-dt / ROW_RESPONSE));
      const before = this.strokes;
      this.strokes += (this.currentRate() / 60) * dt;
      const begun = Math.floor(this.strokes);
      if (begun > before) this.catchAt = this.time + (dt * (begun - before)) / (this.strokes - before);
    } else {
      this.speed *= Math.exp(-dt / GLIDE_DECAY);
      if (this.speed < STOP_SPEED) this.speed = 0;
    }
    this.distance += this.speed * dt;
    if (this.speed > 0) this.elapsed += dt;
    const wanted = Math.min(185, REST_PULSE + PULSE_PER_WATT * watts(this.speed));
    this.pulse += (wanted - this.pulse) * (1 - Math.exp(-dt / PULSE_RESPONSE));
    this.time += dt;
  }

  private currentRate(): number {
    return this.isRowing ? this.baseRate + this.rateOffset : 0;
  }

  private metrics(): RowerMetrics {
    const moving = this.speed > 0;
    return {
      strokeRate: Math.round(this.currentRate() * 2) / 2,
      strokeCount: Math.floor(this.strokes),
      totalDistance: Math.floor(this.distance),
      pace: moving ? Math.round(500 / this.speed) : 0,
      power: moving ? Math.round(watts(this.speed)) : 0,
      // A real pulse never stands quite still.
      heartRate: Math.round(this.pulse + 1.5 * Math.sin(this.time / 7)),
      elapsedTime: Math.floor(this.elapsed),
    };
  }
}

export interface SimSourceOptions extends SimModelOptions {
  /** Simulated seconds per real second. Default 1. */
  speed?: number;
  /** Real milliseconds between notification rounds. Default 1000. */
  intervalMs?: number;
  /** Split each reading over two notifications, as many rowers do. Default true. */
  split?: boolean;
}

/**
 * Simulated rower. Each interval it advances the model, encodes the reading as
 * FTMS Rower Data packets and parses them back, so consumers see exactly what
 * a real rower would deliver.
 */
export class SimRowerSource implements RowerSource {
  readonly kind = 'sim' as const;
  private _state: ConnectionState = 'disconnected';
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly model: SimRowerModel;
  private _speed: number;
  private readonly intervalMs: number;
  private readonly split: boolean;
  private readonly metricsEmitter = new Emitter<RowerMetrics>();
  private readonly stateEmitter = new Emitter<ConnectionState>();

  constructor(options: SimSourceOptions = {}) {
    this.model = new SimRowerModel(options);
    this._speed = Math.min(options.speed ?? 1, MAX_SIM_SPEED);
    this.intervalMs = options.intervalMs ?? 1000;
    this.split = options.split ?? true;
  }

  get state(): ConnectionState {
    return this._state;
  }

  /** Simulated seconds per real second. */
  get speed(): number {
    return this._speed;
  }

  /** Changes the speed while running; takes effect from the next tick. */
  setSpeed(speed: number): void {
    this._speed = clamp(speed, MIN_SIM_SPEED, MAX_SIM_SPEED);
  }

  async connect(): Promise<void> {
    if (this._state !== 'disconnected') return;
    this.setState('connecting');
    this.setState('connected');
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  disconnect(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.setState('disconnected');
  }

  onMetrics(listener: (metrics: RowerMetrics) => void): () => void {
    return this.metricsEmitter.on(listener);
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    return this.stateEmitter.on(listener);
  }

  private tick(): void {
    const reading = this.model.step((this.intervalMs / 1000) * this._speed);
    for (const packet of this.packets(reading)) {
      this.metricsEmitter.emit(parseRowerData(packet));
    }
  }

  private packets(m: RowerMetrics): DataView[] {
    if (!this.split) return [encodeRowerData(m)];
    const { strokeRate, strokeCount, ...rest } = m;
    return [encodeRowerData({ strokeRate, strokeCount }), encodeRowerData(rest)];
  }

  private setState(state: ConnectionState): void {
    if (state === this._state) return;
    this._state = state;
    this.stateEmitter.emit(state);
  }
}

/** Simulation speeds the arrow keys step through (design K1 of add-keyboard-controls). */
export const SIM_SPEED_STEPS = [1, 2, 5, 10, 20, 50, 100] as const;
export const MIN_SIM_SPEED = 1;
export const MAX_SIM_SPEED = 100;

/** The next speed step above (dir 1) or below (dir -1) the current speed; stays at the ends. */
export function stepSimSpeed(current: number, dir: 1 | -1): number {
  if (dir > 0) return SIM_SPEED_STEPS.find((s) => s > current) ?? MAX_SIM_SPEED;
  return [...SIM_SPEED_STEPS].reverse().find((s) => s < current) ?? MIN_SIM_SPEED;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
