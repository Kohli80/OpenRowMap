import * as THREE from 'three';
import { FINE_LAYER } from './fineDetail';
import { Mesher } from './mesher';

// Cyclists on the cycle paths along the river (improve-water-sky-and-life).

/** Metres of path per cyclist, and how far from the boat they are drawn. */
const SPACING = 170;
const RANGE = 650;
const CAPACITY = 48;

interface Line {
  points: Array<[number, number]>;
  /** Distance from the start at each point. */
  at: number[];
  length: number;
}

interface Rider {
  line: Line;
  start: number;
  /** m/s, negative = towards the start of the line. */
  speed: number;
  seed: number;
}

export function toLine(points: Array<[number, number]>): Line {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, at, length: at[at.length - 1] };
}

/** Position and direction (towards larger d) at distance d on a line. */
export function pointOnLine(line: Line, d: number): { x: number; z: number; dx: number; dz: number } {
  let lo = 0;
  let hi = line.at.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (line.at[mid] <= d) lo = mid;
    else hi = mid;
  }
  const [ax, az] = line.points[lo];
  const [bx, bz] = line.points[hi];
  const len = line.at[hi] - line.at[lo] || 1;
  const t = Math.min(1, Math.max(0, (d - line.at[lo]) / len));
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / len, dz: (bz - az) / len };
}

/** Bicycle and rider without the shirt, facing +z, wheels on y = 0. */
function bikeGeometry(): THREE.BufferGeometry {
  const m = new Mesher();
  const dark = new THREE.Color(0x202326);
  const frame = new THREE.Color(0x9a3530);
  const skin = new THREE.Color(0xd0a080);
  const trousers = new THREE.Color(0x2b3547);
  for (const z of [-0.52, 0.52]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const b = ((k + 1) / 12) * Math.PI * 2;
      m.beam([0, 0.34 + 0.32 * Math.sin(a), z + 0.32 * Math.cos(a)], [0, 0.34 + 0.32 * Math.sin(b), z + 0.32 * Math.cos(b)], 0.05, dark);
    }
  }
  m.beam([0, 0.34, -0.52], [0, 0.9, -0.2], 0.05, frame);
  m.beam([0, 0.3, 0], [0, 0.9, -0.2], 0.05, frame);
  m.beam([0, 0.3, 0], [0, 0.85, 0.4], 0.05, frame);
  m.beam([0, 0.85, -0.18], [0, 0.88, 0.4], 0.05, frame);
  m.beam([0, 0.34, 0.52], [0, 1.02, 0.38], 0.05, frame);
  m.beam([-0.25, 1.02, 0.38], [0.25, 1.02, 0.38], 0.04, dark);
  for (const s of [-1, 1]) {
    const foot = s > 0 ? 0.16 : 0.44;
    m.beam([s * 0.09, 0.95, -0.18], [s * 0.11, foot + 0.42, 0.2], 0.13, trousers);
    m.beam([s * 0.11, foot + 0.42, 0.2], [s * 0.1, foot, 0.03], 0.1, trousers);
    m.beam([s * 0.2, 1.38, 0.1], [s * 0.23, 1.05, 0.36], 0.08, skin);
  }
  m.lathe(0, 0.2, 1.5, [[0, 0.06], [0.08, 0.1], [0.2, 0.09]], 7, skin);
  m.lathe(0, 0.19, 1.65, [[0, 0.13], [0.09, 0.1], [0.14, 0]], 7, new THREE.Color(0xe4e4de));
  return m.geometry();
}

function shirtGeometry(): THREE.BufferGeometry {
  const m = new Mesher();
  const white = new THREE.Color(0xffffff);
  m.beam([-0.09, 0.93, -0.2], [-0.1, 1.46, 0.14], 0.22, white);
  m.beam([0.09, 0.93, -0.2], [0.1, 1.46, 0.14], 0.22, white);
  return m.geometry();
}

const SHIRTS = [0xd8432f, 0x2f6fb8, 0xe6c229, 0x3f9a58, 0xe8e8e4, 0xd97a2b, 0x5b4a8a];

export interface Cyclists {
  group: THREE.Group;
  update(x: number, z: number, time: number): void;
}

export function buildCyclists(paths: Array<Array<[number, number]>>, heightAt: (x: number, z: number) => number): Cyclists {
  const group = new THREE.Group();
  group.name = 'cyclists';
  const riders: Rider[] = [];
  for (const points of paths) {
    const line = toLine(points);
    const count = Math.max(1, Math.round(line.length / SPACING));
    for (let i = 0; i < count; i++) {
      const seed = Math.abs(Math.sin(points[0][0] * 1.3 + i * 78.233) * 43758.5453) % 1;
      riders.push({ line, start: ((i + seed) * line.length) / count, speed: (4 + 3 * ((seed * 17) % 1)) * ((seed * 31) % 1 < 0.5 ? -1 : 1), seed });
    }
  }
  const bikes = new THREE.InstancedMesh(bikeGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), CAPACITY);
  const shirts = new THREE.InstancedMesh(shirtGeometry(), new THREE.MeshLambertMaterial(), CAPACITY);
  for (const mesh of [bikes, shirts]) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    // Not in the water's mirror: small and behind the edge of the bank.
    mesh.layers.set(FINE_LAYER);
    group.add(mesh);
  }
  const color = new THREE.Color();
  shirts.setColorAt(0, color);
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  return {
    group,
    update(x, z, time) {
      let n = 0;
      for (const r of riders) {
        if (n >= CAPACITY) break;
        const d = (((r.start + r.speed * time) % r.line.length) + r.line.length) % r.line.length;
        const p = pointOnLine(r.line, d);
        if (Math.hypot(p.x - x, p.z - z) > RANGE) continue;
        const s = Math.sign(r.speed);
        // Keep right on the path.
        const px = p.x - p.dz * s * 0.7;
        const pz = p.z + p.dx * s * 0.7;
        const y = heightAt(px, pz);
        const slope = Math.atan(heightAt(px + p.dx * s, pz + p.dz * s) - y);
        euler.set(-slope, Math.atan2(p.dx * s, p.dz * s), 0.02 * Math.sin(time * 5 + r.seed * 20));
        matrix.compose(pos.set(px, y + 0.03, pz), quat.setFromEuler(euler), one);
        bikes.setMatrixAt(n, matrix);
        shirts.setMatrixAt(n, matrix);
        shirts.setColorAt(n, color.set(SHIRTS[Math.floor(r.seed * SHIRTS.length)]));
        n++;
      }
      bikes.count = shirts.count = n;
      bikes.instanceMatrix.needsUpdate = true;
      shirts.instanceMatrix.needsUpdate = true;
      shirts.instanceColor!.needsUpdate = true;
    },
  };
}
