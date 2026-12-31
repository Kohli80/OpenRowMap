import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedRoute } from '../route/route';
import { CROWN_FILL, REED_CELL } from './treeAtlas';
import { createLeafMaterial, leafQuads } from './trees';
import { uploadFirst } from './upload';
import { shoreEdges } from './water';

/** Stones and reeds are drawn along the shore this close to the boat, metres. */
export const BANK_RANGE = 400;
/** The set is rebuilt when the boat enters another tile. */
const TILE = 100;
/** The water's mirror shows stones and reeds only this close to the middle of the tile. */
const MIRROR_STONES = 150;
const MIRROR_REEDS = 220;
/** Metres of shore per stone and per reed tuft. */
const STONE_STEP = 0.7;
const REED_STEP = 0.42;
const STONE_CAPACITY = 6000;
const REED_CAPACITY = 6000;

export interface BankItem {
  x: number;
  y: number;
  z: number;
  size: number;
  /** 0..1, for shape and colour. */
  seed: number;
}

function hash(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Shore edges as flat values: ax, az, bx, bz, unit normal towards the land, water level. */
export function shoreSegments(positions: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const edges = shoreEdges(positions, indices);
  const out = new Float32Array((edges.length / 3) * 7);
  for (let i = 0, o = 0; i < edges.length; i += 3, o += 7) {
    const [a, b, inner] = [edges[i] * 3, edges[i + 1] * 3, edges[i + 2] * 3];
    const dx = positions[b] - positions[a];
    const dz = positions[b + 2] - positions[a + 2];
    const len = Math.hypot(dx, dz) || 1;
    let nx = dz / len;
    let nz = -dx / len;
    // Away from the triangle's third vertex, which lies in the water.
    if (nx * (positions[inner] - positions[a]) + nz * (positions[inner + 2] - positions[a + 2]) > 0) {
      nx = -nx;
      nz = -nz;
    }
    out.set([positions[a], positions[a + 2], positions[b], positions[b + 2], nx, nz, positions[a + 1]], o);
  }
  return out;
}

/** Stones and reeds along the shore within `range` of (cx, cz). The same place always gives the same items. */
export function placeBank(
  segments: Float32Array,
  cx: number,
  cz: number,
  range: number,
  heightAt: (x: number, z: number) => number,
  /** Rocks only, larger ones, and none where the bank rises like a wall. */
  rock = false,
): { stones: BankItem[]; reeds: BankItem[] } {
  const stones: BankItem[] = [];
  const reeds: BankItem[] = [];
  for (let o = 0; o < segments.length; o += 7) {
    const [ax, az, bx, bz, nx, nz, level] = segments.subarray(o, o + 7);
    const len = Math.hypot(bx - ax, bz - az);
    if (Math.hypot((ax + bx) / 2 - cx, (az + bz) / 2 - cz) > range + len / 2) continue;
    const key = Math.round(ax * 7) ^ Math.round(az * 13);
    const run = (step: number, salt: number, put: (x: number, z: number, s: number, i: number) => void) => {
      for (let i = 0; i * step < len; i++) {
        const t = ((i + hash(key + i, salt)) * step) / len;
        if (t < 1) put(ax + (bx - ax) * t, az + (bz - az) * t, hash(key + i, salt + 1), i);
      }
    };
    run(STONE_STEP, 1, (x, z, s, i) => {
      // From just in the water up to 3 m inland, denser at the waterline.
      const d = hash(key + i, 3) ** 2 * 3.4 - 0.4;
      const px = x + nx * d;
      const pz = z + nz * d;
      const h = heightAt(px, pz);
      if (rock && h > level + 2.5) return;
      // Where the ground dips below the water behind the shore line, the stones close the edge.
      stones.push({ x: px, y: Math.max(h, level - 0.1), z: pz, size: rock ? 0.3 + 1.3 * s ** 4 : 0.25 + 0.55 * s * s, seed: hash(key + i, 4) });
    });
    if (!rock) run(REED_STEP, 11, (x, z, s, i) => {
      // Patches some tens of metres long, with bare stretches between.
      const patch = Math.sin(x * 0.031 + z * 0.017) + Math.sin(x * 0.011 - z * 0.043 + 2);
      // Within a stand: clumps a few metres long, thinner and lower between them.
      const clump = 0.5 + 0.5 * Math.sin(x * 0.61 + z * 0.47) * Math.sin(x * 0.23 - z * 0.37 + 1);
      if (patch < 0.15 + s * 0.6 || hash(key + i, 16) > 0.25 + clump) return;
      const d = hash(key + i, 13) * 2.4 - 0.7;
      const px = x + nx * d;
      const pz = z + nz * d;
      reeds.push({ x: px, y: Math.max(heightAt(px, pz), level) - 0.15, z: pz, size: (1.1 + 1.3 * clump) * (0.75 + 0.5 * hash(key + i, 14)), seed: hash(key + i, 15) });
    });
  }
  return { stones, reeds };
}

export interface Bank {
  group: THREE.Group;
  update(x: number, z: number, time: number): void;
  /** Call before and after drawing the water's mirror image. */
  setMirrored(on: boolean): void;
}

/** Riprap stones and reeds along the waterline near the boat, where the photo alone looks smeared. */
export function buildBank(route: LoadedRoute, heightAt: (x: number, z: number) => number): Bank {
  const rock = route.meta.banks?.kind === 'rock';
  const group = new THREE.Group();
  group.name = 'bank';
  const segments = shoreSegments(route.water.positions, route.water.indices);

  // Twelve corners instead of sixty: the material works out the flat faces itself.
  const ball = new THREE.IcosahedronGeometry(1, 0);
  ball.deleteAttribute('uv');
  ball.deleteAttribute('normal');
  const stone = mergeVertices(ball);
  const p = stone.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const f = 0.8 + 0.4 * hash(Math.round(p.getX(i) * 50) + Math.round(p.getY(i) * 170), Math.round(p.getZ(i) * 50));
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  const stones = new THREE.InstancedMesh(stone, new THREE.MeshLambertMaterial({ flatShading: true }), STONE_CAPACITY);
  stones.count = 0;
  stones.frustumCulled = false;
  stones.setColorAt(0, new THREE.Color());
  const leaf = createLeafMaterial();
  const reeds = leafQuads(leaf.material, REED_CAPACITY);
  group.add(stones, reeds);

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const none = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  let tile = '';
  let counts = [0, 0];
  let mirrorCounts = [0, 0];
  return {
    group,
    update(x, z, time) {
      leaf.windTime.value = time * 1.6;
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      if (key === tile) return;
      tile = key;
      const [cx, cz] = [(Math.floor(x / TILE) + 0.5) * TILE, (Math.floor(z / TILE) + 0.5) * TILE];
      const items = placeBank(segments, cx, cz, BANK_RANGE, heightAt, rock);
      // Nearest first, so the water's mirror can stop early.
      const away = (s: BankItem) => Math.hypot(s.x - cx, s.z - cz);
      for (const list of [items.stones, items.reeds]) list.sort((a, b) => away(a) - away(b));
      mirrorCounts = [items.stones.filter((s) => away(s) < MIRROR_STONES).length, items.reeds.filter((s) => away(s) < MIRROR_REEDS).length];
      stones.count = Math.min(items.stones.length, STONE_CAPACITY);
      for (let i = 0; i < stones.count; i++) {
        const s = items.stones[i];
        euler.set(s.seed * 6, s.seed * 29, s.seed * 13);
        matrix.compose(pos.set(s.x, s.y, s.z), quat.setFromEuler(euler), scale.set(s.size, s.size * 0.65, s.size * (0.7 + 0.5 * s.seed)));
        stones.setMatrixAt(i, matrix);
        const k = 0.52 + 0.24 * ((s.seed * 17) % 1);
        stones.setColorAt(i, color.setRGB(k * 1.03, k, k * 0.93, THREE.SRGBColorSpace));
      }
      uploadFirst(stones.instanceMatrix, stones.count);
      uploadFirst(stones.instanceColor, stones.count);
      reeds.count = Math.min(items.reeds.length, REED_CAPACITY);
      const cells = reeds.geometry.getAttribute('treeCell') as THREE.InstancedBufferAttribute;
      for (let i = 0; i < reeds.count; i++) {
        const r = items.reeds[i];
        matrix.compose(pos.set(r.x, r.y, r.z), none, scale.set((r.size * 0.32) / CROWN_FILL, r.size, 1));
        reeds.setMatrixAt(i, matrix);
        cells.setX(i, REED_CELL + (r.seed < 0.5 ? 0.5 : 0));
        const dry = (r.seed * 23) % 1;
        reeds.setColorAt(i, color.setRGB(0.4 + 0.1 * dry, 0.52, 0.27 + 0.06 * dry, THREE.SRGBColorSpace));
      }
      uploadFirst(cells, reeds.count);
      uploadFirst(reeds.instanceMatrix, reeds.count);
      uploadFirst(reeds.instanceColor, reeds.count);
      counts = [stones.count, reeds.count];
    },
    setMirrored(on) {
      [stones, reeds].forEach((m, i) => (m.count = on ? Math.min(counts[i], mirrorCounts[i]) : counts[i]));
    },
  };
}
