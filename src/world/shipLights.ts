import * as THREE from 'three';
import { LAMP, followPicture, lampMaterial, type LampColour } from './lamps';
import type { Vec3 } from './mesher';
import { nightLight, nightOnly } from './nightLight';

// Lights of ships and vehicles at night (add-night-mode D10). In all models +z is ahead, so starboard is -x.

export interface ShipLight {
  at: Vec3;
  colour: LampColour;
  size: number;
  /** Middle of the arc in which it is seen (x, z) and the cosine of half the arc. */
  facing: [number, number, number];
}

const arc = (degrees: number) => Math.cos(((degrees / 2) * Math.PI) / 180);
const turned = (degrees: number): [number, number] => [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];

/** 112.5 degrees each, a little more so that both show from right ahead. */
const SIDE = arc(118);

/** Navigation lights as the rules ask for: white ahead at the mast, red to port, green to starboard, white astern. They sit on corners of the model. */
export function navigationLights(g: THREE.BufferGeometry): ShipLight[] {
  const p = g.getAttribute('position');
  const points = Array.from({ length: p.count }, (_, i): Vec3 => [p.getX(i), p.getY(i), p.getZ(i)]);
  const best = (score: (q: Vec3) => number) => points.reduce((a, b) => (score(b) > score(a) ? b : a));
  const mast = best((q) => q[1]);
  const aft = Math.min(...points.map((q) => q[2]));
  const length = Math.max(...points.map((q) => q[2])) - aft;
  const size = length > 15 ? 3 : 1.6;
  // At the sides of the house under the mast.
  const side = (s: number) => best((q) => (Math.abs(q[2] - mast[2]) < Math.max(1.5, length * 0.08) && q[1] > mast[1] * 0.4 && q[1] < mast[1] * 0.9 ? s * q[0] + 0.2 * q[2] : -1e3));
  const stern = best((q) => (q[2] < aft + 0.03 * length ? q[1] - 2 * Math.abs(q[0]) : -1e3));
  const out = (q: Vec3, x: number, y: number, z: number): Vec3 => [q[0] + x, q[1] + y, q[2] + z];
  return [
    { at: out(mast, 0, 0.1, 0), colour: 'white', size, facing: [0, 1, arc(225)] },
    { at: out(side(1), 0.1, 0, 0), colour: 'red', size: size * 0.8, facing: [...turned(56.25), SIDE] },
    { at: out(side(-1), -0.1, 0, 0), colour: 'green', size: size * 0.8, facing: [...turned(-56.25), SIDE] },
    { at: out(stern, 0, 0.2, -0.05), colour: 'white', size: size * 0.7, facing: [0, -1, arc(135)] },
  ];
}

/** Lamps seen from all sides, on the highest corners of a model fore and aft and in its middle. */
export function deckLights(g: THREE.BufferGeometry, colour: LampColour = 'warm'): ShipLight[] {
  const p = g.getAttribute('position');
  const top = new Map<number, Vec3>();
  for (let i = 0; i < p.count; i++) {
    const q: Vec3 = [p.getX(i), p.getY(i) + 0.05, p.getZ(i)];
    const key = Math.round(Math.sign(q[0]) * Math.min(1, Math.floor(Math.abs(q[0]) / 3)));
    if (!top.has(key) || q[1] > top.get(key)![1]) top.set(key, q);
  }
  return [...top.values()].map((at) => ({ at, colour, size: 2, facing: [0, 1, -2] }));
}

let material: THREE.ShaderMaterial | undefined;
export function lightPoints(lights: readonly ShipLight[]): THREE.Points {
  const g = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(lights.flatMap((l) => l.at), 3))
    .setAttribute('lampColor', new THREE.Float32BufferAttribute(lights.flatMap((l) => [...LAMP[l.colour]]), 3))
    .setAttribute('lampSize', new THREE.Float32BufferAttribute(lights.map((l) => l.size), 1))
    .setAttribute('lampFacing', new THREE.Float32BufferAttribute(lights.flatMap((l) => l.facing), 3));
  const points = new THREE.Points(g, (material ??= lampMaterial(true)));
  points.name = 'lights';
  followPicture(points);
  return nightOnly(points);
}

/** Head and tail lights of all vehicles in one set of points, filled anew for every picture. */
export class VehicleLights {
  readonly points: THREE.Points;
  private readonly arrays: Record<'position' | 'lampColor' | 'lampSize' | 'lampFacing', THREE.BufferAttribute>;
  private count = 0;

  constructor(private readonly capacity = 3000) {
    this.points = lightPoints([]);
    const add = (name: string, size: number) => {
      const a = new THREE.BufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
      this.points.geometry.setAttribute(name, a);
      return a;
    };
    this.arrays = { position: add('position', 3), lampColor: add('lampColor', 3), lampSize: add('lampSize', 1), lampFacing: add('lampFacing', 3) };
    this.points.frustumCulled = false;
  }

  start(): void {
    this.count = 0;
  }

  /** A vehicle at (x, y, z) driving towards (dx, dz), `half` its half length; near ones have two lamps at each end. */
  add(x: number, y: number, z: number, dx: number, dz: number, half: number, wide: number, near: boolean, strength: number): void {
    if (nightLight.value === 0) return;
    const { position, lampColor, lampSize, lampFacing } = this.arrays;
    for (const end of [1, -1]) for (const s of near ? [-1, 1] : [0]) {
      if (this.count >= this.capacity) return;
      const i = this.count++;
      const [r, g, b] = LAMP[end > 0 ? 'white' : 'red'];
      const f = strength * (end > 0 ? 1 : 0.8);
      position.setXYZ(i, x + dx * end * (half + 0.05) - dz * s * wide, y + (end > 0 ? 0.68 : 0.8), z + dz * end * (half + 0.05) + dx * s * wide);
      lampColor.setXYZ(i, r * f, g * f, b * f);
      lampSize.setX(i, end > 0 ? 1.5 : 1);
      lampFacing.setXYZ(i, dx * end, dz * end, 0.1);
    }
  }

  finish(): void {
    this.points.geometry.setDrawRange(0, this.count);
    if (this.count === 0) return;
    for (const a of Object.values(this.arrays)) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
