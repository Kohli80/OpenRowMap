import { RIDE_TIMEOUT, fetchAsset } from '../assets/assets';
import { RetryDelay } from '../assets/retry';
import type { Mix } from './mixer';
import { LOOP_MARGIN, SOUNDS, SOUND_IDS, isLoop, soundFile, type SoundId } from './soundList';

/** How softly volumes change, s: time constant; rain comes and goes more slowly. */
const GLIDE = 0.1;
const GLIDE_RAIN = 0.6;
/** From sound to silence at the end of a ride, s. */
const END = 0.25;
/** The context sleeps this long after the end, ms. */
const SLEEP_AFTER = 1500;

interface Loop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

export interface PlayerOptions {
  /** Ends with the page: an open context would keep it in memory. */
  signal: AbortSignal;
  /** Replaced in tests. */
  createContext?(): AudioContext;
  load?(id: SoundId): Promise<ArrayBuffer>;
  now?(): number;
  doc?: Document;
}

/**
 * Plays what the mixer wants: the only place that knows Web Audio (add-sounds, D6, D7). Browsers allow sound only after
 * a tap or a key, so the context is made with the first one while sound is wanted, which is the tap that starts a ride.
 */
export class SoundPlayer {
  private context: AudioContext | undefined;
  private master: GainNode | undefined;
  private readonly buffers = new Map<SoundId, AudioBuffer>();
  private readonly loops = new Map<SoundId, Loop>();
  private readonly retry: RetryDelay;
  private loading = false;
  private wanted = false;
  private silentSince = -Infinity;
  private ended = false;
  private readonly now: () => number;
  private readonly doc: Document;

  constructor(private readonly options: PlayerOptions) {
    this.now = options.now ?? (() => performance.now());
    this.doc = options.doc ?? document;
    this.retry = new RetryDelay(this.now);
    const { signal } = options;
    // At the end of the tap, after the buttons did their work: then it is known whether a ride has begun.
    for (const type of ['click', 'keydown', 'touchend']) this.doc.addEventListener(type, () => this.wake(), { signal });
    this.doc.addEventListener('visibilitychange', () => this.settle(), { signal });
    signal.addEventListener('abort', () => {
      this.ended = true;
      void this.context?.close().catch(() => undefined);
      this.context = undefined;
    });
  }

  /** Whether a ride is open and its sound switched on; without it nothing is loaded. */
  setWanted(wanted: boolean): void {
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    if (!wanted) this.silentSince = this.now();
    if (this.context && this.master) this.master.gain.setTargetAtTime(wanted ? 1 : 0, this.context.currentTime, END);
    // Many browsers let sound begin once the page has been tapped at all; the others wait for the next tap.
    if (wanted && !this.context && navigator.userActivation?.hasBeenActive) this.wake();
    this.settle();
  }

  /** From a tap or key only. */
  private wake(): void {
    if (!this.wanted || this.ended) return;
    if (!this.context) {
      try {
        // Music of another app may go on (iPad).
        const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'ambient';
        this.context = this.options.createContext?.() ?? new AudioContext({ latencyHint: 'interactive' });
      } catch {
        // No sound on this device; the ride goes on.
        this.ended = true;
        return;
      }
      // Many sounds at once must not crack.
      const limiter = this.context.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      this.master = this.context.createGain();
      this.master.gain.value = 0;
      this.master.gain.setTargetAtTime(1, this.context.currentTime, END);
      this.master.connect(limiter).connect(this.context.destination);
    }
    this.settle();
  }

  /** Lets the context run or sleep, as the page and the ride want it. */
  private settle(): void {
    const { context } = this;
    if (!context) return;
    const run = this.doc.visibilityState !== 'hidden' && (this.wanted || this.now() - this.silentSince < SLEEP_AFTER);
    if (run && context.state !== 'running') void context.resume().catch(() => undefined);
    else if (!run && context.state === 'running') void context.suspend().catch(() => undefined);
  }

  /** Once per frame. */
  play(mix: Mix): void {
    const { context, master } = this;
    if (!context || !master) return;
    if (!this.wanted) {
      if (context.state === 'running' && this.now() - this.silentSince >= SLEEP_AFTER) this.settle();
      return;
    }
    this.loadNext(context);
    if (context.state !== 'running') return;
    const t = context.currentTime;
    for (const [id, { gain, pan, source }] of this.loops) {
      const tone = mix.loops[id];
      const glide = id === 'rain' ? GLIDE_RAIN : GLIDE;
      gain.gain.setTargetAtTime(tone?.volume ?? 0, t, glide);
      if (!tone) continue;
      pan.pan.setTargetAtTime(tone.side, t, GLIDE);
      source.playbackRate.setTargetAtTime(tone.rate, t, GLIDE);
    }
    for (const { id, volume, side, rate, after } of mix.shots) {
      const buffer = this.buffers.get(id);
      if (!buffer) continue;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const { gain, pan } = this.way(context, master, volume, side);
      source.connect(gain);
      source.onended = () => {
        gain.disconnect();
        pan.disconnect();
      };
      source.start(t + after);
    }
  }

  private way(context: AudioContext, master: GainNode, volume: number, side: number): { gain: GainNode; pan: StereoPannerNode } {
    const gain = context.createGain();
    gain.gain.value = volume;
    const pan = context.createStereoPanner();
    pan.pan.value = side;
    gain.connect(pan).connect(master);
    return { gain, pan };
  }

  /** One file after the other; each joins as soon as it is there. */
  private loadNext(context: AudioContext): void {
    if (this.loading) return;
    const id = SOUND_IDS.find((s) => !this.buffers.has(s) && this.retry.ready(s));
    if (!id) return;
    this.loading = true;
    const load = this.options.load ?? (async (s: SoundId) => (await fetchAsset(import.meta.env.BASE_URL + soundFile(s), RIDE_TIMEOUT)).arrayBuffer());
    load(id)
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => {
        if (this.ended) return;
        this.retry.loaded(id);
        this.buffers.set(id, buffer);
        if (isLoop(id)) this.startLoop(context, id, buffer);
      })
      .catch((err: unknown) => {
        if (this.ended) return;
        console.warn(`sound ${id}`, err);
        this.retry.failed(id);
      })
      .finally(() => {
        this.loading = false;
      });
  }

  private startLoop(context: AudioContext, id: SoundId, buffer: AudioBuffer): void {
    if (!this.master) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_MARGIN;
    source.loopEnd = LOOP_MARGIN + SOUNDS[id].length;
    const { gain, pan } = this.way(context, this.master, 0, 0);
    source.connect(gain);
    source.start(0, LOOP_MARGIN);
    this.loops.set(id, { source, gain, pan });
  }
}
