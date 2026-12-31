import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { joinLines, selectPaths } from '../tools/build-route/lib/cyclePaths';
import { RoutePath } from '../src/route/route';
import { PATH_STRIDE, type Crossing } from '../src/route/routeFormat';
import { parseAppParams } from '../src/appParams';
import { buildRain } from '../src/world/rain';
import { LIGHT_MOODS, MOODS, BASE_FOG, HORIZON_COLOR, STARS, SUN_COLOR, WEATHERS, conditions, isLightMood, isWeather, moodOn, moodsOf, setMoodColours } from '../src/world/atmosphere';
import { placeSwans, waterWidth } from '../src/world/birds';
import { PIER_CLEARANCE } from '../src/world/crossings';
import { pointOnLine, toLine } from '../src/world/cyclists';
import { SHIP_KINDS, SHIP_TYPES, Traffic, bridgeDistances, laneAt, shipModel, type ShipPose } from '../src/world/traffic';

/** A straight route to the east along z = 0, `length` metres long. */
function straight(length: number): RoutePath {
  const n = length / 5 + 1;
  const data = new Float32Array(n * PATH_STRIDE);
  for (let i = 0; i < n; i++) data.set([i * 5, 0, i * 5, 250], i * PATH_STRIDE);
  return new RoutePath(data);
}

const bridge = (x: number): Crossing => ({ kind: 'bridge', points: [[x, -150], [x, 150]], width: 12, heights: [265, 265], waterLevel: 250 });

describe('ships', () => {
  /** Reach of the oars to each side of the boat, metres. */
  const OARS = 3;

  it('finds the bridges along the route', () => {
    const d = bridgeDistances({ path: straight(3000), crossings: [bridge(1002), bridge(2003)] });
    expect(d).toHaveLength(2);
    expect(Math.abs(d[0] - 1002)).toBeLessThan(10);
    expect(Math.abs(d[1] - 2003)).toBeLessThan(10);
  });

  it('keeps every lane between the oars and the piers at bridges', () => {
    for (const kind of SHIP_KINDS) {
      const half = SHIP_TYPES[kind].beam / 2;
      for (let s = 900; s <= 1100; s += 10) {
        const lane = Math.abs(laneAt(kind, s, [1000]));
        expect(lane - half).toBeGreaterThan(OARS + 2);
        expect(lane + half).toBeLessThan(PIER_CLEARANCE);
      }
    }
  });

  it('keeps the lanes apart everywhere, so ships cannot touch', () => {
    for (let s = 0; s <= 2000; s += 20) {
      const spans = SHIP_KINDS.map((k) => [laneAt(k, s, [1000]) - SHIP_TYPES[k].beam / 2, laneAt(k, s, [1000]) + SHIP_TYPES[k].beam / 2]).sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < spans.length; i++) expect(spans[i][0]).toBeGreaterThan(spans[i - 1][1]);
    }
  });

  it('meets and overtakes the boat without jumps in view and stays before the dam', () => {
    const path = straight(12000);
    const traffic = new Traffic({ path }, [], () => 0);
    const seen = new Set<string>();
    let last: readonly ShipPose[] = [];
    let boat = 0;
    for (let t = 0; t < 3600; t += 0.5) {
      boat = Math.min(12000, boat + 3.7 * 0.5);
      const ships = traffic.update(0.5, boat);
      for (const s of ships) {
        seen.add(s.kind);
        expect(s.x).toBeLessThanOrEqual(12000 - 400);
        const before = last.find((o) => o.kind === s.kind);
        const inView = s.x > boat && s.x < boat + 2000;
        if (inView && before) expect(Math.abs(s.x - before.x)).toBeLessThan(6);
        if (inView && !before) expect(t).toBe(0);
      }
      last = ships;
    }
    expect([...seen].sort()).toEqual([...SHIP_KINDS].sort());
  });

  it('meets and overtakes a boat that rows the route the other way round', () => {
    const traffic = new Traffic({ path: straight(12000) }, [], () => 0);
    const seen = new Set<string>();
    const met = new Set<string>();
    let last: readonly ShipPose[] = [];
    let boat = 12000;
    for (let t = 0; t < 3600; t += 0.5) {
      boat = Math.max(0, boat - 3.7 * 0.5);
      const ships = traffic.update(0.5, boat, -1);
      for (const s of ships) {
        seen.add(s.kind);
        // Ships still go upstream or downstream as they always do.
        expect(Math.sign(s.dirX)).toBe(SHIP_TYPES[s.kind as keyof typeof SHIP_TYPES].dir);
        const before = last.find((o) => o.kind === s.kind);
        const inView = s.x < boat && s.x > boat - 2000 && s.x > 5 && s.x < 11_590;
        if (inView && before) expect(Math.abs(s.x - before.x)).toBeLessThan(6);
        if (inView && !before) expect(t).toBe(0);
        if (before && before.x < boat && s.x > boat) met.add(s.kind);
      }
      last = ships;
    }
    expect([...seen].sort()).toEqual([...SHIP_KINDS].sort());
    expect(met.size).toBeGreaterThan(0);
  });

  it('points ships in their direction of travel', () => {
    const [barge] = new Traffic({ path: straight(12000) }, []).update(0.1, 1000);
    expect(barge.kind).toBe('barge');
    expect(barge.dirX).toBeCloseTo(-1);
  });

  it('builds models that match the size used for the lanes', () => {
    for (const kind of SHIP_KINDS) {
      const g = shipModel(kind).geometry();
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.max.x - b.min.x).toBeLessThan(SHIP_TYPES[kind].beam * 1.05);
      expect(b.max.z - b.min.z).toBeLessThan(SHIP_TYPES[kind].length * 1.05);
      expect(b.min.y).toBeLessThan(0);
    }
  });
});

describe('swans', () => {
  // A river from z = -100 to z = 100 as two triangles.
  const water = { positions: new Float32Array([-100, 250, -100, 5000, 250, -100, 5000, 250, 100, -100, 250, 100]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };

  it('measures the free water to the shore', () => {
    const shore = new Float32Array([-10, 80, 10, 80, 0, 1, 250]);
    expect(waterWidth(shore, 0, 0, 0, 1)).toBeCloseTo(80);
    expect(waterWidth(shore, 0, 0, 0, -1)).toBe(Infinity);
  });

  it('places them on the water, outside the ships’ lanes, the same every time', () => {
    const route = { path: straight(4000), water };
    const swans = placeSwans(route);
    expect(swans.length).toBeGreaterThan(8);
    const lanes = Math.max(...SHIP_KINDS.map((k) => Math.abs(SHIP_TYPES[k].lane) + SHIP_TYPES[k].beam / 2));
    for (const s of swans) {
      expect(Math.abs(s.z)).toBeLessThan(97);
      expect(Math.abs(s.z)).toBeGreaterThan(lanes + 2);
    }
    expect(placeSwans(route)).toEqual(swans);
  });
});

describe('cycle paths', () => {
  it('joins ways that meet and prefers to go straight on', () => {
    const joined = joinLines([
      [{ x: 0, z: 0 }, { x: 100, z: 0 }],
      [{ x: 100, z: 0 }, { x: 110, z: 90 }],
      [{ x: 200, z: 5 }, { x: 100, z: 0 }],
    ]);
    const main = joined.find((l) => l.length === 3)!;
    expect(main.map((p) => p.x).sort((a, b) => a - b)).toEqual([0, 100, 200]);
    expect(joined).toHaveLength(2);
  });

  it('drops short lines and parts outside', () => {
    const line = Array.from({ length: 101 }, (_, i) => ({ x: i * 10, z: 0 }));
    expect(selectPaths([line], (p) => p.x <= 400)).toHaveLength(1);
    expect(selectPaths([line], (p) => p.x <= 200)).toHaveLength(0);
  });

  it('finds positions along a line', () => {
    const line = toLine([[0, 0], [10, 0], [10, 20]]);
    expect(line.length).toBe(30);
    expect(pointOnLine(line, 20)).toEqual({ x: 10, z: 10, dx: 0, dz: 1 });
  });
});

describe('weather (add-weather)', () => {
  it('goes with every light mood and leaves a clear day as it was', () => {
    for (const mood of LIGHT_MOODS) {
      expect(conditions(mood, 'clear')).toMatchObject(MOODS[mood]);
      const [clear, mist, rain] = WEATHERS.map((w) => conditions(mood, w));
      // One sees further in the rain than in the fog; both dim the sun.
      expect(mist.fog).toBeGreaterThan(rain.fog);
      expect(rain.fog).toBeGreaterThan(clear.fog);
      expect(rain.sunIntensity).toBeLessThan(mist.sunIntensity);
      expect(mist.sunIntensity).toBeLessThan(clear.sunIntensity);
      expect([clear.rain, mist.rain, rain.rain]).toEqual([0, 0, 1]);
    }
  });

  it('hides the sun disc behind rain clouds and brings it back', () => {
    setMoodColours('noon', 'rain');
    expect(SUN_COLOR.getHex()).toBe(0);
    setMoodColours('noon');
    expect(SUN_COLOR.getHex()).toBe(MOODS.noon.sun);
  });

  it('draws rain only when asked, fewer drops on lower quality', () => {
    const rain = buildRain('high');
    expect(rain.mesh.visible).toBe(false);
    const drops = () => (rain.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount;
    const high = drops();
    rain.setQuality('low');
    expect(drops()).toBeLessThan(high / 2);
    rain.update(3_600_000 * 5);
    expect((rain.mesh.material as THREE.ShaderMaterial).uniforms.time.value).toBeLessThan(600);
  });

  it('is read from the address', () => {
    expect(parseAppParams('?weather=Rain').weather).toBe('rain');
    expect(parseAppParams('?weather=snow').weather).toBeUndefined();
    expect(isWeather('mist')).toBe(true);
  });
});

describe('light moods', () => {
  it('changes the shared colours and never thins the haze below a clear day', () => {
    for (const mood of LIGHT_MOODS) {
      setMoodColours(mood);
      expect(HORIZON_COLOR.getHex()).toBe(MOODS[mood].horizon);
      expect(MOODS[mood].fog).toBeGreaterThanOrEqual(BASE_FOG);
    }
    setMoodColours('noon');
    expect(MOODS.morning.fog).toBeGreaterThan(BASE_FOG);
  });

  // add-night-mode 1.2
  it('keeps the day as it was: horizon, sun and haze of the three moods in all weathers', () => {
    const seen = (['noon', 'morning', 'evening'] as const).map((mood) => WEATHERS.map((w) => {
      const c = conditions(mood, w);
      return `${c.horizon.toString(16)} ${c.sunIntensity.toFixed(3)} ${c.fog} ${c.overcast} ${c.disc}`;
    }));
    expect(seen).toMatchInlineSnapshot(`
      [
        [
          "c6d8e6 2.850 0.0003 0 1",
          "d1d8dc 1.710 0.0012 0.45 0.35",
          "aab6be 0.855 0.0008 1 0",
        ],
        [
          "e6d9cf 2.450 0.00042 0 1",
          "dbd8d5 1.470 0.0012 0.45 0.35",
          "b2b6b9 0.735 0.0008 1 0",
        ],
        [
          "f7d0a4 2.650 0.00034 0 1",
          "e1d6ca 1.590 0.0012 0.45 0.35",
          "b6b4b1 0.795 0.0008 1 0",
        ],
      ]
    `);
  });

  it('stays dark at night in every weather, with stars only when it is clear', () => {
    const light = (hex: number) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l;
    for (const w of WEATHERS) {
      const [evening, night] = [conditions('evening', w), conditions('night', w)];
      for (const k of ['horizon', 'zenith', 'cloudLit', 'cloudShade', 'skyLight', 'groundLight'] as const) expect(light(night[k])).toBeLessThan(light(evening[k]));
      expect(night.sunIntensity).toBeLessThan(evening.sunIntensity / 3);
      // No sun, no shadows, no light thrown back by the ground.
      expect([night.disc, night.overcast, night.bounce]).toEqual([0, 1, 0]);
      expect(night.stars).toBe(w === 'clear' ? 1 : 0);
      expect(evening.stars).toBe(0);
    }
    setMoodColours('night');
    expect([STARS.value, SUN_COLOR.getHex()]).toEqual([1, 0]);
    setMoodColours('noon');
    expect(STARS.value).toBe(0);
  });

  it('offers the night in Linz only; other routes show the evening instead', () => {
    expect(moodsOf('linz-ottensheim')).toEqual(LIGHT_MOODS);
    for (const id of ['london-thames', 'geirangerfjord', 'sydney-harbour'] as const) {
      expect(moodsOf(id)).toEqual(['noon', 'morning', 'evening']);
      expect(moodOn(id, 'night')).toBe('evening');
      expect(moodOn(id, 'morning')).toBe('morning');
    }
    expect(moodOn('linz-ottensheim', 'night')).toBe('night');
    // A stored value that is none counts as not chosen.
    expect([isLightMood('night'), isLightMood('midnight'), isLightMood(null)]).toEqual([true, false, false]);
  });
});
