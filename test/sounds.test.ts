// @vitest-environment happy-dom
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridgesAlong, deckAbove } from '../src/route/bridgesAhead';
import { RoutePath } from '../src/route/route';
import type { Crossing } from '../src/route/routeFormat';
import { Mixer, isSoundKind, loudness, sideOf, type Heard, type HeardShip, type Mix, type Scene } from '../src/sound/mixer';
import { SoundPlayer } from '../src/sound/player';
import { RECORDINGS, SOUNDS, SOUND_IDS, isLoop, soundFile, type SoundId } from '../src/sound/soundList';

describe('sound files', () => {
  it('has exactly the listed files, below 1 MB together', () => {
    expect(readdirSync('public/sounds').sort()).toEqual(SOUND_IDS.map((id) => soundFile(id).slice(7)).sort());
    expect(SOUND_IDS.reduce((sum, id) => sum + statSync(`public/${soundFile(id)}`).size, 0)).toBeLessThan(1e6);
  });

  it('are MP3 of the listed length, 64 kbit/s', () => {
    for (const id of SOUND_IDS) {
      const bytes = readFileSync(`public/${soundFile(id)}`);
      expect(bytes[0] === 0xff || bytes.toString('latin1', 0, 3) === 'ID3', id).toBe(true);
      const seconds = bytes.length / 8000;
      expect(seconds, id).toBeGreaterThan(SOUNDS[id].length - 0.1);
      expect(seconds, id).toBeLessThan(SOUNDS[id].length + 0.6);
    }
  });

  it('comes from free recordings', () => {
    for (const r of Object.values(RECORDINGS)) {
      expect(r.licence).toBe('CC0 1.0');
      expect(r.page).toMatch(/^https:\/\//);
    }
  });
});

const EAR = { x: 0, z: 0, rightX: 1, rightZ: 0 };
const heard = (more: Partial<Heard> = {}): Heard => ({ catch: false, finish: false, speed: 4.5, boat: { x: 0, z: 0 }, ear: EAR, gulls: { x: -40, z: -40 }, ships: [], covered: false, ...more });
const scene = (more: Partial<Scene> = {}): Scene => ({ kind: 'all', riding: true, still: false, rain: false, night: false, ...more });
const ship = (more: Partial<HeardShip>): HeardShip => ({ kind: 'barge', x: 0, z: -100, speed: 4.5, length: 80, ...more });
const names = (m: Mix) => m.shots.map((s) => s.id.split('-')[0]);
/** The same random numbers in every run. */
const dice = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('what is heard', () => {
  it('lets the water rush with the speed, without a step', () => {
    const m = new Mixer(dice());
    let before = 0;
    for (let v = 0; v <= 6; v += 0.1) {
      const { volume } = m.mix(heard({ speed: v }), scene(), 0).loops['water-fast']!;
      expect(volume).toBeGreaterThanOrEqual(before);
      expect(volume - before).toBeLessThan(0.02);
      before = volume;
    }
    expect(m.mix(heard({ speed: 0 }), scene(), 0).loops['water-calm']!.volume).toBeGreaterThan(0.1);
  });

  it('splashes at catch and finish, never with the same sound twice running', () => {
    const m = new Mixer(dice());
    let last = '';
    for (let i = 0; i < 40; i++) {
      const c = m.mix(heard({ catch: true }), scene({ night: true }), i * 2500);
      expect(names(c)).toEqual(['catch']);
      expect(c.shots[0].id).not.toBe(last);
      last = c.shots[0].id;
      expect(names(m.mix(heard(), scene({ night: true }), i * 2500 + 400))).toEqual([]);
      expect(names(m.mix(heard({ finish: true }), scene({ night: true }), i * 2500 + 900))).toEqual(['finish']);
    }
  });

  it('leaves out splashes when still, with the surroundings alone, and when strokes follow too fast', () => {
    for (const s of [scene({ still: true, night: true }), scene({ kind: 'surroundings', night: true })]) {
      const mix = new Mixer(dice()).mix(heard({ catch: true, finish: true }), s, 0);
      expect(mix.shots).toEqual([]);
      expect(mix.loops['water-calm']).toBeDefined();
    }
    const m = new Mixer(dice());
    let catches = 0;
    let splashes = 0;
    for (let t = 0; t < 10_000; t += 16) {
      const got = names(m.mix(heard({ catch: true, finish: true }), scene({ night: true }), t));
      catches += got.filter((n) => n === 'catch').length;
      splashes += got.length;
    }
    expect(catches).toBeLessThanOrEqual(20);
    expect(splashes).toBeLessThanOrEqual(40);
  });

  it('lets gulls call now and then from their side, never at night', () => {
    const calls = (night: boolean, x: number) => {
      const m = new Mixer(dice(5));
      const shots = [];
      for (let t = 0; t < 120_000; t += 100) shots.push(...m.mix(heard({ gulls: { x, z: -40 } }), scene({ night, kind: 'surroundings' }), t).shots);
      return shots;
    };
    expect(calls(true, -40)).toEqual([]);
    const left = calls(false, -40);
    expect(left.length).toBeGreaterThan(8);
    expect(left.length).toBeLessThan(60);
    for (const s of left) expect(s.side).toBeLessThan(-0.3);
    for (const s of calls(false, 40)) expect(s.side).toBeGreaterThan(0.3);
  });

  it('rains only in the rain, and more softly under a bridge', () => {
    const m = new Mixer(dice());
    expect(m.mix(heard(), scene(), 0).loops.rain).toBeUndefined();
    const open = m.mix(heard(), scene({ rain: true }), 0).loops.rain!.volume;
    expect(m.mix(heard({ covered: true }), scene({ rain: true }), 0).loops.rain!.volume).toBeLessThan(open / 2);
  });

  it('is silent outside the ride and when switched off', () => {
    const m = new Mixer(dice());
    const all = heard({ catch: true, ships: [ship({})] });
    for (const s of [scene({ riding: false, rain: true }), scene({ kind: 'off', rain: true })]) expect(m.mix(all, s, 0)).toEqual({ loops: {}, shots: [] });
  });

  it('lets a barge swell, pass on its side and fade; moored ships are silent', () => {
    const m = new Mixer(() => 0.99);
    const at = (z: number) => m.mix(heard({ ships: [ship({ x: -38, z })] }), scene(), 0).loops['engine-large'];
    const levels = [-320, -250, -160, -80, 0, 80, 160, 250, 320].map((z) => at(z)?.volume ?? 0);
    expect(levels[0]).toBe(0);
    expect(levels[8]).toBe(0);
    for (let i = 1; i <= 4; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
    for (let i = 5; i <= 8; i++) expect(levels[i]).toBeLessThanOrEqual(levels[i - 1]);
    expect(at(0)!.side).toBeLessThan(-0.6);
    expect(m.mix(heard({ ships: [ship({ speed: 0 })] }), scene(), 0).loops['engine-large']).toBeUndefined();
  });

  it('gives large ships, ferries and motorboats a sound of their own', () => {
    const engines = (['barge', 'harbourFerry', 'motorboat'] as const).map((kind) => Object.keys(new Mixer(dice()).mix(heard({ ships: [ship({ kind, z: -40 })] }), scene(), 0).loops).find((k) => k.startsWith('engine')));
    expect(new Set(engines).size).toBe(3);
  });

  it('hears sides as the camera sees them, never in one ear alone', () => {
    expect(sideOf(EAR, 100, 0)).toBeCloseTo(0.7);
    expect(sideOf({ ...EAR, rightX: -1 }, 100, 0)).toBeCloseTo(-0.7);
    expect(Math.abs(sideOf(EAR, 0, -100))).toBeLessThan(0.01);
    expect(loudness(10, 50, 300)).toBe(1);
    expect(loudness(300, 50, 300)).toBe(0);
  });

  it('sounds a horn at most once for each passing ship, only from 120 to 400 m', () => {
    let horns = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const m = new Mixer(dice(seed * 77));
      let mine = 0;
      for (let z = -600; z <= 600; z += 1) {
        const got = m.mix(heard({ ships: [ship({ z })] }), scene({ night: true }), (z + 600) * 120).shots.filter((s) => s.id.startsWith('horn'));
        for (const s of got) {
          mine++;
          expect(Math.abs(z)).toBeGreaterThanOrEqual(120);
          expect(Math.abs(z)).toBeLessThanOrEqual(400);
          expect(s.volume).toBeLessThan(0.35);
        }
      }
      expect(mine).toBeLessThanOrEqual(1);
      horns += mine;
    }
    expect(horns).toBeGreaterThan(12);
    // Appearing close by, it keeps silent.
    const near = new Mixer(() => 0.1);
    expect(near.mix(heard({ ships: [ship({ z: -60 })] }), scene({ night: true }), 1e6).shots).toEqual([]);
  });

  it('knows its kinds', () => {
    expect(isSoundKind('surroundings')).toBe(true);
    for (const v of ['loud', '', null, undefined]) expect(isSoundKind(v)).toBe(false);
  });
});

describe('under a bridge', () => {
  it.each(['linz-ottensheim', 'london-thames'])('is told on every bridge of %s and nowhere else', (id) => {
    const bytes = readFileSync(`public/routes/${id}/path.bin`);
    const path = new RoutePath(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
    const j = JSON.parse(readFileSync(`public/routes/${id}/crossings.json`, 'utf8'));
    const crossings: Crossing[] = Array.isArray(j) ? j : j.crossings;
    const above = deckAbove(crossings);
    const under = (d: number) => {
      const p = path.poseAt(d);
      return above(p.x, p.z);
    };
    const bridges = bridgesAlong(path, crossings);
    expect(bridges.length).toBeGreaterThan(2);
    for (const b of bridges) expect(Array.from({ length: 40 }, (_, i) => under(b.at + i)).some(Boolean), b.name).toBe(true);
    let dry = 0;
    for (let d = 0; d < path.length; d += 2) if (under(d)) dry += 2;
    expect(dry).toBeLessThan(0.12 * path.length);
  });
});

describe('player', () => {
  const ends: AbortController[] = [];
  afterEach(() => {
    for (const e of ends.splice(0)) e.abort();
    vi.restoreAllMocks();
  });

  function setup(load: (id: SoundId) => Promise<ArrayBuffer> = async () => new ArrayBuffer(8)) {
    const end = new AbortController();
    ends.push(end);
    const param = () => ({ value: 0, setTargetAtTime: vi.fn(function (this: { value: number }, v: number) { this.value = v; }) });
    const node = () => ({ gain: param(), pan: param(), playbackRate: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect: (n: unknown) => n, disconnect() {}, start: vi.fn() });
    const sources: Array<ReturnType<typeof node> & { loop?: boolean }> = [];
    const context = {
      state: 'suspended', currentTime: 0, destination: {},
      resume: vi.fn(async () => void (context.state = 'running')),
      suspend: vi.fn(async () => void (context.state = 'suspended')),
      close: vi.fn(async () => void (context.state = 'closed')),
      createGain: node, createStereoPanner: node, createDynamicsCompressor: node,
      createBufferSource: () => {
        const s = node();
        sources.push(s);
        return s;
      },
      decodeAudioData: async () => ({}),
    };
    const clock = { now: 0 };
    const createContext = vi.fn(() => context as unknown as AudioContext);
    const loads = vi.fn(load);
    const player = new SoundPlayer({ signal: end.signal, createContext, load: loads, now: () => clock.now });
    const frames = async (n: number, mix: Mix = { loops: {}, shots: [] }) => {
      for (let i = 0; i < n; i++) {
        clock.now += 16;
        player.play(mix);
        await new Promise((r) => setTimeout(r));
      }
    };
    return { player, context, createContext, loads, sources, clock, frames, end };
  }
  const tap = () => document.dispatchEvent(new Event('click'));

  it('waits for a tap while sound is wanted, and loads nothing before', async () => {
    const { player, createContext, loads, frames } = setup();
    tap();
    await frames(5);
    player.setWanted(true);
    await frames(5);
    expect(createContext).not.toHaveBeenCalled();
    expect(loads).not.toHaveBeenCalled();
    tap();
    await frames(60);
    expect(createContext).toHaveBeenCalledOnce();
    expect(new Set(loads.mock.calls.map(([id]) => id))).toEqual(new Set(SOUND_IDS));
    expect(loads).toHaveBeenCalledTimes(SOUND_IDS.length);
  });

  it('plays the others when a file fails, and tries it again later', async () => {
    let broken = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { player, loads, sources, clock, frames } = setup(async (id) => {
      if (broken && id === 'water-calm') throw new Error('offline');
      return new ArrayBuffer(8);
    });
    player.setWanted(true);
    tap();
    await frames(60);
    const loops = SOUND_IDS.filter(isLoop).length;
    expect(sources.filter((s) => s.loop)).toHaveLength(loops - 1);
    broken = false;
    clock.now += 5000;
    await frames(5);
    expect(loads.mock.calls.filter(([id]) => id === 'water-calm')).toHaveLength(2);
    expect(sources.filter((s) => s.loop)).toHaveLength(loops);
  });

  it('plays single sounds with volume and time, and sleeps after the ride', async () => {
    const { player, context, sources, clock, frames } = setup();
    player.setWanted(true);
    tap();
    await frames(60);
    const before = sources.length;
    await frames(1, { loops: {}, shots: [{ id: 'gull-1', volume: 0.2, side: -0.5, rate: 1.1, after: 0.5 }] });
    expect(sources).toHaveLength(before + 1);
    expect(sources.at(-1)!.start).toHaveBeenCalledWith(0.5);
    player.setWanted(false);
    expect(context.state).toBe('running'); // fading out
    clock.now += 2000;
    await frames(1);
    expect(context.state).toBe('suspended');
    player.setWanted(true);
    await frames(1);
    expect(context.state).toBe('running');
  });

  it('stops while the page is hidden and closes with it', async () => {
    const { player, context, frames, end } = setup();
    player.setWanted(true);
    tap();
    await frames(3);
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(context.state).toBe('suspended');
    hidden.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(context.state).toBe('running');
    end.abort();
    expect(context.state).toBe('closed');
  });
});
