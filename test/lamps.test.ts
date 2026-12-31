import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Street } from '../src/route/routeFormat';
import { LAMP_RANGE, Lamps, homesNear } from '../src/world/lamps';
import { setNightLight } from '../src/world/nightLight';
import { QUALITY_LEVELS, reflectionAt } from '../src/world/quality';
import { STREET_LAMPS, asphaltAt, buildStreets } from '../src/world/streets';

// Lamps at night (add-night-mode 3.1, 3.4).

const straight = (length: number): Street => ({ points: [[0, 0], [length, 0]], heights: Array.from({ length: length / 5 + 1 }, () => 260), rank: 2, lanes: 2 });

describe('lamps', () => {
  it('stand evenly along a street, beside it, with their light over its edge', () => {
    const lamps = new Lamps();
    buildStreets([straight(360)], () => 260, [], lamps);
    expect(lamps.list).toHaveLength(360 / STREET_LAMPS);
    const xs = lamps.list.map((l) => l.at[0]).sort((a, b) => a - b);
    xs.slice(1).forEach((x, i) => expect(x - xs[i]).toBeCloseTo(STREET_LAMPS, 3));
    for (const l of lamps.list) expect(l.at[1]).toBeGreaterThan(266);
    for (const [, , z] of lamps.feet) expect(Math.abs(z)).toBeGreaterThan(4);
  });

  it('stand only where people live', () => {
    const lamps = new Lamps();
    buildStreets([straight(360)], () => 260, [], lamps, homesNear([{ rings: [new Float32Array([20, 30, 30, 30, 30, 40])] }]));
    expect(lamps.list.length).toBeGreaterThan(0);
    expect(Math.max(...lamps.list.map((l) => l.at[0]))).toBeLessThan(100);
  });

  it('light the streets of Linz without one standing on the asphalt', () => {
    const streets = JSON.parse(readFileSync('public/routes/linz-ottensheim/streets.json', 'utf8')) as Street[];
    const lamps = new Lamps();
    const road = asphaltAt(streets);
    // Level with the nearest street.
    const ground = (x: number, z: number) => {
      for (const r of [0, 1, 2, 4]) for (let k = 0; k < 8; k++) {
        const y = road(x + r * Math.cos(k * 0.785), z + r * Math.sin(k * 0.785));
        if (y !== undefined) return y;
      }
      return 260;
    };
    buildStreets(streets, ground, [], lamps);
    expect(lamps.feet.length).toBeGreaterThan(300);
    for (const [x, , z] of lamps.feet) expect(road(x, z)).toBeUndefined();
  });

  it('come in stretches that are left out far away, and not at all by day', () => {
    const lamps = new Lamps();
    for (let x = 0; x < 4000; x += 40) lamps.add([x, 5, 0], 'street', 2);
    setNightLight('night');
    const group = lamps.build();
    const camera = new THREE.PerspectiveCamera();
    camera.updateMatrixWorld();
    group.updateMatrixWorld();
    let shown = 0;
    group.children.forEach((o) => {
      if (!(o instanceof THREE.LOD)) return;
      o.update(camera);
      const points = o.levels[0].object as THREE.Points;
      if (points.visible) shown += points.geometry.getAttribute('position').count;
    });
    expect(shown).toBeGreaterThan(40);
    expect(shown).toBeLessThan((LAMP_RANGE + 800) / 40);
    expect(group.visible).toBe(true);
    for (const mood of ['noon', 'morning', 'evening'] as const) {
      setNightLight(mood);
      expect(group.visible).toBe(false);
    }
  });

  it('are mirrored in the water at every quality level, by day only where there is a mirror image anyway', () => {
    expect(QUALITY_LEVELS.map((level) => reflectionAt(level, true) !== null)).toEqual([true, true, true, true]);
    expect(QUALITY_LEVELS.map((level) => reflectionAt(level, false) !== null)).toEqual([false, false, true, true]);
  });
});
