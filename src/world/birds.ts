import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { shoreSegments } from './bank';
import { Mesher } from './mesher';

// Swans on the water and gulls in the air (improve-water-sky-and-life).

export interface Swan {
  x: number;
  y: number;
  z: number;
  heading: number;
  size: number;
  seed: number;
}

/** Metres of river per group of swans, and how far a group stays from the shore and from the ships' lanes. */
const GROUP_STEP = 420;
const SHORE_GAP = 7;
const MIN_OFFSET = 54;
const SWAN_RANGE = 700;

const frac = (v: number) => v - Math.floor(v);
const hash = (n: number) => frac(Math.sin(n * 127.1 + 11.7) * 43758.5453);

/** Free water from (x, z) in direction (dx, dz), metres; Infinity if no shore lies there. */
export function waterWidth(segments: Float32Array, x: number, z: number, dx: number, dz: number): number {
  let best = Infinity;
  for (let o = 0; o < segments.length; o += 7) {
    const ax = segments[o] - x;
    const az = segments[o + 1] - z;
    const bx = segments[o + 2] - x;
    const bz = segments[o + 3] - z;
    const sa = ax * dz - az * dx;
    const sb = bx * dz - bz * dx;
    if (sa > 0 === sb > 0) continue;
    const t = sa / (sa - sb);
    const d = (ax + (bx - ax) * t) * dx + (az + (bz - az) * t) * dz;
    if (d > 0) best = Math.min(best, d);
  }
  return best;
}

/** Groups of two to four swans between the ships' lanes and the shore; the same on every ride. */
export function placeSwans(route: Pick<LoadedRoute, 'path' | 'water'>): Swan[] {
  const segments = shoreSegments(route.water.positions, route.water.indices);
  const out: Swan[] = [];
  for (let g = 0; (g + 1) * GROUP_STEP < route.path.length; g++) {
    const p = route.path.poseAt((g + 0.3 + 0.6 * hash(g)) * GROUP_STEP);
    const side = hash(g + 0.5) < 0.5 ? -1 : 1;
    const [rx, rz] = [-p.dirZ * side, p.dirX * side];
    const free = waterWidth(segments, p.x, p.z, rx, rz) - SHORE_GAP;
    if (free < MIN_OFFSET + 4 || !Number.isFinite(free)) continue;
    const offset = MIN_OFFSET + 3 + (free - MIN_OFFSET - 3) * hash(g + 0.25) * 0.5;
    const count = 2 + Math.floor(hash(g + 0.75) * 3);
    const heading = hash(g + 0.1) * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const seed = hash(g * 7 + i + 0.33);
      const along = (i - count / 2) * 2.6 + seed * 1.2;
      const out2 = offset + (hash(g * 5 + i + 0.6) - 0.5) * 3;
      out.push({ x: p.x + rx * out2 + p.dirX * along, y: p.y, z: p.z + rz * out2 + p.dirZ * along, heading: heading + (seed - 0.5) * 1.6, size: 0.9 + 0.2 * seed, seed });
    }
  }
  return out;
}

/** A swan facing +z with its waterline at y = 0. */
function swanGeometry(): THREE.BufferGeometry {
  const m = new Mesher();
  const white = new THREE.Color(0xf4f3ee);
  const shade = new THREE.Color(0xdcdcd8);
  // Body: rings along z, [z, half width, bottom, top].
  const rings: Array<[number, number, number, number]> = [[-0.72, 0.03, 0.26, 0.36], [-0.5, 0.17, 0.02, 0.42], [-0.15, 0.27, -0.1, 0.46], [0.2, 0.25, -0.1, 0.4], [0.45, 0.14, -0.04, 0.3], [0.56, 0.03, 0.08, 0.2]];
  const point = ([z, w, y0, y1]: (typeof rings)[number], k: number): [number, number, number] => {
    const a = (k / 8) * Math.PI * 2;
    return [Math.cos(a) * w, (y0 + y1) / 2 + (Math.sin(a) * (y1 - y0)) / 2, z];
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * Math.PI * 2;
      m.face([point(rings[i], k), point(rings[i], k + 1), point(rings[i + 1], k + 1), point(rings[i + 1], k)], [Math.cos(a), Math.sin(a), 0], Math.sin(a) > -0.2 ? white : shade);
    }
  }
  // Neck in an S, head, black knob and orange bill.
  const neck: Array<[number, number, number]> = [[0, 0.22, 0.46], [0, 0.42, 0.6], [0, 0.62, 0.56], [0, 0.82, 0.5], [0, 0.93, 0.56]];
  for (let i = 0; i + 1 < neck.length; i++) m.beam(neck[i], neck[i + 1], 0.11 - i * 0.012, white);
  m.beam([0, 0.94, 0.52], [0, 0.9, 0.7], 0.11, white);
  m.beam([0, 0.9, 0.69], [0, 0.86, 0.75], 0.06, new THREE.Color(0x1d1d1d));
  m.beam([0, 0.87, 0.74], [0, 0.82, 0.86], 0.05, new THREE.Color(0xd9702a));
  return m.geometry();
}

/** A gull flying towards +z; `flap` is 1 at the wing tips. */
function gullGeometry(): THREE.BufferGeometry {
  const m = new Mesher();
  const white = new THREE.Color(0xf2f2ef);
  const grey = new THREE.Color(0xa9b0b6);
  const tip = new THREE.Color(0x2a2d30);
  m.beam([0, 0, -0.2], [0, 0.01, 0.2], 0.1, white);
  m.beam([0, 0.02, 0.2], [0, 0.02, 0.29], 0.07, white);
  m.beam([0, 0.02, 0.29], [0, 0.01, 0.34], 0.025, new THREE.Color(0xd9a02a));
  m.face([[0, 0, -0.18], [-0.07, 0, -0.36], [0.07, 0, -0.36]], [0, 1, 0], white);
  for (const s of [-1, 1]) {
    m.face([[s * 0.04, 0.03, 0.12], [s * 0.04, 0.03, -0.1], [s * 0.34, 0.03, -0.08], [s * 0.34, 0.03, 0.17]], [0, 1, 0], grey);
    m.face([[s * 0.34, 0.03, 0.17], [s * 0.34, 0.03, -0.08], [s * 0.58, 0.03, -0.12], [s * 0.56, 0.03, 0.05]], [0, 1, 0], grey);
    m.face([[s * 0.56, 0.03, 0.05], [s * 0.58, 0.03, -0.12], [s * 0.7, 0.03, -0.16]], [0, 1, 0], tip);
  }
  return m.geometry();
}

/** A sea eagle gliding towards +z: broad brown wings of 2.3 m with spread tips, pale head, short white tail. */
function eagleGeometry(): THREE.BufferGeometry {
  const m = new Mesher();
  const brown = new THREE.Color(0x4a3a2a);
  const dark = new THREE.Color(0x2c241c);
  const pale = new THREE.Color(0xa58f6c);
  m.beam([0, 0, -0.32], [0, 0.02, 0.3], 0.19, brown);
  m.beam([0, 0.03, 0.3], [0, 0.03, 0.46], 0.13, pale);
  m.beam([0, 0.03, 0.46], [0, 0, 0.55], 0.05, new THREE.Color(0xe0b43a));
  m.face([[-0.07, 0.01, -0.28], [0.07, 0.01, -0.28], [0.17, 0.01, -0.52], [0, 0.01, -0.6], [-0.17, 0.01, -0.52]], [0, 1, 0], new THREE.Color(0xe9e6dc));
  for (const s of [-1, 1]) {
    m.face([[s * 0.06, 0.04, 0.24], [s * 0.06, 0.04, -0.24], [s * 0.6, 0.1, -0.3], [s * 0.6, 0.1, 0.27]], [0, 1, 0], brown);
    m.face([[s * 0.6, 0.1, 0.27], [s * 0.6, 0.1, -0.3], [s * 0.95, 0.13, -0.27], [s * 0.95, 0.13, 0.2]], [0, 1, 0], dark);
    for (let k = 0; k < 5; k++) m.face([[s * 0.95, 0.13, 0.19 - k * 0.095], [s * 0.95, 0.13, 0.11 - k * 0.095], [s * (1.2 - 0.03 * k), 0.2, 0.08 - k * 0.12]], [0, 1, 0], dark);
  }
  return m.geometry();
}

const GULLS = 9;

export interface Birds {
  group: THREE.Group;
  /** Middle of the gulls' flock. */
  readonly gulls: { x: number; z: number };
  /** Boat position, water level, direction of travel and time. */
  update(x: number, z: number, y: number, dirX: number, dirZ: number, dt: number, time: number): void;
}

export function buildBirds(route: LoadedRoute): Birds {
  const group = new THREE.Group();
  group.name = 'birds';

  const fjord = route.meta.banks?.kind === 'rock';
  const swans = fjord ? [] : placeSwans(route);
  const swanMesh = new THREE.InstancedMesh(swanGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, swans.length));
  swanMesh.count = 0;
  swanMesh.frustumCulled = false;

  const gullMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x6a7076 });
  const flapTime = { value: 0 };
  gullMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.flapTime = flapTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float flapTime;').replace(
      '#include <begin_vertex>',
      [
        '#include <begin_vertex>',
        'float gull = float(gl_InstanceID);',
        // Some beats, then a glide with the wings held slightly up.
        'float beating = smoothstep(-0.2, 0.3, sin(flapTime * 0.55 + gull * 2.1));',
        'float wing = abs(position.x);',
        'transformed.y += wing * (0.18 + 0.62 * beating * sin(flapTime * 14.0 + gull * 1.7)) - wing * wing * 0.25;',
      ].join('\n'),
    );
  };
  const gullMesh = new THREE.InstancedMesh(gullGeometry(), gullMaterial, GULLS);
  gullMesh.frustumCulled = false;
  group.add(swanMesh, gullMesh);
  // A pair of sea eagles circles high above the fjord.
  const eagles = new THREE.InstancedMesh(eagleGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x14110d }), 2);
  eagles.frustumCulled = false;
  if (fjord) group.add(eagles);

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  let centreX: number | undefined;
  let centreZ = 0;
  const gulls = { x: 0, z: 0 };
  return {
    group,
    gulls,
    update(x, z, y, dirX, dirZ, dt, time) {
      let n = 0;
      for (const s of swans) {
        if (Math.hypot(s.x - x, s.z - z) > SWAN_RANGE) continue;
        // Paddling slowly around their place, facing the way they swim.
        const a = time * (0.05 + 0.04 * s.seed) + s.seed * 40;
        const r = 1.1 + s.seed;
        euler.set(0.02 * Math.sin(time * 1.3 + s.seed * 9), s.heading - a, 0.03 * Math.sin(time * 1.1 + s.seed * 20));
        pos.set(s.x + Math.cos(s.heading - a) * r, s.y + 0.015 * Math.sin(time * 1.7 + s.seed * 30), s.z - Math.sin(s.heading - a) * r);
        swanMesh.setMatrixAt(n++, matrix.compose(pos, quat.setFromEuler(euler), scale.setScalar(s.size)));
      }
      swanMesh.count = n;
      swanMesh.instanceMatrix.needsUpdate = true;

      // The flock follows the boat loosely, wandering from side to side ahead of it.
      const across = 34 * Math.sin(time * 0.045) + 12 * Math.sin(time * 0.13);
      const ahead = 62 + 24 * Math.sin(time * 0.06 + 1);
      const tx = x + dirX * ahead - dirZ * across;
      const tz = z + dirZ * ahead + dirX * across;
      if (centreX === undefined || Math.hypot(tx - centreX, tz - centreZ) > 300) [centreX, centreZ] = [tx, tz];
      const follow = 1 - Math.exp(-dt / 2.5);
      centreX += (tx - centreX) * follow;
      centreZ += (tz - centreZ) * follow;
      gulls.x = centreX;
      gulls.z = centreZ;
      flapTime.value = time % 10000;
      for (let i = 0; i < GULLS; i++) {
        const h = hash(i + 0.9);
        const turn = i % 3 ? 1 : -1;
        const r = 9 + 17 * h;
        const a = turn * (time * (7 / r) * 0.8) + i * 2.4;
        pos.set(centreX + Math.cos(a) * r, y + 9 + 9 * hash(i + 0.4) + 1.5 * Math.sin(time * 0.4 + i), centreZ + Math.sin(a) * r);
        // Direction of flight: the derivative of the circle; banked into the turn.
        euler.set(0, Math.atan2(-Math.sin(a) * turn, Math.cos(a) * turn), 0.35 * turn);
        gullMesh.setMatrixAt(i, matrix.compose(pos, quat.setFromEuler(euler), scale.setScalar(1.15)));
      }
      gullMesh.instanceMatrix.needsUpdate = true;
      if (!fjord) return;
      for (let i = 0; i < 2; i++) {
        const turn = i ? 1 : -1;
        const r = 34 + 16 * i;
        const a = turn * ((time * 9) / r) + i * 2;
        pos.set(centreX + dirX * 90 + Math.cos(a) * r, y + 42 + 14 * i + 4 * Math.sin(time * 0.11 + i), centreZ + dirZ * 90 + Math.sin(a) * r);
        euler.set(0, Math.atan2(-Math.sin(a) * turn, Math.cos(a) * turn), 0.3 * turn + 0.05 * Math.sin(time * 0.7 + i));
        eagles.setMatrixAt(i, matrix.compose(pos, quat.setFromEuler(euler), scale.setScalar(1.2)));
      }
      eagles.instanceMatrix.needsUpdate = true;
    },
  };
}
