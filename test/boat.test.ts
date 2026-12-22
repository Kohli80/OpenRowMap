import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bend, buildBoat, limbsFor, torsoLean } from '../src/world/boat';
import { CATCH, FINISH } from '../src/world/strokeAnimator';

describe('rower', () => {
  it('bends a limb so both bones keep their length', () => {
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(0.3, 0, 0.4);
    const m = bend(a, b, 0.4, 0.35, new THREE.Vector3(0, 1, 0));
    expect(m.distanceTo(a)).toBeCloseTo(0.4, 6);
    expect(m.distanceTo(b)).toBeCloseTo(0.35, 6);
    expect(m.y).toBeGreaterThan(0);
  });

  it('holds the handles and keeps the feet on the foot plate through the whole stroke', () => {
    let feet: THREE.Vector3 | undefined;
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      for (const lift of [0, 0.25]) {
        const pose = { sweep: CATCH + (FINISH - CATCH) * t, lift, slide: -0.35 + 0.7 * t };
        const l = limbsFor(pose, 1);
        feet ??= l.foot;
        expect(l.foot.distanceTo(feet)).toBe(0);
        // Within reach: neither arms nor legs have to stretch.
        expect(l.hand.distanceTo(l.elbow)).toBeCloseTo(0.3, 2);
        expect(l.shoulder.distanceTo(l.elbow)).toBeCloseTo(0.32, 2);
        expect(l.knee.distanceTo(l.foot)).toBeCloseTo(0.45, 2);
      }
    }
  });

  it('leans towards the stern at the catch and back at the finish', () => {
    expect(torsoLean(CATCH)).toBeLessThan(-0.3);
    expect(torsoLean(FINISH)).toBeGreaterThan(0.2);
  });

  it('builds without broken geometry', () => {
    const { group } = buildBoat();
    const box = new THREE.Box3().setFromObject(group);
    expect(box.max.z - box.min.z).toBeGreaterThan(7.9);
    expect(box.max.y).toBeLessThan(1.5);
    expect(Number.isFinite(box.min.x)).toBe(true);
  });
});