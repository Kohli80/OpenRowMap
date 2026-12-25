import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoutePath, type LoadedRoute } from '../src/route/route';
import { beaverGeometry, cormorantGeometry, dogGeometry, duckGeometry, heronGeometry, sealGeometry, walkerGeometry } from '../src/world/animalModels';
import { NEAREST, buildAnimals, placeDucks, placeGuests, placeHerons, placePerches, shipFree } from '../src/world/animals';
import { shoreSegments } from '../src/world/bank';
import { waterWidth } from '../src/world/birds';
import { bridgeDistances } from '../src/world/traffic';

const bytes = (f: string) => {
  const b = readFileSync(f);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const load = (id: string) => {
  const dir = `public/routes/${id}`;
  const meta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  const w = bytes(`${dir}/water.bin`);
  const water = { positions: new Float32Array(w, 0, meta.water.vertexCount * 3), indices: new Uint32Array(w, meta.water.vertexCount * 12, meta.water.indexCount) };
  return { meta, water, path: new RoutePath(new Float32Array(bytes(`${dir}/path.bin`)), meta.path.spacing), crossings: JSON.parse(readFileSync(`${dir}/crossings.json`, 'utf8')) } as unknown as LoadedRoute;
};

describe('animal models (add-animals)', () => {
  it('have about the size of the real ones', () => {
    const size = (g: THREE.BufferGeometry) => {
      g.computeBoundingBox();
      return g.boundingBox!.getSize(new THREE.Vector3());
    };
    expect(size(duckGeometry('drake')).z).toBeCloseTo(0.68, 1);
    expect(size(heronGeometry()).y).toBeCloseTo(1.27, 1);
    expect(size(cormorantGeometry(true)).x).toBeCloseTo(1.2, 1);
    expect(size(beaverGeometry()).z).toBeCloseTo(1.3, 1);
    expect(size(walkerGeometry()).y).toBeCloseTo(1.77, 1);
    for (const g of [dogGeometry(), sealGeometry()]) for (const name of ['position', 'normal']) expect(Array.from(g.getAttribute(name).array).every(Number.isFinite)).toBe(true);
  });

  it('know for every vertex whether it swings', () => {
    for (const g of [duckGeometry('hen'), heronGeometry(), dogGeometry(), walkerGeometry(), beaverGeometry()]) {
      const limb = g.getAttribute('limb');
      expect(limb.count).toBe(g.getAttribute('position').count);
      expect(Array.from({ length: limb.count }, (_, i) => limb.getZ(i)).some((v) => v !== 0)).toBe(true);
    }
  });
});

describe.each(['linz-ottensheim', 'london-thames'])('animals of %s', (id) => {
  const route = load(id);
  const free = shipFree(route);
  const segments = shoreSegments(route.water.positions, route.water.indices);
  const swimmers = { ducks: placeDucks(route), perches: placePerches(route), guests: placeGuests(route) };

  it.each(Object.entries(swimmers))('%s are on the water and out of the way of boat and ships', (kind, list) => {
    expect(list.length).toBeGreaterThan(kind === 'guests' ? 1 : 3);
    for (const a of list) {
      expect(Math.abs(a.offset)).toBeGreaterThanOrEqual(NEAREST);
      expect(free(a.d, a.offset, 2)).toBe(true);
      const p = route.path.poseAt(a.d);
      const side = Math.sign(a.offset);
      expect(waterWidth(segments, p.x, p.z, -p.dirZ * side, p.dirX * side)).toBeGreaterThan(Math.abs(a.offset) + 5);
    }
  });

  it('has herons at the edge of the water, not under bridges', () => {
    const bridges = bridgeDistances(route);
    const herons = placeHerons(route);
    expect(herons.length).toBeGreaterThan(3);
    for (const h of herons) for (const b of bridges) expect(Math.abs(b - h.d)).toBeGreaterThanOrEqual(60);
  });

  it('shows the rare guest ahead of the boat and lets it dive when that comes near', () => {
    const animals = buildAnimals(route, [], () => 0);
    const guest = animals.group.children.at(-1) as THREE.InstancedMesh;
    const spot = swimmers.guests[0];
    const splashes: number[] = [];
    const run = (d: number, ships: Parameters<typeof animals.update>[6] = []) => {
      const p = route.path.poseAt(d);
      for (let i = 0; i < 120; i++) animals.update(p.x, p.z, p.dirX, p.dirZ, 1 / 30, 100 + i / 30, ships, (_x, _z, s) => splashes.push(s));
      return guest.count;
    };
    expect(run(spot.d - 400)).toBe(0);
    expect(run(spot.d - 30)).toBe(1);
    expect(run(spot.d + 4)).toBe(0);
    expect(Math.max(...splashes)).toBeGreaterThan(0.7);
    const p = route.path.poseAt(spot.d);
    expect(run(spot.d - 30, [{ kind: 'barge', x: p.x, z: p.z } as never])).toBe(0);
  });
});
