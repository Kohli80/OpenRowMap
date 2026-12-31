import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Landmark } from '../src/route/routeFormat';
import { Flood } from '../src/world/floodlight';
import { LAMP } from '../src/world/lamps';
import { Mesher } from '../src/world/mesher';
import { setNightLight } from '../src/world/nightLight';
import { VehicleLights, navigationLights } from '../src/world/shipLights';
import { FJORD_KINDS, HARBOUR_KINDS, SHIP_KINDS, shipModel } from '../src/world/traffic';
import { ferryModel } from '../src/world/cableFerry';

// Lights of ships, vehicles and sights at night (add-night-mode 4, 5).

afterEach(() => setNightLight('noon'));

describe('lights at night', () => {
  it('stand on ships as the rules ask for: red to port, green to starboard, white at mast and stern', () => {
    for (const kind of [...SHIP_KINDS, ...FJORD_KINDS, ...HARBOUR_KINDS]) {
      const g = shipModel(kind).geometry();
      const lights = navigationLights(g);
      expect(lights.map((l) => l.colour), kind).toEqual(['white', 'red', 'green', 'white']);
      const [mast, red, green, stern] = lights;
      // Ahead is +z, so port, on the left, is +x.
      expect(red.at[0], kind).toBeGreaterThan(0);
      expect(green.at[0], kind).toBeLessThan(0);
      g.computeBoundingBox();
      expect(mast.at[1], kind).toBeCloseTo(g.boundingBox!.max.y + 0.1, 3);
      expect(stern.at[2], kind).toBeLessThan(g.boundingBox!.min.z + 0.05 * (g.boundingBox!.max.z - g.boundingBox!.min.z) + 0.1);
      // Which lights somebody sees from there.
      const seen = (x: number, z: number) => lights.filter(({ facing: [fx, fz, c] }) => (fx * x + fz * z) / Math.hypot(x, z) > c).map((l) => l.colour);
      expect(seen(0, 1), kind).toEqual(['white', 'red', 'green']);
      expect(seen(1, 0.5), kind).toEqual(['white', 'red']);
      expect(seen(-1, 0.5), kind).toEqual(['white', 'green']);
      expect(seen(0, -1), kind).toEqual(['white']);
    }
    expect(ferryModel().vertexCount).toBeGreaterThan(0);
  });

  it('shine white ahead and red behind on vehicles, at night only', () => {
    const lights = new VehicleLights(8);
    const fill = () => {
      lights.start();
      // Towards -x.
      lights.add(100, 5, 50, -1, 0, 2.2, 0.6, true, 1);
      lights.finish();
      return lights.points.geometry.drawRange.count;
    };
    expect(fill()).toBe(0);
    setNightLight('night');
    expect(fill()).toBe(4);
    const [p, c] = ['position', 'lampColor'].map((n) => lights.points.geometry.getAttribute(n) as THREE.BufferAttribute);
    for (let i = 0; i < 4; i++) {
      const ahead = p.getX(i) < 100;
      expect(c.getY(i)).toBeCloseTo((ahead ? LAMP.white[1] : LAMP.red[1] * 0.8), 5);
    }
    // No more than there is room for.
    lights.start();
    for (let k = 0; k < 5; k++) lights.add(0, 0, 0, 1, 0, 2, 0.6, true, 1);
    lights.finish();
    expect(lights.points.geometry.drawRange.count).toBe(8);
  });

  it('fall on the walls of a floodlit sight, brightest at the foot, and leave its neighbours dark', () => {
    const m = new Mesher();
    const flood = new Flood(m);
    m.box(0, 0, 1, 0, 10, 10, 0, 20, new THREE.Color(1, 1, 1));
    const from = m.vertexCount;
    m.box(50, 0, 1, 0, 10, 10, 0, 20, new THREE.Color(1, 1, 1));
    flood.light(from, 0, 20);
    m.box(90, 0, 1, 0, 10, 10, 0, 20, new THREE.Color(1, 1, 1));
    const g = m.geometry();
    flood.addTo(g);
    const f = g.getAttribute('flood');
    for (let v = 0; v < f.count; v++) {
      const [y, up] = [g.getAttribute('position').getY(v), Math.abs(g.getAttribute('normal').getY(v))];
      const lit = v >= from && v < 2 * from;
      expect(f.getX(v)).toBeCloseTo(!lit ? 0 : (1 - 0.5 * (y / 20)) * (up > 0.6 ? 0.18 : 1), 1);
    }
  });

  it('are given to at most eight sights of Linz, the castles among them', () => {
    const lit = (JSON.parse(readFileSync('public/routes/linz-ottensheim/landmarks.json', 'utf8')) as Landmark[]).filter((l) => l.params?.light).map((l) => l.name);
    expect(lit.length).toBeLessThanOrEqual(8);
    expect(lit).toEqual(expect.arrayContaining(['Linzer Schloss', 'Schloss Ottensheim']));
  });
});
