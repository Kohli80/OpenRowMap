import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import type { Fall } from '../route/routeFormat';
import { meadowNoiseTexture } from './meadow';

// Waterfalls (add-geirangerfjord-route): a band of falling water down the wall, on a wider band of wet rock, with spray
// where it lands. The texture runs along the time the water has been falling, so it moves faster the deeper it falls.

const STEP = 9;
/** Falls are drawn in groups of this size, metres. */
const CELL = 1600;
/** Water runs this fast before it falls and at most, m/s. */
const START_SPEED = 3;
const TOP_SPEED = 32;
/** Least width on the screen, as a share of its height; thinner falls get paler instead. */
const THINNEST = 0.0016;

export interface FallPoint {
  x: number;
  y: number;
  z: number;
  /** Half width in metres. */
  half: number;
  /** Seconds since the top. */
  time: number;
  /** 0 on gentle ground, 1 where the water drops. */
  steep: number;
}

/** The water of one fall from top to bottom: it follows the ground but never climbs, and spreads as it falls. */
export function fallLine(fall: Pick<Fall, 'points' | 'width'>, heightAt: (x: number, z: number) => number): FallPoint[] {
  const line: Array<[number, number]> = [];
  for (let i = 0; i + 1 < fall.points.length; i++) {
    const [[ax, az], [bx, bz]] = [fall.points[i], fall.points[i + 1]];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / STEP));
    for (let k = 0; k < n; k++) line.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  line.push(fall.points[fall.points.length - 1]);
  // Kinks of the mapped line are rounded, a fall has none.
  const soft = line.map((p, i): [number, number] => {
    if (i === 0 || i === line.length - 1) return p;
    return [(line[i - 1][0] + 2 * p[0] + line[i + 1][0]) / 4, (line[i - 1][1] + 2 * p[1] + line[i + 1][1]) / 4];
  });
  const out: FallPoint[] = [];
  let level = Infinity;
  let speed = START_SPEED;
  let time = 0;
  soft.forEach(([x, z], i) => {
    const y = Math.max(0, Math.min(level, heightAt(x, z)));
    let steep = 0;
    if (i > 0) {
      const drop = level - y;
      const along = Math.hypot(x - soft[i - 1][0], z - soft[i - 1][1]);
      const path = Math.hypot(drop, along);
      steep = Math.min(1, Math.max(0, (drop / Math.max(along, 0.1) - 0.5) / 1.2));
      // Rock takes away much of the speed, less so where the water falls freely.
      const next = Math.min(TOP_SPEED, Math.sqrt(speed * speed + 2 * 9.81 * drop * (0.25 + 0.5 * steep)));
      const slowed = drop < along * 0.4 ? Math.max(START_SPEED, next * 0.6) : next;
      time += path / Math.max(1, (speed + slowed) / 2);
      speed = slowed;
    }
    level = y;
    out.push({ x, y, z, half: 0, time, steep });
  });
  if (out.length > 1) out[0].steep = out[1].steep;
  const height = out[0].y - level;
  for (const p of out) {
    const fallen = height > 0 ? (out[0].y - p.y) / height : 0;
    p.half = (fall.width / 2) * (0.75 + 0.5 * p.steep + 1.3 * fallen ** 1.5 * Math.min(1, height / 200));
  }
  return out;
}

class Bands {
  readonly at: number[] = [];
  readonly side: number[] = [];
  readonly normal: number[] = [];
  readonly flow: number[] = [];
  readonly index: number[] = [];

  /** Two vertices per point; `kind` 0: wet rock, 1: water. */
  add(line: FallPoint[], kind: number, wide: number, lift: number, seed: number, heightAt: (x: number, z: number) => number): void {
    const n0 = this.at.length / 3;
    line.forEach((p, i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      const slope = Math.max(0, a.y - b.y) / len;
      // Out of the wall: forward where it is steep, up where it is flat.
      const k = Math.hypot(slope, 1);
      const [nx, ny, nz] = [(ux * slope) / k, 1 / k, (uz * slope) / k];
      const half = p.half * wide;
      const [sx, sz] = [-uz * half, ux * half];
      // The band leans with the ground across the fall.
      const tilt = Math.max(-1, Math.min(1, (heightAt(p.x + sx, p.z + sz) - heightAt(p.x - sx, p.z - sz)) / (2 * half + 0.1)));
      const end = Math.min(1, Math.min(i, line.length - 1 - i) / 1.5 + (i === line.length - 1 && p.y < 3 ? 1 : 0.02));
      for (const s of [-1, 1]) {
        this.at.push(p.x + nx * lift, p.y + ny * lift, p.z + nz * lift);
        this.side.push(s * sx, s * tilt * half, s * sz);
        this.normal.push(nx * 0.6, ny * 0.6 + 0.4, nz * 0.6);
        this.flow.push(s, p.time + seed * 50, kind + 0.999 * end * (0.35 + 0.65 * p.steep) * 0.999, half);
      }
      if (i > 0) {
        const v = n0 + i * 2;
        this.index.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    });
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('side', new THREE.Float32BufferAttribute(this.side, 3));
    g.setAttribute('flow', new THREE.Float32BufferAttribute(this.flow, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** Towards the camera in depth only, so ground drawn in coarser steps far away does not swallow the water. */
const NEARER = /* glsl */ `
  float nearer = min(26.0, 0.018 * length(mvPosition.xyz));
  vec4 pulled = projectionMatrix * (mvPosition * vec4(vec3(1.0 - nearer / max(length(mvPosition.xyz), 1.0)), 1.0));
  gl_Position.z = pulled.z / pulled.w * gl_Position.w;`;

function waterMaterial(clock: { value: number }): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fallTime = clock;
    shader.uniforms.fallNoise = { value: meadowNoiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 side;\nattribute vec4 flow;\nvarying vec4 vFlow;\nvarying float vThin;')
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
        float away = distance(cameraPosition, position);
        // Never thinner than about a pixel and a half; what it gains in width it loses in strength.
        float grow = max(1.0, ${THINNEST} * away / max(projectionMatrix[1][1] * flow.w, 0.01));
        transformed += side * grow;
        vThin = pow(1.0 / grow, 0.55);
        vFlow = flow;`,
      )
      .replace('#include <project_vertex>', `#include <project_vertex>\n${NEARER}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fallTime;\nuniform sampler2D fallNoise;\nvarying vec4 vFlow;\nvarying float vThin;')
      .replace(
        '#include <map_fragment>',
        `float strength = fract(vFlow.z);
        float rim = abs(vFlow.x);
        float run = vFlow.y - fallTime;
        float metres = vFlow.x * vFlow.w;
        if (vFlow.z < 1.0) {
          // Rock wet from the spray, with a ragged edge.
          float ragged = texture2D(fallNoise, vec2(vFlow.y * 0.03, vFlow.x * 0.05)).r;
          diffuseColor.rgb = vec3(0.045, 0.045, 0.046);
          diffuseColor.a = 0.5 * vThin * vThin * smoothstep(0.0, 0.25, strength) * smoothstep(1.0, 0.35, rim + 0.5 * (ragged - 0.5));
        } else {
          // Strands that swing a little, pulses of water racing down, tatters at the rim.
          float swing = 0.25 * sin(vFlow.y * 0.9 + 2.0 * texture2D(fallNoise, vec2(vFlow.y * 0.02, 0.3)).r);
          float strands = texture2D(fallNoise, vec2(metres / 120.0 + swing * 0.02, run * 0.012)).r;
          float pulses = texture2D(fallNoise, vec2(metres / 420.0 + 0.4, run * 0.03)).r;
          float tatters = texture2D(fallNoise, vec2(metres / 170.0 + 0.2, run * 0.02 + 0.6)).r;
          float body = 1.0 - smoothstep(0.1, 0.95, rim + 0.9 * (tatters - 0.5));
          // The wide lower part is lace: rock shows between the strands.
          float lace = smoothstep(4.0, 14.0, vFlow.w);
          float cover = body * mix(0.5 + 0.6 * strands + 0.35 * pulses, 1.5 * smoothstep(0.3, 0.72, 0.62 * strands + 0.38 * pulses), 0.35 + 0.5 * lace);
          diffuseColor.rgb = vec3(0.93, 0.95, 0.97) * (0.85 + 0.25 * strands);
          // Drops scatter light through the whole fall.
          totalEmissiveRadiance += diffuseColor.rgb * 0.28;
          diffuseColor.a = clamp(cover * (0.6 + 0.45 * strength), 0.0, 0.93) * mix(0.55, 1.0, smoothstep(0.6, 2.2, vFlow.w)) * vThin * smoothstep(0.0, 0.15, strength);
        }`,
      );
  };
  return material;
}

interface Puff {
  x: number;
  y: number;
  z: number;
  size: number;
  strength: number;
  seed: number;
}

/** Clouds of spray: soft discs turned to the camera, slowly boiling. */
function sprayMesh(puffs: Puff[], clock: { value: number }): THREE.Mesh {
  const [at, corner, spray, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  puffs.forEach((p, i) => {
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      at.push(p.x, p.y, p.z);
      corner.push(u, v);
      spray.push(p.size, p.strength, p.seed);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('spray', new THREE.Float32BufferAttribute(spray, 3));
  g.setIndex(index);
  const material = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, color: 0xe8eef2 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fallTime = clock;
    shader.uniforms.fallNoise = { value: meadowNoiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 corner;\nattribute vec3 spray;\nvarying vec2 vCorner;\nvarying vec3 vSpray;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\nvCorner = corner;\nvSpray = spray;')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);
        mvPosition.xy += corner * spray.x * vec2(1.0, 0.8);
        gl_Position = projectionMatrix * mvPosition;\n${NEARER}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fallTime;\nuniform sampler2D fallNoise;\nvarying vec2 vCorner;\nvarying vec3 vSpray;')
      .replace(
        '#include <map_fragment>',
        `float cloud = texture2D(fallNoise, vCorner * 0.035 + vec2(vSpray.z, vSpray.z * 3.0 - fallTime * 0.012)).r * 0.6 + texture2D(fallNoise, vCorner * 0.09 + vec2(vSpray.z * 5.0 + fallTime * 0.006, -fallTime * 0.03)).r * 0.4;
        diffuseColor.a = vSpray.y * smoothstep(1.0, 0.1, length(vCorner)) * smoothstep(0.2, 0.75, cloud);`,
      );
  };
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

export interface Falls {
  group: THREE.Group;
  update(time: number): void;
}

export function buildFalls(route: Pick<LoadedRoute, 'falls'>, heightAt: (x: number, z: number) => number): Falls {
  const group = new THREE.Group();
  group.name = 'falls';
  const clock = { value: 0 };
  if (!route.falls.length) return { group, update() {} };
  const material = waterMaterial(clock);
  const cells = new Map<string, Bands>();
  const puffs: Puff[] = [];
  route.falls.forEach((fall, i) => {
    const line = fallLine(fall, heightAt);
    if (line.length < 3) return;
    const mid = line[line.length >> 1];
    const key = `${Math.floor(mid.x / CELL)},${Math.floor(mid.z / CELL)}`;
    let bands = cells.get(key);
    if (!bands) cells.set(key, (bands = new Bands()));
    const seed = (i * 0.618) % 1;
    bands.add(line, 0, 2.4, 0.6, seed, heightAt);
    bands.add(line, 1, 1, 1.4, seed, heightAt);
    // Spray at the foot, and on the way where the water strikes a ledge.
    const foot = line[line.length - 1];
    const force = Math.min(1, fall.width / 5) * Math.min(1, (line[0].y - foot.y) / 150);
    if (force > 0.25) {
      for (let k = 0; k < 3; k++) puffs.push({ x: foot.x + (k - 1) * foot.half, y: foot.y + 3 + 4 * k * force, z: foot.z + (1 - k) * foot.half * 0.6, size: (7 + 9 * force) * (1 + 0.25 * k) + foot.half, strength: 0.6 * force, seed: (seed + k * 0.37) % 1 });
    }
    for (let k = 2; k + 2 < line.length; k++) {
      if (fall.width >= 3 && line[k - 1].steep > 0.8 && line[k + 1].steep < 0.3) puffs.push({ x: line[k].x, y: line[k].y + 3, z: line[k].z, size: 7 + line[k].half, strength: 0.35 * Math.max(0.4, force), seed: (k * 0.31) % 1 });
    }
  });
  for (const bands of cells.values()) {
    const mesh = new THREE.Mesh(bands.geometry(), material);
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 2;
    group.add(mesh);
  }
  if (puffs.length) group.add(sprayMesh(puffs, clock));
  return { group, update: (time) => void (clock.value = time % 3600) };
}
