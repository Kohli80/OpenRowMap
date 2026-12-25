import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildBoat, handleAt } from '../src/world/boat';
import { bend, poseRower, torsoLean } from '../src/world/rower';
import { BONE_COUNT, decodeRower, encodeRower } from '../src/world/rowerFormat';
import { CATCH, FINISH } from '../src/world/strokeAnimator';

const file = readFileSync('public/models/rower.bin');
const model = decodeRower(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
/** Poses through a drive and a recovery, with the seat as StrokeAnimator moves it. */
const poses = Array.from({ length: 21 }, (_, i) => i / 20).flatMap((t) =>
  [0, 0.25].map((lift) => ({ sweep: CATCH + (FINISH - CATCH) * t, lift, slide: 0.35 * (2 * Math.sin((Math.PI / 2) * Math.min(1, t / 0.8)) - 1) })),
);

describe('rower', () => {
  it('bends a limb so both bones keep their length', () => {
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(0.3, 0, 0.4);
    const m = bend(a, b, 0.4, 0.35, new THREE.Vector3(0, 1, 0));
    expect(m.distanceTo(a)).toBeCloseTo(0.4, 6);
    expect(m.distanceTo(b)).toBeCloseTo(0.35, 6);
    expect(m.y).toBeGreaterThan(0);
  });

  it('holds the handles and keeps the feet in the shoes through the whole stroke', () => {
    const h = model.header.side;
    const long = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
    for (const p of poses) {
      const { bones, limbs } = poseRower(model.header, p, (side) => handleAt(p, side));
      expect(bones).toHaveLength(BONE_COUNT);
      for (const side of [1, -1] as const) {
        const l = limbs[side];
        // Within reach: neither arms nor legs have to stretch.
        expect(l.shoulder.distanceTo(l.elbow)).toBeCloseTo(long(h.shoulder, h.elbow), 2);
        expect(l.elbow.distanceTo(l.wrist)).toBeCloseTo(long(h.elbow, h.wrist), 2);
        expect(l.hip.distanceTo(l.knee)).toBeCloseTo(long(h.hip, h.knee), 2);
        expect(l.knee.distanceTo(l.ankle)).toBeCloseTo(long(h.knee, h.ankle), 2);
        // The wrist stays beside the handle, and the knees above the boat.
        expect(l.wrist.distanceTo(handleAt(p, side).grip)).toBeCloseTo(long(h.wrist, h.grip), 3);
        expect(l.knee.y).toBeGreaterThan(0.25);
      }
    }
  });

  it('keeps its shape: neighbouring bones agree at their joint', () => {
    const at = (v: readonly number[], m: THREE.Matrix4) => new THREE.Vector3(...(v as [number, number, number])).applyMatrix4(m);
    const h = model.header;
    for (const p of poses) {
      const { bones } = poseRower(h, p, (side) => handleAt(p, side));
      // Upper arm and forearm, wrist and hand, thigh and shin on the right side.
      for (const [joint, a, b] of [[h.side.elbow, 6, 7], [h.side.wrist, 8, 9], [h.side.knee, 10, 11], [h.side.ankle, 11, 12], [h.chest, 1, 2]] as const) {
        expect(at(joint, bones[a]).distanceTo(at(joint, bones[b]))).toBeLessThan(0.012);
      }
    }
  });

  it('survives its file format', () => {
    const again = decodeRower(encodeRower(model).buffer as ArrayBuffer);
    expect(again.header).toEqual(model.header);
    expect(again.indices).toEqual(model.indices);
    expect(again.weights).toEqual(model.weights);
    expect(Math.max(...again.indices)).toBeLessThan(model.header.vertices);
    expect(() => decodeRower(file.buffer.slice(file.byteOffset, file.byteOffset + file.length - 2) as ArrayBuffer)).toThrow();
  });

  it('leans towards the stern at the catch and back at the finish', () => {
    expect(torsoLean(CATCH)).toBeLessThan(-0.3);
    expect(torsoLean(FINISH)).toBeGreaterThan(0.2);
  });

  it('builds without broken geometry', () => {
    const { group } = buildBoat(model);
    const box = new THREE.Box3().setFromObject(group);
    expect(box.max.z - box.min.z).toBeGreaterThan(7.9);
    expect(box.max.y).toBeLessThan(1.5);
    expect(Number.isFinite(box.min.x)).toBe(true);
  });
});